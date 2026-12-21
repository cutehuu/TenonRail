'use strict';
/**
 * 鲁班锁 · 网络失败甄别与重试（2026-11-12）
 *
 * 为什么有这个文件：
 *   11-11~11-12 的两次「零改动发版」都死在网络上——upload_fast 的 SFTP handshake 超时 /
 *   FTP curl(28)，publish_ota 的 OSS PUT ETIMEDOUT。事后查明本机开着代理（HTTP(S)_PROXY
 *   指向 127.0.0.1），代理一换节点，出口 IP 就变了：解压白名单不认，OSS 长连接半死不活。
 *   当时的处置是「人肉重跑脚本」，一次超时白扔二十分钟整轮发版。
 *
 * 但「重试」本身不是根因修复——如果只是无脑重试，IP 变化这一类失败会一直被当成抖动，
 * 用已经失效的路径反复撞。所以这里把失败先**分型**，再按型处置：
 *
 *   1. 确定性失败（签名错 / 403 / 认证失败 / 私钥不对）→ 一次都不重试，立刻抛。
 *      这类你重试一百次也是同一个结果，只会把一次明确的错拖成二十分钟的等。
 *   2. 本机出口 IP 变了（代理切节点 / 宽带重播 / 运营商换出口）→ 判为「路径变了」：
 *      重新做 DNS 解析拿到**真实地址**，钉住新地址直连重试（短延迟，因为新路径已经可用）。
 *   3. 出口 IP 没变 → 判为「链路抖动」：钉住**原来那个地址**退避重试。
 *      守在原路径上，才叫验证抖动；每次重连都换地址，等于把抖动放大成随机失败。
 *   4. 探不到出口 IP（网络整体不可用）→ 不知道就不猜，按抖动处理但起步延迟更长。
 *
 * 代理这件事单独说：Node 的 https 不读 HTTP(S)_PROXY，curl 读。所以同一台机器上
 * 「Node 直连成功、curl 超时」是正常现象，不是玄学。诊断里必须把代理环境记下来，
 * FTP 那条路必须显式 --noproxy，否则你在修网络，实际上在修代理。
 *
 * 落盘：docs/plan-exec/发布记录/net-retry.jsonl（一行一次调用；TENONRAIL_NET_RETRY_LOG=0 关闭）
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const dns = require('dns');
const { URL } = require('url');

const REPO = path.resolve(__dirname, '..', '..');
const RECORD_DIR = path.join(REPO, 'docs', 'plan-exec', '发布记录');
const RECORD_FILE = path.join(RECORD_DIR, 'net-retry.jsonl');

const PROXY_KEYS = [
  'HTTP_PROXY', 'http_proxy',
  'HTTPS_PROXY', 'https_proxy',
  'ALL_PROXY', 'all_proxy',
  'NO_PROXY', 'no_proxy',
];

/* 出口 IP 探测点。必须放国内可达的：代理挂掉时 ifconfig.me 常常先死。 */
const EGRESS_ECHO = [
  'https://myip.ipip.net',
  'https://ifconfig.me/ip',
  'https://api.ipify.org',
  'https://ip.3322.net',
];

const PUBLIC_DNS = ['223.5.5.5', '119.29.29.29', '180.76.76.76', '114.114.114.114'];

let TRACE_LOG = [];
let EGRESS_CACHE = { at: 0, value: null, inflight: null };

function isIpv4(s) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(String(s || '')) &&
    String(s).split('.').every(function (p) { const n = Number(p); return n >= 0 && n <= 255; });
}

function firstIpv4(text) {
  const m = String(text || '').match(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/);
  return m && isIpv4(m[0]) ? m[0] : '';
}

function jitter(ms) {
  return Math.max(0, Math.round(ms * (0.8 + Math.random() * 0.4)));
}

function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

function short(e) {
  return String((e && e.message) || e || '').replace(/\s+/g, ' ').slice(0, 220);
}

/* ---------------- 代理环境 ---------------- */

function proxyEnv(env) {
  const src = env || process.env;
  const found = {};
  PROXY_KEYS.forEach(function (k) {
    const v = src[k];
    if (v != null && String(v).trim() !== '') found[k] = String(v);
  });
  const chosen = found.HTTPS_PROXY || found.https_proxy || found.HTTP_PROXY || found.http_proxy ||
    found.ALL_PROXY || found.all_proxy || '';
  return {
    present: !!chosen,
    url: chosen,
    /* NO_PROXY 里有没有把部署目标排除掉——没有的话 curl 会硬走代理，这是我们踩过的坑 */
    keys: found,
  };
}

function isLoopbackProxy(url) {
  const u = String(url || '');
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(u);
}

/* ---------------- 出口 IP ---------------- */

function getText(url, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const u = new URL(url);
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.get(u, { timeout: timeoutMs, headers: { 'User-Agent': 'TenonRailNetRetry/1.0' } }, function (res) {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', function (c) { raw += c; });
      res.on('end', function () {
        if (res.statusCode >= 400) {
          reject(new Error('HTTP ' + res.statusCode));
          return;
        }
        resolve(raw);
      });
    });
    req.on('error', reject);
    req.on('timeout', function () {
      req.destroy();
      reject(new Error('timeout'));
    });
  });
}

/**
 * 探本机出口 IP。多源并发，谁先给出合法 IPv4 用谁。
 * 注意：Node 直连不读代理，所以这里拿到的是「Node 这条路的出口」，
 * 若本机挂的是 TUN/透明代理，也就等于真实出网 IP——正是我们要比对的那个。
 */
function detectEgressIp(opts) {
  const o = opts || {};
  const cacheMs = o.cacheMs != null ? o.cacheMs : 30000;
  const timeoutMs = o.timeoutMs || 4000;
  const urls = o.urls || EGRESS_ECHO;
  if (EGRESS_CACHE.value && Date.now() - EGRESS_CACHE.at < cacheMs && !o.force) {
    return Promise.resolve(Object.assign({ cached: true }, EGRESS_CACHE.value));
  }
  if (EGRESS_CACHE.inflight && !o.force) return EGRESS_CACHE.inflight;
  const errs = [];
  const winner = new Promise(function (resolve, reject) {
    let pending = urls.length;
    if (!pending) {
      reject(new Error('no echo urls'));
      return;
    }
    urls.forEach(function (u) {
      getText(u, timeoutMs)
        .then(function (raw) {
          const ip = firstIpv4(raw);
          if (ip) resolve({ ip: ip, via: u, errs: errs });
          else {
            errs.push(u + ' -> 无 IP');
            if (--pending === 0) reject(new Error(errs.join('; ')));
          }
        })
        .catch(function (e) {
          errs.push(u + ': ' + short(e));
          if (--pending === 0) reject(new Error(errs.join('; ')));
        });
    });
  });
  const p = winner
    .catch(function (e) {
      return { ip: '', via: '', errs: errs, error: short(e) };
    })
    .then(function (v) {
      const value = { ip: v.ip || '', via: v.via || '', errs: (v.errs || []).slice(0, 4), error: v.error || '' };
      EGRESS_CACHE = { at: Date.now(), value: value, inflight: null };
      return value;
    });
  EGRESS_CACHE.inflight = p;
  return p;
}

/* ---------------- 真实地址解析（三级回退） ---------------- */

/**
 * 解析域名的真实地址。三级回退，因为这台机器上第一级就是坏的：
 *   1. dns.resolve4（c-ares，直接问 /etc/resolv.conf 里的 DNS）—— 代理软件常常把本地 DNS 关掉，
 *      这里会 ECONNREFUSED，但它拿到的是最"干净"的答案；
 *   2. dns.lookup（走系统解析器 / hosts）—— 代理的 TUN 可能改写过，但至少能用；
 *   3. 直接问公共 DNS（UDP 53，绕开本地 53 端口）—— 本机 DNS 全挂时的最后一手。
 * 谁给的都记进 via，出问题时一眼看出「这个 IP 是谁说的」。
 */
async function resolveReal(host, opts) {
  const o = opts || {};
  const out = { host: String(host || ''), addresses: [], via: 'none', errs: [] };
  if (!out.host) return out;
  if (isIpv4(out.host)) {
    out.addresses = [out.host];
    out.via = 'literal';
    return out;
  }
  try {
    const a = await dns.promises.resolve4(out.host);
    if (a && a.length) {
      out.addresses = a;
      out.via = 'cares';
      return out;
    }
  } catch (e1) {
    out.errs.push('cares:' + (e1.code || short(e1)));
  }
  try {
    const a = await new Promise(function (resolve, reject) {
      dns.lookup(out.host, { all: true, family: 4 }, function (e, addrs) {
        if (e) reject(e);
        else resolve(addrs || []);
      });
    });
    const list = a.map(function (x) { return x.address; }).filter(isIpv4);
    if (list.length) {
      out.addresses = list;
      out.via = 'os';
      return out;
    }
  } catch (e2) {
    out.errs.push('os:' + (e2.code || short(e2)));
  }
  for (let i = 0; i < PUBLIC_DNS.length; i++) {
    try {
      const r = new dns.promises.Resolver({ timeout: o.dnsTimeoutMs || 2500, tries: 1 });
      r.setServers([PUBLIC_DNS[i]]);
      const a = await r.resolve4(out.host);
      if (a && a.length) {
        out.addresses = a;
        out.via = 'public-dns:' + PUBLIC_DNS[i];
        return out;
      }
    } catch (e3) {
      out.errs.push(PUBLIC_DNS[i] + ':' + (e3.code || short(e3)));
    }
  }
  return out;
}

/* 解析结果缓存。发版一次要 PUT 七百多个对象，每个都做一遍三级 DNS 判定，
   DNS 一慢就变成「网络没坏但发版特别慢」。正常路径读缓存；
   判定为 IP 变化时走 resolveReal（不走缓存）——那才是「重新找真实地址」。 */
const RESOLVE_CACHE = new Map();

async function resolveRealCached(host, ttlMs) {
  const key = String(host || '');
  const ttl = ttlMs != null ? ttlMs : 60000;
  const hit = RESOLVE_CACHE.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const v = await resolveReal(key);
  if (v && v.addresses && v.addresses.length) RESOLVE_CACHE.set(key, { at: Date.now(), value: v });
  return v;
}

/* ---------------- 失败分型 ---------------- */

/* UNPACK_IP_DENIED / IP 未授权 也算确定性失败：它要的是补白名单，不是重试。
   把这条漏掉，一次白名单拦截会被重试三次，白等三轮探测加退避。 */
const AUTH_HINTS = /authentication methods failed|All configured authentication|invalid private key|no such identity|Permission denied \(publickey|Unauthorized|SignatureDoesNotMatch|InvalidAccessKeyId|AccessDenied|UNPACK_IP_DENIED|IP\s*未授权|FTP 530|530 Login incorrect|curl: \(67\)|curl: \(9\)/i;
const LINK_HINTS = /ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE|ETIMEDOUT|ETIMEOUT|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|ENOTFOUND|socket hang up|handshake|getaddrinfo|network|timeout|timed out|curl: \(7\)|curl: \(28\)|curl: \(56\)|curl: \(92\)|curl: \(18\)/i;

/**
 * 给错误分型。返回的 retriable 决定「要不要浪费第二次」。
 * 特意把 403/签名/认证归为不重试：那类失败重试一万次也是同一个答案。
 */
function classifyNetworkError(err) {
  const msg = short(err) + ' ' + String((err && err.code) || '') + ' ' + String((err && err.errno) || '');
  const status = Number((err && err.httpStatus) || (err && err.statusCode) || 0);
  const out = { kind: 'unknown', retriable: true, code: String((err && err.code) || ''), status: status };
  /* 调用方已经判过「这类不该重试」（比如 curl 67 登录失败）时，直接采纳，不再猜。 */
  if (err && err.noRetry) {
    out.kind = String(err.noRetryKind || 'caller-no-retry');
    out.retriable = false;
    return out;
  }
  if (status === 408 || status === 429 || (status >= 500 && status < 600)) {
    out.kind = 'http-' + status;
    out.retriable = true;
    return out;
  }
  /* 认证/签名类要排在 4xx 前面：它们最常伴随 401/403 出现，
     若被笼统记成 http-403，「配置写错了」和「权限不够」在账上就分不出来，
     而这俩的处置完全不同（改密钥 vs 改桶策略）。 */
  if (AUTH_HINTS.test(msg)) {
    out.kind = 'auth';
    out.retriable = false;
    return out;
  }
  if (status >= 400 && status < 500) {
    out.kind = 'http-' + status;
    out.retriable = false;
    return out;
  }
  if (LINK_HINTS.test(msg)) {
    out.kind = /timeout|timed out|ETIMEDOUT|curl: \(28\)/i.test(msg) ? 'timeout' : 'link';
    out.retriable = true;
    return out;
  }
  if (err && err.level === 'client-authentication') {
    out.kind = 'auth';
    out.retriable = false;
    return out;
  }
  return out;
}

/** curl 退出码 → 是否值得重试。67/9/21/78 是配置错，重试无意义。 */
function classifyCurlExit(status, stderr) {
  const code = Number(status);
  const txt = String(stderr || '');
  if (code === 0) return { retriable: false, kind: 'ok' };
  if (code === 67 || code === 9 || code === 21 || code === 78 || code === 63) {
    return { retriable: false, kind: 'curl-config', code: code };
  }
  if (code === 7 || code === 28 || code === 18 || code === 52 || code === 55 || code === 56 || code === 92) {
    return { retriable: true, kind: code === 28 ? 'timeout' : 'link', code: code };
  }
  if (/530|Login incorrect/i.test(txt)) return { retriable: false, kind: 'auth', code: code };
  return { retriable: true, kind: 'curl-' + code, code: code };
}

/* ---------------- 决策：是 IP 变了，还是抖动 ---------------- */

async function decideRetry(ctx) {
  /* probe / resolve 可注入：生产走真实探测，反证脚本注入假值才能把
     「IP 变了」这条分支测出来（真网络没法为了跑反证去换一次出口）。 */
  const probeFn = typeof ctx.probe === 'function' ? ctx.probe : detectEgressIp;
  const resolveFn = typeof ctx.resolve === 'function' ? ctx.resolve : resolveReal;
  const probe = await probeFn({ timeoutMs: ctx.probeTimeoutMs || 4000, cacheMs: 15000 });
  const nowIp = probe.ip || '';
  const baseIp = ctx.baselineIp || '';
  const dec = {
    ip: nowIp,
    baseline: baseIp || nowIp || '',
    from: baseIp || '',
    to: nowIp || '',
    ipChanged: !!(baseIp && nowIp && baseIp !== nowIp),
    pinned: null,
    realAddr: '',
    dnsVia: '',
    delay: 0,
  };
  if (dec.ipChanged) {
    /* 路径换了：重新解析，钉住新地址。延迟短——新路径通常立刻可用，不该等 */
    if (ctx.host) {
      const r = await resolveFn(ctx.host);
      dec.realAddr = r.addresses[0] || '';
      dec.dnsVia = r.via;
      dec.pinned = dec.realAddr || null;
    }
    dec.delay = jitter(ctx.ipChangeDelayMs != null ? ctx.ipChangeDelayMs : 700);
    return dec;
  }
  /* 路径没变：守原地址退避。抖动时要的是「同一路径再来一次」，不是换条路再赌 */
  dec.pinned = ctx.firstAddr || null;
  if (ctx.host && !ctx.firstAddr) {
    const r = await resolveFn(ctx.host);
    dec.realAddr = r.addresses[0] || '';
    dec.dnsVia = r.via;
    dec.pinned = dec.realAddr || null;
  }
  const noProbe = !nowIp;
  const exp = (ctx.baseDelayMs != null ? ctx.baseDelayMs : 1500) * Math.pow(2, Math.max(0, ctx.attempt - 1));
  dec.delay = jitter(Math.min(ctx.maxDelayMs || 20000, noProbe ? Math.max(exp, 3000) : exp));
  return dec;
}

/* ---------------- 记录 ---------------- */

function recordEnv() {
  const p = proxyEnv();
  return {
    proxy: p.present ? (isLoopbackProxy(p.url) ? 'loopback' : 'remote') : 'none',
    proxy_url: p.url,
    proxy_keys: Object.keys(p.keys).length,
  };
}

/* 细账会涨：一版发版就 735 行。不轮转的话，半年后这个文件没人敢打开，
   更没人敢据它判断「最近网络到底稳不稳」。保留最近 4000 行（约五六版），
   轮级汇总另存 deploy-runs.jsonl（那份入库、这份不入库）。
   每个进程只检查一次，不把 IO 压到每次 PUT 上。 */
const ROTATE_MAX_LINES = 4000;
let ROTATE_CHECKED = false;

function rotateIfNeeded() {
  if (ROTATE_CHECKED) return;
  ROTATE_CHECKED = true;
  try {
    if (!fs.existsSync(RECORD_FILE)) return;
    const lines = fs.readFileSync(RECORD_FILE, 'utf8').split(/\r?\n/).filter(Boolean);
    if (lines.length <= ROTATE_MAX_LINES) return;
    fs.writeFileSync(RECORD_FILE, lines.slice(-ROTATE_MAX_LINES).join('\n') + '\n', 'utf8');
  } catch (e) { /* 轮转失败不影响发版 */ }
}

function appendRecord(rec) {
  if (String(process.env.TENONRAIL_NET_RETRY_LOG || '') === '0') return;
  rotateIfNeeded();
  /* 记墙钟时间：发版记录要按「本轮开始时间」把网络账捞出来，
     只靠 ms 是捞不到的（子进程各自计时，没有共同零点）。 */
  rec.at = new Date(Date.now() - (rec.ms || 0)).toISOString();
  rec.at_end = new Date().toISOString();
  TRACE_LOG.push(rec);
  try {
    fs.mkdirSync(RECORD_DIR, { recursive: true });
    fs.appendFileSync(RECORD_FILE, JSON.stringify(rec) + '\n', 'utf8');
  } catch (e) { /* 记不上不影响发版 */ }
}

function getTrace() {
  return TRACE_LOG.slice();
}

function resetTrace() {
  TRACE_LOG = [];
}

function decorate(err, trace, tag) {
  const e = err instanceof Error ? err : new Error(String(err));
  const seg = [];
  if (trace.attempts > 1) seg.push('尝试 ' + trace.attempts + ' 次');
  if (trace.ip_changes) seg.push('出口 IP 变化 ' + trace.ip_changes + ' 次');
  if (trace.ip_stable) seg.push('IP 未变重试 ' + trace.ip_stable + ' 次');
  if (seg.length) e.message = short(e) + '（' + seg.join('，') + '）';
  e.netTrace = trace;
  if (tag) e.netTag = tag;
  return e;
}

/* ---------------- 通用重试 ---------------- */

/**
 * netRetry(fn, opts)
 *   fn({attempt, pinned, trace}) 每次尝试调一次；pinned 是「这次该连哪个地址」（null＝用域名）
 *   opts: label/host/attempts/baseDelayMs/maxDelayMs/baselineIp/firstAddr/onRetry
 * 判定写在 decideRetry 里：IP 变了换真实地址，没变守原地址。
 */
async function netRetry(fn, opts) {
  const o = opts || {};
  const label = o.label || 'net';
  const maxAttempts = Math.max(1, Math.min(6, Number(o.attempts) || 3));
  const trace = {
    label: label,
    host: o.host || '',
    attempts: 0,
    ok: false,
    reason: '',
    errors: [],
    ip_changes: 0,
    ip_stable: 0,
    ip_baseline: o.baselineIp || '',
    ip_last: '',
    pinned_last: '',
    decisions: [],
    started: Date.now(),
    ms: 0,
    env: recordEnv(),
  };
  let baseline = o.baselineIp || '';
  let firstAddr = o.firstAddr || '';
  for (let i = 1; i <= maxAttempts; i++) {
    trace.attempts = i;
    const pinned = i === 1 ? null : trace.pinned_last || null;
    try {
      const v = await fn({ attempt: i, pinned: pinned, trace: trace });
      trace.ok = true;
      trace.ms = Date.now() - trace.started;
      appendRecord(trace);
      return v;
    } catch (e) {
      const c = classifyNetworkError(e);
      trace.errors.push({ attempt: i, kind: c.kind, code: c.code, status: c.status || 0, msg: short(e) });
      if (!c.retriable) {
        trace.reason = 'non-retriable:' + c.kind;
        trace.ms = Date.now() - trace.started;
        appendRecord(trace);
        throw decorate(e, trace, 'non-retriable');
      }
      if (i >= maxAttempts) {
        trace.reason = 'exhausted:' + c.kind;
        trace.ms = Date.now() - trace.started;
        appendRecord(trace);
        throw decorate(e, trace, 'exhausted');
      }
      const dec = await decideRetry({
        attempt: i,
        host: o.host || '',
        baselineIp: baseline,
        firstAddr: firstAddr,
        baseDelayMs: o.baseDelayMs,
        maxDelayMs: o.maxDelayMs,
        ipChangeDelayMs: o.ipChangeDelayMs,
        probeTimeoutMs: o.probeTimeoutMs,
        probe: o.probe,
        resolve: o.resolve,
      });
      if (dec.baseline) baseline = dec.baseline;
      trace.ip_baseline = baseline;
      trace.ip_last = dec.ip || '';
      if (!firstAddr && dec.pinned) firstAddr = dec.pinned;
      if (dec.ipChanged) {
        trace.ip_changes += 1;
        trace.pinned_last = dec.pinned || '';
      } else {
        trace.ip_stable += 1;
        trace.pinned_last = dec.pinned || firstAddr || '';
      }
      const action = dec.ipChanged ? 'ip-changed' : (dec.ip ? 'link-jitter' : 'link-unknown');
      trace.decisions.push({
        attempt: i,
        action: action,
        from: dec.from,
        to: dec.to,
        pinned: trace.pinned_last,
        dns_via: dec.dnsVia,
        delay_ms: dec.delay,
      });
      if (typeof o.onRetry === 'function') {
        try {
          o.onRetry({ attempt: i, action: action, decision: dec, error: e });
        } catch (eCb) { /* 回调不参与判定 */ }
      }
      await sleep(dec.delay);
    }
  }
  const e = new Error(label + ' 重试循环异常退出');
  trace.reason = 'loop-exit';
  trace.ms = Date.now() - trace.started;
  appendRecord(trace);
  throw decorate(e, trace, 'loop-exit');
}

/* ---------------- HTTP(S) 重试 ---------------- */

function httpNetError(message, extra) {
  const e = new Error(message);
  Object.assign(e, extra || {});
  return e;
}

/**
 * 单次请求。pinned 有值时用 IP 直连 + 保留 SNI 与 Host 头：
 *   - servername 必须还原成域名，否则 TLS 校验拿 IP 去比证书会失败；
 *   - Host 头必须保留（OSS V1 签名不含 Host，但服务端路由按 Host 分桶）。
 */
function requestOnce(spec) {
  return new Promise(function (resolve, reject) {
    const u = spec.url;
    const pinned = spec.pinned && isIpv4(spec.pinned) ? spec.pinned : '';
    const headers = Object.assign({}, spec.headers || {});
    if (pinned) headers.Host = headers.Host || u.host;
    const reqOpts = {
      hostname: pinned || u.hostname,
      port: u.port || (u.protocol === 'http:' ? 80 : 443),
      path: u.pathname + (u.search || ''),
      method: spec.method || 'GET',
      headers: headers,
      timeout: spec.timeoutMs || 60000,
    };
    if (pinned) reqOpts.servername = u.hostname;
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(reqOpts, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        const body = Buffer.concat(chunks).toString('utf8');
        const accept = typeof spec.acceptStatus === 'function'
          ? spec.acceptStatus
          : function (s) { return s >= 200 && s < 300; };
        if (!accept(res.statusCode)) {
          reject(httpNetError((spec.method || 'GET') + ' HTTP ' + res.statusCode + ' ' + body.slice(0, 180), {
            httpStatus: res.statusCode,
            body: body,
          }));
          return;
        }
        resolve({ statusCode: res.statusCode, headers: res.headers, body: body });
      });
    });
    req.on('error', reject);
    req.on('timeout', function () {
      req.destroy();
      reject(new Error((spec.method || 'GET') + ' timeout ' + (spec.timeoutMs || 60000) + 'ms'));
    });
    if (spec.body) req.write(spec.body);
    req.end();
  });
}

/**
 * httpsRetry({url, method, headers, body, timeoutMs, label, attempts, baselineIp, acceptStatus})
 * 首次走域名（谁解析都行）；之后由 netRetry 决定钉哪个地址。
 */
async function httpsRetry(o) {
  const u = new URL(o.url);
  let firstAddr = '';
  try {
    const r = await resolveRealCached(u.hostname);
    firstAddr = r.addresses[0] || '';
  } catch (e) { /* 解析不到就纯走域名 */ }
  return netRetry(function (ctx) {
    /* headers 允许传函数：OSS 的 Date/Authorization 必须每次重签，
       拿第一次的签名去重试，第二次一定 RequestTimeTooSkewed。 */
    const headers = typeof o.headers === 'function' ? o.headers(ctx) : o.headers;
    return requestOnce({
      url: u,
      method: o.method,
      headers: headers,
      body: o.body,
      timeoutMs: o.timeoutMs,
      pinned: ctx.pinned,
      acceptStatus: o.acceptStatus,
    });
  }, {
    label: o.label || ('https ' + u.hostname),
    host: u.hostname,
    attempts: o.attempts || 3,
    baseDelayMs: o.baseDelayMs,
    maxDelayMs: o.maxDelayMs,
    baselineIp: o.baselineIp,
    firstAddr: firstAddr,
    onRetry: o.onRetry,
    /* 透传注入点：只有反证脚本会用到 */
    probe: o.probe,
    resolve: o.resolve,
    attempts: o.attempts || 3,
  });
}

module.exports = {
  detectEgressIp: detectEgressIp,
  resolveReal: resolveReal,
  resolveRealCached: resolveRealCached,
  classifyNetworkError: classifyNetworkError,
  classifyCurlExit: classifyCurlExit,
  netRetry: netRetry,
  httpsRetry: httpsRetry,
  requestOnce: requestOnce,
  proxyEnv: proxyEnv,
  isLoopbackProxy: isLoopbackProxy,
  recordEnv: recordEnv,
  appendRecord: appendRecord,
  getTrace: getTrace,
  resetTrace: resetTrace,
  RECORD_FILE: RECORD_FILE,
  PROXY_KEYS: PROXY_KEYS,
  EGRESS_ECHO: EGRESS_ECHO,
  _internals: { decideRetry: decideRetry, jitter: jitter, firstIpv4: firstIpv4, isIpv4: isIpv4, sleep: sleep },
};
