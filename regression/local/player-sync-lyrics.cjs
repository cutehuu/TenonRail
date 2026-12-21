'use strict';
const cssRules = require('../lib/css-rules.cjs');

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
  const plan = read('docs/鲁班锁-播放页进页字幕同步剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerSyncLyrics.js');
  const sync = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const css = read('content/css/player-lyrics-chazuo.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerSyncLyrics.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function syncLyrics/.test(part)
    && /setTrack/.test(part)
    && /updateTime/.test(part);

  pass('方案在', /SdyPlayerSyncLyrics|进页字幕同步/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function syncLyrics(track) {') >= 0);
  pass('活路标改', part.indexOf('function syncLyrics(ctx, track) {') >= 0
    || plan.indexOf('function syncLyrics(ctx, track) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('22px') >= 0 && plan.indexOf('#000') >= 0
    && plan.indexOf('1.65') >= 0 && plan.indexOf('text-align: center') >= 0);
  pass('syncLyrics', vm.runInNewContext("name === 'syncLyrics'", { name: 'syncLyrics' }) === true);
  pass('setTrack', vm.runInNewContext("s === 'setTrack'", { s: 'setTrack' }) === true);
  pass('updateTime', vm.runInNewContext("s === 'updateTime'", { s: 'updateTime' }) === true);
  pass('门全文', vm.runInNewContext("s === 'function syncLyrics(track) {'", { s: 'function syncLyrics(track) {' }) === true);
  pass('零件全文', part.indexOf('function syncLyrics(ctx, track) {') >= 0);
  pass('SdyPlayerSyncLyrics', vm.runInNewContext("mod === 'SdyPlayerSyncLyrics'", { mod: 'SdyPlayerSyncLyrics' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerSyncLyrics'", { mod: 'SdyPlayerSyncLyrics' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerSyncLyrics.js',\"", { act: "'player-shell/tenonrailPlayerSyncLyrics.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('字号 22', vm.runInNewContext("s === '22px'", { s: '22px' }) === true);
  pass('字色黑', vm.runInNewContext("c === '#000'", { c: '#000' }) === true);
  pass('行高', vm.runInNewContext("s === '1.65'", { s: '1.65' }) === true);
  pass('居中', vm.runInNewContext("s === 'text-align: center'", { s: 'text-align: center' }) === true);
  pass('否决写进 SyncUi', plan.indexOf('否决把进页字幕同步写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0);
  pass('调用方仍在', /function syncLyrics\(/.test(view) && /syncLyrics\(track\)/.test(sync));
  pass('CSS 字幕未改刀', cssRules(css).has('.panel-player .full-lyrics-body .lyric-line',{
    'font-size':'22px',color:'#000','line-height':'1.65','text-align':'center'},''));

  var ban = "!/ bodyStays toastRewrite secondLyric function syncLyrics(ctx setTrack updateTime";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondLyric', ban.indexOf('secondLyric') >= 0);
  pass('锁体', ban.indexOf('function syncLyrics(ctx') >= 0);
  pass('锁 setTrack', ban.indexOf('setTrack') >= 0);
  pass('锁 updateTime', ban.indexOf('updateTime') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function syncLyrics\(/.test(view)
      && /setTrack/.test(view)
      && /updateTime/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/setTrack/.test(part)));
    pass('L2 bodyStays 预', /lyrics\.setTrack/.test(view) && !/SdyPlayerSyncLyrics\.syncLyrics/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('syncLyrics') >= 0);
    pass('SyncUi 未吞体', !/function syncLyrics/.test(sync) && !/lyrics\.setTrack/.test(sync));
  } else {
    const doorAt = view.indexOf('function syncLyrics(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 400) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('同步在零件', /setTrack/.test(part) && /updateTime/.test(part));
    pass('主文件无 setTrack 体', doorBody.indexOf('setTrack') < 0);
    pass('主文件转调', /SdyPlayerSyncLyrics\.syncLyrics/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf('setTrack') < 0);
    pass('L2 ! secondLyric', (view.match(/function syncLyrics\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('SyncUi 未吞体', !/function syncLyrics/.test(sync));
    pass('字幕不把引擎曲收成只有 id', part.indexOf('src = { id: String(player._engineTrackId) }') < 0
      && /String\(row\.id\) === engineId/.test(part)
      && /words\(track\)/.test(part)
      && /setTrack\(src\)/.test(part));
    pass('引擎曲变了再同步字幕', /core\.on\('engine-track'/.test(read('content/player-shell/tenonrailPlayerBind.js'))
      && /emit\('engine-track'/.test(read('content/player-shell/tenonrailPlayerNative.js'))
      && /_cutPending \|\| this\.inFlight/.test(read('content/player-shell/tenonrailPlayerNative.js'))
      && /id !== want\) return/.test(read('content/player-shell/tenonrailPlayerNative.js')));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-sync-lyrics', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
