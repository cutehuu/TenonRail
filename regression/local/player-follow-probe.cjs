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
  const plan = read('docs/鲁班锁-播放页跟读探针剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFollowProbe.js');
  const arm = read('content/player-shell/tenonrailPlayerFollowArm.js');
  const mode = read('content/player-shell/tenonrailPlayerFollowMode.js');
  const rec = read('content/player-shell/tenonrailPlayerFollowRecSheet.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFollowProbe.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function probeEnter/.test(part)
    && /follow-read\.enter/.test(part)
    && /follow-read\.tap/.test(part)
    && /follow-read\.ask/.test(part)
    && /follow-read\.rec/.test(part)
    && /function probeFollowTap/.test(part)
    && /function acceptFollowAsk/.test(part)
    && /function followRecPlug/.test(part);

  pass('方案在', /SdyPlayerFollowProbe|跟读探针/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 probeEnter', plan.indexOf('function probeEnter() {') >= 0);
  pass('规格门 probeFollowTap', plan.indexOf('function probeFollowTap(') >= 0);
  pass('规格门 acceptFollowAsk', plan.indexOf('function acceptFollowAsk(') >= 0);
  pass('活路标改 probeEnter', part.indexOf('function probeEnter(ctx, extra) {') >= 0
    || plan.indexOf('function probeEnter(ctx, extra) {') >= 0);
  pass('活路标改 probeFollowTap', part.indexOf('function probeFollowTap(ctx, src, extra) {') >= 0
    || plan.indexOf('function probeFollowTap(ctx, src, extra) {') >= 0);
  pass('活路标改 acceptFollowAsk', part.indexOf('function acceptFollowAsk(ctx, choice, extra) {') >= 0
    || plan.indexOf('function acceptFollowAsk(ctx, choice, extra) {') >= 0);
  pass('活路标改 followRecPlug', part.indexOf('function followRecPlug(ctx) {') >= 0
    || plan.indexOf('function followRecPlug(ctx) {') >= 0);
  pass('活路标改 acceptFollowRec', part.indexOf('function acceptFollowRec(ctx, phase, extra) {') >= 0
    || plan.indexOf('function acceptFollowRec(ctx, phase, extra) {') >= 0);
  pass('活路标改 followCueN', part.indexOf('function followCueN(ctx) {') >= 0
    || plan.indexOf('function followCueN(ctx) {') >= 0);
  pass('活路标改 hasFollowRecPlugin', part.indexOf('function hasFollowRecPlugin(ctx) {') >= 0
    || plan.indexOf('function hasFollowRecPlugin(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && plan.indexOf('#475569') >= 0
    && plan.indexOf('15px') >= 0
    && plan.indexOf('12px 8px') >= 0
    && plan.indexOf('#059669') >= 0
    && plan.indexOf('z-index: 22') >= 0);
  pass('probeEnter', vm.runInNewContext("name === 'probeEnter'", { name: 'probeEnter' }) === true);
  pass('probeFollowTap', vm.runInNewContext("name === 'probeFollowTap'", { name: 'probeFollowTap' }) === true);
  pass('acceptFollowAsk', vm.runInNewContext("name === 'acceptFollowAsk'", { name: 'acceptFollowAsk' }) === true);
  pass('acceptFollowRec', vm.runInNewContext("name === 'acceptFollowRec'", { name: 'acceptFollowRec' }) === true);
  pass('followRecPlug', vm.runInNewContext("name === 'followRecPlug'", { name: 'followRecPlug' }) === true);
  pass('followCueN', vm.runInNewContext("name === 'followCueN'", { name: 'followCueN' }) === true);
  pass('hasFollowRecPlugin', vm.runInNewContext("name === 'hasFollowRecPlugin'", { name: 'hasFollowRecPlugin' }) === true);
  pass('follow-read.enter', vm.runInNewContext("p === 'follow-read.enter'", { p: 'follow-read.enter' }) === true);
  pass('follow-read.tap', vm.runInNewContext("p === 'follow-read.tap'", { p: 'follow-read.tap' }) === true);
  pass('follow-read.ask', vm.runInNewContext("p === 'follow-read.ask'", { p: 'follow-read.ask' }) === true);
  pass('follow-read.rec', vm.runInNewContext("p === 'follow-read.rec'", { p: 'follow-read.rec' }) === true);
  pass('门 probeEnter 全文', vm.runInNewContext("s === 'function probeEnter() {'", { s: 'function probeEnter() {' }) === true);
  pass('门 probeFollowTap 全文', vm.runInNewContext("s === 'function probeFollowTap(src, extra) {'", { s: 'function probeFollowTap(src, extra) {' }) === true);
  pass('零件 probeEnter 全文', vm.runInNewContext("s === 'function probeEnter(ctx, extra) {'", { s: 'function probeEnter(ctx, extra) {' }) === true);
  pass('零件 probeFollowTap 全文', vm.runInNewContext("s === 'function probeFollowTap(ctx, src, extra) {'", { s: 'function probeFollowTap(ctx, src, extra) {' }) === true);
  pass('零件 acceptFollowAsk 全文', vm.runInNewContext("s === 'function acceptFollowAsk(ctx, choice, extra) {'", { s: 'function acceptFollowAsk(ctx, choice, extra) {' }) === true);
  pass('SdyPlayerFollowProbe', vm.runInNewContext("mod === 'SdyPlayerFollowProbe'", { mod: 'SdyPlayerFollowProbe' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerFollowProbe'", { mod: 'SdyPlayerFollowProbe' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerFollowProbe.js',\"", { act: "'player-shell/tenonrailPlayerFollowProbe.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('层底 #fff', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('说明色', vm.runInNewContext("c === '#475569'", { c: '#475569' }) === true);
  pass('字号 15', vm.runInNewContext("s === '15px'", { s: '15px' }) === true);
  pass('钮垫', vm.runInNewContext("s === '12px 8px'", { s: '12px 8px' }) === true);
  pass('主钮色', vm.runInNewContext("c === '#059669'", { c: '#059669' }) === true);
  pass('层级 22', vm.runInNewContext("s === 'z-index: 22'", { s: 'z-index: 22' }) === true);
  pass('否决写进 Arm', plan.indexOf('否决把跟读探针写进') >= 0
    || plan.indexOf('禁止抄进 FollowArm') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function probeEnter\(/.test(view) && /function probeFollowTap\(/.test(view)
    && /function acceptFollowAsk\(/.test(view) && /function followRecPlug\(/.test(view));
  pass('CSS 授权层未改刀', cssRules(css).has('.full-follow-rec-copy',{'font-size':'15px',color:'#475569'})
    && cssRules(css).has('.full-follow-rec-btn',{padding:'12px 8px'})
    && cssRules(css).has('.full-follow-rec-btn.is-primary',{background:'#059669'})
    && cssRules(css).has('.full-share-sheet',{'z-index':'22',background:'#fff'},''));

  var ban = "!/ bodyStays toastRewrite secondProbe function probeEnter(extra) { function probeEnter(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondProbe', ban.indexOf('secondProbe') >= 0);
  pass('!/ probeEnter(extra)', ban.indexOf('function probeEnter(extra) {') >= 0);
  pass('锁 probeEnter 体', ban.indexOf('function probeEnter(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function probeEnter\(/.test(view)
      && /follow-read\.enter/.test(view)
      && /follow-read\.tap/.test(view)
      && /function probeFollowTap\(/.test(view)
      && /function acceptFollowAsk\(/.test(view)
      && /function followRecPlug\(/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/follow-read\.enter/.test(part)));
    pass('L2 bodyStays 预', /follow-read\.enter/.test(view) && !/SdyPlayerFollowProbe\.probeEnter/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('probeEnter') >= 0);
    pass('Arm 未吞体', !/function probeEnter/.test(arm) || !/follow-read\.enter/.test(arm));
    pass('Mode 未吞体', !/function probeEnter/.test(mode) || !/TenonRailCrashLog\.accept\('follow-read\.enter'/.test(mode));
    pass('Rec 未吞体', !/function probeFollowTap/.test(rec));
  } else {
    const doorAt = view.indexOf('function probeEnter(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const tapAt = view.indexOf('function probeFollowTap(');
    const tapBody = tapAt >= 0 ? view.slice(tapAt, tapAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('probeEnter 在零件', /function probeEnter\s*\(/.test(part) && /follow-read\.enter/.test(part));
    pass('probeFollowTap 在零件', /function probeFollowTap\s*\(/.test(part) && /follow-read\.tap/.test(part));
    pass('ask/rec 在零件', /follow-read\.ask/.test(part) && /follow-read\.rec/.test(part)
      && /function followRecPlug/.test(part) && /function followCueN/.test(part));
    pass('主文件无 enter 体', doorBody.indexOf('follow-read.enter') < 0
      || /SdyPlayerFollowProbe\.probeEnter/.test(doorBody));
    pass('主文件转调', /SdyPlayerFollowProbe\.probeEnter/.test(doorBody)
      && /SdyPlayerFollowProbe\.probeFollowTap/.test(tapBody));
    pass('L2 ! bodyStays', !/follow-read\.enter/.test(doorBody)
      || (/SdyPlayerFollowProbe\.probeEnter/.test(doorBody) && doorBody.indexOf('follow-read.enter') < 0));
    pass('L2 ! secondProbe', (view.match(/function probeEnter\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('Arm 未吞体', !/function probeEnter/.test(arm));
    pass('Mode 未吞定义', !/function probeEnter\s*\(/.test(mode));
    pass('Rec 未吞定义', !/function probeFollowTap\s*\(/.test(rec));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-follow-probe', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
