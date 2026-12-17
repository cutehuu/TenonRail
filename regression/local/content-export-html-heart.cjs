#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/首屏减负-库同步改懒-2026-11-24.md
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
  const s0 = fs.readFileSync(path.join(ROOT, 'scripts/content-export-html.cjs'), 'utf8');
  pass('scripts/content-export-html.cjs:93 原文已换掉（反向锁）', s0.indexOf("const LAZY_LISTS = ['js-06-profile', 'js-05-moments'];") < 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/manifest.php'), 'content/version-lists/manifest.php'), 'utf8');
  pass('content/version-lists/manifest.php:12 仍有现网原文（负锁）', s1.indexOf("'js-08-player-shell.php',") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailContentNav.js'), 'content/js/tenonrailContentNav.js'), 'utf8');
  pass('content/js/tenonrailContentNav.js:236 原文已换掉（反向锁）', s2.indexOf("var LAZY_BY_TAB = { profile: 'js-06-profile', moments: 'js-05-moments' };") < 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 const LAZY_LISTS = ['js-06-profile', 'js-05-moments']; 留给邻居/
  // 防：!/不把 'js-08-player-shell.php', 留给邻居/
  // 防：!/不把 var LAZY_BY_TAB = { profile: 'js-06-profile', moments: 'js-05-moments' }; 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-export-html-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
