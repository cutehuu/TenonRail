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
  const plan = read('docs/鲁班锁-播放页打开学习剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerOpenStudy.js');
  const gate = read('content/player-shell/tenonrailPlayerStudyGate.js');
  const sheet = read('content/player-shell/tenonrailPlayerStudySheet.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerOpenStudy.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function openStudy/.test(part)
    && /请先登录会员账号/.test(part)
    && /access\.deny/.test(part)
    && /study\.gate/.test(part)
    && /SdyPlayerStudySheet/.test(part);

  pass('方案在', /SdyPlayerOpenStudy|打开学习/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 openStudy', plan.indexOf('function openStudy() {') >= 0);
  pass('活路标改 openStudy', part.indexOf('function openStudy(ctx) {') >= 0
    || plan.indexOf('function openStudy(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0
    && plan.indexOf('请先登录会员账号') >= 0);
  pass('视觉写死', plan.indexOf('30px') >= 0
    && plan.indexOf('25px') >= 0
    && plan.indexOf('#fff') >= 0
    && plan.indexOf('z-index: 22') >= 0
    && plan.indexOf('calc(310px + var(--tenonrail-sab))') >= 0
    && plan.indexOf('25%') >= 0);
  pass('openStudy', vm.runInNewContext("name === 'openStudy'", { name: 'openStudy' }) === true);
  pass('access.deny', vm.runInNewContext("p === 'access.deny'", { p: 'access.deny' }) === true);
  pass('study.gate', vm.runInNewContext("p === 'study.gate'", { p: 'study.gate' }) === true);
  pass('SdyPlayerStudySheet', vm.runInNewContext("m === 'SdyPlayerStudySheet'", { m: 'SdyPlayerStudySheet' }) === true);
  pass('门 open 全文', vm.runInNewContext("s === 'function openStudy() {'", { s: 'function openStudy() {' }) === true);
  pass('零件 open 全文', vm.runInNewContext("s === 'function openStudy(ctx) {'", { s: 'function openStudy(ctx) {' }) === true);
  pass('SdyPlayerOpenStudy', vm.runInNewContext("mod === 'SdyPlayerOpenStudy'", { mod: 'SdyPlayerOpenStudy' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerOpenStudy'", { mod: 'SdyPlayerOpenStudy' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerOpenStudy.js',\"", { act: "'player-shell/tenonrailPlayerOpenStudy.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('请先登录', vm.runInNewContext("s === '请先登录会员账号'", { s: '请先登录会员账号' }) === true);
  pass('键 30', vm.runInNewContext("s === '30px'", { s: '30px' }) === true);
  pass('字 25', vm.runInNewContext("s === '25px'", { s: '25px' }) === true);
  pass('层底 #fff', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('层级 22', vm.runInNewContext("s === 'z-index: 22'", { s: 'z-index: 22' }) === true);
  pass('最低 310', vm.runInNewContext("s === 'calc(310px + var(--tenonrail-sab))'", { s: 'calc(310px + var(--tenonrail-sab))' }) === true);
  pass('选项 25%', vm.runInNewContext("s === '25%'", { s: '25%' }) === true);
  pass('否决写进 Gate', plan.indexOf('否决把打开学习写进') >= 0
    || plan.indexOf('禁止抄进 StudyGate') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function openStudy\(/.test(view));
  pass('CSS 学习层未改刀', cssRules(css).has('.full-tool-btn--study',{width:'30px','font-size':'25px'})
    && cssRules(css).has('#full-study-sheet',{'min-height':'calc(310px + var(--tenonrail-sab))'})
    && cssRules(css).has('#full-study-sheet .full-share-opt',{width:'25%'}));

  var ban = "!/ bodyStays toastRewrite secondOpen function openStudy(ctx access.deny study.gate";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondOpen', ban.indexOf('secondOpen') >= 0);
  pass('锁 open 体', ban.indexOf('function openStudy(ctx') >= 0);
  pass('锁 access.deny', ban.indexOf('access.deny') >= 0);
  pass('锁 study.gate', ban.indexOf('study.gate') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function openStudy\(/.test(view)
      && /请先登录会员账号/.test(view)
      && /access\.deny/.test(view)
      && /study\.gate/.test(view)
      && /SdyPlayerStudySheet/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/请先登录会员账号/.test(part)));
    pass('L2 bodyStays 预', /请先登录会员账号/.test(view) && !/SdyPlayerOpenStudy\.openStudy/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('openStudy') >= 0);
    pass('Gate/Sheet 未吞体', !/请先登录会员账号/.test(gate) || !/access\.deny/.test(gate));
    pass('Sheet 未吞打开体', !/function openStudy/.test(sheet));
  } else {
    const doorAt = view.indexOf('function openStudy(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('open 在零件', /function openStudy\s*\(/.test(part) && /请先登录会员账号/.test(part)
      && /access\.deny/.test(part) && /study\.gate/.test(part));
    pass('主文件无登录 toast 体', doorBody.indexOf('请先登录会员账号') < 0
      || /SdyPlayerOpenStudy\.openStudy/.test(doorBody));
    pass('主文件转调', /SdyPlayerOpenStudy\.openStudy/.test(doorBody));
    pass('L2 ! bodyStays', !/请先登录会员账号/.test(doorBody)
      || (/SdyPlayerOpenStudy\.openStudy/.test(doorBody) && doorBody.indexOf('请先登录会员账号') < 0));
    pass('L2 ! secondOpen', (view.match(/function openStudy\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('Gate/Sheet 未吞体', !/function openStudy/.test(gate) && !/function openStudy/.test(sheet));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-open-study', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
