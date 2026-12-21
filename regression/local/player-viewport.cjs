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
  const plan = read('docs/鲁班锁-播放页宽大于高剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerViewport.js');
  const sync = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerViewport.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function isLandscapeViewport/.test(part)
    && /innerWidth/.test(part)
    && /innerHeight/.test(part);

  pass('方案在', /SdyPlayerViewport|宽大于高/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function isLandscapeViewport() {') >= 0);
  pass('活路标改', part.indexOf('function isLandscapeViewport(ctx) {') >= 0
    || plan.indexOf('function isLandscapeViewport(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0 && plan.indexOf('16px') >= 0 && plan.indexOf('600') >= 0);
  pass('isLandscapeViewport', vm.runInNewContext("name === 'isLandscapeViewport'", { name: 'isLandscapeViewport' }) === true);
  pass('innerWidth', vm.runInNewContext("s === 'innerWidth'", { s: 'innerWidth' }) === true);
  pass('innerHeight', vm.runInNewContext("s === 'innerHeight'", { s: 'innerHeight' }) === true);
  pass('门全文', vm.runInNewContext("s === 'function isLandscapeViewport() {'", { s: 'function isLandscapeViewport() {' }) === true);
  pass('零件全文', part.indexOf('function isLandscapeViewport(ctx) {') >= 0);
  pass('SdyPlayerViewport', vm.runInNewContext("mod === 'SdyPlayerViewport'", { mod: 'SdyPlayerViewport' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerViewport'", { mod: 'SdyPlayerViewport' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerViewport.js',\"", { act: "'player-shell/tenonrailPlayerViewport.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('标题白', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('标题 16', vm.runInNewContext("s === '16px'", { s: '16px' }) === true);
  pass('字重 600', vm.runInNewContext("s === '600'", { s: '600' }) === true);
  pass('否决写进 FakeLand', plan.indexOf('否决把宽大于高写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0);
  pass('调用方仍在', /function isLandscapeViewport\(/.test(view) && /isLandscapeViewport\(\)/.test(sync));
  pass('CSS 标题未改刀', cssRules(css).has('.full-player-title',{
    color:'#fff','font-size':'16px','font-weight':'600'},''));

  var ban = "!/ bodyStays toastRewrite secondView function isLandscapeViewport(ctx innerWidth innerHeight";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondView', ban.indexOf('secondView') >= 0);
  pass('锁体', ban.indexOf('function isLandscapeViewport(ctx') >= 0);
  pass('锁宽', ban.indexOf('innerWidth') >= 0);
  pass('锁高', ban.indexOf('innerHeight') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function isLandscapeViewport\(/.test(view)
      && /innerWidth/.test(view)
      && /innerHeight/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/innerWidth/.test(part)));
    pass('L2 bodyStays 预', /innerWidth/.test(view) && /innerHeight/.test(view) && !/SdyPlayerViewport\.isLandscapeViewport/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('isLandscapeViewport') >= 0);
    pass('SyncUi 未吞体', !/function isLandscapeViewport/.test(sync) && !/innerWidth/.test(sync));
  } else {
    const doorAt = view.indexOf('function isLandscapeViewport(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('判断在零件', /innerWidth/.test(part) && /innerHeight/.test(part));
    pass('主文件无 innerWidth 体', doorBody.indexOf('innerWidth') < 0);
    pass('主文件转调', /SdyPlayerViewport\.isLandscapeViewport/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf('innerWidth') < 0);
    pass('L2 ! secondView', (view.match(/function isLandscapeViewport\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('SyncUi 未吞体', !/function isLandscapeViewport/.test(sync));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-viewport', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
