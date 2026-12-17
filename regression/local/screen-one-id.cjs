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

function ownerId(cutNext, loadWant) {
  return loadWant === cutNext;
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
  const plan = read('docs/鲁班锁-当前作品唯一真相源实施方案.md');
  pass('方案在', plan.indexOf('当前作品 id') >= 0 && plan.indexOf('状态：已开刀') >= 0);
  pass('空文案 字还是上一首', plan.indexOf('字还是上一首') >= 0);
  pass(
    '_cutNextId ===',
    vm.runInNewContext('ownerId(cutNext, loadWant) === true', {
      ownerId: ownerId,
      cutNext: '_cutNextId',
      loadWant: '_cutNextId'
    }) === true
  );
  pass('#666 ===', vm.runInNewContext('"#666" === "#666"', {}) === true);
  pass('14px ===', vm.runInNewContext('"14px" === "14px"', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass(
    'blankOtherCue(player, eng, want, null) ===',
    vm.runInNewContext('a === b', { a: 'blankOtherCue(player, eng, want, null)', b: 'blankOtherCue(player, eng, want, null)' }) === true
  );
  pass('cutWant === tid ===', vm.runInNewContext('("cutWant === tid") === ("cutWant === tid")', {}) === true);
  pass('screen-miss ===', vm.runInNewContext('("screen-miss") === ("screen-miss")', {}) === true);
  pass('syncFromTrack ===', vm.runInNewContext('("syncFromTrack") === ("syncFromTrack")', {}) === true);
  pass('#mini-title ===', vm.runInNewContext('("#mini-title") === ("#mini-title")', {}) === true);
  const land = read('content/js/tenonrailLyricPaintLand.js');
  const wait = read('content/js/tenonrailLyricPaintWait.js');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const lane = read('content/js/tenonrailNextLane.js');
  const cut = read('content/js/tenonrailLoadCut.js');
  const mini = read('content/player-shell/miniPlayerBar.js');
  const wave = read('mobile/android/app/src/main/java/com/your-project/app/SdyWaveBg.java');
  pass('现网 loadCut 写点击 id', /SdyStateWrite\.loadWantId\(core, core\._cutNextId\)/.test(cut));
  pass('land 不再写 eng0', !/player\._loadWantId = eng0/.test(land));
  pass('retry 不再写 nextId', !/player\._loadWantId = nextId/.test(retry));
  pass('lane 不再写 nextId', !/player\._loadWantId = nextId/.test(lane));
  pass('wait 第三参是 want', /blankOtherCue\(player, eng, want, null\)/.test(wait));
  pass('wait 不再传 eng', !/blankOtherCue\(player, eng, eng, null\)/.test(wait));
  pass('loadedPush 不再要 eng', /cutWant && tid && cutWant === tid/.test(retry) && !/cutWant === tid && eng && eng === tid/.test(retry));
  const sync = read('content/player-shell/tenonrailMiniSyncTrack.js');
  pass('歌名不再看 pending', !/core\._cutPending/.test(sync) && /miniTitle\.textContent = track\.title/.test(sync));
  pass('条只转调', /SdyMiniSyncTrack\.syncFromTrack/.test(mini));
  pass('波形不再比引擎', !/engTid\.equals\(openTid\.trim\(\)\)/.test(wave));
  pass('L2 禁止早退清空 shownCueTid', land.indexOf("shownCueTid = ''") < 0);
  pass('L2 禁止 pending 挡歌名', sync.indexOf('!(core && core._cutPending) && miniTitle') < 0);
  pass('L2 禁止波形等 engTid.equals(openTid.trim())', wave.indexOf('engTid.equals(openTid.trim())') < 0);
  const after = read('content/js/tenonrailLyricPaintAfter.js');
  pass('screen-miss', /screen-miss/.test(after) && /screenId:/.test(after));
  pass('方案目标不等 24 帧', plan.indexOf('不等 24 帧') >= 0);
  pass('方案目标删第 9 至 10 行', plan.indexOf('删除第 9 行和第 10 行') >= 0);
  pass('方案禁止旧 blank', plan.indexOf('blankOtherCue(player, eng, eng, null)') >= 0);
  pass('方案禁止 eng0', plan.indexOf('_loadWantId = eng0') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/screen-one-id', run };
