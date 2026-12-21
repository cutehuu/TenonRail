#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-tenonrailHomeWarmPull-js-无论是-20261213121318-75e8be.md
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
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailHomeWarmPull.js'), 'utf8');
  pass("content/js/tenonrailHomeWarmPull.js:16 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailHomeWarmPull-js-无论是-20261213121318-75e8be.md", s0, "var list = (st.barDone ? items.slice(0, 10) : items.slice(1, 11)).filter(function (it) {", ["        var slots = global.SdyRandomRoomDoor.part('rand.slots');\n        var gen = slots && slots.generation && slots.generation();\n        function available() {\n            return st.current() && (!slots || ((!slots.owner || slots.owner() !== 'random') &&\n                (!slots.generation || slots.generation() === gen)));\n        }\n        if (!available()) return Promise.resolve();\n        var n = st.barDone ? 10 : 11;\n        var url = st.api('api/random/pool.php?n=' + n + '&exclude=' + encodeURIComponent(st.miniId));\n        if (global.SdyRandomPick && global.SdyRandomPick.appendQuery) url = global.SdyRandomPick.appendQuery(url);\n        return st.runAt(url, 1).then(function (data) {\n            if (!available()) return;\n            var items = (data && data.items) || [];\n            var hadBar = st.barDone;\n            if (!st.barDone && items[0]) st.barReady = st.showBar(items[0]);\n            return st.barReady.then(function () {\n                if (!available()) return;\n                var c = st.core();\n                var state = c && typeof c.getState === 'function' && c.getState();\n                var playId = state && state.track && state.track.id;\n                var seeded = !hadBar && st.barDone && items[0] && String(items[0].id) === st.miniId;\n                var list = (seeded ? items.slice(1, 11) : items).filter(function (it) {\n                    return it && it.id && String(it.id) !== String(st.miniId || '') && String(it.id) !== String(playId || '');\n                }).slice(0, 10);\n                var random = list[0] || null;\n                st.randomPack = random ? { items: list, empty: '', rest: [] } : { items: [], empty: '还没有可播的随机作品', rest: [] };\n                if (random) {\n                    if (global.SdyRandomRoomDoor.part('rand.commit')) global.SdyRandomRoomDoor.part('rand.commit').holdFog(random, st.coverOf);\n                    if (!Object.prototype.hasOwnProperty.call(random, 'fog_hex')) st.paint(random);\n                    if (global.SdyRandomRoomDoor.part('rand.slots')) global.SdyRandomRoomDoor.part('rand.slots').seed(list);\n                    var Acc = global.TenonRailAudioAccess;\n                    var bootUser = (global.TENONRAIL_BOOTSTRAP && global.TENONRAIL_BOOTSTRAP.user) || {};\n                    if (bootUser.logged_in && !global.__tenonrailHomePrefetchClaimed && Acc && typeof Acc.prefetchTrackUrl === 'function') {\n                        global.__tenonrailHomePrefetchClaimed = 1;\n                        Acc.prefetchTrackUrl(random);\n                    }\n                } else { st.fail('same', 'pool', 0, st.miniId); if (global.TenonRailCrashLog) global.TenonRailCrashLog.accept('home.warm', { via: 'js', reason: 'same', which: 'pool', key: 'warm-pull' }); }"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 var list = (st.barDone ? items.slice(0, 10) : items.slice(1, 11)).filter(function (it) { 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-sdyhomewarmpull-js-e8be-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
