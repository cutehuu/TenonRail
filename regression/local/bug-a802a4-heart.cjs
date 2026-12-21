#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/实测7个产品bug一起根治-每个都给根因-修法-按改动面自己定体裁-不要-20261129170845-a802a4.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/native/native-ota.js'), 'content/js/native/native-ota.js'), 'utf8');
  pass('content/js/native/native-ota.js:221 仍有现网原文（负锁）', s0.indexOf("if (global.__tenonrailPageBootLocked) {") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/home/home-guji.js'), 'content/js/home/home-guji.js'), 'utf8');
  pass('content/js/home/home-guji.js:165 仍有现网原文（负锁）', s1.indexOf("function gujiFaceReady(text) {") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/homeWorkGridItem.js'), 'content/js/homeWorkGridItem.js'), 'utf8');
  pass('content/js/homeWorkGridItem.js:50 仍有现网原文（负锁）', s2.indexOf("/* 2026-11-29 根修 bug5（封面一半始终出不来）：旧版 <img loading=\"lazy\">") >= 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailHomeRecommend.js'), 'content/js/tenonrailHomeRecommend.js'), 'utf8');
  pass('content/js/tenonrailHomeRecommend.js:82 仍有现网原文（负锁）', s3.indexOf("if (!stale) {") >= 0, lines);
  n += 1;
  const s4 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java'), 'utf8');
  pass('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java:260 已换掉（机器翻向·2026-11-24）', s4.indexOf("s().overlay.setTranslationY(sheetHeightPx());") < 0, lines);
  n += 1;
  const s5 = fs.readFileSync(path.join(baseFor(ROOT, 'api/library/home-foryou.php'), 'api/library/home-foryou.php'), 'utf8');
  pass('api/library/home-foryou.php:23 仍有现网原文（负锁）', s5.indexOf("$items = tenonrailListAttachSignedPlayUrl($pdo, $pack['items']);") >= 0, lines);
  n += 1;
  const s6 = fs.readFileSync(path.join(baseFor(ROOT, 'api/discover/ranks.php'), 'api/discover/ranks.php'), 'utf8');
  pass('api/discover/ranks.php:3 仍有现网原文（负锁）', s6.indexOf("* GET /api/discover/ranks.php") >= 0, lines);
  n += 1;
  const s7 = fs.readFileSync(path.join(baseFor(ROOT, 'api/discover/feed.php'), 'api/discover/feed.php'), 'utf8');
  pass('api/discover/feed.php:3 仍有现网原文（负锁）', s7.indexOf("* GET /api/discover/feed.php") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 if (global.__tenonrailPageBootLocked) { 留给邻居/
  // 防：!/不把 function gujiFaceReady(text) { 留给邻居/
  // 防：!/不把 /* 2026-11-29 根修 bug5（封面一半始终出不来）：旧版 <img loading="lazy"> 留给邻居/
  // 防：!/不把 if (!stale) { 留给邻居/
  // 防：!/不把 s().overlay.setTranslationY(sheetHeightPx()); 留给邻居/
  // 防：!/不把 $items = tenonrailListAttachSignedPlayUrl($pdo, $pack['items']); 留给邻居/
  // 防：!/不把 * GET /api/discover/ranks.php 留给邻居/
  // 防：!/不把 * GET /api/discover/feed.php 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板7 留给邻居/
  // 防：!/不把 拍板11 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/bug-a802a4-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
