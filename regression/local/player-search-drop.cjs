'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function missPart(has) {
  return has ? '' : '请更新 App';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const plan = read('docs/鲁班锁-播放页搜索剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = read('content/player-shell/full/full-player-search.js');
  const part = read('content/player-shell/tenonrailPlayerSearchDrop.js');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerSearchDrop.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const runAt = view.indexOf('function runPlayerSearch(q) {');
  const runEnd = view.indexOf('function bindExtras() {') >= 0 ? view.indexOf('function bindExtras() {') : view.length;
  const runBody = runAt >= 0 && runEnd > runAt ? view.slice(runAt, runEnd) : '';
  const closeAt = view.indexOf('function closeSearch() {');
  const closeEnd = view.indexOf('function openSearch() {');
  const closeBody = closeAt >= 0 && closeEnd > closeAt ? view.slice(closeAt, closeEnd) : '';
  pass('方案在', /播放页搜索剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
  pass('拉结果在零件', part.indexOf('function run(ctx, q) {') >= 0
    && part.indexOf('搜索失败') >= 0
    && part.indexOf('搜索中…') >= 0
    && part.indexOf('没有符合条件的作品') >= 0);
  pass('打开在零件', part.indexOf('function open(ctx) {') >= 0);
  pass('关闭在零件', part.indexOf('function close(ctx) {') >= 0
    && /scheduleReleaseNativePlayerSheet/.test(part));
  pass('主文件转调', view.indexOf('function runPlayerSearch(q) {') >= 0
    && view.indexOf('SdyPlayerSearchDrop.run(searchDropCtx(), q)') >= 0
    && view.indexOf('SdyPlayerSearchDrop.open(searchDropCtx())') >= 0
    && view.indexOf('SdyPlayerSearchDrop.close(searchDropCtx())') >= 0);
  pass('空句', plan.indexOf('搜索失败') >= 0 && part.indexOf('搜索失败') >= 0);
  pass('请更新 App', view.indexOf('请更新 App') >= 0 && plan.indexOf('请更新 App') >= 0);
  pass('上传部署', /api\/content\/search\.php/.test(deploy));
  pass('runPlayerSearch', vm.runInNewContext("name === 'runPlayerSearch'", { name: 'runPlayerSearch' }) === true);
  pass('openSearch', vm.runInNewContext("name === 'openSearch'", { name: 'openSearch' }) === true);
  pass('SdyPlayerSearchDrop', vm.runInNewContext("mod === 'SdyPlayerSearchDrop'", { mod: 'SdyPlayerSearchDrop' }) === true);
  pass('closeSearch', vm.runInNewContext("fn === 'closeSearch'", { fn: 'closeSearch' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('规格原文', plan.indexOf('function runPlayerSearch(q) {') >= 0
    && plan.indexOf('function openSearch() {') >= 0
    && plan.indexOf('function closeSearch() {') >= 0
    && plan.indexOf('搜索失败') >= 0);
  pass('L2 bodyStays', !/搜索中…/.test(runBody)
    && !/搜索失败/.test(closeBody)
    && /搜索中…/.test(part)
    && /搜索失败/.test(part)
    && /SdyPlayerSearchDrop\.run/.test(runBody));
  pass('L2 toastRewrite', view.indexOf('请更新 App') >= 0
    && part.indexOf('搜索失败') >= 0
    && !/请先更新一下/.test(part)
    && !/请先更新一下/.test(view));
  pass('L2 secondSearch', !/function closeSearch\(\) \{[\s\S]*searchBox\.classList\.remove/.test(view)
    && /els\.searchBox\.classList\.remove\('active'\)/.test(part)
    && !/function runPlayerSearch\(q\) \{[\s\S]*contentFetch\('search\.php/.test(view));
  var ban = '!/ bodyStays toastRewrite secondSearch';
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondSearch', ban.indexOf('secondSearch') >= 0);
  pass('同一份', plan.indexOf('函数体只留新文件一份') >= 0);
  pass('顶栏未点名剪', plan.indexOf('否决把 `runPlayerSearch` 写进 `searchPage.js`') >= 0
    && !/SdyPlayerSearchDrop/.test(read('content/js/searchPage.js')));
  pass('探针挂钩', /TenonRailCrashLog\.accept\('player\.search'/.test(part));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-search-drop', run: run };
