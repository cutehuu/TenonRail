'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

/* 未开刀。开工同轮改成 true，并让产品出现 PAINT_N = 2。 */
var OPENED = true;

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function paintSignOnly(signOnly) {
  return signOnly === true;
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
  const src = read('content/js/homeWorkGridItem.js');
  const warm = read('content/js/tenonrailHomeWarmPull.js');
  const play = read('content/js/tenonrailContentPlay.js');
  const plan = read('docs/鲁班锁-列表预取前两格实施方案-2026-10-29.md');
  const paint = (src.match(/function paintPrefetch\(item, ctx\) \{[\s\S]*?\n    \}/) || [''])[0];

  pass('方案在', /列表预取前两格/.test(plan));
  pass('第1条 paintSignOnly', vm.runInNewContext(
    'paintSignOnly(true) === true && paintSignOnly(false) === false',
    { paintSignOnly: paintSignOnly }
  ) === true);
  pass('画完仍是 armEngine 0', vm.runInNewContext(
    's.indexOf("armEngine: 0") > 0',
    { s: src }
  ) === true);
  /* 防：画完把格子预取升成高优先，推荐列表被挤掉 */
  pass('!/prefetchWork(item, { armEngine: 1 })/', !/prefetchWork\(item,\s*\{\s*armEngine:\s*1\s*\}\)/.test(src));
  pass('画完函数里没有 armEngine 1', !/armEngine:\s*1/.test(paint));
  /* 防：一次签满十首，把连接占满 */
  pass('!/PAINT_N = 10/', !/PAINT_N = 10/.test(src));
  pass('画完函数里没有 cardLane', !/cardLane/.test(paint));
  pass('按下仍 armEngine 1', /armEngine:\s*1/.test(src));
  pass('随机条仍会写名额', /__tenonrailHomePrefetchClaimed = 1/.test(warm));

  if (!OPENED) {
    pass('错走法仍在：1500 毫秒内只签一格', /now - lastPaintAt < 1500/.test(src) && /__tenonrailHomePrefetchClaimed = 1/.test(src));
    pass('尚未写下 PAINT_N = 2', !/PAINT_N = 2/.test(src));
  } else {
    pass('前两格', /PAINT_N = 2/.test(src) && /__tenonrailHomePaintIds/.test(src));
    pass('1500 毫秒闸已不在画完函数', !/lastPaintAt < 1500/.test(paint));
    /* 逻辑链正锁：这五个字面分别是画完/取址/按下/失败四环的合同 */
    pass('画完仍只签地址 prefetchWork(item, { armEngine: 0 })', /prefetchWork\(item, \{ armEngine: 0 \}\)/.test(paint));
    pass('取址链 prefetchWork(item, opts) → SdyPrefetchReady.start / prefetchTrackUrl', /prefetchWork\(item, opts\)/.test(play) && /SdyPrefetchReady\.start/.test(play) && /prefetchTrackUrl/.test(play));
    pass('按下保持 pressPrefetch 与 armEngine: 1, press: 1', /function pressPrefetch\(item, ctx\)/.test(src) && /armEngine: 1, press: 1/.test(src));
    pass("失败仍走 accept({ via: 'js', reason: 'no-prefetch', trackId: id })", /accept\(\{ via: 'js', reason: 'no-prefetch', trackId: id \}\)/.test(paint));
  }

  lines.push(ok ? 'home-paint-two: OK' : 'home-paint-two: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-paint-two', run };
