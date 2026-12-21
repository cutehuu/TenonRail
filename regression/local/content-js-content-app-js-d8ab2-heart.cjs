#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-content-app-js-首页为你推荐和-20261212233900-1d8ab2.md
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
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/content-app.js'), 'utf8');
  pass("content/js/content-app.js:696 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-content-app-js-首页为你推荐和-20261212233900-1d8ab2.md", s0, "global.SdyCoverLocal.watch();", ["    box.boot();"]), lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailCoverLocal.js'), 'utf8');
  pass("content/js/tenonrailCoverLocal.js:73 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-content-app-js-首页为你推荐和-20261212233900-1d8ab2.md", s1, "global.SdyCoverLocal = {", ["  var api = {\n    localUrl: localUrl,\n    patchImages: patchImages,\n    watch: watch,\n    get on() { return ON; },\n    get watching() { return watching; },\n    RE_REMOTE: RE_REMOTE,\n  };\n  global.SdyCoverLocal = api;\n  // 启动包在页面主体之前加载也能接到后续插入的卡片。\n  if (ON && global.document) {\n    try {\n      watch(global.document);\n      patchImages();\n    } catch (eCoverLocal) { /* 无法启用本地图时继续显示原图。 */ }\n  }"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 global.SdyCoverLocal.watch(); 留给邻居/
  // 防：!/不把 global.SdyCoverLocal = { 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-content-app-js-d8ab2-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
