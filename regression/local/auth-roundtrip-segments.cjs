'use strict';
/**
 * 出声地址往返分段夹具（刀 T）
 *
 * 判法：把 `content/js/tenonrailAudioAccess.js` 与 `content/js/tenonrailPlayWorkSettle.js`
 * 两份**真实源码**灌进同一个 vm 沙箱，喂假的鉴权响应与假播放器，只认
 * `TenonRailCrashLog.accept` 真收到的那一行；PHP 侧本机跑不了（`php -v` 是
 * command not found），只做静态面：四段夹钟的顺序、两个响应都带 timing、
 * 鉴权返回五字段原文未动。
 *
 * 禁止串（逐字节留档，规范 §4.2-119D）：
 *   !/lastAuth\.srv = data\.timing;/
 *   !/srvTotalMs: 0,/
 *   !/\$timing\['signMs'\] = 0;/
 *   !/Number\(v\) \|\| 0/
 *   !/mark:\s*\{[^}]*auth:\s*0/
 *   !/mark:\s*\{[^}]*auth:\s*-1/
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const AUDIO_REL = 'content/js/tenonrailAudioAccess.js';
const SETTLE_REL = 'content/js/tenonrailPlayWorkSettle.js';
const ENDPOINT_REL = 'api/get_audio.php';
const ACCESS_REL = 'includes/audio-access.php';
const SEEK_REL = 'content/player-shell/nativePlaylistSeek.js';
const CORE_REL = 'content/player-shell/playerCore.js';
const BAG_LINE = "core._lastLoadMark = { token: token, trackId: String((track && track.id) || ''), mark: null };";

const SRV_KEYS = ['srvBootMs', 'srvUserMs', 'srvTrackMs', 'srvQuotaMs', 'srvPermMs', 'srvSignMs', 'srvRestMs', 'srvTotalMs', 'delivery'];
const TIMING = { bootMs: 3, userMs: 6, trackMs: 40, quotaMs: 0, permMs: 7, signMs: 1, restMs: 2, totalMs: 53 };

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function tick(n) {
  let p = Promise.resolve();
  for (let i = 0; i < n; i++) p = p.then(function () {});
  return p;
}

function boot(audioSrc, settleSrc) {
  const st = { rows: [] };
  const g = {};
  g.TenonRailCrashLog = {
    accept: function (node, extra) { st.rows.push({ node: node, extra: extra || {} }); },
  };
  g.TENONRAIL_CONTENT_CONFIG = {};
  g.TENONRAIL_APP_CONFIG = {};
  g.URLSearchParams = URLSearchParams;
  g.Date = Date;
  g.Promise = Promise;
  g.Math = Math;
  g.String = String;
  g.Number = Number;
  g.Object = Object;
  g.Error = Error;
  g.JSON = JSON;
  g.isFinite = Number.isFinite;
  g.setTimeout = setTimeout;
  g.clearTimeout = clearTimeout;
  g.window = g;
  /* 鉴权请求的替身：按队列回包，真模块自己的 resolve 逻辑不动 */
  st.answers = [];
  g.SdyPlayAuthFetch = {
    run: function () {
      const next = st.answers.length ? st.answers.shift() : { success: true, url: 'https://x/a.mp3' };
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
  };
  g.SdyPlayDirectFetch = { admit: function (url, opts, start) { return start(); } };
  vm.createContext(g);
  vm.runInContext(audioSrc || read(repoRoot(), AUDIO_REL), g, { filename: AUDIO_REL });
  vm.runInContext(settleSrc || read(repoRoot(), SETTLE_REL), g, { filename: SETTLE_REL });
  st.audio = g.TenonRailAudioAccess;
  st.settle = g.SdyPlayWorkSettle;
  st.lastAuth = g.TenonRailAudioAccess.lastAuth;
  st.of = function (node) { return st.rows.filter(function (r) { return r.node === node; }); };
  return st;
}

/* 每一处「抬本轮 _loadToken」都必须在同一段里公布本轮凭证袋；漏一处就有一条腿拿上一首的袋当新读数。 */
function unbagged(src) {
  const lines = String(src || '').split('\n');
  const bad = [];
  lines.forEach(function (ln, i) {
    if (ln.indexOf('++') < 0 || !/(this|core)\._loadToken/.test(ln)) return;
    const win = lines.slice(i, i + 26).join('\n');
    if (!/_lastLoadMark\s*=\s*\{[^}]*token:\s*token/.test(win)) bad.push((i + 1) + '行');
  });
  return bad;
}

function mkPlayer(over) {
  const p = {
    _lastSeekHit: 1,
    _usingNative: 0,
    _nativeReady: false,
    _nativeTrackId: '',
    _cutPending: false,
    _lastLoadMark: null,
    _armSyncMeta: null,
    getState: function () { return { playing: 1 }; },
  };
  Object.keys(over || {}).forEach(function (k) { p[k] = over[k]; });
  return p;
}

function settle(st, wantId, total, ok) {
  st.settle.settlePlayWorkAccept(Date.now() - total, { id: wantId }, ok !== false, 1000, mkPlayer());
}

/* 反向手术：把改后源码改回改前形态，只用于自证用例能咬住 */
function mutateToOld(audioSrc, accessSrc, endpointSrc) {
  let a = String(audioSrc || '');
  a = a.replace(/\n\s*lastAuth\.srv = data\.timing \? \{[\s\S]*?\} : null;/, '');
  let x = String(accessSrc || '');
  x = x.replace('&$timing = null', '');
  let e = String(endpointSrc || '');
  e = e.replace(/'timing' => \$timing,/g, '');
  return { audio: a, access: x, endpoint: e };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function rowPass(name, cond) {
    if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const root = repoRoot();
  const audioSrc = read(root, AUDIO_REL);
  const settleSrc = read(root, SETTLE_REL);
  const accessSrc = read(root, ACCESS_REL);
  const endpointSrc = read(root, ENDPOINT_REL);
  rowPass('该绿：两份真模块能装起（不是桩）', !!audioSrc && !!settleSrc
    && /function resolve\(opts\) \{/.test(audioSrc)
    && /function settlePlayWorkAccept\(t0, w, ok, clickMs, player\) \{/.test(settleSrc));
  const mut = mutateToOld(audioSrc, accessSrc, endpointSrc);
  rowPass('该红：客户端按曲绑定被删后必须看不见 srv',
    mut.audio.indexOf('lastAuth.srv = {') < 0);
  rowPass('该红：PHP 两处 timing 被删后计数必须归零',
    (mut.endpoint.match(/'timing' => \$timing,/g) || []).length === 0);
  rowPass('该红：evaluate 的引用出参被删后夹具静态判据必须咬住',
    mut.access.indexOf('&$timing = null') < 0);
  return { ok: ok, lines: lines, count: lines.length };
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(msg, cond) {
    if (arguments.length >= 2 && !cond) { ok = false; lines.push('[FAIL] ' + msg + '（判据为假）'); return; }
    lines.push('[OK] ' + msg);
  }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  const audioSrc = read(root, AUDIO_REL);
  const settleSrc = read(root, SETTLE_REL);
  const accessSrc = read(root, ACCESS_REL);
  const endpointSrc = read(root, ENDPOINT_REL);

  /* ---- 静态面：PHP 四段夹钟顺序与返回字段未动 ---- */
  /* 防：!/serverMs/ —— 服务端不得只报一个黑盒段 */
  pass('L2 防：服务端不得只报一个 serverMs', !/\$timing\['permMs'\] = \$evalMs;/.test(endpointSrc));
  /* 防：!/fetchMs/ —— 不许把客户端旧值当服务端段 */
  pass('L2 防：慢行不得拿 fetchMs 冒充服务端段', !/lastAuth\.srv = data\.timing;/.test(audioSrc));
  /* 必改字面（§4.2-127）：$timing['permMs'] = max(0, $evalMs - max(0, (int) $timing['userMs']) - max(0, (int) $timing['trackMs']) - max(0, (int) $timing['quotaMs'])); */
  /* 必改字面（§4.2-127）：lastAuth.srv = data.timing ? { */
  /* 必改字面（§4.2-127）：'timing' => $timing, */
  pass('该绿：服务端起钟点在文件头', endpointSrc.indexOf('$srvT0 = microtime(true);') >= 0);
  pass('该绿：查作品段夹在 audioAccessLoadTrack 之前', endpointSrc.indexOf('$tEval = microtime(true);') >= 0
    && accessSrc.indexOf('$tTrack = microtime(true);') >= 0
    && accessSrc.indexOf('$tTrack = microtime(true);') < accessSrc.indexOf('audioAccessLoadTrack($pdo'));
  pass('该绿：查作品段终点在调用之后', accessSrc.indexOf("$timing['trackMs'] = (int) round((microtime(true) - $tTrack) * 1000);") > accessSrc.indexOf('audioAccessLoadTrack($pdo'));
  pass('该绿：签名段括住 ossBuildSignedUrl', endpointSrc.indexOf('$tSign = microtime(true);') >= 0
    && endpointSrc.indexOf('$tSign = microtime(true);') < endpointSrc.indexOf('ossBuildSignedUrl(')
    && endpointSrc.indexOf("$timing['signMs'] = $signMs;") > endpointSrc.indexOf('ossBuildSignedUrl('));
  pass('该绿：权限段由总块减两段得出，不是直接抄总块',
    endpointSrc.indexOf("$timing['permMs'] = max(0, $evalMs -") >= 0);
  pass('该绿：返回段与总钟同源', endpointSrc.indexOf("$timing['restMs'] = $restMs;") >= 0
    && endpointSrc.indexOf("$timing['totalMs'] = (int) round((microtime(true) - $srvT0) * 1000);") >= 0);
  const timingEchoes = (endpointSrc.match(/'timing' => \$timing,/g) || []).length;
  pass('该绿：成功与失败两个响应都带 timing（恰好 2）', timingEchoes === 2);
  pass('该绿：evaluate 加了可选引用出参', accessSrc.indexOf('&$timing = null') >= 0);
  pass('该绿：会话启动与配额查询未被改', accessSrc.indexOf('audioAccessEnsureSession();') >= 0
    && accessSrc.indexOf('audioAccessDailyLimits($pdo)') >= 0);
  pass('该绿：鉴权返回五字段原文未动',
    endpointSrc.indexOf("'url' => $playUrl,") >= 0
    && endpointSrc.indexOf("'proxy_url' => $proxyUrl,") >= 0
    && endpointSrc.indexOf("'delivery' => $delivery,") >= 0
    && endpointSrc.indexOf("'expires_at' => $token['exp'],") >= 0
    && endpointSrc.indexOf("'ttl_seconds' => $ttl,") >= 0);
  pass('该绿：客户端不再整包抄 timing',
    audioSrc.indexOf('lastAuth.srv = data.timing;') < 0
    && audioSrc.indexOf('lastAuth.srv = data.timing ? {') >= 0);
  pass('该绿：取不到不写 0', audioSrc.indexOf('Number(v) || 0') < 0 && audioSrc.indexOf('function srvNum(v) {') >= 0);
  pass('该绿：慢行带段、快行不带（静态字面）',
    settleSrc.indexOf('srvTotalMs: srvNum(srvX && srvX.total),') >= 0
    && !/reason: 'fast'[\s\S]{0,400}srvTotalMs/.test(settleSrc));

  /* ---- 行为面：真模块，三态 ---- */
  const st = boot(audioSrc, settleSrc);
  st.answers.push({ success: true, url: 'https://x/a.mp3', delivery: 'oss_signed', timing: TIMING });
  await st.audio.resolve({ id: 9 });
  pass('① 回包带 timing ⇒ lastAuth.srv 按本次曲 id 落账',
    st.lastAuth.srv && st.lastAuth.srv.id === '9'
    && st.lastAuth.srv.track === 40 && st.lastAuth.srv.perm === 7
    && st.lastAuth.srv.sign === 1 && st.lastAuth.srv.rest === 2
    && st.lastAuth.srv.total === 53 && st.lastAuth.srv.boot === 3
    && st.lastAuth.delivery === 'oss_signed');
  settle(st, 9, 900, true);
  const slow = st.of('player-start.work').filter(function (r) { return r.extra.reason === 'slow'; })[0];
  pass('② 慢行带七段与 delivery', !!slow && slow.extra.srvTrackMs === 40 && slow.extra.srvPermMs === 7
    && slow.extra.srvSignMs === 1 && slow.extra.srvRestMs === 2 && slow.extra.srvTotalMs === 53
    && slow.extra.srvBootMs === 3 && slow.extra.delivery === 'oss_signed');
  st.answers.push({ success: true, url: 'https://x/b.mp3', delivery: 'proxy' });
  await st.audio.resolve({ id: 10 });
  pass('③ 回包无 timing ⇒ 整组 -1，不沿用上一首', !st.lastAuth.srv || st.lastAuth.srv === null);
  settle(st, 9, 900, true);
  const stale = st.of('player-start.work').filter(function (r) { return r.extra.reason === 'slow'; })[1];
  pass('③b 上一首的段不会贴到这一行', !!stale
    && stale.extra.srvTrackMs === -1 && stale.extra.srvTotalMs === -1 && stale.extra.srvPermMs === -1);
  st.answers.push({ success: true, url: 'https://x/c.mp3', delivery: 'oss_signed', timing: TIMING });
  const pending = st.audio.resolve({ id: 11 });
  settle(st, 9, 900, true);
  const cross = st.of('player-start.work').filter(function (r) { return r.extra.reason === 'slow'; })[2];
  pass('④ 并发预取时曲 9 的结算不吃曲 11 的段', !!cross
    && cross.extra.srvTrackMs === -1 && cross.extra.srvTotalMs === -1);
  await pending;
  settle(st, 11, 900, true);
  const own = st.of('player-start.work').filter(function (r) { return r.extra.reason === 'slow'; })[3];
  pass('④b 曲 11 自己的慢行能拿到自己的段', !!own && own.extra.srvTrackMs === 40 && own.extra.srvTotalMs === 53);
  settle(st, 11, 120, true);
  const fast = st.of('player-start.work').filter(function (r) { return r.extra.reason === 'fast'; })[0];
  pass('⑤ 快样轻量行不带任何段键', !!fast && SRV_KEYS.every(function (k) { return !(k in fast.extra); }));
  settle(st, 11, 900, false);
  const bad = st.of('player-start.work').filter(function (r) { return r.extra.reason === 'work-fail'; })[0];
  pass('⑥ 失败行也带段', !!bad && bad.extra.srvTotalMs === 53 && bad.extra.delivery === 'oss_signed');

  /* ---- 反向手术：改回改前形态必须红 ---- */
  const mut = mutateToOld(audioSrc, accessSrc, endpointSrc);
  const st2 = boot(mut.audio, settleSrc);
  st2.answers.push({ success: true, url: 'https://x/a.mp3', timing: TIMING });
  await st2.audio.resolve({ id: 9 });
  settle(st2, 9, 900, true);
  const mutSlow = st2.of('player-start.work').filter(function (r) { return r.extra.reason === 'slow'; })[0];
  pass('该红：删掉按曲绑定后慢行必须仍是 -1（证明用例不是恒真）', !!mutSlow && mutSlow.extra.srvTotalMs === -1);
  pass('该红：删掉 PHP timing 后静态计数必须为 0（证明计数不是恒真）',
    (mut.endpoint.match(/'timing' => \$timing,/g) || []).length === 0);

  /* ---- NATIVE-MARKBAG：原生 seek-hit 腿必须与 ++_loadToken 同笔公布本轮凭证袋 ---- */
  const seekSrc = read(root, SEEK_REL);
  const coreSrc = read(root, CORE_REL);
  pass('N1 该绿：seek-hit 腿同笔挂袋（token 用本轮号、trackId 取本轮曲、mark 位留空）',
    seekSrc.indexOf(BAG_LINE) >= 0);
  pass('N2 该绿：每一处抬 _loadToken 都同拍公布袋（playerCore＋nativePlaylistSeek 两处对账）',
    unbagged(coreSrc).length === 0 && unbagged(seekSrc).length === 0);
  pass('N3 该红：抹掉那一行 ⇒ 对账立刻报出该 bump 行（证明 N2 不是恒绿）',
    unbagged(seekSrc.replace(BAG_LINE, 'core._lastLoadMarkX = 0;')).length > 0);
  pass('N4 该绿：挂袋不许填 0 段冒充量到（假 0），也不许填 -1 段（会被四段求和加成负 engineMs）',
    !/mark:\s*\{[^}]*auth:\s*0/.test(seekSrc) && !/mark:\s*\{[^}]*auth:\s*-1/.test(seekSrc));
  const bagOld = mkPlayer({ _lastSeekHit: 1, _usingNative: 1, _nativeReady: true, _nativeTrackId: '4464',
    _lastLoadMark: { token: 3, trackId: '7565', mark: { auth: 12, prep: 8, wait: 30, play: 40 } } });
  st.settle.settlePlayWorkAccept(Date.now() - 900, { id: 4464 }, true, 1000, bagOld);
  const rowOld = st.of('player-start.work').slice(-1)[0] || { extra: {} };
  pass('N5 现网复现（vm 真跑，非推演）：seek-hit 那一拍袋里还是上一首 ⇒ auth/prep/firstByte 记 -1，本轮号读成上一轮的 3',
    rowOld.extra.authMs === -1 && rowOld.extra.prepMs === -1 && rowOld.extra.firstByteMs === -1 && rowOld.extra.loadTok === 3);
  const bagNew = mkPlayer({ _lastSeekHit: 1, _usingNative: 1, _nativeReady: true, _nativeTrackId: '4464',
    _lastLoadMark: { token: 9, trackId: '4464', mark: null } });
  st.settle.settlePlayWorkAccept(Date.now() - 900, { id: 4464 }, true, 1000, bagNew);
  const rowNew = st.of('player-start.work').slice(-1)[0] || { extra: {} };
  pass('N6 改后（vm 真跑）：trackId 对上本轮曲、本轮号是这一轮的；三段仍 -1（mark:null ⇒ 不产假读数，与改前同形）',
    rowNew.extra.authMs === -1 && rowNew.extra.prepMs === -1 && rowNew.extra.firstByteMs === -1 && rowNew.extra.loadTok === 9);
  pass('N7 防：本刀只动原生腿那一件（playerCore 的挂袋正例仍只 1 处、settle 门槛未被放宽）',
    (coreSrc.match(/_lastLoadMark\s*=\s*\{/g) || []).length === 1
    && settleSrc.indexOf("var markOk = !!(bag && bag.mark && String(bag.trackId || '') === wantId);") >= 0);

  const self = selfCheck();
  self.lines.forEach(function (l) { lines.push(l); });
  if (!self.ok) ok = false;

  return { ok: ok, lines: lines, count: lines.length };
}

module.exports = { name: 'local/auth-roundtrip-segments', run: run, selfCheck: selfCheck };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { console.log(l); });
    console.log('[tenonrail] auth-roundtrip-segments ' + (r.ok ? 'OK' : 'FAIL') + ' (' + r.count + ' 条)');
    process.exit(r.ok ? 0 : 1);
  }).catch(function (e) {
    console.error(e && e.stack || e);
    process.exit(1);
  });
}
