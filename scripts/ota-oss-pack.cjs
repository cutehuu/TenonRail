#!/usr/bin/env node
/**
 * 鲁班锁 · 热更 OSS 打包 / 上传（刀 A）
 * 站点树已写完才调用。OSS 失败不抛，只让 manifest 的 OSS 字段空着。
 */
'use strict';
'use strict';
/* 2026-12-08（拆耦合）：服务器域名读项目配置 server.host，不再写死；缺键即炸，不回退字面量。 */
const _HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { fileSha256 } = require('./mobile-native-ota-index.cjs');
const apkOss = require('./upload-tenonrail-apk-oss.cjs');
const net = require('./lib/tenonrail-net-retry.cjs');

const CONCURRENCY = 6;
const ZIP_TTL_SEC = 31536000;

function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const CRC_TABLE = crcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipEntryForbidden(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  const base = p.split('/').pop().toLowerCase();
  if (/zhuokai/i.test(p)) return true;
  if (/^video[12346]\.gif$/i.test(base)) return true;
  return false;
}

function writeStoreZip(entries, dest) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  entries.forEach(function (ent) {
    const name = Buffer.from(ent.name, 'utf8');
    const data = ent.data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(Buffer.concat([local, name, data]));
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += 30 + name.length + data.length;
  });
  const centralBlob = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBlob.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.concat(locals.concat([centralBlob, end])));
}

function collectZipEntries(publishRoot, manifest) {
  const rows = (manifest && manifest.files) || [];
  const entries = [];
  rows.forEach(function (row) {
    if (!row || !row.path) return;
    const rel = String(row.path).replace(/\\/g, '/');
    if (zipEntryForbidden(rel)) {
      throw new Error('OTA zip forbidden entry: ' + rel);
    }
    const full = path.join(publishRoot, rel.split('/').join(path.sep));
    if (!fs.existsSync(full)) {
      throw new Error('OTA zip missing: ' + rel);
    }
    entries.push({ name: rel, data: fs.readFileSync(full) });
  });
  const manRel = 'manifest.json';
  const manFull = path.join(publishRoot, manRel);
  if (fs.existsSync(manFull) && !rows.some(function (r) { return r && r.path === manRel; })) {
    entries.push({ name: manRel, data: fs.readFileSync(manFull) });
  }
  return entries;
}

function writeOtaZip(publishRoot, manifest, destZip) {
  const entries = collectZipEntries(publishRoot, manifest);
  writeStoreZip(entries, destZip);
  return {
    bytes: fs.statSync(destZip).size,
    sha256: fileSha256(destZip),
    names: entries.map(function (e) { return e.name; }),
  };
}

function contentTypeFor(rel) {
  const p = String(rel || '').toLowerCase();
  if (p.endsWith('.zip')) return 'application/zip';
  if (p.endsWith('.json')) return 'application/json';
  if (p.endsWith('.js')) return 'application/javascript';
  if (p.endsWith('.css')) return 'text/css';
  if (p.endsWith('.html') || p.endsWith('.htm')) return 'text/html';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
  if (p.endsWith('.gif')) return 'image/gif';
  if (p.endsWith('.svg')) return 'image/svg+xml';
  if (p.endsWith('.woff2')) return 'font/woff2';
  return 'application/octet-stream';
}

function mapLimit(items, limit, worker) {
  let i = 0;
  const n = items.length;
  const workers = [];
  function next() {
    if (i >= n) return Promise.resolve();
    const idx = i++;
    return Promise.resolve(worker(items[idx], idx)).then(next);
  }
  for (let w = 0; w < Math.min(limit, n); w++) workers.push(next());
  return Promise.all(workers);
}

function anonymousHead(url) {
  return new Promise(function (resolve) {
    const u = new URL(url);
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + (u.search || ''),
        method: 'HEAD',
        timeout: 20000,
      },
      function (res) {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', function () { resolve(false); });
    req.on('timeout', function () {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

function signedGetUrl(cfg, key, ttlSec) {
  const expires = Math.floor(Date.now() / 1000) + ttlSec;
  const resource = '/' + cfg.bucket + '/' + key;
  const sts = 'GET\n\n\n' + expires + '\n' + resource;
  const sig = crypto.createHmac('sha1', cfg.secret).update(sts).digest('base64');
  const url = apkOss.publicUrl(cfg, key);
  return (
    url +
    '?OSSAccessKeyId=' + encodeURIComponent(cfg.id) +
    '&Expires=' + expires +
    '&Signature=' + encodeURIComponent(sig)
  );
}

function reportOtaOssPut(extra) {
  const probe = 'ota.oss.put';
  const body = JSON.stringify({
    source: 'accept',
    level: extra && extra.reason === 'ok' ? 'warn' : 'error',
    message: '[accept] ' + probe,
    extra: extra || {},
  });
  return new Promise(function (resolve) {
    const req = https.request(
      {
        hostname: _HOST,
        path: require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/api/crash-log.php',
        method: 'POST',
        timeout: 15000,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      function (res) {
        res.resume();
        resolve();
      }
    );
    req.on('error', function () { resolve(); });
    req.on('timeout', function () {
      req.destroy();
      resolve();
    });
    req.write(body);
    req.end();
  });
}

function ossSign(cfg, verb, contentMd5, contentType, date, resource) {
  const sts = verb + '\n' + (contentMd5 || '') + '\n' + (contentType || '') + '\n' + date + '\n' + resource;
  const sig = crypto.createHmac('sha1', cfg.secret).update(sts).digest('base64');
  return 'OSS ' + cfg.id + ':' + sig;
}

function ossSigned(cfg, method, pathQuery, resource, headers, body) {
  /* 列桶 / 批量删同样会撞上「IP 变了 + 长连接半死」。
     签名头 Date/Authorization 每次重算（重签），地址交给 netRetry 决定：
     出口 IP 变了钉新解析地址，没变守原地址。 */
  const host = cfg.bucket + '.' + cfg.endpoint;
  const url = new URL('https://' + host + pathQuery);
  return net
    .netRetry(
      function (ctx) {
        const date = new Date().toUTCString().replace(/UTC$/i, 'GMT');
        const reqHeaders = Object.assign({}, headers, {
          Date: date,
          Authorization: ossSign(
            cfg,
            method,
            (headers && headers['Content-MD5']) || '',
            (headers && headers['Content-Type']) || '',
            date,
            resource
          ),
        });
        return net.requestOnce({
          url: url,
          method: method,
          headers: reqHeaders,
          body: body,
          pinned: ctx.pinned,
          timeoutMs: 120000,
        });
      },
      { label: 'oss ' + method + ' ' + resource, host: host, attempts: 3, baseDelayMs: 1500 }
    )
    .then(function (r) { return r.body; });
}

function decodeOssKey(text) {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, entity) => {
    if (entity[0] === '#') return String.fromCodePoint(entity[1].toLowerCase() === 'x'
      ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[entity];
  });
}

function assertDeleteAcknowledged(xml, keys) {
  const result = /<DeleteResult\b[^>]*>([\s\S]*)<\/DeleteResult>/.exec(String(xml));
  if (!result || /<Error\b/.test(result[1])) throw new Error('OSS 批量删除缺完整结果');
  const deleted = [...result[1].matchAll(/<Deleted>\s*<Key>([^<]*)<\/Key>[\s\S]*?<\/Deleted>/g)]
    .map(match => decodeOssKey(match[1]));
  const got = new Set(deleted);
  if (got.size !== keys.length || deleted.length !== keys.length || keys.some(key => !got.has(key))) {
    throw new Error('OSS 批量删除未逐项确认：已确认 ' + got.size + ' / 待确认 ' + keys.length);
  }
}

async function listOtaKeys(cfg, prefix, details = false, send = ossSigned) {
  const keys = [];
  const seen = new Set();
  let marker = '';
  for (;;) {
    const qs = [];
    if (marker) qs.push('marker=' + encodeURIComponent(marker));
    qs.push('max-keys=1000');
    qs.push('prefix=' + encodeURIComponent(prefix));
    const xml = String(await send(cfg, 'GET', '/?' + qs.join('&'), '/' + cfg.bucket + '/', {}, null));
    if (!/<ListBucketResult\b[^>]*>[\s\S]*<\/ListBucketResult>\s*$/.test(xml)
        || !/<IsTruncated>(true|false)<\/IsTruncated>/.test(xml)) throw new Error('OSS 清单页读数不完整');
    const batch = [];
    for (const [, body] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = decodeOssKey(/<Key>([^<]*)<\/Key>/.exec(body)?.[1] || '');
      const size = /<Size>(\d+)<\/Size>/.exec(body)?.[1];
      const etag = decodeOssKey(/<ETag>([^<]+)<\/ETag>/.exec(body)?.[1] || '');
      if (!key.startsWith(prefix) || seen.has(key) || (details && (!etag || !Number.isSafeInteger(Number(size))))) {
        throw new Error('OSS 目录含重复、越界或缺少元数据的对象');
      }
      seen.add(key);
      batch.push(details ? {key, bytes:Number(size), etag} : key);
    }
    if (batch.length !== (xml.match(/<Key>/g) || []).length) throw new Error('OSS 对象页未完整解析');
    keys.push.apply(keys, batch);
    if (!/<IsTruncated>true<\/IsTruncated>/.test(xml)) break;
    const next = details ? batch.at(-1)?.key : batch.at(-1);
    if (!next || next === marker) throw new Error('OSS 列表无法获得下一页，暂停清理');
    marker = next;
  }
  return keys;
}

async function deleteOtaKeys(cfg, keys, send = ossSigned) {
  let n = 0;
  for (let i = 0; i < keys.length; i += 1000) {
    const slice = keys.slice(i, i + 1000);
    const xml = '<Delete><Quiet>false</Quiet>' + slice.map(function (k) {
      return '<Object><Key>' + String(k).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</Key></Object>';
    }).join('') + '</Delete>';
    const md5 = crypto.createHash('md5').update(xml).digest('base64');
    const result = await send(cfg, 'POST', '/?delete', '/' + cfg.bucket + '/?delete', {
      'Content-MD5': md5,
      'Content-Type': 'application/xml',
      'Content-Length': Buffer.byteLength(xml),
    }, xml);
    assertDeleteAcknowledged(result, slice);
    n += slice.length;
  }
  return n;
}

/** 只删「已下线且不被任何线上清单引用」的修订号。keep 集不全（unknown）或为空＝一个都不许删；默认 dry-run。 */
async function pruneOtaChannel(opts) {
  const o = opts || {};
  const ch = o.channel === 'stable' ? 'stable' : 'latest';
  const root = 'ota/' + ch + '/';
  const keepRev = String(o.keepRevision || '');
  const keep = new Set((o.keepRevisions || []).map(String).filter(function (r) { return /^\d+$/.test(r); }));
  if (/^\d+$/.test(keepRev)) keep.add(keepRev);
  const offline = o.apply === false && Array.isArray(o.keys)
    && o.confirmReferences === undefined && o.deleteFn === undefined
    && (o.cfg === undefined || (o.cfg && typeof o.cfg === 'object' && !Array.isArray(o.cfg) && !Reflect.ownKeys(o.cfg).length));
  if (o.unknown || !keep.size) {
    return { channel: ch, kept: Array.from(keep), dropped: 0, skipped: 'unknown-keepset', keys: [],
      deletable: 0, protected: Array.isArray(o.keys) ? o.keys.filter(k => typeof k === 'string' && k.startsWith(root)).length : null };
  }
  // 纯离线引用分析只读调用方提供的键，不读取 OSS 凭据。生产干跑与实删都带引用复核。
  const cfg = o.cfg || (offline ? null : apkOss.loadOssCfg());
  const keys = o.keys || await listOtaKeys(cfg, root);
  /* 保护面 2：「清单/引用集里写着的真实前缀」，不看修订号对不对，只看这个前缀还在不在用。
     典型场景：stable 的包实际放在 ota/latest/<stableRev>/（跨频道别名，retarget 未生效）。
     只按修订号保，能不能保住取决于 keep 集里恰好有没有那个号；
     按前缀保，是结构性的——前缀被引用就一个字节都不删。 */
  const keepPrefixes = (o.keepPrefixes || [])
    .map(function (x) { return String(x || ''); })
    .filter(function (x) { return x.indexOf('ota/') === 0; })
    .map(function (x) { return x.replace(/\/+$/, '') + '/'; });
  const crossChannel = keepPrefixes.some(function (p) { return p.indexOf(root) === 0; });
  let heldByPrefix = 0;
  let inChannel = 0;
  let unreferenced = 0;
  const sample = [];
  const newest = Math.max(...keep);
  const drop = keys.filter(function (k) {
    if (!k.startsWith(root)) return false;
    inChannel += 1;
    if (keepPrefixes.some(function (p) { return k.startsWith(p) || k === p.slice(0, -1) + '.zip'; })) {
      heldByPrefix += 1;
      return false;
    }
    // 只处理修订目录内的对象和同级压缩包，未知名字保留。
    const match = /^(\d+)(?:\.zip$|\/.+)/.exec(k.slice(root.length));
    if (!match || keep.has(match[1])) return false;
    unreferenced += 1;
    if (offline && sample.length < 5) sample.push(k);
    // 比线上修订还新的对象可能仍在上传。执行集合始终只含未引用的旧修订。
    return Number(match[1]) < newest;
  });
  const meta = {
    channel: ch,
    kept: Array.from(keep),
    keep_prefixes: keepPrefixes,
    cross_channel: crossChannel,
    held_by_prefix: heldByPrefix,
    scope: offline ? 'unreferenced' : 'retirement',
    deletable: drop.length,
    protected: inChannel - drop.length,
    held_newer: unreferenced - drop.length,
  };
  // 保留离线调用中 dropped / keys 表示未引用候选的契约，实际干跑和删除只读 drop。
  if (offline) return Object.assign({ dropped: unreferenced, keys: sample, skipped: 'dry-run' }, meta);
  if (!drop.length) return Object.assign({ dropped: 0, keys: [] }, meta);
  if (o.apply !== true) return Object.assign({ dropped: drop.length, keys: drop.slice(0, 5), skipped: 'dry-run' }, meta);
  let n = 0;
  for (let start = 0; start < drop.length; start += 1000) {
    // 列桶和前一批删除之间，任何一路改指向都必须重新取证。
    if (o.confirmReferences && await o.confirmReferences() !== true) throw new Error('线上引用已变动，保留剩余对象');
    const batch = drop.slice(start, start + 1000);
    const confirmed = await (o.deleteFn || deleteOtaKeys)(cfg, batch);
    if (confirmed !== batch.length) throw new Error('未逐项确认清理结果');
    n += confirmed;
  }
  return Object.assign({ dropped: n, keys: drop.slice(0, 5) }, meta);
}

/**
 * 引用集：latest＋stable 两份清单（先读本地站点树，读不到再走线上只读 GET）。
 * 两个频道都要有读数才算"知道谁在用"；缺任何一个 ⇒ unknown ⇒ 上层不许删。
 */
async function collectOtaKeepRevisions(opts) {
  const o = opts || {};
  const root = o.root || path.join(__dirname, '..');
  const readFile = o.readFile || function (p) { return fs.readFileSync(p, 'utf8'); };
  const fetchText = o.fetchText || httpGetText;
  const site = o.offline ? null : cleanupTarget(o.project || registered.project, o.siteBase || process.env.TENONRAIL_VERIFY_BASE);
  const urls = site && manifestUrls(site.base);
  const keep = [];
  const prefixes = [];
  const sources = [];
  const aliases = {};
  function addPrefix(url, ch) {
    const p = ossPrefixFromUrl(url);
    if (!p) return;
    if (prefixes.indexOf(p) < 0) prefixes.push(p);
    const seg = /^ota\/([^/]+)\//.exec(p);
    if (seg && seg[1] !== ch) aliases[ch] = seg[1];
  }
  function readSource(text, ch, from) {
    const meta = manifestMeta(text);
    if (meta.rev && !keep.includes(meta.rev)) keep.push(meta.rev);
    for (const prefix of meta.prefixes) addPrefix(prefix, ch);
    const source = { channel: ch, from, rev: meta.rev, oss_prefix: ossPrefixFromUrl(meta.oss),
      invalidReference: meta.invalidReference };
    if (o.verifyOss && from === 'site' && source.rev && !source.invalidReference) {
      try {
        const j = JSON.parse(text);
        const {revision, filesSha256, rows, zip} = otaInventory(j);
        const prefix = ossPrefixFromUrl(j.oss_object_prefix);
        const bundle = source.oss_prefix;
        const archive = new URL(j.zip_url_oss).pathname.slice(1);
        // 只在本轮授权的桶内查实物，拒绝同路径异桶。签名参数不进入引用或回执。
        for (const [url,key] of [[j.bundle_base_oss,bundle],[j.zip_url_oss,archive]]) {
          const target = new URL(url);
          if (target.username || target.password || target.origin + target.pathname !== apkOss.publicUrl(o.verifyOss,key)) {
            throw new Error('OSS 地址不属于本次清理的桶');
          }
        }
        if (!prefix || !bundle || !archive.endsWith('.zip')) throw new Error('缺逐项 OSS 地址');
        if (![prefix,prefix.slice(0,-1)].includes(j.oss_object_prefix)) {
          const location = new URL(j.oss_object_prefix);
          if (location.username || location.password || ![prefix,prefix.slice(0,-1)]
            .some(k => location.origin + location.pathname === apkOss.publicUrl(o.verifyOss,k))) {
            throw new Error('对象前缀不属于本轮的桶');
          }
        }
        source.inventory = {revision, filesSha256, rows, zip, prefix, bundle, archive};
      } catch { source.invalidReference = true; }
    }
    return source;
  }
  for (const ch of ['latest', 'stable']) {
    let body = '';
    try { body = readFile(path.join(root, LOCAL_OTA_MANIFEST[ch].replace(/\//g, path.sep))); }
    catch { /* 取不到本地清单时由线上核对 */ }
    let source = readSource(body, ch, 'local');
    if ((o.requireSite || !source.rev || source.invalidReference) && !o.offline && fetchText) {
      let text = '';
      try { text = await fetchText(urls[ch]); }
      catch { /* 线上读数不全时不能以本机副本代替 */ }
      source = readSource(text, ch, 'site');
    }
    sources.push(source);
  }
  /* 引用集里的 oss_prefix 是「实测列过桶」的前缀（keepset 由工具 --write 落盘），
     它比清单字段更贴地：清单说放哪、桶里真在哪，两边都当保护面，取并集。 */
  try {
    const ks = JSON.parse(readFile(path.join(root, 'regression', 'manifests', 'ota-oss-keepset.json')));
    ['latest', 'stable'].forEach(function (ch) {
      const c = (ks.channels && ks.channels[ch]) || {};
      addPrefix(c.oss_prefix || c.bundle_base_oss, ch);
    });
    if (ks.oss_probe && ks.oss_probe.aliases) {
      Object.keys(ks.oss_probe.aliases).forEach(function (k) { aliases[k] = ks.oss_probe.aliases[k]; });
    }
  } catch (eKs) { /* 引用集读不到：不添前缀，revision 那层保护仍在 */ }
  const unknown = sources.some(s => !s.rev || s.invalidReference || (o.requireSite && s.from !== 'site'));
  return { siteSha256:site?.siteSha256, revisions: keep, prefixes: prefixes, sources: sources, aliases: aliases, unknown: unknown };
}

/** 清单 URL 取 OSS 前缀：'https://h/ota/latest/1/' ⇒ 'ota/latest/1/'（无 scheme／解析不了 ⇒ ''） */
function ossPrefixFromUrl(url) {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u)) {
    /* 允许直接给裸前缀（keepset.oss_prefix 就是裸的） */
    if (/^ota\/(?:latest|stable)\/\d+(?:\/[a-f0-9]{64})?\/?$/.test(u)) return u.replace(/\/+$/, '') + '/';
    return '';
  }
  try {
    const pn = new URL(u).pathname || '';
    const p = pn.replace(/^\/+/, '').replace(/\/+$/, '');
    return p ? p + '/' : '';
  } catch (e) { return ''; }
}

function manifestMeta(text) {
  let j;
  try { j = JSON.parse(String(text || '')); }
  catch { j = null; }
  if (!j || typeof j !== 'object') j = {};
  const prefixes = [];
  let invalidReference = false;
  // 三个地址独立核对。签名参数不入账，不能假定压缩包与目录同源。
  for (const key of ['bundle_base_oss', 'zip_url_oss', 'oss_object_prefix']) {
    const value = j[key];
    if (value == null || value === '') continue;
    let p = '';
    if (typeof value === 'string') {
      if (key === 'zip_url_oss') {
        try {
          const url = new URL(value);
          if (/^https?:$/.test(url.protocol) && url.pathname.endsWith('.zip')) {
            p = ossPrefixFromUrl(url.pathname.slice(1,-4));
          }
        } catch { /* 声明过的异常地址使这次清理失效 */ }
      } else p = ossPrefixFromUrl(value);
    }
    if (!/^ota\/(?:latest|stable)\/\d+(?:\/[a-f0-9]{64})?\/$/.test(p)) invalidReference = true;
    else prefixes.push(p);
  }
  return { rev: /^\d+$/.test(String(j.revision || '')) ? String(j.revision) : '',
    oss: String(j.bundle_base_oss || ''), prefixes, invalidReference };
}

function revFromManifest(text) {
  try {
    const m = JSON.parse(String(text || ''));
    const rev = String(m.revision || '');
    return /^\d+$/.test(rev) ? rev : '';
  } catch (eParse) {
    return '';
  }
}

const LOCAL_OTA_MANIFEST = {
  latest: 'app/mobile/native/manifest.json',
  stable: 'app/mobile/native-stable/manifest.json'
};
// 站点只能来自接管登记。相同域名下的其他路径也必须明确登记；环境变量无权切换产品。
function cleanupTarget(project, requested, entry = require('./lib/tenonrail-project-config.cjs').project()) {
  const host = entry?.server?.host;
  const canonical = value => String(value || '').replace(/\/+$/, '');
  const base = canonical(entry?.server?.verifyBase || 'https://' + host + '/' + project);
  const url = new URL(base);
  if (!entry?.takenOver || !project || entry.project !== project || url.origin !== 'https://' + host
      || url.origin + url.pathname !== base || !/^\/[\w.-]+(?:\/[\w.-]+)*$/.test(url.pathname)
      || (requested && canonical(requested) !== base)) throw new Error('清理目标与接管项目的核验地址不一致');
  return {project,base,siteSha256:crypto.createHash('sha256').update(JSON.stringify([project,base])).digest('hex')};
}

function manifestUrls(base) {
  return {latest:base + '/' + LOCAL_OTA_MANIFEST.latest, stable:base + '/' + LOCAL_OTA_MANIFEST.stable};
}
const registered = require('./lib/tenonrail-project-config.cjs').project();
const SITE_OTA_MANIFEST_URL = manifestUrls(cleanupTarget(registered.project,'',registered).base);

function httpGetText(url) {
  return new Promise(function (resolve, reject) {
    const req = https.get(url, { timeout: 15000, headers: {'Cache-Control':'no-cache'} }, function (r) {
      let buf = '';
      r.setEncoding('utf8');
      r.on('data', function (c) { buf += c; });
      r.on('end', function () { resolve(r.statusCode === 200 ? buf : ''); });
    });
    req.on('error', reject);
    req.on('timeout', function () { req.destroy(); reject(new Error('timeout')); });
  });
}

function emptyOssFields() {
  return {
    bundle_base_oss: '',
    zip_url_oss: '',
  };
}

async function uploadOtaChannel(opts) {
  const channel = opts.channel === 'stable' ? 'stable' : 'latest';
  const rev = String(opts.revision || '');
  const publishRoot = opts.publishRoot;
  const zipPath = opts.zipPath;
  const inventory = opts.manifest?.oss_object_prefix ? otaInventory(opts.manifest) : null;
  const files = inventory ? inventory.rows.map(row => row.rel) : (opts.files || []).map(row => row && row.path).filter(Boolean);
  if (!rev || !publishRoot || !zipPath || !fs.existsSync(zipPath)) {
    return { ok: false, reason: 'fail', fields: emptyOssFields() };
  }
  let cfg;
  try {
    cfg = apkOss.loadOssCfg();
  } catch (eCfg) {
    return { ok: false, reason: 'fail', fields: emptyOssFields() };
  }
  if (!cfg.id || !cfg.secret) {
    return { ok: false, reason: 'fail', fields: emptyOssFields() };
  }
  const prefix = inventory ? derivedOtaPrefix(channel, inventory) : 'ota/' + channel + '/' + rev;
  if (inventory && (rev !== inventory.revision || opts.manifest.oss_object_prefix !== derivedOtaPrefix('latest', inventory)
      && opts.manifest.oss_object_prefix !== derivedOtaPrefix('stable', inventory))) throw new Error('热更对象身份无效');
  const expected = new Map((inventory?.rows || []).map(row => [row.rel, row]));
  try {
    await mapLimit(files, CONCURRENCY, function (rel) {
      const full = path.join(publishRoot, String(rel).split('/').join(path.sep));
      const key = prefix + '/' + String(rel).replace(/\\/g, '/');
      return apkOss.putFile(cfg, key, full, contentTypeFor(rel), expected.get(rel));
    });
    const zipKey = prefix + '.zip';
    await apkOss.putFile(cfg, zipKey, zipPath, 'application/zip', inventory?.zip);
    // 剪枝不在这里跑：上传完就删旧修订，等于在站点侧还没部署、还没校验时把线上在用的包删掉。
    console.log('[tenonrail] OTA OSS uploaded; prune deferred to post-verify (node scripts/prune-ota-oss.cjs --apply)');
    const publicPrefix = apkOss.publicUrl(cfg, prefix + '/');
    let zipUrl = apkOss.publicUrl(cfg, zipKey);
    const anon = await anonymousHead(zipUrl);
    if (!anon) {
      zipUrl = signedGetUrl(cfg, zipKey, ZIP_TTL_SEC);
    }
    await reportOtaOssPut({ reason: 'ok', rev: rev, channel: channel });
    return {
      ok: true,
      reason: 'ok',
      fields: {
        bundle_base_oss: publicPrefix,
        zip_url_oss: zipUrl,
      },
    };
  } catch (ePut) {
    /* 降级成 site-only 不是「无害」的：这一版热更就没有 OSS 备份腿，keepset 只能判 site-only。
       所以必须说清是哪种失败——重试打光的链路问题，还是一开始就不该重试的签名/权限问题。
       两类在账上长得一样，处置完全不同：前者等网络，后者改配置。 */
    const tr = ePut && ePut.netTrace;
    const netTag = (ePut && ePut.netTag) || 'unknown';
    const summary = tr
      ? {
          tag: netTag,
          attempts: tr.attempts,
          ip_changes: tr.ip_changes,
          ip_stable: tr.ip_stable,
          ip_baseline: tr.ip_baseline,
          ip_last: tr.ip_last,
          reason: tr.reason,
          kinds: (tr.errors || []).map(function (x) { return x.kind; }),
        }
      : { tag: netTag };
    console.error(
      '[tenonrail] OTA OSS PUT failed — ' + (ePut && ePut.message ? ePut.message : ePut) +
        '｜尝试 ' + (summary.attempts || 1) + ' 次，出口IP变化 ' + (summary.ip_changes || 0) +
        ' 次（' + (summary.ip_baseline || '?') + '→' + (summary.ip_last || '?') + '），判定 ' + netTag
    );
    await reportOtaOssPut({
      reason: 'fail',
      rev: rev,
      channel: channel,
      err: String(ePut && ePut.message ? ePut.message : ePut).slice(0, 200),
      net: summary,
    });
    return { ok: false, reason: 'fail', fields: emptyOssFields(), net: summary };
  }
}

function siteZipUrl(channel, rev) {
  const base =
    channel === 'stable'
      ? 'https://' + _HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/app/mobile/native-stable/'
      : 'https://' + _HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/app/mobile/native/';
  return base + String(rev) + '.zip';
}

function otaInventory(manifest) {
  const revision = String(manifest?.revision || '');
  if (!/^\d{1,16}$/.test(revision) || !Array.isArray(manifest.files)
      || manifest.files.length !== manifest.file_count || !manifest.files.length
      || !/^[a-f0-9]{64}$/.test(manifest.zip_sha256 || '') || !Number.isSafeInteger(manifest.zip_bytes)
      || manifest.zip_bytes <= 0) throw new Error('原轮热更对象清单不全');
  const rows = manifest.files.map(file => {
    const rel = file.path;
    if (typeof rel !== 'string' || rel.includes('\\') || rel.split('/').some(part => !part || part === '.' || part === '..')
        || !/^[a-f0-9]{64}$/.test(file.hash || '') || !Number.isSafeInteger(file.size) || file.size < 0) {
      throw new Error('原轮热更对象路径或字节凭据无效');
    }
    return { rel, sha256: file.hash, bytes: file.size };
  });
  if (new Set(rows.map(item => item.rel)).size !== rows.length) throw new Error('原轮热更路径重复');
  const filesSha256 = crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  return { revision, filesSha256, rows, zip: { sha256: manifest.zip_sha256, bytes: manifest.zip_bytes } };
}

function derivedOtaPrefix(channel, identity) {
  const digest = crypto.createHash('sha256').update(identity.filesSha256 + ':' + identity.zip.sha256).digest('hex');
  return 'ota/' + channel + '/' + identity.revision + '/' + digest;
}

function uploadIntent(manifest) {
  const { revision, filesSha256, rows, zip } = otaInventory(manifest);
  const intent = { revision, filesSha256, count: rows.length, zip };
  if (manifest.oss_object_prefix) {
    if (manifest.oss_object_prefix !== derivedOtaPrefix('latest', intent)) throw new Error('原轮 OSS 地址与内容身份不一致');
    intent.prefix = manifest.oss_object_prefix;
  }
  return intent;
}

async function probeOtaObject(url, expected) {
  const response = await fetch(url, { headers: { 'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity' },
    signal: AbortSignal.timeout(60000) });
  if (response.status !== 200) {
    if (response.body) await response.body.cancel();
    return { phase: response.status === 404 ? 'absent' : 'unavailable', status: response.status };
  }
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  for await (const chunk of response.body || []) {
    bytes += chunk.length;
    if (bytes > expected.bytes) return { phase: 'different', bytes };
    hash.update(chunk);
  }
  const sha256 = hash.digest('hex');
  return { phase: bytes === expected.bytes && sha256 === expected.sha256 ? 'match' : 'different', bytes, sha256 };
}

async function inspectOtaUpload(publishRoot, request, io = {}) {
  const file = path.join(publishRoot, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { revision, filesSha256, rows, zip } = otaInventory(manifest);
  if (!request || request.revision !== revision || request.filesSha256 !== filesSha256 || request.count !== rows.length
      || request.zip?.sha256 !== zip.sha256 || request.zip?.bytes !== zip.bytes
      || request.prefix !== uploadIntent(manifest).prefix) {
    throw new Error('保留的热更清单与原轮预写身份不一致');
  }
  const localZip = path.join(publishRoot, revision + '.zip');
  if (fs.statSync(localZip).size !== zip.bytes || fileSha256(localZip) !== zip.sha256
      || !require('./mobile-native-ota-index.cjs').verifyManifestAgainstDisk(publishRoot, manifest).ok) {
    throw new Error('原轮热更新实物已离开预写身份');
  }
  const cfg = io.cfg || apkOss.loadOssCfg();
  if (!cfg.id || !cfg.secret) throw new Error('缺本轮 OSS 读回凭据');
  const key = request.prefix || 'ota/latest/' + revision;
  const refs = rows.map(row => ({ ...row, key: key + '/' + row.rel, local: path.join(publishRoot, row.rel), type: contentTypeFor(row.rel) }));
  refs.push({ ...zip, key: key + '.zip', local: localZip, type: 'application/zip' });
  const outcomes = [];
  async function read(record, index) {
    try {
      const checked = await (io.probe || probeOtaObject)(signedGetUrl(cfg, record.key, 300), record);
      outcomes[index] = { key: record.key, ...checked };
    } catch (_) { outcomes[index] = { key: record.key, phase: 'unavailable' }; }
  }
  await mapLimit(refs, CONCURRENCY, read);
  const safeToFill = io.fillMissing && request.prefix && outcomes.every(row => ['absent', 'match'].includes(row.phase));
  if (safeToFill) {
    await mapLimit(refs, CONCURRENCY, async (record, index) => {
      if (outcomes[index].phase !== 'absent') return;
      try { await (io.put || apkOss.putFile)(cfg, record.key, record.local, record.type, record); }
      catch (_) { /* 无回执时仍按实际字节核定。 */ }
      await read(record, index);
    });
  }
  const pending = outcomes.filter(row => row.phase !== 'match');
  if (pending.length) return { ok: false, pending, checked: outcomes.length - pending.length };
  const result = { ok: true, revision, filesSha256, zip, count: rows.length, checked: outcomes.length, oss: true };
  if (request.prefix) result.prefix = request.prefix;
  return result;
}

async function restoreOtaManifest(publishRoot, request, io = {}) {
  if (!request?.prefix) return { ok: false, why: '旧版 OSS 地址只接受只读核对' };
  const cfg = io.cfg || apkOss.loadOssCfg();
  const seen = await inspectOtaUpload(publishRoot, request, { ...io, cfg, fillMissing: true });
  if (!seen.ok) return seen;
  const file = path.join(publishRoot, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (JSON.stringify(uploadIntent(manifest)) !== JSON.stringify(request)) throw new Error('写回前本轮热更清单已变');
  const zipKey = request.prefix + '.zip';
  const publicUrl = (io.publicUrl || apkOss.publicUrl)(cfg, zipKey);
  manifest.bundle_base_oss = (io.publicUrl || apkOss.publicUrl)(cfg, request.prefix + '/');
  manifest.zip_url_oss = await (io.anonymousHead || anonymousHead)(publicUrl) ? publicUrl : signedGetUrl(cfg, zipKey, ZIP_TTL_SEC);
  const pending = file + '.recovery-' + crypto.randomBytes(8).toString('hex');
  try {
    fs.writeFileSync(pending, JSON.stringify(manifest, null, 2), { encoding: 'utf8', flag: 'wx', flush: true });
    fs.renameSync(pending, file);
  } finally { if (fs.existsSync(pending)) fs.unlinkSync(pending); }
  return seen;
}

function prepareOtaPackage(publishRoot, manifest, channel) {
  const ch = channel === 'stable' ? 'stable' : 'latest';
  const rev = String(manifest.revision || '');
  const zipPath = path.join(publishRoot, rev + '.zip');
  const packed = writeOtaZip(publishRoot, manifest, zipPath);
  manifest.zip_url = siteZipUrl(ch, rev);
  manifest.zip_sha256 = packed.sha256;
  manifest.zip_bytes = packed.bytes;
  manifest.oss_object_prefix = derivedOtaPrefix(ch, otaInventory(manifest));
  return {ch,rev,zipPath};
}

async function attachOssToManifest(publishRoot, manifest, channel, options = {}) {
  const {ch,rev,zipPath} = prepareOtaPackage(publishRoot,manifest,channel);
  if (options.beforeUpload) await options.beforeUpload(manifest);
  const up = await uploadOtaChannel({
    channel: ch,
    revision: rev,
    publishRoot: publishRoot,
    zipPath: zipPath,
    files: manifest.files,
    manifest,
  });
  manifest.bundle_base_oss = up.fields.bundle_base_oss || '';
  manifest.zip_url_oss = up.fields.zip_url_oss || '';
  if (!up.ok) {
    console.log('[tenonrail] OTA OSS skipped; site bundle_base stays, zip on site only');
  }
  return manifest;
}

module.exports = {
  zipEntryForbidden: zipEntryForbidden,
  collectZipEntries: collectZipEntries,
  writeOtaZip: writeOtaZip,
  prepareOtaPackage,
  attachOssToManifest: attachOssToManifest,
  uploadIntent,
  inspectOtaUpload,
  restoreOtaManifest,
  probeOtaObject,
  uploadOtaChannel: uploadOtaChannel,
  siteZipUrl: siteZipUrl,
  pruneOtaChannel: pruneOtaChannel,
  cleanupTarget,
  manifestUrls,
  otaInventory,
  collectOtaKeepRevisions: collectOtaKeepRevisions,
  ossPrefixFromUrl: ossPrefixFromUrl,
  revFromManifest: revFromManifest,
  listOtaKeys: listOtaKeys,
  /* 导出给运维/冒烟用：单对象删除与带签名请求，都走同一套甄别式重试 */
  ossSigned: ossSigned,
  deleteOtaKeys: deleteOtaKeys,
  assertDeleteAcknowledged,
  LOCAL_OTA_MANIFEST: LOCAL_OTA_MANIFEST,
  SITE_OTA_MANIFEST_URL: SITE_OTA_MANIFEST_URL,
};
