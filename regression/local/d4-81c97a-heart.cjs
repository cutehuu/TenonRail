#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/D4随机页死出口-批5-2026-11-23.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailRandomWebCue.js'), 'content/js/tenonrailRandomWebCue.js'), 'utf8');
  pass('content/js/tenonrailRandomWebCue.js:64 原文仍在（正锁）', s0.indexOf("global.SdyRandomWebCue = { bindCue: bindCue, unbindCue: unbindCue, paintCue: paintCue };") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailRandomWebProbeUi.js'), 'content/js/tenonrailRandomWebProbeUi.js'), 'utf8');
  pass('content/js/tenonrailRandomWebProbeUi.js:62 原文仍在（正锁）', s1.indexOf("global.SdyRandomWebProbeUi = { reportUi: reportUi, pxBox: pxBox };") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailRandomWebProbe.js'), 'content/js/tenonrailRandomWebProbe.js'), 'utf8');
  pass('content/js/tenonrailRandomWebProbe.js:45 原文仍在（正锁）', s2.indexOf("global.SdyRandomWebProbe = { afterPaint: afterPaint, paint: paint };") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 global.SdyRandomWebCue = { bindCue: bindCue, unbindCue: unbindCue, paintCue: paintCue }; 留给邻居/
  // 防：!/不把 global.SdyRandomWebProbeUi = { reportUi: reportUi, pxBox: pxBox }; 留给邻居/
  // 防：!/不把 global.SdyRandomWebProbe = { afterPaint: afterPaint, paint: paint }; 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/d4-81c97a-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
