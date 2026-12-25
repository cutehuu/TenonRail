#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-home-home-dirs-js-无论是关-20261213094312-d9eb6f.md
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
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/home/home-dirs.js'), 'utf8');
  pass("content/js/home/home-dirs.js:298 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-home-home-dirs-js-无论是关-20261213094312-d9eb6f.md", s0, "if (global.SdyHomePageLoad) global.SdyHomePageLoad.loadRecommendPage(recLoadEnv());", ["        loadRecommend: function () { state.recommendStarted = true; return global.SdyHomeRecommendShell.loadRecommend(1); },\n        /* 为你推荐与格子同级，不进 strips 尾巴 */\n        loadForYou: function () { return global.SdyHomeDoor.part('home.strips').loadHomeForYou(); },\n        strips: [\n            global.SdyHomeDoor.part('home.strips').loadHomeTingdanRec,\n            global.SdyHomeDoor.part('home.guji').loadHomeGujiRec,\n            global.SdyHomeDoor.part('home.strips').loadHomeAuthorRec,\n            global.SdyHomeDoor.part('home.strips').loadHomeHejiTypeRec\n        ],\n        beforeRefresh: function () {\n            state.recommendLoadGen += 1;\n            state.recommendState.loading = global.__tenonrailHomeRecBusy = false;\n            state.recommendState.hasMore = true;\n            state.loaded.recommend = false;\n        }\n    };\n}\n\nfunction loadGenrePage() { return loadDirPage('genre'); }\n\nfunction loadTypePage() { return loadDirPage('type'); }\n\nfunction loadAncientPage() { return loadDirPage('ancient'); }\n\nfunction loadAuthorPage() { return loadDirPage('author'); }\n\nfunction loadCollectionPage() { return loadDirPage('collection'); }\n\nfunction loadTingdanPage() {\n    if (state.loaded.tingdan) return;\n    state.loaded.tingdan = 'loading';\n    return global.SdyHomeDoor.part('home.catalog').catalogGet(state.ctx.api + '/catalog.php?kind=playlists&page=1&per_page=60')\n        .then(function (data) {\n            global.SdyHomeDoor.part('home.tabs').hideLoading('home-tingdan-loading');\n            var nodes = (data.items || []).map(function (pl) {\n                return global.SdyHomeGrid.renderBrowseCard({\n                    title: pl.name || '听单',\n                    meta: pl.subtitle || (pl.count ? pl.count + ' 首' : ''),\n                    avatar: pl.cover_url || 'https://example.com/avafav/default_tingdan.png',\n                    icon: '♫',\n                    onClick: function () {\n                        if (state.ctx.openPlaylist && pl.id) state.ctx.openPlaylist(pl.id);\n                        else state.ctx.openLibrary();\n                    },\n                });\n            });\n            global.SdyHomeGrid.fillGrid('home-tingdan-grid', nodes);\n            state.loaded.tingdan = true;\n        })\n        .catch(function (err) {\n            global.SdyHomeDoor.part('home.tabs').hideLoading('home-tingdan-loading');\n            state.loaded.tingdan = false;\n            state.ctx.toast('听单加载失败');\n        });\n}\n\nfunction lazyLoadPage(pageId) {\n    // 首页实例按分类首挂。回访只补失败的内容，主动下拉另走 refreshActiveHomePage。\n    var mounted = state.mountedPages || (state.mountedPages = Object.create(null));\n    var first = !mounted[pageId];\n    mounted[pageId] = true;\n    if (pageId === 'recommend') {\n        if (first && global.SdyHomePageLoad) global.SdyHomePageLoad.loadRecommendPage(recLoadEnv());\n        else if ((!global.SdyHomePageLoad || state.recommendStarted) && !state.loaded.recommend && !state.recommendState.loading) global.SdyHomeRecommendShell.loadRecommend(1);\n    }\n    if (pageId === 'genre') loadGenrePage();\n    if (pageId === 'author') loadAuthorPage();\n    if (pageId === 'collection') loadCollectionPage();\n    if (pageId === 'type') loadTypePage();\n    if (pageId === 'ancient') {\n        loadAncientPage();\n        if (first) global.SdyHomeDoor.part('home.guji').loadAncientGujiRec();\n    }\n    if (pageId === 'tingdan') loadTingdanPage();\n    if (pageId === 'video' && !state.loaded.video) global.SdyHomeDoor.part('home.video').loadVideoFeed(true);\n    if (first) tabRec(pageId);\n}"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 if (global.SdyHomePageLoad) global.SdyHomePageLoad.loadRecommendPage(recLoadEnv()); 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-home-home-dirs-js-d9eb6f-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
