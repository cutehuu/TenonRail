#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-26T18:22:38.701Z */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/写稿-修热更后刷新机制的2个产品bug-问题3-问题5残留-刷新后个人中-2026-11-26.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailProfileView.js'), 'content/js/tenonrailProfileView.js'), 'utf8');
  pass('content/js/tenonrailProfileView.js:173 仍有现网原文（负锁）', s0.indexOf("if (data && data.unknown) {") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerNative.js'), 'content/player-shell/tenonrailPlayerNative.js'), 'utf8');
  pass('content/player-shell/tenonrailPlayerNative.js:700 原文已换掉（反向锁）', s1.indexOf("if (cutPMs >= 1000) {") < 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 if (data && data.unknown) { 留给邻居/
  // 防：!/不把 if (cutPMs >= 1000) { 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/bug-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
