#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/付费开关实时生效-2026-11-23.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/native/native-bootstrap.js'), 'content/js/native/native-bootstrap.js'), 'utf8');
  pass('content/js/native/native-bootstrap.js:95 仍有现网原文（负锁）', s0.indexOf("if (data && Object.prototype.hasOwnProperty.call(data, 'listing_free')) {") >= 0, lines);
  /* 2026-11-23：这两条是真正的反向锁（ASCII 正则），钉住「回填不许走偏」的两种错法——
     把 listing_free 写死成 true、或者缺字段时当成免费。 */
  pass('真禁：不许把 listing_free 回填成恒真', !/listing_free\s*=\s*true/.test(s0), lines);
  pass('真禁：缺字段时不许当免费', !/listing_free\s*\|\|\s*true/.test(s0), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 if (data && Object.prototype.hasOwnProperty.call(data, 'listing_free')) { 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/native-bootstrap-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
