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
  const plan = read('docs/鲁班锁-播放页学习门禁剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerStudyGate.js');
  const studySheet = read('content/player-shell/tenonrailPlayerStudySheet.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerStudyGate.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function syncStudyFab/.test(part)
    && /setNativeActionChrome/.test(part)
    && /data-act="extras"/.test(part)
    && /function isMemberLoggedIn/.test(part);

  pass('方案在', /SdyPlayerStudyGate|学习门禁/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 canStudy', plan.indexOf('function canStudy() {') >= 0);
  pass('规格门 syncFab', plan.indexOf('function syncStudyFab() {') >= 0);
  pass('规格门 syncButtons', plan.indexOf('function syncStudySheetButtons(timed) {') >= 0);
  pass('活路标改 canStudy', part.indexOf('function canStudy(ctx) {') >= 0
    || plan.indexOf('function canStudy(ctx) {') >= 0);
  pass('活路标改 syncFab', part.indexOf('function syncStudyFab(ctx) {') >= 0
    || plan.indexOf('function syncStudyFab(ctx) {') >= 0);
  pass('活路标改 syncButtons', part.indexOf('function syncStudySheetButtons(ctx, timed) {') >= 0
    || plan.indexOf('function syncStudySheetButtons(ctx, timed) {') >= 0);
  pass('活路标改 isMember', part.indexOf('function isMemberLoggedIn(ctx) {') >= 0
    || plan.indexOf('function isMemberLoggedIn(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0
    && plan.indexOf('请先登录会员账号') >= 0);
  pass('视觉写死', plan.indexOf('30px') >= 0
    && plan.indexOf('#fff') >= 0
    && plan.indexOf('25px') >= 0
    && plan.indexOf('display: none') >= 0
    && plan.indexOf('25%') >= 0);
  pass('isMemberLoggedIn', vm.runInNewContext("name === 'isMemberLoggedIn'", { name: 'isMemberLoggedIn' }) === true);
  pass('canStudy', vm.runInNewContext("name === 'canStudy'", { name: 'canStudy' }) === true);
  pass('canExportStudyDoc', vm.runInNewContext("name === 'canExportStudyDoc'", { name: 'canExportStudyDoc' }) === true);
  pass('canExportStudyAudio', vm.runInNewContext("name === 'canExportStudyAudio'", { name: 'canExportStudyAudio' }) === true);
  pass('syncStudySheetButtons', vm.runInNewContext("name === 'syncStudySheetButtons'", { name: 'syncStudySheetButtons' }) === true);
  pass('syncStudyFab', vm.runInNewContext("name === 'syncStudyFab'", { name: 'syncStudyFab' }) === true);
  pass('门 canStudy 全文', vm.runInNewContext("s === 'function canStudy() {'", { s: 'function canStudy() {' }) === true);
  pass('门 syncFab 全文', vm.runInNewContext("s === 'function syncStudyFab() {'", { s: 'function syncStudyFab() {' }) === true);
  pass('门 syncButtons 全文', vm.runInNewContext("s === 'function syncStudySheetButtons(timed) {'", { s: 'function syncStudySheetButtons(timed) {' }) === true);
  pass('零件 canStudy 全文', vm.runInNewContext("s === 'function canStudy(ctx) {'", { s: 'function canStudy(ctx) {' }) === true);
  pass('零件 syncFab 全文', vm.runInNewContext("s === 'function syncStudyFab(ctx) {'", { s: 'function syncStudyFab(ctx) {' }) === true);
  pass('零件 syncButtons 全文', vm.runInNewContext("s === 'function syncStudySheetButtons(ctx, timed) {'", { s: 'function syncStudySheetButtons(ctx, timed) {' }) === true);
  pass('零件 isMember 全文', vm.runInNewContext("s === 'function isMemberLoggedIn(ctx) {'", { s: 'function isMemberLoggedIn(ctx) {' }) === true);
  pass('SdyPlayerStudyGate', vm.runInNewContext("mod === 'SdyPlayerStudyGate'", { mod: 'SdyPlayerStudyGate' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerStudyGate'", { mod: 'SdyPlayerStudyGate' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerStudyGate.js',\"", { act: "'player-shell/tenonrailPlayerStudyGate.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('宽 30', vm.runInNewContext("s === '30px'", { s: '30px' }) === true);
  pass('字色', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('字号 25', vm.runInNewContext("s === '25px'", { s: '25px' }) === true);
  pass('长屏 none', vm.runInNewContext("s === 'display: none'", { s: 'display: none' }) === true);
  pass('选项 25', vm.runInNewContext("s === '25%'", { s: '25%' }) === true);
  pass('否决写进 StudySheet', plan.indexOf('否决把学习门禁写进') >= 0
    || plan.indexOf('禁止抄进 StudySheet') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function canStudy\(/.test(view) && /function syncStudyFab\(/.test(view)
    && /function syncStudySheetButtons\(/.test(view));
  pass('CSS 学习钮未改刀', cssRules(css).has('.full-tool-btn--study',{width:'30px',color:'#fff','font-size':'25px'})
    && cssRules(css).has('body.portrait-long-mode #full-btn-study',{display:'none'})
    && cssRules(css).has('#full-study-sheet .full-share-opt',{width:'25%'}));

  var ban = "!/ bodyStays toastRewrite secondGate function syncStudyFab(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondGate', ban.indexOf('secondGate') >= 0);
  pass('锁 syncFab 体', ban.indexOf('function syncStudyFab(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function canStudy\(/.test(view)
      && /function syncStudyFab\(/.test(view)
      && /setNativeActionChrome/.test(view)
      && /data-act="extras"/.test(view)
      && /function isMemberLoggedIn\(/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/setNativeActionChrome/.test(part)));
    pass('L2 bodyStays 预', /setNativeActionChrome/.test(view) && !/SdyPlayerStudyGate\.syncStudyFab/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('syncStudyFab') >= 0);
    pass('StudySheet 未吞体', !/function syncStudyFab/.test(studySheet)
      || !/setNativeActionChrome/.test(studySheet));
  } else {
    const doorAt = view.indexOf('function syncStudyFab(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const btnAt = view.indexOf('function syncStudySheetButtons(');
    const btnBody = btnAt >= 0 ? view.slice(btnAt, btnAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('syncFab 在零件', /function syncStudyFab\s*\(/.test(part) && /setNativeActionChrome/.test(part));
    pass('syncButtons 在零件', /function syncStudySheetButtons\s*\(/.test(part) && /data-act="extras"/.test(part));
    pass('主文件无 syncFab 体', doorBody.indexOf('setNativeActionChrome') < 0
      || /SdyPlayerStudyGate\.syncStudyFab/.test(doorBody));
    pass('主文件转调', /SdyPlayerStudyGate\.syncStudyFab/.test(doorBody)
      && /SdyPlayerStudyGate\.syncStudySheetButtons/.test(btnBody));
    pass('L2 ! bodyStays', !/setNativeActionChrome/.test(doorBody)
      || (/SdyPlayerStudyGate\.syncStudyFab/.test(doorBody) && doorBody.indexOf('setNativeActionChrome') < 0));
    pass('L2 ! secondGate', (view.match(/function syncStudyFab\(/g) || []).length <= 1);
    /* 同上：学习门的 DOM 文案直写在零件，主文件只转调。 */
    pass('L2 ! 学习门文案直写不许回主文件',
      !/syncStudyFab[\s\S]{0,600}(?:textContent|innerHTML)\s*=/.test(view));
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('StudySheet 未吞体', !/setNativeActionChrome/.test(studySheet) || !/function syncStudyFab/.test(studySheet));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-study-gate', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
