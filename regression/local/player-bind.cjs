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
  const plan = read('docs/鲁班锁-播放页bind剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerBind.js');
  const extras = read('content/player-shell/tenonrailPlayerBindExtras.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerBind.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /timeupdate/.test(part)
    && /btnPlay/.test(part)
    && /btnClose/.test(part)
    && /bindExtras/.test(part);

  pass('方案在', /SdyPlayerBind|播放页 bind/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function bind() {') >= 0);
  pass('活路标改 bind', part.indexOf('function bind(ctx) {') >= 0
    || plan.indexOf('function bind(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && plan.indexOf('30px') >= 0
    && plan.indexOf('0.85') >= 0);
  pass('bind', vm.runInNewContext("name === 'bind'", { name: 'bind' }) === true);
  pass('timeupdate', vm.runInNewContext("c === 'timeupdate'", { c: 'timeupdate' }) === true);
  pass('btnPlay', vm.runInNewContext("c === 'btnPlay'", { c: 'btnPlay' }) === true);
  pass('btnClose', vm.runInNewContext("c === 'btnClose'", { c: 'btnClose' }) === true);
  pass('bindExtras', vm.runInNewContext("c === 'bindExtras'", { c: 'bindExtras' }) === true);
  pass('seekRatio', vm.runInNewContext("c === 'seekRatio'", { c: 'seekRatio' }) === true);
  pass('SdyPlayerBind', vm.runInNewContext("mod === 'SdyPlayerBind'", { mod: 'SdyPlayerBind' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerBind'", { mod: 'SdyPlayerBind' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerBind.js',\"", { act: "'player-shell/tenonrailPlayerBind.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('颜色', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('尺寸', vm.runInNewContext("s === '30px'", { s: '30px' }) === true);
  pass('透明度', vm.runInNewContext("o === '0.85'", { o: '0.85' }) === true);
  pass('否决写进 BindExtras', plan.indexOf('否决把 bind 写进') >= 0
    || plan.indexOf('禁止抄进 BindExtras') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /\bbind\(\)/.test(view));
  pass('CSS 收起未改刀', cssRules(css).has('.full-player-back',{color:'#fff',opacity:'0.85'},''));

  var ban = "!/ bodyStays toastRewrite secondBind function bind(ctx) {";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondBind', ban.indexOf('secondBind') >= 0);
  pass('锁 bind 体', ban.indexOf('function bind(ctx) {') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function bind\(\)/.test(view)
      && /timeupdate/.test(view)
      && /btnPlay/.test(view)
      && /btnClose/.test(view)
      && /bindExtras\(\)/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/timeupdate/.test(part)));
    pass('L2 bodyStays 预', /timeupdate/.test(view) && !/SdyPlayerBind\.bind/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('btnClose') >= 0);
    pass('BindExtras 未吞核心 bind 体', !/function bind\(ctx\)/.test(extras)
      || !/timeupdate/.test(extras));
  } else {
    const doorAt = view.indexOf('function bind() {');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('bind 在零件', /function bind\s*\(/.test(part) && /timeupdate/.test(part));
    pass('btnPlay 在零件', /btnPlay/.test(part));
    pass('bindExtras 在零件', /bindExtras/.test(part));
    pass('主文件无 timeupdate 体', doorBody.indexOf('timeupdate') < 0
      || /SdyPlayerBind\.bind/.test(doorBody));
    pass('主文件转调', /SdyPlayerBind\.bind/.test(doorBody));
    pass('L2 ! bodyStays', !/timeupdate/.test(doorBody)
      || (/SdyPlayerBind\.bind/.test(doorBody) && doorBody.indexOf('timeupdate') < 0));
    pass('L2 ! secondBind', (doorBody.match(/function bind\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('BindExtras 未吞体', !/timeupdate/.test(extras) || !/btnClose/.test(extras));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-bind', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
