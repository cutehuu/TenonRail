#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/D4随机页死出口-批4-2026-11-23.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailRandomWebFog.js'), 'content/js/tenonrailRandomWebFog.js'), 'utf8');
  pass('content/js/tenonrailRandomWebFog.js:20 原文仍在（正锁）', s0.indexOf("global.SdyRandomWebFog = { activate: activate, deactivate: deactivate };") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailAheadYp.js'), 'content/js/tenonrailAheadYp.js'), 'utf8');
  pass('content/js/tenonrailAheadYp.js:37 原文仍在（正锁）', s1.indexOf("global.SdyAheadYp = { isUnsignedYpUrl: isUnsignedYpUrl, wrap: wrap };") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailHomeWarmPull.js'), 'content/js/tenonrailHomeWarmPull.js'), 'utf8');
  pass('content/js/tenonrailHomeWarmPull.js:61 原文仍在（正锁）', s2.indexOf("global.SdyHomeWarmPull = { run: run };") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 global.SdyRandomWebFog = { activate: activate, deactivate: deactivate }; 留给邻居/
  // 防：!/不把 global.SdyAheadYp = { isUnsignedYpUrl: isUnsignedYpUrl, wrap: wrap }; 留给邻居/
  // 防：!/不把 global.SdyHomeWarmPull = { run: run }; 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/d4-22aeae-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
