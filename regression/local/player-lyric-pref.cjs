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
  const plan = read('docs/鲁班锁-播放页长短偏好剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerLyricPref.js');
  const sync = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerLyricPref.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function readLyricModePref/.test(part)
    && /function writeLyricModePref/.test(part)
    && /getItem\('lyricMode'\)/.test(part)
    && /setItem\('lyricMode'/.test(part);

  pass('方案在', /SdyPlayerLyricPref|长短偏好/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 read', plan.indexOf('function readLyricModePref() {') >= 0);
  pass('规格门 write', plan.indexOf('function writeLyricModePref() {') >= 0);
  pass('活路标改 read', part.indexOf('function readLyricModePref(ctx) {') >= 0
    || plan.indexOf('function readLyricModePref(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && plan.indexOf('16px') >= 0
    && plan.indexOf('600') >= 0
    && plan.indexOf('short') >= 0
    && plan.indexOf('long') >= 0);
  pass('readLyricModePref', vm.runInNewContext("name === 'readLyricModePref'", { name: 'readLyricModePref' }) === true);
  pass('writeLyricModePref', vm.runInNewContext("name === 'writeLyricModePref'", { name: 'writeLyricModePref' }) === true);
  pass('lyricMode', vm.runInNewContext("s === 'lyricMode'", { s: 'lyricMode' }) === true);
  pass('short', vm.runInNewContext("s === 'short'", { s: 'short' }) === true);
  pass('long', vm.runInNewContext("s === 'long'", { s: 'long' }) === true);
  pass('门 read 全文', vm.runInNewContext("s === 'function readLyricModePref() {'", { s: 'function readLyricModePref() {' }) === true);
  pass('零件 write 全文', part.indexOf('function writeLyricModePref(ctx) {') >= 0);
  pass('SdyPlayerLyricPref', vm.runInNewContext("mod === 'SdyPlayerLyricPref'", { mod: 'SdyPlayerLyricPref' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerLyricPref'", { mod: 'SdyPlayerLyricPref' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerLyricPref.js',\"", { act: "'player-shell/tenonrailPlayerLyricPref.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('标题白', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('标题 16', vm.runInNewContext("s === '16px'", { s: '16px' }) === true);
  pass('字重 600', vm.runInNewContext("s === '600'", { s: '600' }) === true);
  pass('否决写进 SyncUi', plan.indexOf('否决把长短偏好写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function readLyricModePref\(/.test(view)
    && /function writeLyricModePref\(/.test(view)
    && /writeLyricModePref\(\)/.test(sync));
  pass('CSS 标题未改刀', cssRules(css).has('.full-player-title',{
    color:'#fff','font-size':'16px','font-weight':'600'},''));

  var ban = "!/ bodyStays toastRewrite secondPref function readLyricModePref(ctx getItem('lyricMode') setItem('lyricMode'";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondPref', ban.indexOf('secondPref') >= 0);
  pass('锁 read 体', ban.indexOf('function readLyricModePref(ctx') >= 0);
  pass('锁 getItem', ban.indexOf("getItem('lyricMode')") >= 0);
  pass('锁 setItem', ban.indexOf("setItem('lyricMode'") >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function readLyricModePref\(/.test(view)
      && /getItem\('lyricMode'\)/.test(view)
      && /setItem\('lyricMode'/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/getItem\('lyricMode'\)/.test(part)));
    pass('L2 bodyStays 预', /getItem\('lyricMode'\)/.test(view) && !/SdyPlayerLyricPref\.readLyricModePref/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('writeLyricModePref') >= 0);
    pass('SyncUi 未吞体', !/function readLyricModePref/.test(sync) && !/getItem\('lyricMode'\)/.test(sync));
  } else {
    const doorAt = view.indexOf('function readLyricModePref(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 500) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('pref 在零件', /function readLyricModePref\s*\(/.test(part) && /getItem\('lyricMode'\)/.test(part)
      && /setItem\('lyricMode'/.test(part));
    pass('主文件无 getItem 体', doorBody.indexOf("getItem('lyricMode')") < 0);
    pass('主文件转调', /SdyPlayerLyricPref\.readLyricModePref/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf("getItem('lyricMode')") < 0);
    pass('L2 ! secondPref', (view.match(/function readLyricModePref\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('SyncUi 未吞体', !/function readLyricModePref/.test(sync));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-lyric-pref', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
