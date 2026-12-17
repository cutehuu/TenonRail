#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 文件级拆分落刀的单刀套件（2026-11-24）：主件只留揭示，指标块与六厂商签名各自搬进新件。
 *  形状由套件机单点给：pass 记结果不抛错、ok 由结果算、name 带 local/。
 *  分工：落刀前锁「主件不许重新长出这两块」；落刀后再验新件与首包清单接上（新件不在时跳过那几条）。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function read(rel) {
  const abs = path.join(baseFor(ROOT, rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function run() {
  const mainJs = read('content/js/tenonrailHomeLaneHold.js');
  const mainPhp = read('includes/tenonrail_app_version.php');
  const metricsJs = read('content/js/tenonrailHomeLaneHoldMetrics.js');
  const vendorPhp = read('includes/tenonrail_app_vendor_oss.php');
  const list = read('content/version-lists/js-04-messages.php');

  /* L2 真反锁（两相都成立）：主件不许把读数面／六厂商签名面重新长回来 */
  pass('L2 主件不许自己定义读数面（global.SdyHomeLaneHoldMetrics 只许在新件）',
    !/global\.SdyHomeLaneHoldMetrics\s*=\s*\{/.test(mainJs));
  pass('L2 主件不许重新长出 markReady（记号函数只许在新件）',
    !/function markReady\(/.test(mainJs));

  /* 正锁（落刀后）：新件接上主件与首包清单 */
  if (metricsJs) {
    pass('L2 主件不许再自己拼读数对象（Object.assign 拷 fpMarks 只许在新件）',
      !/readyAt:\s*Object\.assign\(\{\},\s*fpMarks\)/.test(mainJs));
    pass('新件导出 SdyHomeLaneHoldMetrics（markReady 与 firstPaintMetrics）',
      /global\.SdyHomeLaneHoldMetrics\s*=/.test(metricsJs) && /function firstPaintMetrics\(state\)/.test(metricsJs));
    pass('主件 markReadyAt 已转调新件',
      /mm && mm\.markReady/.test(mainJs));
    pass('首包清单含新件（与主件同组）',
      list.indexOf("'js/tenonrailHomeLaneHoldMetrics.js',") >= 0);
  }
  if (vendorPhp) {
    pass('新件导出 tenonrail_app_vendor_oss_urls 且键名不动',
      /function tenonrail_app_vendor_oss_urls/.test(vendorPhp)
      && /'apk_vendors_oss'\s*=>/.test(vendorPhp) && /'apk_vendors_ftp'\s*=>/.test(vendorPhp));
    pass('主件已转调六厂商新件',
      /tenonrail_app_vendor_oss_urls\(\(string\)\s*\$code/.test(mainPhp));
  }

  /* 负锁字面：与 §自测回归 的「禁止错赋值」同形（不执行，只做禁回退留痕） */
  // 防：!/不把 foreach (['tencent', 'oppo', 'vivo', 'honor', 'huawei', 'xiaomi'] as $vd) { 留给邻居/
  // 防：!/不把 function firstPaintMetrics() { 留给邻居/
  // 防：!/不把 js/tenonrailHomeLaneHold.js', 留给邻居/

  const ok = results.every(function (r) { return r.ok; });
  const lines = results.map(function (r) { return (r.ok ? '[OK] ' : '[FAIL] ') + r.name; });
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/tenonrail-app-version-353458-heart', run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
