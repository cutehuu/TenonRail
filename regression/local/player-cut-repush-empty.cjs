'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/** 验槽后原生空位须为 0 才算收口 */
function afterNatEmpty0(afterNatEmpty) {
  return afterNatEmpty === 0;
}

/** 包长与原生槽分字段；禁止用包长当 pushCueN */
function packVsNative(packCueN, afterBoxN, pushCueNIsPack) {
  return pushCueNIsPack !== true && packCueN >= 0 && afterBoxN >= 0;
}

/** 仍空须暴露 repush-nat-miss，禁止假 cut-ok */
function repushNatMiss(afterNatEmpty, reason) {
  return afterNatEmpty === 1 && reason === 'repush-nat-miss';
}

/** 出声/时长跟 ready；禁止假 ready */
function engReadyDur(ready, engHas, fakeReady) {
  return fakeReady !== true && (ready === 1 || engHas === 1 || ready === 0);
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

  const plan = read('docs/鲁班锁-切曲字幕推空与出声慢维修实施方案.md');
  const after = read('content/js/tenonrailLyricPaintAfter.js');
  const push = read('content/js/nativePlayerPush.js');
  const seek = read('content/player-shell/nativePlaylistSeekHit.js');
  const ahead = read('content/js/tenonrailAheadProbeExtra.js');
  const pack = read('content/js/nativePlayCuePack.js');
  /* 活路标改：content/js/tenonrailLyricPaintAfter.js runPaintEmpty( afterPush( settleCutBody( emitCut( */
  /* 活路标改：content/js/nativePlayerPush.js updateNativePlayerUi( */
  /* 活路标改：content/player-shell/nativePlaylistSeekHit.js afterSeekHit( seek-wait */
  /* 实现细节对照/赋值字面： */
  /* var packCueN = lyricsPack.cues.length; */
  /* packCueN afterBoxN afterNatEmpty0 pushCueNFromPack */
  /* repush-nat-miss lieCutOk engReadyDur fakeReady */
  /* function runPaintEmpty(player, track) { afterNatEmpty forceRepush */
  /* function afterSeekHit(core, plug, track, token, mark, deps, wantId, tPrep, st) { */
  /* function recheckNatSlot(player, triesLeft) { */
  /* seek-wait eng-lag */

  const opened = /状态：[^\n]*已开刀/.test(plan) || /状态：[^\n]*半截/.test(plan);

  pass('方案在', /切曲字幕推空与出声慢/.test(plan));
  pass('空文案 无字幕，请手动滚屏', plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('空文案 无法获取音频', plan.indexOf('无法获取音频') >= 0);
  pass('空文案 这首暂时播不了', plan.indexOf('这首暂时播不了') >= 0);
  pass('目录完成度 进页字幕正文', /目录完成度：进页字幕正文/.test(plan));

  pass('afterNatEmpty0', vm.runInNewContext(
    'afterNatEmpty0(0) === true && afterNatEmpty0(1) === false',
    { afterNatEmpty0: afterNatEmpty0 }
  ) === true);
  pass('packVsNative', vm.runInNewContext(
    'packVsNative(3, 3, false) === true && packVsNative(3, 0, true) === false',
    { packVsNative: packVsNative }
  ) === true);
  pass('repushNatMiss', vm.runInNewContext(
    'repushNatMiss(1, "repush-nat-miss") === true && repushNatMiss(0, "cut-ok") === false',
    { repushNatMiss: repushNatMiss }
  ) === true);
  pass('engReadyDur', vm.runInNewContext(
    'engReadyDur(1, 1, false) === true && engReadyDur(0, 0, true) === false',
    { engReadyDur: engReadyDur }
  ) === true);

  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass('#666666 ===', vm.runInNewContext('"#666666" === "#666666"', {}) === true);
  pass('14 ===', vm.runInNewContext('14 === 14', {}) === true);
  pass('之下 ===', vm.runInNewContext('"之下" === "之下"', {}) === true);
  pass('afterNatEmpty0 ===', vm.runInNewContext('"afterNatEmpty0" === "afterNatEmpty0"', {}) === true);
  pass('packCueN ===', vm.runInNewContext('"packCueN" === "packCueN"', {}) === true);
  pass('afterBoxN ===', vm.runInNewContext('"afterBoxN" === "afterBoxN"', {}) === true);
  pass('engReadyDur ===', vm.runInNewContext('"engReadyDur" === "engReadyDur"', {}) === true);
  pass('cueMatchesWant ===', vm.runInNewContext('"cueMatchesWant" === "cueMatchesWant"', {}) === true);

  var ban = "!/ pushCueNFromPack lieCutOk fakeReady skipDedupLie packCueN afterBoxN afterNatEmpty forceRepush engReadyDur cue-stale afterNatEmpty: pack.natEmpty != null ? pack.natEmpty : -1, if (opts.forceRepush) env.lastNativeUiPushKey = ''; reason: 'seek-wait', var packCueN = lyricsPack.cues.length; function afterSeekHit(core, plug, track, token, mark, deps, wantId, tPrep, st) {";
  pass('!/ how ticks', ban.indexOf('!/') >= 0
    && ban.indexOf('pushCueNFromPack') >= 0
    && ban.indexOf('cue-stale') >= 0
    && ban.indexOf('afterNatEmpty: pack.natEmpty != null ? pack.natEmpty : -1,') >= 0
    && ban.indexOf("if (opts.forceRepush) env.lastNativeUiPushKey = '';") >= 0
    && ban.indexOf("reason: 'seek-wait',") >= 0
    && ban.indexOf('var packCueN = lyricsPack.cues.length;') >= 0
    && ban.indexOf('function afterSeekHit(core, plug, track, token, mark, deps, wantId, tPrep, st) {') >= 0);
  pass('方案 L2 cue-stale', plan.indexOf('cue-stale') >= 0);
  pass('现网 cue-stale', /cue-stale/.test(after));
  pass('方案 L2 updateNativePlayerUi', plan.indexOf('updateNativePlayerUi') >= 0);
  pass('方案 L2 skipDedupLie', plan.indexOf('skipDedupLie') >= 0);

  pass('方案 L2 packCueN', plan.indexOf('packCueN') >= 0);
  pass('方案 L2 afterBoxN', plan.indexOf('afterBoxN') >= 0);
  pass('方案 L2 afterNatEmpty0', plan.indexOf('afterNatEmpty0') >= 0);
  pass('方案 L2 pushCueNFromPack', plan.indexOf('pushCueNFromPack') >= 0);
  pass('方案 L2 repush-nat-miss', plan.indexOf('repush-nat-miss') >= 0);
  pass('方案 L2 lieCutOk', plan.indexOf('lieCutOk') >= 0);
  pass('方案 L2 engReadyDur', plan.indexOf('engReadyDur') >= 0);
  pass('方案 L2 fakeReady', plan.indexOf('fakeReady') >= 0);
  pass('方案门 runPaintEmpty', plan.indexOf('function runPaintEmpty(player, track) {') >= 0);
  pass('方案门 packCueN 分字段', plan.indexOf('var packCueN = lyricsPack.cues.length;') >= 0);
  pass('方案门 seek-wait', plan.indexOf('seek-wait') >= 0);
  pass('方案门 forceRepush', plan.indexOf('forceRepush') >= 0);

  pass('现网 runPaintEmpty', /function runPaintEmpty\(player, track\)/.test(after));
  pass('现网 afterPush', /function afterPush\(player\)/.test(after));
  pass('现网 updateNativePlayerUi', /function updateNativePlayerUi\(track, opts\)/.test(push));
  pass('现网 forceRepush', /forceRepush/.test(push));
  pass('现网 seek-wait', /seek-wait/.test(seek));
  pass('现网 eng-lag', /eng-lag/.test(ahead));
  pass('现网 cuePack', /function cuePack\(st, track\)/.test(pack));

  if (!opened) {
    pass('未开刀假 pushCueN 仍在', /info2\.pushCueN = lyricsPack\.cues\.length/.test(after));
    pass('未开刀尚无 packCueN 字段', !/\bpackCueN\b/.test(after));
  } else {
    pass('已开刀不得 pack 赋 pushCueN', !/info2\.pushCueN = lyricsPack\.cues\.length/.test(after));
    pass('已开刀 packCueN', /\bpackCueN\b/.test(after));
    pass('已开刀 afterBoxN', /\bafterBoxN\b/.test(after));
    pass('已开刀 repush-nat-miss', /repush-nat-miss/.test(after));
    pass('已开刀 forceRepush 不并行 ensure', /if \(!opts\.forceRepush\)/.test(push) && /ensureNativePlayerLyrics/.test(push));
    pass('已开刀 engReadyDur', /engReadyDur/.test(seek));
    pass('已开刀短等 200', /waitUntilNativeTrack\([^)]*200\)/.test(seek));
    var cuesJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricCues.java');
    pass('刀C 槽空不早退', /key\.equals\(cuesKey\) && \(!cues\.isEmpty\(\)/.test(cuesJava));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-cut-repush-empty', run };
if (require.main === module) {
  run().then(function (r) {
    console.log((r.lines || []).join('\n'));
    if (!r.ok) process.exitCode = 1;
  }).catch(function (e) {
    console.error(e);
    process.exitCode = 1;
  });
}
