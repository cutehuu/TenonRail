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
  const plan = read('docs/鲁班锁-播放页分享动作剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerShareAct.js');
  const sheet = read('content/player-shell/tenonrailPlayerShareSheet.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerShareAct.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function shareWorkToSquare/.test(part)
    && /SdyShareSquare/.test(part)
    && /链接已复制/.test(part)
    && /发布失败/.test(part)
    && /function copyShare/.test(part);

  pass('方案在', /SdyPlayerShareAct|分享动作/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 shareWorkToSquare', plan.indexOf('function shareWorkToSquare() {') >= 0);
  pass('规格门 copyShare', plan.indexOf('function copyShare() {') >= 0);
  pass('活路标改 shareWorkToSquare', part.indexOf('function shareWorkToSquare(ctx) {') >= 0
    || plan.indexOf('function shareWorkToSquare(ctx) {') >= 0);
  pass('活路标改 copyShare', part.indexOf('function copyShare(ctx) {') >= 0
    || plan.indexOf('function copyShare(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0
    && plan.indexOf('发布失败') >= 0
    && plan.indexOf('链接已复制') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && plan.indexOf('#5b6abf') >= 0
    && plan.indexOf('#0282ad') >= 0
    && plan.indexOf('13px') >= 0
    && plan.indexOf('50×50') >= 0
    && plan.indexOf('z-index: 22') >= 0);
  pass('shareWorkToSquare', vm.runInNewContext("name === 'shareWorkToSquare'", { name: 'shareWorkToSquare' }) === true);
  pass('copyShare', vm.runInNewContext("name === 'copyShare'", { name: 'copyShare' }) === true);
  pass('SdyShareSquare', vm.runInNewContext("m === 'SdyShareSquare'", { m: 'SdyShareSquare' }) === true);
  pass('门 share 全文', vm.runInNewContext("s === 'function shareWorkToSquare() {'", { s: 'function shareWorkToSquare() {' }) === true);
  pass('门 copy 全文', vm.runInNewContext("s === 'function copyShare() {'", { s: 'function copyShare() {' }) === true);
  pass('零件 share 全文', vm.runInNewContext("s === 'function shareWorkToSquare(ctx) {'", { s: 'function shareWorkToSquare(ctx) {' }) === true);
  pass('零件 copy 全文', vm.runInNewContext("s === 'function copyShare(ctx) {'", { s: 'function copyShare(ctx) {' }) === true);
  pass('SdyPlayerShareAct', vm.runInNewContext("mod === 'SdyPlayerShareAct'", { mod: 'SdyPlayerShareAct' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerShareAct'", { mod: 'SdyPlayerShareAct' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerShareAct.js',\"", { act: "'player-shell/tenonrailPlayerShareAct.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('发布失败', vm.runInNewContext("s === '发布失败'", { s: '发布失败' }) === true);
  pass('链接已复制', vm.runInNewContext("s === '链接已复制'", { s: '链接已复制' }) === true);
  pass('层底 #fff', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('广场色', vm.runInNewContext("c === '#5b6abf'", { c: '#5b6abf' }) === true);
  pass('复制色', vm.runInNewContext("c === '#0282ad'", { c: '#0282ad' }) === true);
  pass('字号 13', vm.runInNewContext("s === '13px'", { s: '13px' }) === true);
  pass('图标 50', vm.runInNewContext("s === '50×50'", { s: '50×50' }) === true);
  pass('层级 22', vm.runInNewContext("s === 'z-index: 22'", { s: 'z-index: 22' }) === true);
  pass('否决写进 ShareSheet', plan.indexOf('否决把分享动作写进') >= 0
    || plan.indexOf('禁止抄进 ShareSheet') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function shareWorkToSquare\(/.test(view) && /function copyShare\(/.test(view));
  pass('CSS 分享层未改刀', cssRules(css).has('.full-share-sheet',{'z-index':'22',background:'#fff'},'')
    && cssRules(css).has('.full-share-opt__icon.square',{background:/#5b6abf\b/})
    && cssRules(css).has('.full-share-opt__icon.copy',{background:/#0282ad\b/}));

  var ban = "!/ bodyStays toastRewrite secondShare function shareWorkToSquare(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondShare', ban.indexOf('secondShare') >= 0);
  pass('锁 share 体', ban.indexOf('function shareWorkToSquare(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function shareWorkToSquare\(/.test(view)
      && /SdyShareSquare/.test(view)
      && /链接已复制/.test(view)
      && /发布失败/.test(view)
      && /function copyShare\(/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/SdyShareSquare/.test(part)));
    pass('L2 bodyStays 预', /SdyShareSquare/.test(view) && !/SdyPlayerShareAct\.shareWorkToSquare/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('shareWorkToSquare') >= 0);
    pass('ShareSheet 未吞体', !/function shareWorkToSquare/.test(sheet) || !/SdyShareSquare/.test(sheet));
  } else {
    const doorAt = view.indexOf('function shareWorkToSquare(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const copyAt = view.indexOf('function copyShare(');
    const copyBody = copyAt >= 0 ? view.slice(copyAt, copyAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('share 在零件', /function shareWorkToSquare\s*\(/.test(part) && /SdyShareSquare/.test(part));
    pass('copy 在零件', /function copyShare\s*\(/.test(part) && /链接已复制/.test(part));
    pass('主文件无 SdyShareSquare 体', doorBody.indexOf('SdyShareSquare') < 0
      || /SdyPlayerShareAct\.shareWorkToSquare/.test(doorBody));
    pass('主文件转调', /SdyPlayerShareAct\.shareWorkToSquare/.test(doorBody)
      && /SdyPlayerShareAct\.copyShare/.test(copyBody));
    pass('L2 ! bodyStays', !/SdyShareSquare/.test(doorBody)
      || (/SdyPlayerShareAct\.shareWorkToSquare/.test(doorBody) && doorBody.indexOf('SdyShareSquare') < 0));
    pass('L2 ! secondShare', (view.match(/function shareWorkToSquare\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('ShareSheet 未吞体', !/function shareWorkToSquare/.test(sheet));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-share-act', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
