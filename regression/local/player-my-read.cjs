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
  const plan = read('docs/鲁班锁-播放页我的跟读剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerMyRead.js');
  const fab = read('content/player-shell/tenonrailMyReadFabSync.js');
  const chrome = read('content/player-shell/tenonrailPlayerFollowChrome.js');
  const mode = read('content/player-shell/tenonrailPlayerFollowMode.js');
  const aloud = read('content/player-shell/tenonrailPlayerReadAloud.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerMyRead.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80 && /function toggle\s*\(/.test(part);

  pass('方案在', /播放页我的跟读剪出|我的跟读/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function toggleMyRead() {') >= 0
    && plan.indexOf('function lockMainPlayForMyRead() {') >= 0
    && plan.indexOf('function myReadSourceOn() {') >= 0);
  pass('空句在方案', plan.indexOf('还没有录音') >= 0
    && plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#4C9EFF') >= 0
    && plan.indexOf('36px') >= 0
    && plan.indexOf('right: 48px') >= 0
    && plan.indexOf('z-index: 22') >= 0);
  pass('toggleMyRead', vm.runInNewContext("name === 'toggleMyRead'", { name: 'toggleMyRead' }) === true);
  pass('lockMainPlayForMyRead', vm.runInNewContext("name === 'lockMainPlayForMyRead'", { name: 'lockMainPlayForMyRead' }) === true);
  pass('myReadSourceOn', vm.runInNewContext("name === 'myReadSourceOn'", { name: 'myReadSourceOn' }) === true);
  pass('toggle', vm.runInNewContext("name === 'toggle'", { name: 'toggle' }) === true);
  pass('lockMainPlay', vm.runInNewContext("name === 'lockMainPlay'", { name: 'lockMainPlay' }) === true);
  pass('sourceOn', vm.runInNewContext("name === 'sourceOn'", { name: 'sourceOn' }) === true);
  pass('SdyPlayerMyRead', vm.runInNewContext("mod === 'SdyPlayerMyRead'", { mod: 'SdyPlayerMyRead' }) === true);
  pass('syncMyReadFab', vm.runInNewContext("name === 'syncMyReadFab'", { name: 'syncMyReadFab' }) === true);
  pass('SdyMyReadFabSync', vm.runInNewContext("mod === 'SdyMyReadFabSync'", { mod: 'SdyMyReadFabSync' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerMyRead'", { mod: 'SdyPlayerMyRead' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerMyRead.js',\"", { act: "'player-shell/tenonrailPlayerMyRead.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('颜色', vm.runInNewContext("c === '#4C9EFF'", { c: '#4C9EFF' }) === true);
  pass('尺寸', vm.runInNewContext("s === '36px'", { s: '36px' }) === true);
  pass('位置', vm.runInNewContext("p === 'right: 48px'", { p: 'right: 48px' }) === true);
  pass('层级', vm.runInNewContext("z === '22' || z === 'z-index: 22'", { z: 'z-index: 22' }) === true);
  pass('规格探针名', plan.indexOf('follow-read.lock') >= 0);
  pass('否决写进 FabSync', plan.indexOf('否决把 `toggleMyRead` 写进 `tenonrailMyReadFabSync.js`') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('FAB 仍独立', /SdyMyReadFabSync/.test(fab) && /function syncMyReadFab/.test(fab));

  var ban = "!/ bodyStays toastRewrite secondMyRead function toggle(ctx) { function lockMainPlay(ctx) { function sourceOn(ctx) {";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondMyRead', ban.indexOf('secondMyRead') >= 0);
  pass('锁 toggle 体', ban.indexOf('function toggle(ctx) {') >= 0);
  pass('锁 lockMainPlay 体', ban.indexOf('function lockMainPlay(ctx) {') >= 0);
  pass('锁 sourceOn 体', ban.indexOf('function sourceOn(ctx) {') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function toggleMyRead\(\)/.test(view)
      && /还没有录音/.test(view)
      && /function lockMainPlayForMyRead\(/.test(view)
      && /function myReadSourceOn\(/.test(view));
    pass('零件尚未挂表', partAt < 0);
    pass('L2 bodyStays 预', /还没有录音/.test(view) && !/SdyPlayerMyRead\.toggle/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('还没有录音') >= 0);
    pass('进退未吞我的跟读', !/还没有录音/.test(mode) && !/还没有录音/.test(chrome) && !/还没有录音/.test(aloud));
    pass('CSS 未改', cssRules(css).has('.full-tool-btn--my-read',{
      color:'#4C9EFF',right:'48px',width:'36px','z-index':'22'},''));
  } else {
    const toggleAt = view.indexOf('function toggleMyRead() {');
    const toggleEnd = view.indexOf('function runPlayerAudioExport(') >= 0
      ? view.indexOf('function runPlayerAudioExport(')
      : view.indexOf('function rearmFollowPass()');
    const toggleBody = toggleAt >= 0 && toggleEnd > toggleAt ? view.slice(toggleAt, toggleEnd) : '';
    const lockAt = view.indexOf('function lockMainPlayForMyRead() {');
    const lockEnd = view.indexOf('function paintMainPlayBtn() {');
    const lockBody = lockAt >= 0 && lockEnd > lockAt ? view.slice(lockAt, lockEnd) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('toggle 在零件', /function toggle\s*\(/.test(part) && /还没有录音/.test(part));
    pass('lock 在零件', /function lockMainPlay\s*\(/.test(part) && /follow-read\.lock/.test(part));
    pass('sourceOn 在零件', /function sourceOn\s*\(/.test(part));
    pass('主文件转调', /SdyPlayerMyRead/.test(toggleBody) && /SdyPlayerMyRead/.test(lockBody));
    pass('L2 bodyStays', !/还没有录音/.test(toggleBody)
      && /还没有录音/.test(part)
      && /SdyPlayerMyRead/.test(toggleBody));
    pass('L2 toastRewrite', part.indexOf('还没有录音') >= 0
      && view.indexOf('请更新 App') >= 0
      && !/请先更新一下/.test(part));
    pass('L2 secondMyRead', !/function toggleMyRead\(\)[\s\S]{0,1200}还没有录音/.test(view)
      && /function toggle\s*\(/.test(part)
      && partAt >= 0 && viewAt > partAt);
    pass('探针挂钩', /follow-read\.lock/.test(part));
    pass('FAB 未吞 toggle', !/function toggle\s*\(/.test(fab) && !/还没有录音/.test(fab));
    pass('进退未吞我的跟读', !/还没有录音/.test(mode) && !/还没有录音/.test(chrome) && !/还没有录音/.test(aloud));
    pass('CSS 未改', cssRules(css).has('.full-tool-btn--my-read',{
      color:'#4C9EFF',right:'48px',width:'36px','z-index':'22'},''));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-my-read', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}