#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-22T06:57:28.805Z */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
function run() {
  const lines = [];
  const results = [];
  function pass(name, ok) {
    results.push({ name: name, ok: !!ok });
  }
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/partials/profile-overlays/admin.php'), 'content/partials/profile-overlays/admin.php'), 'utf8');
  pass('content/partials/profile-overlays/admin.php 不再相对 apiBase 打 listing-free（正锁翻面：2026-11-22 付费开关改绝对根路径）', !/fetch\(apiBase \+/.test(s0));
  pass('动作 api/admin/listing-free.php', s0.indexOf("api/admin/listing-free.php") >= 0);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 api/admin/listing-free.php 留给邻居/
  // 防：!/不把 拍板1 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/hero-9a5bca-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
