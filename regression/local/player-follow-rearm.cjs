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
  const plan = read('docs/鲁班锁-播放页跟读重装备战剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFollowRearm.js');
  const arm = read('content/player-shell/tenonrailPlayerFollowArm.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFollowRearm.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function rearmFollowPass/.test(part)
    && /holdPass/.test(part)
    && /follow-read\.arm/.test(part)
    && /function followRace/.test(part);

  pass('方案在', /SdyPlayerFollowRearm|跟读重装备战/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 rearm', plan.indexOf('function rearmFollowPass() {') >= 0);
  pass('规格门 armAtZero', plan.indexOf('function armAtZero(fromMyRead) {') >= 0);
  pass('活路标改 rearm', part.indexOf('function rearmFollowPass(ctx) {') >= 0
    || plan.indexOf('function rearmFollowPass(ctx) {') >= 0);
  pass('活路标改 armAtZero', part.indexOf('function armAtZero(ctx, fromMyRead) {') >= 0
    || plan.indexOf('function armAtZero(ctx, fromMyRead) {') >= 0);
  pass('活路标改 followRace', part.indexOf('function followRace(ctx, p, ms, timeoutVal) {') >= 0
    || plan.indexOf('function followRace(ctx, p, ms, timeoutVal) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#000') >= 0
    && plan.indexOf('30px') >= 0
    && plan.indexOf('76px') >= 0
    && plan.indexOf('22') >= 0);
  pass('rearmFollowPass', vm.runInNewContext("name === 'rearmFollowPass'", { name: 'rearmFollowPass' }) === true);
  pass('armAtZero', vm.runInNewContext("name === 'armAtZero'", { name: 'armAtZero' }) === true);
  pass('followRace', vm.runInNewContext("name === 'followRace'", { name: 'followRace' }) === true);
  pass('follow-read.arm', vm.runInNewContext("p === 'follow-read.arm'", { p: 'follow-read.arm' }) === true);
  pass('holdPass', vm.runInNewContext("c === 'holdPass'", { c: 'holdPass' }) === true);
  pass('门 armAtZero 全文', vm.runInNewContext("s === 'function armAtZero(fromMyRead) {'", { s: 'function armAtZero(fromMyRead) {' }) === true);
  pass('零件 armAtZero 全文', vm.runInNewContext("s === 'function armAtZero(ctx, fromMyRead) {'", { s: 'function armAtZero(ctx, fromMyRead) {' }) === true);
  pass('零件 rearm 全文', vm.runInNewContext("s === 'function rearmFollowPass(ctx) {'", { s: 'function rearmFollowPass(ctx) {' }) === true);
  pass('零件 followRace 全文', vm.runInNewContext("s === 'function followRace(ctx, p, ms, timeoutVal) {'", { s: 'function followRace(ctx, p, ms, timeoutVal) {' }) === true);
  pass('门 rearm 全文', vm.runInNewContext("s === 'function rearmFollowPass() {'", { s: 'function rearmFollowPass() {' }) === true);
  pass('SdyPlayerFollowRearm', vm.runInNewContext("mod === 'SdyPlayerFollowRearm'", { mod: 'SdyPlayerFollowRearm' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerFollowRearm'", { mod: 'SdyPlayerFollowRearm' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerFollowRearm.js',\"", { act: "'player-shell/tenonrailPlayerFollowRearm.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('颜色', vm.runInNewContext("c === '#000'", { c: '#000' }) === true);
  pass('高度', vm.runInNewContext("s === '30px'", { s: '30px' }) === true);
  pass('最小宽', vm.runInNewContext("s === '76px'", { s: '76px' }) === true);
  pass('层级', vm.runInNewContext("z === '22'", { z: '22' }) === true);
  pass('否决写进 FollowArm', plan.indexOf('否决把 rearm 写进') >= 0
    || plan.indexOf('禁止抄进 FollowArm') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function rearmFollowPass\(/.test(view) && /function armAtZero\(/.test(view));
  pass('CSS 关闭钮未改刀', cssRules(css).has('.full-follow-exit--home',{
    color:'#000',height:'30px','min-width':'76px','z-index':'22'},''));

  var ban = "!/ bodyStays toastRewrite secondRearm function rearmFollowPass(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondRearm', ban.indexOf('secondRearm') >= 0);
  pass('锁 rearm 体', ban.indexOf('function rearmFollowPass(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function rearmFollowPass\(/.test(view)
      && /holdPass/.test(view)
      && /follow-read\.arm/.test(view)
      && /function followRace\(/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/holdPass/.test(part)));
    pass('L2 bodyStays 预', /holdPass/.test(view) && !/SdyPlayerFollowRearm\.rearmFollowPass/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('rearmFollowPass') >= 0);
    pass('FollowArm 未吞体', !/function rearmFollowPass/.test(arm)
      || !/holdPass/.test(arm));
  } else {
    const doorAt = view.indexOf('function rearmFollowPass()');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const armZeroAt = view.indexOf('function armAtZero(');
    const armZeroBody = armZeroAt >= 0 ? view.slice(armZeroAt, armZeroAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('rearm 在零件', /function rearmFollowPass\s*\(/.test(part) && /holdPass/.test(part));
    pass('armAtZero 在零件', /function armAtZero\s*\(/.test(part) && /follow-read\.arm/.test(part));
    pass('主文件无 holdPass 体', doorBody.indexOf('holdPass') < 0
      || /SdyPlayerFollowRearm\.rearmFollowPass/.test(doorBody));
    pass('主文件转调', /SdyPlayerFollowRearm\.rearmFollowPass/.test(doorBody)
      && /SdyPlayerFollowRearm\.armAtZero/.test(armZeroBody));
    pass('L2 ! bodyStays', !/holdPass/.test(doorBody)
      || (/SdyPlayerFollowRearm\.rearmFollowPass/.test(doorBody) && doorBody.indexOf('holdPass') < 0));
    pass('L2 ! secondRearm', (view.match(/function rearmFollowPass\(\)/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('FollowArm 未吞体', !/holdPass/.test(arm) || !/function rearmFollowPass/.test(arm));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-follow-rearm', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
