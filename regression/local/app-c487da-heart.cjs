#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/症状-应用宝商店变体付款跳出APP到浏览器完成付款再跳回-不是应用内微信-20261206132606-c487da.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/wxapi/WXEntryActivity.java'), 'mobile/android/app/src/main/java/com/your-project/app/wxapi/WXEntryActivity.java'), 'utf8');
  pass("mobile/android/app/src/main/java/com/your-project/app/wxapi/WXEntryActivity.java:1 仍有现网原文（负锁）", s0.includes("package com.tenonrail.app.wxapi;"), lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/store/java/com/your-project/app/SdyWxPayPlugin.java'), 'mobile/android/app/src/store/java/com/your-project/app/SdyWxPayPlugin.java'), 'utf8');
  pass("mobile/android/app/src/store/java/com/your-project/app/SdyWxPayPlugin.java:1 仍有现网原文（负锁）", s1.includes("package com.tenonrail.app;"), lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/store/java/com/your-project/app/wxapi/WXPayEntryActivity.java'), 'mobile/android/app/src/store/java/com/your-project/app/wxapi/WXPayEntryActivity.java'), 'utf8');
  pass("mobile/android/app/src/store/java/com/your-project/app/wxapi/WXPayEntryActivity.java:1 仍有现网原文（负锁）", s2.includes("package com.tenonrail.app.wxapi;"), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 package com.tenonrail.app.wxapi; 留给邻居/
  // 防：!/不把 package com.tenonrail.app; 留给邻居/
  // 防：!/不把 package com.tenonrail.app.wxapi; 留给邻居/
  // 防：!/不把 拍板1 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/app-c487da-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
