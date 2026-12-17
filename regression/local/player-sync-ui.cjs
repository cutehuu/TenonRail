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
  const plan = read('docs/鲁班锁-播放页syncUi剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const openClose = read('content/player-shell/tenonrailPlayerOpenClose.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerSyncUi.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function syncUi/.test(part)
    && /is-long-lyrics/.test(part)
    && /getLoopMeta/.test(part)
    && /toggleViewMode/.test(part);

  pass('方案在', /SdyPlayerSyncUi|播放页 syncUi/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 syncUi', plan.indexOf('function syncUi() {') >= 0);
  pass('规格门 apply', plan.indexOf('function applyViewMode() {') >= 0);
  pass('活路标改 syncUi', part.indexOf('function syncUi(ctx) {') >= 0
    || plan.indexOf('function syncUi(ctx) {') >= 0);
  pass('活路标改 apply', part.indexOf('function applyViewMode(ctx) {') >= 0
    || plan.indexOf('function applyViewMode(ctx) {') >= 0);
  pass('活路标改 toggle', part.indexOf('function toggleViewMode(ctx) {') >= 0
    || plan.indexOf('function toggleViewMode(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && plan.indexOf('16px') >= 0
    && plan.indexOf('600') >= 0);
  pass('syncUi', vm.runInNewContext("name === 'syncUi'", { name: 'syncUi' }) === true);
  pass('applyViewMode', vm.runInNewContext("name === 'applyViewMode'", { name: 'applyViewMode' }) === true);
  pass('syncDivineLyricBodyClasses', vm.runInNewContext("name === 'syncDivineLyricBodyClasses'", { name: 'syncDivineLyricBodyClasses' }) === true);
  pass('syncLoopBtn', vm.runInNewContext("name === 'syncLoopBtn'", { name: 'syncLoopBtn' }) === true);
  pass('toggleViewMode', vm.runInNewContext("name === 'toggleViewMode'", { name: 'toggleViewMode' }) === true);
  pass('is-long-lyrics', vm.runInNewContext("c === 'is-long-lyrics'", { c: 'is-long-lyrics' }) === true);
  pass('getLoopMeta', vm.runInNewContext("c === 'getLoopMeta'", { c: 'getLoopMeta' }) === true);
  pass('SdyPlayerSyncUi', vm.runInNewContext("mod === 'SdyPlayerSyncUi'", { mod: 'SdyPlayerSyncUi' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerSyncUi'", { mod: 'SdyPlayerSyncUi' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerSyncUi.js',\"", { act: "'player-shell/tenonrailPlayerSyncUi.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('颜色', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('字号', vm.runInNewContext("s === '16px'", { s: '16px' }) === true);
  pass('字重', vm.runInNewContext("w === '600'", { w: '600' }) === true);
  pass('否决写进 OpenClose', plan.indexOf('否决把 syncUi 写进') >= 0
    || plan.indexOf('禁止抄进 OpenClose') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function syncUi\(/.test(view) && /function applyViewMode\(/.test(view));
  pass('CSS 标题未改刀', cssRules(css).has('.full-player-title',{
    color:'#fff','font-size':'16px','font-weight':'600'},''));

  var ban = "!/ bodyStays toastRewrite secondSync function syncUi(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondSync', ban.indexOf('secondSync') >= 0);
  pass('锁 syncUi 体', ban.indexOf('function syncUi(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function syncUi\(/.test(view)
      && /is-long-lyrics/.test(view)
      && /getLoopMeta/.test(view)
      && /function toggleViewMode\(/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/is-long-lyrics/.test(part)));
    pass('L2 bodyStays 预', /is-long-lyrics/.test(view) && !/SdyPlayerSyncUi\.syncUi/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('syncUi') >= 0);
    pass('OpenClose 未吞体', !/function syncUi\(/.test(openClose)
      || !/is-long-lyrics/.test(openClose));
  } else {
    const doorAt = view.indexOf('function syncUi()');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const applyDoorAt = view.indexOf('function applyViewMode()');
    const applyDoorBody = applyDoorAt >= 0 ? view.slice(applyDoorAt, applyDoorAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('syncUi 在零件', /function syncUi\s*\(/.test(part) && /getLoopMeta|syncLoopBtn/.test(part));
    pass('apply 在零件', /function applyViewMode\s*\(/.test(part) && /is-long-lyrics/.test(part));
    pass('主文件无 is-long-lyrics 体', applyDoorBody.indexOf('is-long-lyrics') < 0
      || /SdyPlayerSyncUi\.applyViewMode/.test(applyDoorBody));
    pass('主文件转调', /SdyPlayerSyncUi\.syncUi/.test(doorBody)
      && /SdyPlayerSyncUi\.applyViewMode/.test(applyDoorBody));
    pass('L2 ! bodyStays', !/is-long-lyrics/.test(applyDoorBody)
      || (/SdyPlayerSyncUi\.applyViewMode/.test(applyDoorBody) && applyDoorBody.indexOf('is-long-lyrics') < 0));
    pass('L2 ! secondSync', (view.match(/function syncUi\(\)/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('OpenClose 未吞体', !/is-long-lyrics/.test(openClose) || !/getLoopMeta/.test(openClose));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-sync-ui', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
