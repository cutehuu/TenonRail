#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复鲁班锁-APP-视频播放两处缺陷-产品件-content-js-vi-20261209090249-9d737a.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PROJ = (function () { try { const h = require('../../scripts/lib/tenonrail-paths.cjs').projectHome(); return h || ROOT; } catch (e) { return ROOT; } })();
const results = [];
function pass(name, ok) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/video-pager/video-pager-playback.js'), 'utf8');
  pass("content/js/video-pager/video-pager-playback.js:1 仍有现网原文（负锁）", s0.includes("function loadCurrent() {\n    var item = state.feed[state.index];"));
  n += 1;
  const s1 = fs.readFileSync(path.join(PROJ, 'content/js/video-pager/video-pager-chrome.js'), 'utf8');
  n += 1;
  const s2 = fs.readFileSync(path.join(PROJ, 'content/js/video-pager/video-pager-nav.js'), 'utf8');
  n += 1;
  let plan = null;
  try { plan = fs.readFileSync(path.join(ROOT, "docs/wip/_drafts/修复鲁班锁-APP-视频播放两处缺陷-产品件-content-js-vi-20261209090249-9d737a.md"), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const beforeCut = plan !== null && !require('../../scripts/lib/tenonrail-draft-check.cjs').headOpened(plan);
  pass("content/js/video-pager/video-pager-chrome.js:1 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s1.includes("        function go() {\n            if (state.nativePlug && typeof state.nativePlug.setLandscape === 'function') {\n     ") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/修复鲁班锁-APP-视频播放两处缺陷-产品件-content-js-vi-20261209090249-9d737a.md", plan)) : (!s1.includes("        function go() {\n            if (state.nativePlug && typeof state.nativePlug.setLandscape === 'function') {\n     ") && s1.replace(/\r\n/g,'\n').includes("        function go() {\n            state.pendingLand = true;\n            mods.playback.loadCurrent();\n        }")), lines);
  pass("content/js/video-pager/video-pager-chrome.js:1 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s1.includes("        function go() {\n            if (state.nativePlug && typeof state.nativePlug.setLandscape === 'function') {\n                state.nativePlug.setLandscape({ on: true });\n            }\n            mods.playback.loadCurrent();\n        }") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/修复鲁班锁-APP-视频播放两处缺陷-产品件-content-js-vi-20261209090249-9d737a.md", plan)) : (!s1.includes("        function go() {\n            if (state.nativePlug && typeof state.nativePlug.setLandscape === 'function') {\n                state.nativePlug.setLandscape({ on: true });\n            }\n            mods.playback.loadCurrent();\n        }") && s1.replace(/\r\n/g,'\n').includes("        function go() {\n            state.pendingLand = true;\n            mods.playback.loadCurrent();\n        }")), lines);
  pass("content/js/video-pager/video-pager-nav.js:1 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s2.includes("    if (state.nativePlug) {\n        try {\n            if (typeof state.nativePlug.pause === 'function') state.nativePlug") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/修复鲁班锁-APP-视频播放两处缺陷-产品件-content-js-vi-20261209090249-9d737a.md", plan)) : (!s2.includes("    if (state.nativePlug) {\n        try {\n            if (typeof state.nativePlug.pause === 'function') state.nativePlug") && s2.replace(/\r\n/g,'\n').includes("    var closePlug = state.nativePlug || mods.core.videoPlugin();\n    if (closePlug) {\n        try {\n            if (typeof closePlug.pause === 'function') closePlug.pause();\n            if (typeof closePlug.detach === 'function') closePlug.detach();\n            if (typeof closePlug.setLandscape === 'function') closePlug.setLandscape({ on: false });\n        } catch (eD) { /* ignore */ }\n    }")), lines);
  pass("content/js/video-pager/video-pager-nav.js:1 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s2.includes("    if (state.nativePlug) {\n        try {\n            if (typeof state.nativePlug.pause === 'function') state.nativePlug.pause();\n            if (typeof state.nativePlug.detach === 'function') state.nativePlug.detach();\n            if (typeof state.nativePlug.setLandscape === 'function') state.nativePlug.setLandscape({ on: false });\n        } catch (eD) { /* ignore */ }\n    }") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/修复鲁班锁-APP-视频播放两处缺陷-产品件-content-js-vi-20261209090249-9d737a.md", plan)) : (!s2.includes("    if (state.nativePlug) {\n        try {\n            if (typeof state.nativePlug.pause === 'function') state.nativePlug.pause();\n            if (typeof state.nativePlug.detach === 'function') state.nativePlug.detach();\n            if (typeof state.nativePlug.setLandscape === 'function') state.nativePlug.setLandscape({ on: false });\n        } catch (eD) { /* ignore */ }\n    }") && s2.replace(/\r\n/g,'\n').includes("    var closePlug = state.nativePlug || mods.core.videoPlugin();\n    if (closePlug) {\n        try {\n            if (typeof closePlug.pause === 'function') closePlug.pause();\n            if (typeof closePlug.detach === 'function') closePlug.detach();\n            if (typeof closePlug.setLandscape === 'function') closePlug.setLandscape({ on: false });\n        } catch (eD) { /* ignore */ }\n    }")), lines);
  // 网页枝 七个按钮
  // 防：!/不把 function loadCurrent() {\n    var item = state.feed[state.index]; 留给邻居/
  // 防：!/不把             function afterNative() {\n                mods.chrome.setPagerChrome(true); 留给邻居/
  // 防：!/不把 function playHtml(playUrl) {\n    var layer = global.document.getElementById('tenonrail-video-pager'); 留给邻居/
  // 防：!/不把     state.lastPlayId = (state.feed[state.index] && state.feed[state.index].id) || 0;\n    uncoverWhenReady(same ? 'html-keep' : 'html-src'); 留给邻居/
  // 防：!/不把         function go() {\n            if (state.nativePlug && typeof state.nativePlug.setLandscape === 'function') {\n                state.nativePlug.setLandscape({ on: true });\n            }\n            mods.playback.loadCurrent();\n        } 留给邻居/
  // 防：!/不把     if (state.nativePlug) {\n        try {\n            if (typeof state.nativePlug.pause === 'function') state.nativePlug.pause();\n            if (typeof state.nativePlug.detach === 'function') state.nativePlug.detach();\n            if (typeof state.nativePlug.setLandscape === 'function') state.nativePlug.setLandscape({ on: false });\n        } catch (eD) { /* ignore */ }\n    } 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc));
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc));
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/app-content-js-vi-d737a-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
