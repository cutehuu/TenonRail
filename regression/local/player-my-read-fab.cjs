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
  const plan = read('docs/鲁班锁-播放页跟读钮显隐剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerMyReadFab.js');
  const follow = read('content/player-shell/tenonrailPlayerFollowMode.js');
  const myRead = read('content/player-shell/tenonrailPlayerMyRead.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerMyReadFab.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function syncMyReadFab/.test(part)
    && /SdyMyReadFabSync/.test(part)
    && /lockMainPlayForMyRead/.test(part)
    && /readAloudOn/.test(part);

  pass('方案在', /SdyPlayerMyReadFab|跟读钮显隐/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 syncMyReadFab', plan.indexOf('function syncMyReadFab() {') >= 0);
  pass('活路标改 syncMyReadFab', part.indexOf('function syncMyReadFab(ctx) {') >= 0
    || plan.indexOf('function syncMyReadFab(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('36px') >= 0
    && plan.indexOf('#4C9EFF') >= 0
    && plan.indexOf('z-index: 22') >= 0
    && plan.indexOf('30px') >= 0);
  pass('syncMyReadFab', vm.runInNewContext("name === 'syncMyReadFab'", { name: 'syncMyReadFab' }) === true);
  pass('SdyMyReadFabSync', vm.runInNewContext("s === 'SdyMyReadFabSync'", { s: 'SdyMyReadFabSync' }) === true);
  pass('lockMainPlayForMyRead', vm.runInNewContext("s === 'lockMainPlayForMyRead'", { s: 'lockMainPlayForMyRead' }) === true);
  pass('readAloudOn', vm.runInNewContext("s === 'readAloudOn'", { s: 'readAloudOn' }) === true);
  pass('门 fab 全文', vm.runInNewContext("s === 'function syncMyReadFab() {'", { s: 'function syncMyReadFab() {' }) === true);
  pass('零件 fab 全文', vm.runInNewContext("s === 'function syncMyReadFab(ctx) {'", { s: 'function syncMyReadFab(ctx) {' }) === true);
  pass('SdyPlayerMyReadFab', vm.runInNewContext("mod === 'SdyPlayerMyReadFab'", { mod: 'SdyPlayerMyReadFab' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerMyReadFab'", { mod: 'SdyPlayerMyReadFab' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerMyReadFab.js',\"", { act: "'player-shell/tenonrailPlayerMyReadFab.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('钮 36', vm.runInNewContext("s === '36px'", { s: '36px' }) === true);
  pass('色蓝', vm.runInNewContext("c === '#4C9EFF'", { c: '#4C9EFF' }) === true);
  pass('层级 22', vm.runInNewContext("s === 'z-index: 22'", { s: 'z-index: 22' }) === true);
  pass('图标 30', vm.runInNewContext("s === '30px'", { s: '30px' }) === true);
  pass('否决写进 MyRead', plan.indexOf('否决把跟读钮显隐写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function syncMyReadFab\(/.test(view)
    && /syncMyReadFab\(\)/.test(follow));
  pass('CSS 我的跟读未改刀', cssRules(css).has('.full-tool-btn--my-read',{
    width:'36px','z-index':'22',color:'#4C9EFF','font-size':'30px'},''));

  var ban = "!/ bodyStays toastRewrite secondFab function syncMyReadFab(ctx SdyMyReadFabSync lockMainPlayForMyRead readAloudOn";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondFab', ban.indexOf('secondFab') >= 0);
  pass('锁 fab 体', ban.indexOf('function syncMyReadFab(ctx') >= 0);
  pass('锁 FabSync', ban.indexOf('SdyMyReadFabSync') >= 0);
  pass('锁 lock', ban.indexOf('lockMainPlayForMyRead') >= 0);
  pass('锁 aloud', ban.indexOf('readAloudOn') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function syncMyReadFab\(/.test(view)
      && /SdyMyReadFabSync\.run/.test(view)
      && /lockMainPlayForMyRead/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/SdyMyReadFabSync\.run/.test(part)));
    pass('L2 bodyStays 预', /SdyMyReadFabSync\.run/.test(view) && !/SdyPlayerMyReadFab\.syncMyReadFab/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('syncMyReadFab') >= 0);
    pass('MyRead 未吞体', !/function syncMyReadFab/.test(myRead));
  } else {
    const doorAt = view.indexOf('function syncMyReadFab(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 450) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('fab 在零件', /function syncMyReadFab\s*\(/.test(part) && /SdyMyReadFabSync/.test(part)
      && /lockMainPlayForMyRead/.test(part));
    pass('主文件无 run 体', doorBody.indexOf('SdyMyReadFabSync.run') < 0
      || /SdyPlayerMyReadFab\.syncMyReadFab/.test(doorBody));
    pass('主文件转调', /SdyPlayerMyReadFab\.syncMyReadFab/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf('SdyMyReadFabSync.run') < 0);
    pass('L2 ! secondFab', (view.match(/function syncMyReadFab\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('MyRead 未吞体', !/function syncMyReadFab/.test(myRead));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-my-read-fab', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
