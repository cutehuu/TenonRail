#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修视频横版播放黑屏-竖版正常-播横版黑屏有声音无画面-之后连竖版也黑屏--20261207131445-5d2aa0.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/video-pager/video-pager-playback.js'), 'content/js/video-pager/video-pager-playback.js'), 'utf8');
  /* 2026-12-07 翻：本刀已落，预修改负锁改成落刀后的不变量——新文必须在、旧文必须不在。 */
  pass("content/js/video-pager/video-pager-playback.js:109 已换成目标字面（落刀后锁）", s0.includes("if (state.nativePlug && typeof state.nativePlug.prepare === 'function' && !landSrc) {") && !s0.includes("if (state.nativePlug && typeof state.nativePlug.prepare === 'function') {"), lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/video-pager/video-pager-chrome.js'), 'content/js/video-pager/video-pager-chrome.js'), 'utf8');
  pass("content/js/video-pager/video-pager-chrome.js:17 仍有现网原文（负锁）", s1.includes("reason: !state.open ? 'closed' : (nativeHole ? 'native-hole' : 'html'),"), lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/SdyVideoHost.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyVideoHost.java'), 'utf8');
  pass("mobile/android/app/src/main/java/com/your-project/app/SdyVideoHost.java:81 仍有现网原文（负锁）", s2.includes("if (wrap == null || surface == null || videoW <= 0 || videoH <= 0) {"), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 if (state.nativePlug && typeof state.nativePlug.prepare === 'function') { 留给邻居/
  // 防：!/不把 reason: !state.open ? 'closed' : (nativeHole ? 'native-hole' : 'html'), 留给邻居/
  // 防：!/不把 if (wrap == null || surface == null || videoW <= 0 || videoH <= 0) { 留给邻居/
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
module.exports = { name: "local/d2aa0-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
