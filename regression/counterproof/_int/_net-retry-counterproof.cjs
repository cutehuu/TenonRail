#!/usr/bin/env node
'use strict';
/**
 * 「网络失败甄别与重试」的反证（2026-11-12）
 *   node docs/wip/_int/_net-retry-counterproof.cjs
 *
 * 反的是什么：
 *   1. 把「重试」当根因修复 —— 出口 IP 变了以后无脑重试，只会拿失效路径反复撞；
 *   2. 把「本机 IP 变化」误判成抖动 —— 于是守着一个已经不存在的出口一退避再退避；
 *   3. 把「确定性失败」也重试 —— 签名错 / 白名单拦截 / 登录失败重试一万次也是同一个答案，
 *      只会把一次明确的错拖成二十分钟的等（这正是 11-11 那天白扔一轮发版的形状）；
 *   4. 只改一处 —— OSS 改了、SFTP 没改，等于没改；这条链是四处串联，任何一处裸奔都还是断。
 *
 * 本件不碰真网络：IP 变化分支靠注入假 probe/resolve；HTTP 分支起本地 server。
 */
/* 反证跑在 qa_local 里，时间上落在发版过程中。它的 trace 若照常落盘，
   就会混进本轮的「网络账」（发版记录里 400 次传输、失败 2 次——那 2 次正是这里故意造的）。
   反证不该往生产账本写字：开跑前关掉落盘。 */
process.env.TENONRAIL_NET_RETRY_LOG = '0';

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const net = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-net-retry.cjs'));
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 300) : '')); }
}
function classifyErr(msg, extra) {
  const e = new Error(msg);
  Object.assign(e, extra || {});
  return net.classifyNetworkError(e);
}

async function main() {
  /* ---------- 1. 分型：什么该重试，什么一次都不该 ---------- */
  const auth = classifyErr('OSS PUT HTTP 403 SignatureDoesNotMatch', { httpStatus: 403 });
  ok('A1 签名错（403 SignatureDoesNotMatch）判为不可重试', auth.retriable === false && auth.kind === 'auth', JSON.stringify(auth));

  const denied = classifyErr('IP 未授权', { code: 'UNPACK_IP_DENIED' });
  ok('A2 解压白名单拦截（IP 未授权）判为不可重试 —— 该补白名单，不是重试', denied.retriable === false, JSON.stringify(denied));

  const to = classifyErr('connect ETIMEDOUT 106.14.200.124:22', { code: 'ETIMEDOUT' });
  ok('A3 连接超时判为可重试且标 timeout', to.retriable === true && to.kind === 'timeout', JSON.stringify(to));

  const reset = classifyErr('read ECONNRESET');
  ok('A4 连接被重置判为可重试', reset.retriable === true, JSON.stringify(reset));

  const s5 = classifyErr('GET HTTP 503 ServiceUnavailable', { httpStatus: 503 });
  ok('A5 5xx 判为可重试', s5.retriable === true, JSON.stringify(s5));

  const nf = classifyErr('GET HTTP 404 Not Found', { httpStatus: 404 });
  ok('A6 4xx（非 408/429）判为不可重试', nf.retriable === false && nf.kind === 'http-404', JSON.stringify(nf));

  const caller = new Error('FTP 上传失败 x (curl 67)');
  caller.noRetry = true;
  caller.noRetryKind = 'curl-config';
  ok('A7 调用方标注 noRetry 时分类器直接采纳（curl 67 登录失败不重试）',
    net.classifyNetworkError(caller).retriable === false,
    JSON.stringify(net.classifyNetworkError(caller)));

  ok('A8 curl 28 可重试、curl 67 不可重试',
    net.classifyCurlExit(28).retriable === true && net.classifyCurlExit(67).retriable === false,
    JSON.stringify([net.classifyCurlExit(28), net.classifyCurlExit(67)]));

  /* ---------- 2. 决策：IP 变了换真实地址，没变守原地址 ---------- */
  const fakeResolve = async function () { return { addresses: ['9.9.9.9', '9.9.9.8'], via: 'public-dns:223.5.5.5' }; };

  let pinIpChanged = null, delayIpChanged = 0, actIpChanged = '';
  let n1 = 0;
  await net.netRetry(async function (ctx) {
    if (ctx.attempt === 2) { pinIpChanged = ctx.pinned; }
    if (n1++ < 1) throw Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' });
    return 'ok';
  }, {
    label: 'cp-ip-changed', host: 'h.example', attempts: 2, baseDelayMs: 100,
    baselineIp: '1.1.1.1',
    probe: async function () { return { ip: '2.2.2.2' }; },
    resolve: fakeResolve,
    onRetry: function (x) { delayIpChanged = x.decision.delay; actIpChanged = x.action; },
  });
  ok('B1 出口 IP 变化 → 判为 ip-changed 且钉住新解析出的真实地址',
    actIpChanged === 'ip-changed' && pinIpChanged === '9.9.9.9', actIpChanged + ' pinned=' + pinIpChanged);
  ok('B2 IP 变化时延迟用短档（新路径已可用，不该按指数退避等）',
    delayIpChanged > 0 && delayIpChanged < 1500, String(delayIpChanged));

  let pinStable = null, delay1 = 0, delay2 = 0, actStable = '';
  let n2 = 0;
  await net.netRetry(async function (ctx) {
    if (ctx.attempt === 2) pinStable = ctx.pinned;
    if (n2++ < 2) throw Object.assign(new Error('read ECONNRESET'));
    return 'ok';
  }, {
    label: 'cp-link-jitter', host: 'h.example', attempts: 3, baseDelayMs: 200,
    baselineIp: '1.1.1.1', firstAddr: '5.5.5.5',
    probe: async function () { return { ip: '1.1.1.1' }; },
    resolve: fakeResolve,
    onRetry: function (x) {
      if (x.attempt === 1) { delay1 = x.decision.delay; actStable = x.action; }
      if (x.attempt === 2) delay2 = x.decision.delay;
    },
  });
  ok('B3 出口 IP 未变 → 判为 link-jitter 且钉住原来那个地址（不是换条路再赌）',
    actStable === 'link-jitter' && pinStable === '5.5.5.5', actStable + ' pinned=' + pinStable);
  ok('B4 IP 未变的退避逐次增大（第二次明显大于第一次）',
    delay2 > delay1, delay1 + ' -> ' + delay2);

  let delayUnknown = 0;
  let n3 = 0;
  await net.netRetry(async function () {
    if (n3++ < 1) throw new Error('ETIMEDOUT');
    return 'ok';
  }, {
    label: 'cp-no-probe', host: 'h.example', attempts: 2, baseDelayMs: 100,
    baselineIp: '1.1.1.1', firstAddr: '5.5.5.5',
    probe: async function () { return { ip: '' }; },
    resolve: fakeResolve,
    onRetry: function (x) { delayUnknown = x.decision.delay; },
  });
  ok('B5 探不到出口 IP → 不猜，按抖动处理但起步延迟更长（≥3s）',
    delayUnknown >= 2400, String(delayUnknown));

  /* ---------- 3. 确定性失败真的只试一次 ---------- */
  let tries = 0;
  let thrown = null;
  try {
    await net.netRetry(async function () {
      tries++;
      throw Object.assign(new Error('OSS PUT HTTP 403 SignatureDoesNotMatch'), { httpStatus: 403 });
    }, { label: 'cp-auth-once', attempts: 3, baseDelayMs: 50 });
  } catch (e) { thrown = e; }
  ok('C1 确定性失败只尝试 1 次就抛（不把明确的错拖成二十分钟）', tries === 1, 'tries=' + tries);
  ok('C2 抛出的错误带 netTrace（有账可查）且标 non-retriable',
    !!(thrown && thrown.netTrace && thrown.netTag === 'non-retriable'),
    thrown && thrown.netTag);

  /* ---------- 4. HTTPS 重试端到端（本地 server，不碰真网络） ---------- */
  let hits = 0;
  let server = http.createServer(function (req, res) {
    hits++;
    if (hits <= 2) { res.writeHead(500); res.end('boom'); return; }
    res.writeHead(200); res.end('ok');
  });
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  const port = server.address().port;
  let r5 = null;
  try {
    r5 = await net.httpsRetry({
      url: 'http://127.0.0.1:' + port + '/x', method: 'GET', timeoutMs: 5000,
      label: 'cp-local-5xx', attempts: 3, baseDelayMs: 50,
      probe: async function () { return { ip: '1.1.1.1' }; },
    });
  } catch (e) { r5 = e; }
  ok('D1 5xx 连两次后成功（本地 server 收到 3 次请求）',
    r5 && r5.statusCode === 200 && hits === 3, 'hits=' + hits + ' status=' + (r5 && r5.statusCode));
  server.close();

  let hits403 = 0;
  const server403 = http.createServer(function (req, res) { hits403++; res.writeHead(403); res.end('denied'); });
  await new Promise(function (r) { server403.listen(0, '127.0.0.1', r); });
  const p403 = server403.address().port;
  let e403 = null;
  try {
    await net.httpsRetry({
      url: 'http://127.0.0.1:' + p403 + '/x', method: 'PUT', timeoutMs: 5000,
      label: 'cp-local-403', attempts: 3, baseDelayMs: 50,
    });
  } catch (e) { e403 = e; }
  ok('D2 本地 403 只打一次（确定性失败不重试）',
    hits403 === 1 && e403 && /403/.test(e403.message), 'hits=' + hits403 + ' msg=' + (e403 && e403.message));
  server403.close();

  /* ---------- 5. 接线：四处串联都必须接上，缺一处就是断 ---------- */
  const ossApkSrc = read('scripts/upload-tenonrail-apk-oss.cjs');
  const putFn = ossApkSrc.slice(ossApkSrc.indexOf('function putFile('), ossApkSrc.indexOf('function signedHead('));
  ok('E1 OSS PUT 走 httpsRetry（不再裸 https.request）',
    /httpsRetry\s*\(/.test(putFn) && !/https\.request\s*\(/.test(putFn));
  ok('E2 OSS PUT 的签名头每次重算（headers 传函数，否则第二次必 RequestTimeTooSkewed）',
    putFn.indexOf('headers: function') > 0 && /gmtNow\(\)/.test(putFn));

  const otaSrc = read('scripts/ota-oss-pack.cjs');
  const ossSignedSrc = otaSrc.slice(otaSrc.indexOf('function ossSigned('), otaSrc.indexOf('async function listOtaKeys('));
  ok('E3 OSS 列桶/批量删走 netRetry',
    /netRetry\s*\(/.test(ossSignedSrc) && !/https\.request\s*\(/.test(ossSignedSrc));

  const upSrc = read('scripts/upload-native-deploy-fast.cjs');
  const transfer = require(path.join(ROOT,'scripts/upload-native-deploy-fast.cjs'));
  const identity = {sha256:'a'.repeat(64), revision:'321'};
  const puts = [];
  await transfer.uploadPrivatePackage('fixture.zip',identity,{}, {io:{
    putFiles: async (_env, files) => puts.push(...files),
    sshExec: async (_env, command) => command.startsWith('sha256sum ') ? identity.sha256 : '',
  }});
  ok('E4 站点包通过 SFTP 进入按摘要命名的私有暂存，上传使用单独临时文件',
    puts.length === 1 && puts[0].local === 'fixture.zip'
    && puts[0].remote.startsWith('/tmp/tenonrail-release-')
    && puts[0].remote.includes(identity.sha256) && puts[0].remote.endsWith('.partial'));
  ok('E5 SFTP 上传走 netRetry（每次重连＝重新解析；IP 变了钉新地址）',
    /label: 'sftp put '/.test(upSrc) && /net\.netRetry\(/.test(upSrc));
  ok('E6 解压 API 走 httpsRetry 且保留 IP 未授权的确定性语义',
    /label: 'unpack ' \+ url\.hostname/.test(upSrc) && /UNPACK_IP_DENIED/.test(upSrc));
  const actions = [];
  const siteEnv = {};
  const runUpload = require('node:vm').runInNewContext('(' + transfer.uploadDeployFast.toString() + ')',{
    require: id => { if (id === './lib/tenonrail-deploy-entry-guard.cjs') return {requireArtifact() {}};
      throw new Error('隔离演练出现意外依赖 ' + id); },
    __dirname: path.join(ROOT,'scripts'), path, console:{log() {}}, process:{env:{}},
    loadDeployLocalEnv: () => siteEnv, loadSiteDeployEnv: () => siteEnv, loadSiteReadbackEnv: () => siteEnv, applyToProcessEnv: e => e,
    net:{detectEgressIp: async () => ({ip:'192.0.2.1'})},
    ensureCurrentEgressIp: async (env,opts) => {
      if (env !== siteEnv || !opts.persist || opts.ip !== '192.0.2.1') throw new Error('出口身份不一致');
      actions.push('预检'); return {ip:opts.ip};
    },
    readExpectedOtaRevision: () => identity.revision, readZipNativeRevision: () => identity.revision,
    zipPath:'fixture.zip', fs:{existsSync: () => true}, identifyPackage: async () => identity,
    sendIdentifiedPackage: async (_zip, request, env, options) => {
      if (env !== siteEnv || options.netCtx.baselineIp !== '192.0.2.1') throw new Error('传输未沿用已核出口');
      return transfer.ensureSiteTransfer(request, {
        inspect: async () => {actions.push('读站点'); throw Object.assign(new Error('旧协议'),{code:'UNPACK_PROTOCOL_LEGACY'});},
        stage: async () => actions.push('暂存'), bootstrap: async () => actions.push('装配置'),
        apply: async () => {actions.push('应用'); return {success:true};},
      });
    },
  });
  await runUpload({skipPack:true});
  ok('E7 实跑发版调度，出口预检先于远端暂存与旧协议配置安装',
    actions.join(',') === '预检,读站点,暂存,装配置,应用',actions.join(','));
  ok('E8 OSS 降级（site-only）必须留下失败分型，不能只剩一句 failed',
    /netTrace/.test(otaSrc) && /ip_changes/.test(otaSrc));

  /* ---------- 6. 白名单不再无限增长 ---------- */
  const ipMod = require(path.join(ROOT, 'scripts', 'deploy-unpack-ip.cjs'));
  ok('F1 白名单有上限（12）且 merge 会裁掉最旧的',
    ipMod.MAX_ALLOWED_IPS === 12 && /list\.slice\(list\.length - MAX_ALLOWED_IPS\)/.test(read('scripts/deploy-unpack-ip.cjs')));
  const envTmp = { TENONRAIL_DEPLOY_UNPACK_ALLOWED_IPS: Array.from({ length: 12 }, function (_, i) { return '10.0.0.' + (i + 1); }).join(',') };
  const listAfter = ipMod.mergeAllowedIp(envTmp, '10.0.0.99', { persist: false });
  ok('F2 第 13 个 IP 进来时挤掉最旧的一个，长度恒为 12',
    listAfter.length === 12 && listAfter[11] === '10.0.0.99' && listAfter.indexOf('10.0.0.1') < 0,
    JSON.stringify(listAfter));

  console.log('\n' + (bad ? '[FAIL] ' : '[OK] ') + total + ' 项，红 ' + bad);
  process.exit(bad ? 1 : 0);
}

main().catch(function (e) {
  console.log('[FAIL] 反证执行异常: ' + ((e && e.stack) || e));
  process.exit(1);
});
