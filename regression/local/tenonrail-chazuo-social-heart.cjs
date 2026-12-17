#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/消息滑页合成层改写-2026-11-24.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/css/tenonrail-chazuo-social.css'), 'content/css/tenonrail-chazuo-social.css'), 'utf8');
  pass('content/css/tenonrail-chazuo-social.css:365 仍有现网原文（负锁）', s0.indexOf("#app.tenonrail-page-slide > :not(#tenonrail-message-root) {") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailSocialMessage.js'), 'content/js/tenonrailSocialMessage.js'), 'utf8');
  pass('content/js/tenonrailSocialMessage.js:128 仍有现网原文（负锁）', s1.indexOf("function runSlide(from, to, done, opts) {") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 #app.tenonrail-page-slide > :not(#tenonrail-message-root) { 留给邻居/
  // 防：!/不把 function runSlide(from, to, done, opts) { 留给邻居/
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 var token = ++slideToken; 留给邻居/
  // 防：!/不把 function clearShift() { 留给邻居/
  // 防：!/不把 function easeOutCubic(t, T) { 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/tenonrail-chazuo-social-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
