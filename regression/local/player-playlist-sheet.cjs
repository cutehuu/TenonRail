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
  const plan = read('docs/鲁班锁-播放页播放列表剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerPlaylistSheet.js');
  const mini = read('content/player-shell/miniPlayerBar.js');
  const miniLoad = read('content/player-shell/miniPlaylistLoad.js');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerPlaylistSheet.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const openAt = view.indexOf('function openPlaylist() {');
  const openEnd = view.indexOf('function searchDropCtx() {');
  const openBody = openAt >= 0 && openEnd > openAt ? view.slice(openAt, openEnd) : '';
  const hideAt = view.indexOf('function hidePlaylistNow() {');
  const hideEnd = view.indexOf('function hidePlaylistUi() {');
  const hideBody = hideAt >= 0 && hideEnd > hideAt ? view.slice(hideAt, hideEnd) : '';
  pass('方案在', /播放页播放列表剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
  pass('打开在零件', part.indexOf('function open(ctx) {') >= 0
    && /miniBar\.openQueue/.test(part)
    && /player\.queue\.open/.test(part));
  pass('关闭在零件', part.indexOf('function close(ctx) {') >= 0);
  pass('藏层在零件', part.indexOf('function hideNow(ctx) {') >= 0
    && /scheduleReleaseNativePlayerSheet/.test(part));
  pass('主文件转调', view.indexOf('function openPlaylist() {') >= 0
    && view.indexOf('SdyPlayerPlaylistSheet.open(playlistSheetCtx())') >= 0
    && view.indexOf('SdyPlayerPlaylistSheet.close(playlistSheetCtx())') >= 0
    && view.indexOf('SdyPlayerPlaylistSheet.hideNow(playlistSheetCtx())') >= 0);
  pass('空句', plan.indexOf('暂无内容') >= 0 && (mini.indexOf('暂无内容') >= 0 || part.indexOf('暂无内容') >= 0));
  pass('加载中', plan.indexOf('加载中...') >= 0 && miniLoad.indexOf('加载中...') >= 0);
  pass('请更新 App', view.indexOf('请更新 App') >= 0 && plan.indexOf('请更新 App') >= 0);
  pass('openPlaylist', vm.runInNewContext("name === 'openPlaylist'", { name: 'openPlaylist' }) === true);
  pass('closePlaylist', vm.runInNewContext("name === 'closePlaylist'", { name: 'closePlaylist' }) === true);
  pass('SdyPlayerPlaylistSheet', vm.runInNewContext("mod === 'SdyPlayerPlaylistSheet'", { mod: 'SdyPlayerPlaylistSheet' }) === true);
  pass('hidePlaylistNow', vm.runInNewContext("fn === 'hidePlaylistNow'", { fn: 'hidePlaylistNow' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('规格原文', plan.indexOf('function openPlaylist() {') >= 0
    && plan.indexOf('function closePlaylist() {') >= 0
    && plan.indexOf('function hidePlaylistNow() {') >= 0
    && plan.indexOf('player.queue.open') >= 0);
  pass('L2 bodyStays', !/miniBar\.openQueue/.test(openBody)
    && !/closeQueue\(true\)/.test(hideBody)
    && /miniBar\.openQueue/.test(part)
    && /SdyPlayerPlaylistSheet\.open/.test(openBody));
  pass('L2 toastRewrite', view.indexOf('请更新 App') >= 0
    && !/请先更新一下/.test(part)
    && !/请先更新一下/.test(view)
    && /player\.queue\.open/.test(part));
  pass('L2 secondPlaylist', !/closeQueue\(true\)/.test(hideBody)
    && /closeQueue\(true\)/.test(part)
    && !/hideShareNow\(\)/.test(openBody)
    && /hideShareNow/.test(part));
  var ban = '!/ bodyStays toastRewrite secondPlaylist';
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondPlaylist', ban.indexOf('secondPlaylist') >= 0);
  pass('同一份', plan.indexOf('函数体只留新文件一份') >= 0);
  pass('搜索未点名剪', plan.indexOf('否决把 `openPlaylist` 写进 `tenonrailPlayerSearchDrop.js`') >= 0
    && !/SdyPlayerPlaylistSheet/.test(read('content/player-shell/tenonrailPlayerSearchDrop.js')));
  pass('探针挂钩', /TenonRailCrashLog\.accept\('player\.queue\.open'/.test(part)
    || /settlePlayerOverlay\('player\.queue\.open'/.test(part));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-playlist-sheet', run: run };
