#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/付费开关跨端持久化-2026-11-23.md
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
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_listing_free.php'), 'includes/tenonrail_listing_free.php'), 'utf8');
  pass('includes/tenonrail_listing_free.php:13 仍有现网原文（负锁）', s1.indexOf("function listingFree(): bool") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/index.php'), 'content/index.php'), 'utf8');
  pass('content/index.php:26 仍有现网原文（负锁）', s2.indexOf("$tenonrailListingFree = listingFree();") >= 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-03-app-shell.php'), 'content/version-lists/js-03-app-shell.php'), 'utf8');
  pass('content/version-lists/js-03-app-shell.php:14 仍有现网原文（负锁）', s3.indexOf("'js/native/native-bootstrap.js',") >= 0, lines);
  n += 1;
  /* 2026-11-23 翻正锁：拍板 7 之后 listingFree 必须接 config_ready（本渠道接口没接上就按免费），
     旧断言正好相反（"还不接"），红在断言本身而不是产品。 */
  pass('L2 listingFree 已接 config_ready（拍板 7）', /function listingFree\(\): bool[\s\S]{0,400}config_ready/.test(s1), lines);
  pass('L2 不把 listingFree 改成恒真', !/function listingFree\(\): bool\s*\{\s*return true;/.test(s1), lines);
  // 网页枝 七个按钮
  // 防：!/不把 fetch('/api/admin/listing-free.php', { 留给邻居/
  // 防：!/不把 function listingFree(): bool 留给邻居/
  // 防：!/不把 $tenonrailListingFree = listingFree(); 留给邻居/
  // 防：!/不把 'js/native/native-bootstrap.js', 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板5 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/admin-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
