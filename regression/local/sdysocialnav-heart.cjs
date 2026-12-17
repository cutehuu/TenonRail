#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/点幻灯片打开动态-2026-11-24.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailSocialNav.js'), 'content/js/tenonrailSocialNav.js'), 'utf8');
  pass('content/js/tenonrailSocialNav.js:73 仍有现网原文（负锁）', s0.indexOf("function switchToMomentDetailPage(momentId) {") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 function switchToMomentDetailPage(momentId) { 留给邻居/
  // 防：!/不把 var openDetail = global.SdyMomentsDoor && global.SdyMomentsDoor.part('moments.detail'); 留给邻居/
  // 防：!/不把 ? global.SdyContentApp.ensureLazyList('js-06-profile') 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/sdysocialnav-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
