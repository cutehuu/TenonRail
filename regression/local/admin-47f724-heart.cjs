#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/付费开关管理页读服同步-2026-11-23.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/partials/profile-overlays/admin.php'), 'content/partials/profile-overlays/admin.php'), 'utf8');
  pass('content/partials/profile-overlays/admin.php:192 仍有现网原文（负锁）', s0.indexOf("fetch('/api/admin/listing-free.php', {") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailProfileAdminUsers.js'), 'content/js/tenonrailProfileAdminUsers.js'), 'utf8');
  pass('content/js/tenonrailProfileAdminUsers.js:1 仍有现网原文（负锁）', s1.indexOf("/**") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailListingFreePaint.js'), 'content/js/tenonrailListingFreePaint.js'), 'utf8');
  pass('content/js/tenonrailListingFreePaint.js:1 仍有现网原文（负锁）', s2.indexOf("/**") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 fetch('/api/admin/listing-free.php', { 留给邻居/
  // 防：!/不把 <div id="profile-admin-overlay" class="profile-overlay" hidden> 留给邻居/
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/admin-47f724-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
