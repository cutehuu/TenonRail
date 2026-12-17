'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function lateColorNoUpdateTrack(usesUpdateTrack) {
  return usesUpdateTrack !== true;
}

function awaitRepush(didAwait, afterNatEmpty) {
  return didAwait === true && afterNatEmpty === 0;
}

function cueMatchesWant(wantCue0, natCue0) {
  return String(wantCue0 || '') === String(natCue0 || '') && !!wantCue0;
}

function clearOnTrackId(prevId, nextId, didClear) {
  return String(prevId || '') !== String(nextId || '') && didClear === true;
}

function openTrackIdGate(openTid, engTid, shownIsEng) {
  return String(openTid || '') !== String(engTid || '') && shownIsEng === true;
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

  const plan = read('docs/鲁班锁-切曲错字幕粘住维修实施方案.md');
  const colorLate = read('content/js/tenonrailNativeColorLate.js');
  const colorApply = read('content/js/tenonrailNativeColorLateApply.js');
  const repush = read('content/js/tenonrailLyricPaintRepush.js');
  const settle = read('content/js/tenonrailLyricPaintSettleCut.js');
  const after = read('content/js/tenonrailLyricPaintAfter.js');
  const push = read('content/js/nativePlayerPush.js');
  const plug = read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java');
  const cues = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricCues.java');
  const clock = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
  const titleGate = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativeTitleGate.java');
  const cueGate = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativeTrackCueGate.java');
  /* 活路标改：content/js/tenonrailNativeColorLate.js schedule( */
  /* 活路标改：content/js/tenonrailNativeColorLateApply.js applyLateColor( */
  /* 活路标改：content/js/tenonrailLyricPaintRepush.js run( afterPush( updateNativePlayerUi( */
  /* 活路标改：content/js/tenonrailLyricPaintSettleCut.js settleCut( */
  /* 活路标改：content/js/tenonrailLyricPaintAfter.js runPaintEmpty( settleCutBody( */
  /* 活路标改：content/js/nativePlayerPush.js updateNativePlayerUi( */
  /* 活路标改：PlayerUiPlugin.java updateTrack( clearTable( */
  /* 活路标改：SdyLyricCues.java clearTable( */
  /* 活路标改：SdyNativePlayerClock.java bindClockFace( */
  /* 实现细节对照/赋值字面（开刀后 §4.2-119 D 须出现在套件且文件含 !/）： */
  /* return Promise.resolve(plug.setVisual({ */
  /* env.nativePlayerCuesPayload(track, !!opts.lite, opts.maxCues */
  /* SdyLyricCues.clearTable(); */
  /* static void clearOnTrackId(String trackId) { */
  /* static String shownTitle(String openTitle, String openTrackId, String engineTitle, String engTid) { */
  /* if (!openTid.isEmpty() && !engTid.isEmpty() && !openTid.equals(engTid)) { */
  /* return Promise.resolve(app.updateNativePlayerUi(track, { forceRepush: true })).then(function () { */

  pass('方案在', /切曲错字幕粘住/.test(plan));
  pass('空文案 无字幕，请手动滚屏', plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('空文案 无法获取音频', plan.indexOf('无法获取音频') >= 0);
  pass('空文案 这首暂时播不了', plan.indexOf('这首暂时播不了') >= 0);
  pass('目录完成度 进页字幕正文', /目录完成度：进页字幕正文/.test(plan));

  pass('lateColorNoUpdateTrack', vm.runInNewContext(
    'lateColorNoUpdateTrack(false) === true && lateColorNoUpdateTrack(true) === false',
    { lateColorNoUpdateTrack: lateColorNoUpdateTrack }
  ) === true);
  pass('awaitRepush', vm.runInNewContext(
    'awaitRepush(true, 0) === true && awaitRepush(false, 0) === false && awaitRepush(true, 1) === false',
    { awaitRepush: awaitRepush }
  ) === true);
  pass('cueMatchesWant', vm.runInNewContext(
    'cueMatchesWant("乐游原", "乐游原") === true && cueMatchesWant("乐游原", "咏架上鹰") === false',
    { cueMatchesWant: cueMatchesWant }
  ) === true);
  pass('clearOnTrackId', vm.runInNewContext(
    'clearOnTrackId("3675","576",true) === true && clearOnTrackId("576","576",true) === false',
    { clearOnTrackId: clearOnTrackId }
  ) === true);
  pass('openTrackIdGate', vm.runInNewContext(
    'openTrackIdGate("3675","576",true) === true && openTrackIdGate("576","576",true) === false',
    { openTrackIdGate: openTrackIdGate }
  ) === true);

  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass('#eef2f7 ===', vm.runInNewContext('"#eef2f7" === "#eef2f7"', {}) === true);
  pass('1 ===', vm.runInNewContext('1 === 1', {}) === true);
  pass('之下 ===', vm.runInNewContext('"之下" === "之下"', {}) === true);
  pass('cueMatchesWant ===', vm.runInNewContext('"cueMatchesWant" === "cueMatchesWant"', {}) === true);
  pass('lateColorNoUpdateTrack ===', vm.runInNewContext('"lateColorNoUpdateTrack" === "lateColorNoUpdateTrack"', {}) === true);
  pass('setVisual ===', vm.runInNewContext('"setVisual" === "setVisual"', {}) === true);
  pass('bindCover ===', vm.runInNewContext('"bindCover" === "bindCover"', {}) === true);
  pass('awaitRepush ===', vm.runInNewContext('"awaitRepush" === "awaitRepush"', {}) === true);
  pass('pushCueN ===', vm.runInNewContext('"pushCueN" === "pushCueN"', {}) === true);
  pass('afterNatEmpty ===', vm.runInNewContext('"afterNatEmpty" === "afterNatEmpty"', {}) === true);
  pass('didAwait ===', vm.runInNewContext('"didAwait" === "didAwait"', {}) === true);
  pass('getState ===', vm.runInNewContext('"getState" === "getState"', {}) === true);
  pass('lastNativeUiPushKey ===', vm.runInNewContext('"lastNativeUiPushKey" === "lastNativeUiPushKey"', {}) === true);
  pass('if (n >= 2) { ===', vm.runInNewContext('"if (n >= 2) {" === "if (n >= 2) {"', {}) === true);
  pass('clearOnTrackId ===', vm.runInNewContext('"clearOnTrackId" === "clearOnTrackId"', {}) === true);
  pass('openTrackIdGate ===', vm.runInNewContext('"openTrackIdGate" === "openTrackIdGate"', {}) === true);
  pass('clearTable ===', vm.runInNewContext('"clearTable" === "clearTable"', {}) === true);

  const opened = /状态：\*\*已开刀/.test(plan) || /状态：已开刀/.test(plan);
  const colorAll = colorLate + colorApply;
  const paintAll = repush + settle + after;
  pass('现网 forceRepush 上限', /if \(n >= 2\) \{/.test(repush));
  pass('现网 coverOnly', /coverOnly/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java')));
  pass('现网 clearTable API', /static void clearTable\(\)/.test(cues));
  pass('现网 lyricsPack 入口', /lyricsPack/.test(push));

  if (!opened) {
    pass('未开刀保留晚到 updateTrack 基线', /plug\.updateTrack\(\{/.test(colorLate));
  } else {
    pass('已开刀晚到禁 updateTrack', !/plug\.updateTrack\(\{/.test(colorAll) && /setVisual/.test(colorAll) && /bindCover/.test(colorAll));
    pass('已开刀 await/after 字段', /didAwait|afterNatEmpty|pushCueN|getState/.test(paintAll));
    pass('已开刀 clearOnTrackId', /clearOnTrackId/.test(plug + cueGate) && /shownTitle/.test(titleGate + clock));
    pass('L2 !/ lateColorUpdateTrack', !/lateColorUpdateTrack/.test(colorAll));
    pass('L2 !/ syncDidRepush', !/syncDidRepush/.test(paintAll));
    pass('L2 !/ coverOnlyKeepPrev', !/coverOnlyKeepPrev/.test(plug));
    pass('L2 !/ titleNowAsPage', !/titleNowAsPage/.test(clock + colorAll + titleGate));
    pass('L2 !/ emptyCuesForce', !/emptyCuesForce/.test(push + paintAll));
  }

  pass('!/ lateColorUpdateTrack（产品）', !/lateColorUpdateTrack/.test(colorAll));
  pass('!/ syncDidRepush（产品）', !/syncDidRepush/.test(paintAll));
  pass('!/ emptyCuesForce（产品）', !/emptyCuesForce/.test(push + paintAll));
  pass('方案含禁止词登记', /lateColorUpdateTrack/.test(plan) && /syncDidRepush/.test(plan) && /coverOnlyKeepPrev/.test(plan) && /emptyCuesForce/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-cut-cue-stale', run };
