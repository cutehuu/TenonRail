#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/开屏首屏脚本揭开-2026-11-23.md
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
  pass('scripts/content-export-html.cjs:165 仍有现网原文（负锁）', s0.indexOf("// Native：字体只在 APK 内，OTA 页也要从 Capacitor 源路径加载") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailLazyLists.js'), 'content/js/tenonrailLazyLists.js'), 'utf8');
  pass('content/js/tenonrailLazyLists.js:50 仍有现网原文（负锁）', s1.indexOf("global.SdyLazyLists = { ensure: ensure, injected: injected };") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailContentPlay.js'), 'content/js/tenonrailContentPlay.js'), 'utf8');
  pass('content/js/tenonrailContentPlay.js:37 仍有现网原文（负锁）', s2.indexOf("function playHomeWork(item) {") >= 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version.php'), 'content/version.php'), 'utf8');
  pass('content/version.php:178 仍有现网原文（负锁）', s3.indexOf("public static function renderJsTags(): string") >= 0, lines);
  n += 1;
  const s4 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/native/native-splash.js'), 'content/js/native/native-splash.js'), 'utf8');
  pass('content/js/native/native-splash.js:157 仍有现网原文（负锁）', s4.indexOf("function hideNativeSplash() {") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 // Native：字体只在 APK 内，OTA 页也要从 Capacitor 源路径加载 留给邻居/
  // 防：!/不把 return '<script src="' + src + '"></script>'; 留给邻居/
  // 防：!/不把 const LAZY_LISTS = ['js-06-profile', 'js-05-moments', 'js-04-messages', 'js-11-discover-search']; 留给邻居/
  // 防：!/不把 global.SdyLazyLists = { ensure: ensure, injected: injected }; 留给邻居/
  // 防：!/不把 function playHomeWork(item) { 留给邻居/
  // 防：!/不把 public static function renderJsTags(): string 留给邻居/
  // 防：!/不把 function hideNativeSplash() { 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/native-splash-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
