#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-tenonrailHomeWarm-js-无论是关闭播放-20261213104541-55ec1e.md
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
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailHomeWarm.js'), 'utf8');
  pass("content/js/tenonrailHomeWarm.js:69 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailHomeWarm-js-无论是关闭播放-20261213110404-1721c3.md", s0, "return runAt(api('api/library/history.php'), 1).then(function (data) {", ["    'use strict';\n    var active = null, generation = 0;\n    function app() { return global.TenonRailNativeApp || {}; }\n    function identity() {\n        var u = app().currentUser && app().currentUser();\n        return u && (u.logged_in || u.user_id || u.id) ? String(u.user_id || u.id || 'signed-in') : '';\n    }\n    function api(path) {\n        var base = app().apiBase; if (typeof base === 'function') base = base(); return String(base || '').replace(/\\/+$/, '') + '/' + String(path || '').replace(/^\\//, '');\n    }\n    function fetchJson(url) {\n        var f = app().fetchJson;\n        if (!f) return Promise.reject(new Error('no-fetch'));\n        return f(url);\n    }\n    function request(url, pri, epoch, current) {\n        var lane = global.SdyFetchLane;\n        var D = global.SdyPageDirectFetch;\n        var send = (D && typeof D.startAbort === 'function')\n            ? D.startAbort(url)\n            : function () { return fetchJson(url); };\n        function start(signal) { return current() ? send(signal) : Promise.resolve(null); }\n        /* 装条只取本次响应。代号只做在途去重，不发给服务端，不回放上次页。 */\n        var key = url + '#warm-' + epoch;\n        if (!lane) return start();\n        if (D && D.run && D.isLive && D.isLive(pri, 'home')) return D.run(key, pri, start, 'home');\n        return lane.submit({ key: key, pri: pri, scope: 'home', start: start });\n    }\n    function idOf(t) { return t && t.id ? String(t.id) : ''; }\n    function coverOf(t) {\n        return (t && (t.player_cover_url || t.cover_url || t.cover || '')) || '';\n    }\n    function paint(t) {\n        var ex = global.SdyCoverColorExtractor;\n        var url = coverOf(t);\n        if (!(ex && url && typeof ex.getDominantColor === 'function')) return Promise.resolve('');\n        return Promise.resolve(ex.getDominantColor(url)).catch(function () { return ''; });\n    }\n    function other(items, skipId) {\n        var i;\n        for (i = 0; i < items.length; i++) {\n            if (idOf(items[i]) && idOf(items[i]) !== skipId) return items[i];\n        }\n        return null;\n    }\n    function core() {\n        try {\n            return global.SdyPlayerCore && global.SdyPlayerCore.getCore ? global.SdyPlayerCore.getCore() : null;\n        } catch (eCore) {\n            return null;\n        }\n    }\n    function fail(reason, which, status, err) {\n        var log = global.TenonRailCrashLog;\n        if (log && typeof log.accept === 'function') {\n            log.accept('home.warm', { via: 'js', reason: reason || 'fail', which: which || '', status: Number(status) || 0, err: String(err || '').slice(0, 40), key: 'warm' });\n        }\n    }\n    function createSession(user, epoch) {\n        var st = { user: user, started: 0, barDone: 0, miniId: '', randomPack: null, barReady: Promise.resolve() };\n        function current() { return st === active && identity() === user; }\n        function runAt(url, pri) { return request(url, pri, epoch, current); }\n        function occupied(c) {\n            var slots = global.SdyRandomRoomDoor.part('rand.slots');\n            var state = c && c.getState && c.getState();\n            return (slots && slots.owner && slots.owner() === 'random') ||\n                (c && (c._playWantId || c.track || (c.queue && c.queue.length))) ||\n                (state && (state.track || state.playing || (state.queue && state.queue.length)));\n        }\n        function showBar(track) {\n            var c = core();\n            if (!current() || !track || st.barDone || !c || occupied(c) ||\n                typeof c.submitQueue !== 'function' || typeof c.playAt !== 'function') return Promise.resolve();\n            st.barDone = 1;\n            st.miniId = idOf(track);\n            c.submitQueue([track], 0, 'play');\n            paint(track);\n            return c.playAt(0, { autoplay: false }).then(function () {\n                if (current() && c.track && idOf(c.track) === st.miniId) return global.SdyHomeIdleAhead && global.SdyHomeIdleAhead.pump(c);\n            });\n        }\n        function bar() {\n            if (st.history) return st.history;\n            if (st.pulling || st.barDone || occupied(core())) return Promise.resolve();\n            st.history = runAt(api('api/library/history.php'), 1).then(function (data) {\n                var hist = (data && data.items) || [];\n                if (current() && hist[0]) st.barReady = showBar(hist[0]);\n            }).catch(function () { return null; }).then(function () { st.history = null; });\n            return st.history;\n        }\n        function pull() {\n            if (!current()) return;\n            st.pulling = true;\n            return global.SdyRandomRoomDoor.part('rand.warmPull').run(st).finally(function () { st.pulling = false; });\n        }\n        st.go = function () {\n            if (st.started) return;\n            st.started = 1;\n            st.pullP = bar().then(pull, pull);\n        };\n        st.bar = bar;\n        st.current = current;\n        st.api = api;\n        st.runAt = runAt;\n        st.showBar = showBar;\n        st.other = other;\n        st.coverOf = coverOf;\n        st.paint = paint;\n        st.fail = fail;\n        st.core = core;\n        return st;\n    }\n    function session() {\n        var user = identity();\n        if (!user) active = null;\n        else if (!active || active.user !== user) active = createSession(user, ++generation);\n        return active;\n    }\n    function bar() { var st = session(); return st ? st.bar() : Promise.resolve(); }\n    function go() { var st = session(); if (st) st.go(); }\n    function pending() { var st = session(); return (st && st.pullP) || Promise.resolve(null); }\n    function takeRandom() {\n        var st = session();\n        if (!st || !st.randomPack || !(st.randomPack.items && st.randomPack.items.length)) return null;\n        var pack = st.randomPack;\n        st.randomPack = null;\n        return pack;\n    }\n    function peekRest() { var st = session(); return (st && st.randomPack && st.randomPack.rest) || []; }\n    if (global.document && global.document.addEventListener) {\n        global.document.addEventListener('tenonrail-auth-guest', function () { active = null; });\n        global.document.addEventListener('tenonrail-login-success', session);\n    }\n    global.SdyHomeWarm = { go: go, bar: bar, takeRandom: takeRandom, pending: pending, paintTrack: paint, peekRest: peekRest };\n  if (global.SdyRandomRoomDoor) global.SdyRandomRoomDoor.register('rand.warm', global.SdyHomeWarm);"]), lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailHomeWarmPull.js'), 'utf8');
  pass("content/js/tenonrailHomeWarmPull.js:12 仍有现网原文（负锁）", s1.includes("if (!st.barDone && items[0]) st.barReady = st.showBar(items[0]);"), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 return runAt(api('api/library/history.php'), 1).then(function (data) { 留给邻居/
  // 防：!/不把 if (!st.barDone && items[0]) st.barReady = st.showBar(items[0]); 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-sdyhomewarm-js-ec1e-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
