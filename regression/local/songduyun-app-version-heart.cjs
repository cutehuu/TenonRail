#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/文件级拆分-2026-11-24.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_app_version.php'), 'includes/tenonrail_app_version.php'), 'utf8');
  pass('includes/tenonrail_app_version.php:44 原文已换掉（反向锁）', s0.indexOf("foreach (['tencent', 'oppo', 'vivo', 'honor', 'huawei', 'xiaomi'] as $vd) {") < 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailHomeLaneHold.js'), 'content/js/tenonrailHomeLaneHold.js'), 'utf8');
  pass('content/js/tenonrailHomeLaneHold.js:86 原文已换掉（反向锁）', s1.indexOf("global.performance.mark('tenonrail-home-fp-ready-' + name);") < 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-04-messages.php'), 'content/version-lists/js-04-messages.php'), 'utf8');
  pass('content/version-lists/js-04-messages.php:35 仍有现网原文（负锁）', s2.indexOf("'js/tenonrailHomeLaneHold.js',") >= 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(ROOT, 'regression/local/apk-download-channel.cjs'), 'utf8');
  pass('regression/local/apk-download-channel.cjs:90 仍有现网原文（负锁）', s3.indexOf("const need = isVendor ? 'apk_vendors_oss' : 'apk_url_oss';") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 foreach (['tencent', 'oppo', 'vivo', 'honor', 'huawei', 'xiaomi'] as $vd) { 留给邻居/
  // 防：!/不把 global.performance.mark('tenonrail-home-fp-ready-' + name); 留给邻居/
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 function firstPaintMetrics() { 留给邻居/
  // 防：!/不把 var FP_BUDGET_MS = 2500; 留给邻居/
  // 防：!/不把 function ready(name, reveal) { 留给邻居/
  // 防：!/不把 'js/tenonrailHomeLaneHold.js', 留给邻居/
  // 防：!/不把 const need = isVendor ? 'apk_vendors_oss' : 'apk_url_oss'; 留给邻居/
  // 防：!/不把 $ver['apk_vendors_oss'] = $vendorOss; 留给邻居/
  // 防：!/不把 function flushFirstPaint() { 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  // 防：!/不把 拍板7 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/tenonrail-app-version-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
