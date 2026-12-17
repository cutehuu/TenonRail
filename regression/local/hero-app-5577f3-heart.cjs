#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/css/content-app.css'), 'content/css/content-app.css'), 'utf8');
  pass('content/css/content-app.css:6651 仍有现网原文（负锁）', s0.indexOf("html.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-player-header,") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'utf8');
  pass('content/player-shell/tenonrailPlayerHeroExpand.js:94 仍有现网原文（负锁）', s1.indexOf("var ease = durationMs + 'ms cubic-bezier(0.2, 0.8, 0.2, 1)';") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 html.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-player-header, 留给邻居/
  // 防：!/不把 var ease = durationMs + 'ms cubic-bezier(0.2, 0.8, 0.2, 1)'; 留给邻居/
  // 防：!/不把 var FLY_ID = 'tenonrail-hero-cover-fly'; 留给邻居/
  // 防：!/不把 function runClose(ctx, done) { 留给邻居/
  // 防：!/不把 runFlip(mini, large, expandMs, false, function () { 留给邻居/
  // 防：!/不把 拍板1 留给邻居/
  // 防：!/不把 拍板7 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/hero-app-5577f3-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
