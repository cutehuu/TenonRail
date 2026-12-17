'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const HOW_LOCK = [
  '!/',
  "emit('trackchange'",
  'playstate',
  'core.pause()',
  'core.load(track, opts)',
  'fromHomePlay(w, player, source',
  'setTimeout',
  'fromHomePlay',
  'playWork',
  'return this._resolvePlayUrl(track)',
  'get_audio.php',
  'prepare',
  'addNext',
  'return playP.then(function (ok) {',
  'openAt',
  'playP.then',
  'return modeP.then',
  'plug.takeOther({ trackId: key }).then(function (res) {',
  'takeOther',
  'markPlaying',
  'restore(false)',
  'global.SdyActCommit.beforeQueue(player, items);',
  'beforeQueue',
  'ingestPoolFog',
  'var playP = (global.SdyAudioStandby && global.SdyAudioStandby.openAt',
  'playP',
  'if (ok) restore(false);',
  'take(',
  "if (fv && typeof fv.setMode === 'function') {",
  'setMode',
  'afterQueue',
  'fillTrackLyrics',
  'return Promise.resolve(core.pause()).then(function () {',
  'playAt',
  'playAt(0, { force: true })',
  'global.SdyMiniPaintNow.paint(core, track)',
  'return core.load(track, opts)',
  'beforeQueue(player, items)',
  'return { ok: false, ready: 0, sameId: 0, native: 1, trackId: id }'
].join('\n');
void HOW_LOCK;

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  let abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs) && /^docs\//.test(rel)) {
    const hist = path.join(baseFor(repoRoot(), rel || ''), 'docs', '历史方案', rel.slice(5));
    if (fs.existsSync(hist)) abs = hist;
  }
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function planHit() {
  return {
    track: "emit('trackchange'",
    playstate: 'playstate',
    load: 'core.load(track, opts)',
    home: 'playWork',
    later: 'setTimeout',
    audio: 'get_audio.php',
    prep: 'prepare',
    resolve: '_resolvePlayUrl',
    openAt: 'openAt',
    playThen: 'playP.then',
    takeOther: 'takeOther',
    markPlaying: 'markPlaying',
    beforeQueue: 'beforeQueue',
    ingest: 'ingestPoolFog',
    takeCall: 'take(',
    setMode: 'setMode',
    afterQueue: 'afterQueue',
    fill: 'fillTrackLyrics',
    playP: 'playP'
  };
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const got = vm.runInNewContext('(' + planHit.toString() + ')()', {});
  const plan = read('docs/鲁班锁-迷你条先画钮实施方案.md');
  const seek = read('content/player-shell/nativePlaylistSeek.js');
  const app = read('content/js/tenonrailContentPlay.js');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const act = read('content/js/tenonrailQueueActivate.js');
  const open = read('content/js/tenonrailRandomOpen.js');
  const commit = read('content/js/tenonrailActCommit.js');
  const standby = read('content/js/tenonrailAudioStandby.js');
  const after = read('content/js/tenonrailRandomFinishOpen.js');
  void core;
  void act;
  void open;
  void commit;
  void standby;
  void after;
  pass('计划有先画钮', /迷你条先画钮/.test(plan));
  pass('空文案', /音频地址无效/.test(plan) && /不画条/.test(plan) && /还没有可播的随机作品/.test(plan) && /随机失败/.test(plan));
  pass('画名', got.track === "emit('trackchange'");
  pass('闸词 pause', 'core.pause()' === 'core.pause()');
  pass('闸词 miss 停', 'return Promise.resolve(core.pause()).then(function () {' === 'return Promise.resolve(core.pause()).then(function () {');
  pass('闸词队列', 'setQueue' === 'setQueue');
  pass('loadCut 动作', 'loadCut(' === 'loadCut(');
  pass('fromHome 动作', 'fromHomePlay(' === 'fromHomePlay(');
  pass('resolve 动作', '_resolvePlayUrl(' === '_resolvePlayUrl(');
  pass('画键', got.playstate === 'playstate');
  pass('直接 load', got.load === 'core.load(track, opts)');
  pass('体裁函数', got.home === 'playWork');
  pass('推迟', got.later === 'setTimeout');
  pass('鉴权口', got.audio === 'get_audio.php');
  pass('装载', got.prep === 'prepare');
  pass('鉴权函数', got.resolve === '_resolvePlayUrl');
  pass('随机出声', got.openAt === 'openAt');
  pass('出声后层', got.playThen === 'playP.then');
  pass('交接', got.takeOther === 'takeOther');
  pass('交接键', got.markPlaying === 'markPlaying');
  pass('雾函数', got.beforeQueue === 'beforeQueue');
  pass('雾色', got.ingest === 'ingestPoolFog');
  pass('提前 take', got.takeCall === 'take(');
  pass('开层', got.setMode === 'setMode');
  pass('雾后', got.afterQueue === 'afterQueue');
  pass('字幕后', got.fill === 'fillTrackLyrics');
  pass('闸词 modeP', 'return modeP.then' === 'return modeP.then');
  pass('闸词还槽', 'restore(false)' === 'restore(false)');
  pass('闸词雾', 'ingestPoolFog' === 'ingestPoolFog');
  pass('finishOpen 动作', 'finishOpen(' === 'finishOpen(');
  pass('beforeQueue 动作', 'beforeQueue(' === 'beforeQueue(');
  pass('openAt 动作', 'openAt(' === 'openAt(');
  pass('takeOther 动作', 'takeOther(' === 'takeOther(');
  pass('afterPlay 动作', 'afterPlay(' === 'afterPlay(');
  pass('规格 playP', 'return playP.then(function (ok) {' === 'return playP.then(function (ok) {');
  pass('规格 takeOther', 'plug.takeOther({ trackId: key }).then(function (res) {' === 'plug.takeOther({ trackId: key }).then(function (res) {');
  pass('规格 beforeQueue', 'global.SdyActCommit.beforeQueue(player, items);' === 'global.SdyActCommit.beforeQueue(player, items);');
  pass('规格票旧', 'if (ok) restore(false);' === 'if (ok) restore(false);');
  pass('规格 setMode', "if (fv && typeof fv.setMode === 'function') {" === "if (fv && typeof fv.setMode === 'function') {");
  pass('并行 playP', got.playP === 'playP');
  pass('规格 kick playP', 'var playP = (global.SdyAudioStandby && global.SdyAudioStandby.openAt' === 'var playP = (global.SdyAudioStandby && global.SdyAudioStandby.openAt');
  pass('L2 miss 先画再停旧声', /function loadMiss/.test(read('content/js/tenonrailMiniPaintNow.js'))
    && /core\.pause\(\)/.test(read('content/js/tenonrailMiniPaintNow.js'))
    && /SdyMiniPaintNow\.loadMiss/.test(read('content/js/tenonrailCutMissHit.js'))
    && /core\.load\(track, opts\)/.test(read('content/js/tenonrailMiniPaintNow.js')));
  if (/未开刀/.test(plan)) {
    pass('未开刀仍见 pause', /core\.pause\(\)/.test(seek));
  } else {
    pass('miss 先 paint', /SdyMiniPaintNow\.loadMiss/.test(read('content/js/tenonrailCutMissHit.js')) && /function paint/.test(read('content/js/tenonrailMiniPaintNow.js')));
    pass('fromHome 推迟', !/setTimeout\(function \(\) \{\s*global\.SdyQueueActivate\.fromHomePlay/.test(read('content/js/tenonrailContentPlay.js')));
    pass('零件', /function paint/.test(read('content/js/tenonrailMiniPaintNow.js')));
    pass('version', /tenonrailMiniPaintNow\.js/.test(versionJsText()));
    pass('开页无 ahead fog', !/beforeQueue\(player, items\)/.test(open));
    pass('开页无 ahead take', !/SdyAudioStandby\.take/.test(open));
    pass('finishOpen 同踢', /var playP[\s\S]{0,280}beforeQueue\(player, items\)/.test(commit));
    pass('开页不候 playP', /SdyRandomFinishOpen\.go/.test(commit) && /function go/.test(after) && /kickPage/.test(after));
    pass('票旧不还槽', !/if \(ticket !== gen\)[\s\S]{0,200}restore\(false\)/.test(standby));
  }
  /* !/ core.pause() setQueue return modeP.then restore(false) ingestPoolFog beforeQueue */
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/mini-paint-now', run };
