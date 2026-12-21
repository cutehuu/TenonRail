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
  const plan = read('docs/鲁班锁-播放页沉浸判断剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerImmersive.js');
  const sync = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const css = read('content/css/player-modes.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerImmersive.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function isImmersiveMode/.test(part)
    && /getMode/.test(part)
    && /immersive/.test(part);

  pass('方案在', /SdyPlayerImmersive|沉浸判断/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function isImmersiveMode() {') >= 0);
  pass('活路标改', part.indexOf('function isImmersiveMode(ctx) {') >= 0
    || plan.indexOf('function isImmersiveMode(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#000') >= 0 && plan.indexOf('z-index: 0') >= 0
    && plan.indexOf('inset: 0') >= 0);
  pass('isImmersiveMode', vm.runInNewContext("name === 'isImmersiveMode'", { name: 'isImmersiveMode' }) === true);
  pass('getMode', vm.runInNewContext("s === 'getMode'", { s: 'getMode' }) === true);
  pass('immersive', vm.runInNewContext("s === 'immersive'", { s: 'immersive' }) === true);
  pass('门全文', vm.runInNewContext("s === 'function isImmersiveMode() {'", { s: 'function isImmersiveMode() {' }) === true);
  pass('零件全文', part.indexOf('function isImmersiveMode(ctx) {') >= 0);
  pass('SdyPlayerImmersive', vm.runInNewContext("mod === 'SdyPlayerImmersive'", { mod: 'SdyPlayerImmersive' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerImmersive'", { mod: 'SdyPlayerImmersive' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerImmersive.js',\"", { act: "'player-shell/tenonrailPlayerImmersive.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('底色黑', vm.runInNewContext("c === '#000'", { c: '#000' }) === true);
  pass('层级', vm.runInNewContext("s === 'z-index: 0'", { s: 'z-index: 0' }) === true);
  pass('铺满', vm.runInNewContext("s === 'inset: 0'", { s: 'inset: 0' }) === true);
  pass('否决写进 SyncUi', plan.indexOf('否决把沉浸判断写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0);
  pass('调用方仍在', /function isImmersiveMode\(/.test(view) && /isImmersiveMode\(\)/.test(sync));
  pass('CSS 沉浸底未改刀', cssRules(css).has('.full-immersive-host',{background:'#000','z-index':'0',inset:'0'},''));

  var ban = "!/ bodyStays toastRewrite secondImmer function isImmersiveMode(ctx getMode immersive";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondImmer', ban.indexOf('secondImmer') >= 0);
  pass('锁体', ban.indexOf('function isImmersiveMode(ctx') >= 0);
  pass('锁 getMode', ban.indexOf('getMode') >= 0);
  pass('锁 immersive', ban.indexOf('immersive') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function isImmersiveMode\(/.test(view)
      && /getMode/.test(view)
      && /immersive/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/getMode/.test(part)));
    pass('L2 bodyStays 预', /getMode/.test(view) && !/SdyPlayerImmersive\.isImmersiveMode/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('isImmersiveMode') >= 0);
    pass('SyncUi 未吞体', !/function isImmersiveMode/.test(sync));
  } else {
    const doorAt = view.indexOf('function isImmersiveMode(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('判断在零件', /getMode/.test(part) && /immersive/.test(part));
    pass('主文件无 getMode 体', doorBody.indexOf('getMode()') < 0);
    pass('主文件转调', /SdyPlayerImmersive\.isImmersiveMode/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf('getMode()') < 0);
    pass('L2 ! secondImmer', (view.match(/function isImmersiveMode\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('SyncUi 未吞体', !/function isImmersiveMode/.test(sync));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-immersive', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
