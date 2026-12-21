#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修视频横版播放黑屏-症状-竖版连续播放正常-播到横版就黑屏-有声音无画面-20261207151316-bc1f50.md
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
  n += 1;
  let plan = null;
  try { plan = fs.readFileSync(path.join(ROOT, "docs/wip/_drafts/修视频横版播放黑屏-症状-竖版连续播放正常-播到横版就黑屏-有声音无画面-20261207151316-bc1f50.md"), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const beforeCut = plan !== null && !require('../../scripts/lib/tenonrail-draft-check.cjs').headOpened(plan);
  pass("content/js/video-pager/video-pager-playback.js:109 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s0.includes("if (state.nativePlug && typeof state.nativePlug.prepare === 'function') {") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/修视频横版播放黑屏-症状-竖版连续播放正常-播到横版就黑屏-有声音无画面-20261207151316-bc1f50.md", plan)) : (!s0.includes("if (state.nativePlug && typeof state.nativePlug.prepare === 'function') {") && s0.replace(/\r\n/g,'\n').includes("            if (state.nativePlug && typeof state.nativePlug.prepare === 'function' && !landSrc) {")), lines);
  // 网页枝 七个按钮
  // 防：!/不把 if (state.nativePlug && typeof state.nativePlug.prepare === 'function') { 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/bc1f50-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
