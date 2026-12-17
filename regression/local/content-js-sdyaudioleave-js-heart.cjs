#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-tenonrailAudioLeave-js-那就再修一-20261212022906-23509f.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PROJ = (function () {
  const frozen = process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT;
  if (frozen && !path.relative(ROOT, frozen)) return ROOT;
  if (process.env.TENONRAIL_PROJECT) { try { const h = require('../../scripts/lib/tenonrail-paths.cjs').projectHome(); if (h) return h; } catch (e) { /* 回落钉死根 */ } }
  return require('../lib/product-root.cjs').productRoot();
})();
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailAudioLeave.js'), 'utf8');
  pass("content/js/tenonrailAudioLeave.js:53 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailAudioLeave-js-那就再修一-20261212022906-23509f.md", s0, "if (!fv || typeof fv.setMode !== 'function') return Promise.resolve();", ["            if (!api.getOnce() || !fv || typeof fv.getModeId !== 'function'\n                || fv.getModeId() !== 'random' || typeof fv.setMode !== 'function') return Promise.resolve();"]), lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailRandomPage.js'), 'utf8');
  pass("content/js/tenonrailRandomPage.js:33 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailAudioLeave-js-那就再修一-20261212022906-23509f.md", s1, "return L.leave(fv, {", ["    var leaveTask = null;\n    function markRestore(modeId) {\n        var id = String(modeId || '');\n        if (id && id !== 'random') restoreId = id;\n        leaveTask = null;\n        if (global.SdyRandomRoomDoor.part('rand.standby') && global.SdyRandomRoomDoor.part('rand.standby').arm) global.SdyRandomRoomDoor.part('rand.standby').arm();\n    }\n    function leave(fv) {\n        var L = global.SdyRandomRoomDoor.part('rand.pageLeave');\n        if (!L || !fv || typeof fv.getModeId !== 'function' || fv.getModeId() !== 'random') return Promise.resolve();\n        if (!leaveTask) {\n            leaveTask = L.leave(fv, {\n                restoreId: restoreId,\n                clear: function () { restoreId = ''; live = false; },\n                pauseLeave: pauseLeave,\n                accept: accept\n            });\n        }\n        return leaveTask;\n    }"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 if (!fv || typeof fv.setMode !== 'function') return Promise.resolve(); 留给邻居/
  // 防：!/不把 return L.leave(fv, { 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-sdyaudioleave-js-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
