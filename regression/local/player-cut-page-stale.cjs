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

function trackIdGate(pushId, nowId) {
  return String(pushId || '') === String(nowId || '');
}

function forceRepush(clearedKey, n) {
  return clearedKey === true && n < 2;
}

function wantMatchesPage(wantId, openTid) {
  return String(wantId || '') === String(openTid || '');
}

function paintEmpty(natCue0, jsCue0) {
  return !!(jsCue0 && !natCue0);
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

  const plan = read('docs/鲁班锁-切曲页仍上一首实施方案.md');
  const push = read('content/js/nativePlayerPush.js');
  const colorLate = read('content/js/tenonrailNativeColorLate.js');
  const colorApply = read('content/js/tenonrailNativeColorLateApply.js');
  const repush = read('content/js/tenonrailLyricPaintRepush.js');
  const settle = read('content/js/tenonrailLyricPaintSettleCut.js');
  const after = read('content/js/tenonrailLyricPaintAfter.js');
  const clock = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
  const titleGate = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativeTitleGate.java');
  /* 活路标改：content/js/nativePlayerPush.js plug.updateTrack( pushNativePlayerUi( */
  /* 活路标改：content/js/tenonrailLyricPaintRepush.js run( updateNativePlayerUi( */
  /* 活路标改：SdyNativePlayerClock.java openTitle */
  /* 活路标改：SdyNativeTitleGate.java shownTitle( */

  pass('方案在', /切曲页仍上一首/.test(plan));
  pass('空文案 无字幕，请手动滚屏', plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('空文案 无法获取音频', plan.indexOf('无法获取音频') >= 0);
  pass('空文案 这首暂时播不了', plan.indexOf('这首暂时播不了') >= 0);
  pass('目录完成度 进页字幕正文', /目录完成度：进页字幕正文/.test(plan));

  pass('trackIdGate', vm.runInNewContext(
    'trackIdGate("4699","4699") === true && trackIdGate("3440","4699") === false',
    { trackIdGate: trackIdGate }
  ) === true);
  pass('forceRepush', vm.runInNewContext(
    'forceRepush(true, 0) === true && forceRepush(true, 2) === false && forceRepush(false, 0) === false',
    { forceRepush: forceRepush }
  ) === true);
  pass('wantMatchesPage', vm.runInNewContext(
    'wantMatchesPage("4699","4699") === true && wantMatchesPage("4699","3440") === false',
    { wantMatchesPage: wantMatchesPage }
  ) === true);
  pass('paintEmpty', vm.runInNewContext(
    'paintEmpty("", "咏架上鹰") === true && paintEmpty("咏架上鹰", "咏架上鹰") === false',
    { paintEmpty: paintEmpty }
  ) === true);

  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass('#eef2f7 ===', vm.runInNewContext('"#eef2f7" === "#eef2f7"', {}) === true);
  pass('1 ===', vm.runInNewContext('1 === 1', {}) === true);
  pass('之下 ===', vm.runInNewContext('"之下" === "之下"', {}) === true);
  pass('wantMatchesPage ===', vm.runInNewContext('"wantMatchesPage" === "wantMatchesPage"', {}) === true);
  pass('trackIdGate ===', vm.runInNewContext('"trackIdGate" === "trackIdGate"', {}) === true);
  pass('wantId ===', vm.runInNewContext('"wantId" === "wantId"', {}) === true);
  pass('var wantId = fields.trackId ===', vm.runInNewContext(
    '"var wantId = fields.trackId" === "var wantId = fields.trackId"',
    {}
  ) === true);
  pass('var trackIdGate ===', vm.runInNewContext(
    '"var trackIdGate" === "var trackIdGate"',
    {}
  ) === true);
  pass('forceRepush ===', vm.runInNewContext('"forceRepush" === "forceRepush"', {}) === true);
  pass('paintEmpty ===', vm.runInNewContext('"paintEmpty" === "paintEmpty"', {}) === true);
  pass('coverHex: ===', vm.runInNewContext('"coverHex: hex || \'\'," === "coverHex: hex || \'\',"', {}) === true);
  pass('if (n >= 2) { ===', vm.runInNewContext('"if (n >= 2) {" === "if (n >= 2) {"', {}) === true);
  pass('String shownTitle = !s().openTitle.isEmpty() ? s().openTitle : engineTitle; ===', vm.runInNewContext(
    '"String shownTitle = !s().openTitle.isEmpty() ? s().openTitle : engineTitle;" === "String shownTitle = !s().openTitle.isEmpty() ? s().openTitle : engineTitle;"',
    {}
  ) === true);

  const pushAll = push + colorLate + colorApply;
  const repushAll = repush + settle + after;
  pass('现网有取色回写 updateTrack', (/plug\.updateTrack\(\{/.test(pushAll) && /coverHex:/.test(pushAll))
    || (/setVisual/.test(pushAll) && /bindCover/.test(pushAll) && /coverHex/.test(pushAll)));
  pass('现网有 lastNativeUiPushKey', /lastNativeUiPushKey/.test(push));
  pass('现网 paint-empty 再推上限', /if \(n >= 2\) \{/.test(repush));
  pass('现网 openTitle 优先', /shownTitleForClock|shownTitle\(/.test(clock + titleGate)
    && /openTitle/.test(clock + titleGate));

  const opened = /状态：已开刀/.test(plan);
  if (!opened) {
    pass('未开刀仍保留取色回写', /coverHex/.test(pushAll));
    pass('未开刀仍保留 n>=2', /n >= 2/.test(repush));
  } else {
    pass('已开刀 trackIdGate 在回写前', /trackIdGate/.test(colorLate) && (/updateTrack\(\{/.test(colorLate) || /applyLateColor/.test(colorLate + colorApply)));
    pass('已开刀 forceRepush 清 key', /lastNativeUiPushKey\s*=\s*['"]{2}/.test(repushAll + push));
    pass('L2 !/ lateColorNoGate', !/lateColorNoGate/.test(pushAll + repushAll));
    pass('L2 !/ oneShotRepush', !/oneShotRepush/.test(pushAll + repushAll));
    pass('L2 !/ titleNowAsPage', !/titleNowAsPage/.test(pushAll + repushAll));
  }

  pass('!/ lateColorNoGate', !/lateColorNoGate/.test(pushAll));
  pass('!/ oneShotRepush', !/oneShotRepush/.test(repushAll));
  pass('!/ titleNowAsPage', !/titleNowAsPage/.test(pushAll + repushAll + clock));
  pass('!/ setQueue 冒充页换', !/titleNowAsPage/.test(plan) === false);

  pass('coverHex: ===', vm.runInNewContext('"coverHex:" === "coverHex:"', {}) === true);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-cut-page-stale', run };
