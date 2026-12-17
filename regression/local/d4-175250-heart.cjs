#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/D4随机页死出口-批3-2026-11-23.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailRandomRefill.js'), 'content/js/tenonrailRandomRefill.js'), 'utf8');
  pass('content/js/tenonrailRandomRefill.js:54 原文仍在（正锁）', s0.indexOf("global.SdyRandomRefill = { fill: fill };") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailAheadCutLayer.js'), 'content/js/tenonrailAheadCutLayer.js'), 'utf8');
  pass('content/js/tenonrailAheadCutLayer.js:25 原文仍在（正锁）', s1.indexOf("global.SdyAheadCutLayer = { on: 1 };") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailRandomPageLeave.js'), 'content/js/tenonrailRandomPageLeave.js'), 'utf8');
  pass('content/js/tenonrailRandomPageLeave.js:36 原文仍在（正锁）', s2.indexOf("global.SdyRandomPageLeave = { leave: leave };") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 global.SdyRandomRefill = { fill: fill }; 留给邻居/
  // 防：!/不把 global.SdyAheadCutLayer = { on: 1 }; 留给邻居/
  // 防：!/不把 global.SdyRandomPageLeave = { leave: leave }; 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/d4-175250-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
