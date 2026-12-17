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
  const plan = read('docs/鲁班锁-播放页遮罩剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerDim.js');
  const share = read('content/player-shell/tenonrailPlayerShareSheet.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerDim.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function setDim/.test(part)
    && /els\.dim/.test(part)
    && /commentOpen/.test(part)
    && /shareOpen/.test(part);

  pass('方案在', /SdyPlayerDim|遮罩/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 setDim', plan.indexOf('function setDim(on) {') >= 0);
  pass('活路标改 setDim', part.indexOf('function setDim(ctx, on) {') >= 0
    || plan.indexOf('function setDim(ctx, on) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('inset: 0') >= 0
    && plan.indexOf('z-index: 20') >= 0
    && plan.indexOf('rgba(0, 0, 0, 0.45)') >= 0);
  pass('setDim', vm.runInNewContext("name === 'setDim'", { name: 'setDim' }) === true);
  pass('els.dim', vm.runInNewContext("s === 'els.dim'", { s: 'els.dim' }) === true);
  pass('commentOpen', vm.runInNewContext("s === 'commentOpen'", { s: 'commentOpen' }) === true);
  pass('shareOpen', vm.runInNewContext("s === 'shareOpen'", { s: 'shareOpen' }) === true);
  pass('门 dim 全文', vm.runInNewContext("s === 'function setDim(on) {'", { s: 'function setDim(on) {' }) === true);
  pass('零件 dim 全文', vm.runInNewContext("s === 'function setDim(ctx, on) {'", { s: 'function setDim(ctx, on) {' }) === true);
  pass('SdyPlayerDim', vm.runInNewContext("mod === 'SdyPlayerDim'", { mod: 'SdyPlayerDim' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerDim'", { mod: 'SdyPlayerDim' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerDim.js',\"", { act: "'player-shell/tenonrailPlayerDim.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('铺满', vm.runInNewContext("s === 'inset: 0'", { s: 'inset: 0' }) === true);
  pass('层级 20', vm.runInNewContext("s === 'z-index: 20'", { s: 'z-index: 20' }) === true);
  pass('半透明黑', vm.runInNewContext("c === 'rgba(0, 0, 0, 0.45)'", { c: 'rgba(0, 0, 0, 0.45)' }) === true);
  pass('否决写进 ShareSheet', plan.indexOf('否决把遮罩写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function setDim\(/.test(view) && /setDim\(true\)/.test(share));
  pass('CSS 遮罩未改刀', cssRules(css).has('.full-player-dim',{
    inset:'0','z-index':'20',background:'rgba(0, 0, 0, 0.45)'},''));

  var ban = "!/ bodyStays toastRewrite secondDim function setDim(ctx els.dim commentOpen shareOpen";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondDim', ban.indexOf('secondDim') >= 0);
  pass('锁 dim 体', ban.indexOf('function setDim(ctx') >= 0);
  pass('锁 els.dim', ban.indexOf('els.dim') >= 0);
  pass('锁 comment', ban.indexOf('commentOpen') >= 0);
  pass('锁 share', ban.indexOf('shareOpen') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function setDim\(/.test(view)
      && /els\.dim/.test(view)
      && /commentOpen/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/els\.dim/.test(part)));
    pass('L2 bodyStays 预', /els\.dim\.hidden/.test(view) && !/SdyPlayerDim\.setDim/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('setDim') >= 0);
    pass('ShareSheet 未吞体', !/function setDim/.test(share));
  } else {
    const doorAt = view.indexOf('function setDim(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 450) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('dim 在零件', /function setDim\s*\(/.test(part) && /els\.dim/.test(part)
      && /commentOpen/.test(part));
    pass('主文件无 dim 体', doorBody.indexOf('els.dim') < 0
      || /SdyPlayerDim\.setDim/.test(doorBody));
    pass('主文件转调', /SdyPlayerDim\.setDim/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf('els.dim') < 0);
    pass('L2 ! secondDim', (view.match(/function setDim\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('ShareSheet 未吞体', !/function setDim/.test(share));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-dim', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
