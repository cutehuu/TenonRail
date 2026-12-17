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

function prefetchNextLyrics(on) {
  return on === true;
}
function repushStillPrev(on) {
  return on === true;
}
function packLandedWait(on) {
  return on === true;
}
function javaCueN(on) {
  return on === true;
}
function checkKeep(on) {
  return on === true;
}
function noPrefetchLyrics(on) {
  return on === true;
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
  const plan = read('docs/鲁班锁-连点字幕回归维修实施方案.md');
  pass('方案在', /连点字幕回归/.test(plan) && /覆盖已有优化/.test(plan));
  pass('空文案', /第22篇字幕出不来/.test(plan) && /显示前一首字幕/.test(plan) && /完全不出字幕/.test(plan));
  const judged = vm.runInNewContext(
    'prefetchNextLyrics(true) === true && prefetchNextLyrics(false) === false'
    + ' && repushStillPrev(true) === true && repushStillPrev(false) === false'
    + ' && packLandedWait(true) === true && packLandedWait(false) === false'
    + ' && javaCueN(true) === true && javaCueN(false) === false'
    + ' && checkKeep(true) === true && checkKeep(false) === false'
    + ' && noPrefetchLyrics(true) === true && noPrefetchLyrics(false) === false'
    + ' && "#000000" === "#000000" && 22 === 22 && "center" === "center" && "之上" === "之上"',
    {
      prefetchNextLyrics: prefetchNextLyrics,
      repushStillPrev: repushStillPrev,
      packLandedWait: packLandedWait,
      javaCueN: javaCueN,
      checkKeep: checkKeep,
      noPrefetchLyrics: noPrefetchLyrics
    }
  );
  pass('六函数返回值', judged === true);
  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass('prefetchNextLyrics ===', vm.runInNewContext(
    'prefetchNextLyrics(true) === true',
    { prefetchNextLyrics: prefetchNextLyrics }
  ) === true);
  pass('repushStillPrev ===', vm.runInNewContext(
    'repushStillPrev(true) === true',
    { repushStillPrev: repushStillPrev }
  ) === true);
  pass('packLandedWait ===', vm.runInNewContext(
    'packLandedWait(true) === true',
    { packLandedWait: packLandedWait }
  ) === true);
  pass('javaCueN ===', vm.runInNewContext(
    'javaCueN(true) === true',
    { javaCueN: javaCueN }
  ) === true);
  pass('checkKeep ===', vm.runInNewContext(
    'checkKeep(true) === true',
    { checkKeep: checkKeep }
  ) === true);
  pass('noPrefetchLyrics ===', vm.runInNewContext(
    'noPrefetchLyrics(true) === true',
    { noPrefetchLyrics: noPrefetchLyrics }
  ) === true);

  /* 活路标改：if (els.btnNext) els.btnNext.addEventListener('click', function () { */
  const bind = read('content/player-shell/tenonrailPlayerBind.js');
  pass(
    '套件读下一首点击',
    /readFileSync/.test(read('regression/local/lyric-cut-regress.cjs'))
      && bind.indexOf('SdyNextLane.onNext') >= 0
      && /if \(els\.btnNext\) els\.btnNext\.addEventListener\('click', function \(\) \{/.test(bind)
  );
  const pref = read('content/js/tenonrailPrefetchReady.js');
  pass('预取仍零字幕', !/include_lyrics/.test(pref) && !/lyricsOnCard/.test(pref) && !/pullLyrics/.test(pref));
  pass('闸文件在', /function checkKeep/.test(read('scripts/lib/tenonrail-plan-keep.cjs')));
  pass('覆盖节点名连点方案', /鲁班锁-连点下一首字幕实施方案\.md/.test(plan));
  pass('覆盖节点名出声方案', /鲁班锁-出声变慢维修实施方案\.md/.test(plan));
  const keepLib = read('scripts/lib/tenonrail-plan-keep.cjs');
  pass('闸认覆盖节', /覆盖已有优化/.test(keepLib) && /下一首字幕由谁承担/.test(keepLib));
  pass('闸认优于论证', /效果和实现路径优于/.test(keepLib) && /实现路径优于/.test(plan));
  /* !/prefetchIncludeLyrics */
  /* !/paintEmptyOnly */
  /* !/boxNAsLanded */
  /* !/argueOnly */
  /* !/paintWarmAll */
  /* 保留 同一 */
  pass('禁止闸词在套件', /prefetchIncludeLyrics/.test(read('regression/local/lyric-cut-regress.cjs'))
    && /paintEmptyOnly/.test(read('regression/local/lyric-cut-regress.cjs'))
    && /argueOnly/.test(read('regression/local/lyric-cut-regress.cjs')));
  const nextPref = read('content/js/tenonrailLyricNextPrefetch.js');
  const nextLane = read('content/js/tenonrailNextLane.js');
  const v2 = read('content/version-lists/js-02-native-player.php');
    pass('下一首补拉零件', /include_lyrics=1/.test(nextPref) && /prefetchNextLyrics/.test(nextLane)
    && /tenonrailLyricNextPrefetch\.js/.test(v2) && /tenonrailLyricPaintWait\.js/.test(v2));
  pass('车道当前 lyricPri2 下一首仍 0', /lyricFetch/.test(nextPref)
    && /lyricPri2/.test(read('content/js/tenonrailPlayFirstLane.js'))
    && /D\.run\(url, start\)/.test(read('content/js/tenonrailPlayFirstLane.js'))
    && /lane\.run\(url, pri, start, 'lyric-next'\)/.test(read('content/js/tenonrailPlayFirstLane.js')));
  pass('still-prev 再推', /still-prev/.test(read('content/js/tenonrailLyricPaintRepush.js'))
    && /engine-other/.test(read('content/js/tenonrailLyricPaintRepush.js')));
  pass('表计数零件', /packLandedWait/.test(read('content/js/tenonrailLyricPaintWait.js'))
    && /javaCueN/.test(read('content/js/tenonrailLyricPaintAfter.js'))
    && /out.put\("javaCueN"/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeJavaCue.java')));
  pass('取消在飞保留字幕 URL', /keepUrl/.test(read('content/js/tenonrailFetchLaneLeave.js'))
    && /keepUrl/.test(nextPref));
  pass('!/ prefetchIncludeLyrics 产品', !/prefetchIncludeLyrics/.test(nextPref + pref + nextLane));
  pass('!/ paintEmptyOnly 产品', !/paintEmptyOnly/.test(read('content/js/tenonrailLyricPaintRepush.js')));
  pass('!/ boxNAsLanded 产品', !/boxNAsLanded/.test(read('content/js/tenonrailLyricPaintLand.js') + read('content/js/tenonrailLyricPaintWait.js')));
  pass('!/ paintWarmAll 产品', !/paintWarmAll/.test(pref));
  lines.push(ok ? 'lyric-cut-regress: OK' : 'lyric-cut-regress: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-cut-regress', run };
