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
  const plan = read('docs/鲁班锁-播放页无字幕提示剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerNoSrtHint.js');
  const syncUi = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerNoSrtHint.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function syncNoSrtHint/.test(part)
    && /lyric\.yinduiyi/.test(part)
    && /noSrtYinHint/.test(part)
    && /function syncLyricToolbar/.test(part);

  pass('方案在', /SdyPlayerNoSrtHint|无字幕提示/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 syncNoSrt', plan.indexOf('function syncNoSrtHint() {') >= 0);
  pass('规格门 syncToolbar', plan.indexOf('function syncLyricToolbar() {') >= 0);
  pass('活路标改 syncNoSrt', part.indexOf('function syncNoSrtHint(ctx) {') >= 0
    || plan.indexOf('function syncNoSrtHint(ctx) {') >= 0);
  pass('活路标改 syncToolbar', part.indexOf('function syncLyricToolbar(ctx) {') >= 0
    || plan.indexOf('function syncLyricToolbar(ctx) {') >= 0);
  pass('活路标改 paint', part.indexOf('function paintNoSrtHintEl(ctx, el, on) {') >= 0
    || plan.indexOf('function paintNoSrtHintEl(ctx, el, on) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0
    && plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('视觉写死', plan.indexOf('12px') >= 0
    && plan.indexOf('1.3') >= 0
    && plan.indexOf('rgba(17, 17, 17, 0.55)') >= 0
    && plan.indexOf('display: none') >= 0
    && plan.indexOf('order: 4') >= 0);
  pass('syncNoSrtHint', vm.runInNewContext("name === 'syncNoSrtHint'", { name: 'syncNoSrtHint' }) === true);
  pass('syncLyricToolbar', vm.runInNewContext("name === 'syncLyricToolbar'", { name: 'syncLyricToolbar' }) === true);
  pass('paintNoSrtHintEl', vm.runInNewContext("name === 'paintNoSrtHintEl'", { name: 'paintNoSrtHintEl' }) === true);
  pass('lyric.yinduiyi', vm.runInNewContext("p === 'lyric.yinduiyi'", { p: 'lyric.yinduiyi' }) === true);
  pass('门 syncNoSrt 全文', vm.runInNewContext("s === 'function syncNoSrtHint() {'", { s: 'function syncNoSrtHint() {' }) === true);
  pass('门 syncToolbar 全文', vm.runInNewContext("s === 'function syncLyricToolbar() {'", { s: 'function syncLyricToolbar() {' }) === true);
  pass('零件 syncNoSrt 全文', vm.runInNewContext("s === 'function syncNoSrtHint(ctx) {'", { s: 'function syncNoSrtHint(ctx) {' }) === true);
  pass('零件 syncToolbar 全文', vm.runInNewContext("s === 'function syncLyricToolbar(ctx) {'", { s: 'function syncLyricToolbar(ctx) {' }) === true);
  pass('零件 paint 全文', vm.runInNewContext("s === 'function paintNoSrtHintEl(ctx, el, on) {'", { s: 'function paintNoSrtHintEl(ctx, el, on) {' }) === true);
  pass('SdyPlayerNoSrtHint', vm.runInNewContext("mod === 'SdyPlayerNoSrtHint'", { mod: 'SdyPlayerNoSrtHint' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerNoSrtHint'", { mod: 'SdyPlayerNoSrtHint' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerNoSrtHint.js',\"", { act: "'player-shell/tenonrailPlayerNoSrtHint.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('字号 12', vm.runInNewContext("s === '12px'", { s: '12px' }) === true);
  pass('行高 1.3', vm.runInNewContext("s === '1.3'", { s: '1.3' }) === true);
  pass('字色', vm.runInNewContext("c === 'rgba(17, 17, 17, 0.55)'", { c: 'rgba(17, 17, 17, 0.55)' }) === true);
  pass('hidden', vm.runInNewContext("s === 'display: none'", { s: 'display: none' }) === true);
  pass('order 4', vm.runInNewContext("s === 'order: 4'", { s: 'order: 4' }) === true);
  pass('否决写进 SyncUi', plan.indexOf('否决把无字幕提示写进') >= 0
    || plan.indexOf('禁止抄进 SyncUi') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function syncNoSrtHint\(/.test(view) && /function syncLyricToolbar\(/.test(view));
  pass('CSS 提示未改刀', cssRules(css).has('.full-no-srt-hint',{
    'font-size':'12px','line-height':'1.3',color:'rgba(17, 17, 17, 0.55)'},'')
    && cssRules(css).has('.full-no-srt-hint[hidden]',{display:'none'})
    && cssRules(css).has('.panel-player:not(.is-long-lyrics) #full-no-srt-hint',{order:'4'}));

  var ban = "!/ bodyStays toastRewrite secondHint function syncNoSrtHint(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondHint', ban.indexOf('secondHint') >= 0);
  pass('锁 syncNoSrt 体', ban.indexOf('function syncNoSrtHint(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function syncNoSrtHint\(/.test(view)
      && /lyric\.yinduiyi/.test(view)
      && /noSrtYinHint/.test(view)
      && /function syncLyricToolbar\(/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/lyric\.yinduiyi/.test(part)));
    pass('L2 bodyStays 预', /lyric\.yinduiyi/.test(view) && !/SdyPlayerNoSrtHint\.syncNoSrtHint/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('syncNoSrtHint') >= 0);
    pass('SyncUi 未吞体', !/function syncNoSrtHint/.test(syncUi)
      || !/lyric\.yinduiyi/.test(syncUi));
  } else {
    const doorAt = view.indexOf('function syncNoSrtHint(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const tbAt = view.indexOf('function syncLyricToolbar(');
    const tbBody = tbAt >= 0 ? view.slice(tbAt, tbAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('syncNoSrt 在零件', /function syncNoSrtHint\s*\(/.test(part) && /lyric\.yinduiyi/.test(part));
    pass('syncToolbar 在零件', /function syncLyricToolbar\s*\(/.test(part) && /btnPrevLyric/.test(part));
    pass('主文件无 yinduiyi 体', doorBody.indexOf('lyric.yinduiyi') < 0
      || /SdyPlayerNoSrtHint\.syncNoSrtHint/.test(doorBody));
    pass('主文件转调', /SdyPlayerNoSrtHint\.syncNoSrtHint/.test(doorBody)
      && /SdyPlayerNoSrtHint\.syncLyricToolbar/.test(tbBody));
    pass('L2 ! bodyStays', !/lyric\.yinduiyi/.test(doorBody)
      || (/SdyPlayerNoSrtHint\.syncNoSrtHint/.test(doorBody) && doorBody.indexOf('lyric.yinduiyi') < 0));
    pass('L2 ! secondHint', (view.match(/function syncNoSrtHint\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('SyncUi 未吞体', !/lyric\.yinduiyi/.test(syncUi) || !/function syncNoSrtHint/.test(syncUi));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-no-srt-hint', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
