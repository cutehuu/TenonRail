#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-css-content-app-css-网页端-之-20261213022537-f88d52.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PROJ = (function () {
  const frozen = process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT;
  if (frozen && !path.relative(ROOT, frozen)) return ROOT;
  const owner=process.env.TENONRAIL_PROJECT || "your-project";
  const home=require('../../scripts/lib/tenonrail-paths.cjs').projectHome(owner);
  if (!home) throw Error('未登记套件所属项目：'+owner);
  return home;
})();
const results = [];
function pass(name, ok) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(PROJ, 'content/css/content-app.css'), 'utf8');
  pass("content/css/content-app.css:6619 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-css-content-app-css-网页端-之-20261213022537-f88d52.md", s0, "transform: translate3d(0, 100%, 0);", ["    transform: translate3d(0, 30%, 0);\n    opacity: 0;\n    background: transparent;\n}\n\nhtml.tenonrail-native-player-ui #panel-player .full-player,\nhtml.tenonrail-native-gl-bg #panel-player .full-player,\nhtml.tenonrail-native-gl-bg #full-immersive-host,\nhtml.tenonrail-native-gl-bg #full-color-bg,\nhtml.tenonrail-native-gl-bg #full-cover-bg-fallback {\n    background: transparent;\n    background-color: transparent;\n    background-image: none;\n}\n\n.panel-player.is-expanded .full-player,\n.panel-player.tenonrail-native-sheet-host .full-player {\n    transform: translate3d(0, 0, 0);\n    opacity: 1;\n}\n\n.panel-player.is-expanded .full-player {\n    background: var(--dominant-color, #bbc7a4);\n}\n\n/* 迷你条点开时，面板上沿先在屏高的 30% 处就位。整页只用一条时间轴。 */\n.panel-player.is-expanded:not(.is-hero-opening):not(.is-collapsing):not(.tenonrail-native-sheet-host) .full-player {\n    animation: tenonrail-player-sheet-rise 300ms ease-in-out both;\n}\n\n@keyframes tenonrail-player-sheet-rise {\n    from { transform: translate3d(0, 30%, 0); opacity: 0; }\n    to { transform: translate3d(0, 0, 0); opacity: 1; }\n}\n\n@media (prefers-reduced-motion: reduce) {\n    .panel-player.is-expanded:not(.is-hero-opening):not(.is-collapsing):not(.tenonrail-native-sheet-host) .full-player {\n        animation-duration: 180ms;\n        animation-timing-function: ease-out;\n    }\n}\n\nhtml.tenonrail-hero-expand-active .panel-player {\n    z-index: 140;\n    pointer-events: auto;\n}\n\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-player {\n    pointer-events: none;\n}\n\n/* 面板负责位移，内容跟随面板，起始帧不接收点击。 */\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-player-header,\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-player-jiaohu,\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-player-progress,\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-player-transport,\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-lyrics-stage,\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-color-title-stage,\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-vinyl-stage,\nhtml.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-mini-play {\n    pointer-events: none;\n}"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 transform: translate3d(0, 100%, 0); 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-css-content-app-css-f88d52-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
