#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/在-content-js-video-pager-video-pager-20261209160334-dc7d0d.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PROJ = (function () { try { const h = require('../../scripts/lib/tenonrail-paths.cjs').projectHome(); return h || ROOT; } catch (e) { return ROOT; } })();
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/video-pager/video-pager-playback.js'), 'utf8');
  n += 1;
  let plan = null;
  try { plan = fs.readFileSync(path.join(ROOT, "docs/wip/_drafts/在-content-js-video-pager-video-pager-20261209160334-dc7d0d.md"), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const beforeCut = plan !== null && !require('../../scripts/lib/tenonrail-draft-check.cjs').headOpened(plan);
  pass("content/js/video-pager/video-pager-playback.js:1 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s0.includes("var item = state.feed[state.index]; // 载入当前条目") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/在-content-js-video-pager-video-pager-20261209160334-dc7d0d.md", plan)) : (!s0.includes("var item = state.feed[state.index]; // 载入当前条目") && s0.replace(/\r\n/g,'\n').includes("var item = state.feed[state.index];")), lines);
  // 网页枝 七个按钮
  // 防：!/不把 var item = state.feed[state.index]; // 载入当前条目 留给邻居/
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
module.exports = { name: "local/content-js-video-pager-video-pager-dc7d0-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
