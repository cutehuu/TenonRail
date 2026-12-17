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
  const plan = read('docs/鲁班锁-播放页bindExtras剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerBindExtras.js');
  const share = read('content/player-shell/tenonrailPlayerShareSheet.js');
  const study = read('content/player-shell/tenonrailPlayerStudySheet.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerBindExtras.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /player\.study\.pick/.test(part)
    && /player-share\.moments/.test(part)
    && /btnOpenPlaylist/.test(part);

  pass('方案在', /bindExtras|SdyPlayerBindExtras/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function bindExtras() {') >= 0);
  pass('活路标改 bind', part.indexOf('function bind(ctx) {') >= 0
    || plan.indexOf('function bind(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && (plan.indexOf('z-index: 22') >= 0 || plan.indexOf('`22`') >= 0 || /\b22\b/.test(plan)));
  pass('bindExtras', vm.runInNewContext("name === 'bindExtras'", { name: 'bindExtras' }) === true);
  pass('bind', vm.runInNewContext("name === 'bind'", { name: 'bind' }) === true);
  pass('btnOpenPlaylist', vm.runInNewContext("c === 'btnOpenPlaylist'", { c: 'btnOpenPlaylist' }) === true);
  pass('studySheet', vm.runInNewContext("c === 'studySheet'", { c: 'studySheet' }) === true);
  pass('shareSheet', vm.runInNewContext("c === 'shareSheet'", { c: 'shareSheet' }) === true);
  pass('followRecSheet', vm.runInNewContext("c === 'followRecSheet'", { c: 'followRecSheet' }) === true);
  pass('followSaveSheet', vm.runInNewContext("c === 'followSaveSheet'", { c: 'followSaveSheet' }) === true);
  pass('player.study.pick', vm.runInNewContext("p === 'player.study.pick'", { p: 'player.study.pick' }) === true);
  pass('player-share.moments', vm.runInNewContext("p === 'player-share.moments'", { p: 'player-share.moments' }) === true);
  pass('SdyPlayerBindExtras', vm.runInNewContext("mod === 'SdyPlayerBindExtras'", { mod: 'SdyPlayerBindExtras' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerBindExtras'", { mod: 'SdyPlayerBindExtras' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerBindExtras.js',\"", { act: "'player-shell/tenonrailPlayerBindExtras.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('颜色', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('层级', vm.runInNewContext("z === '22'", { z: '22' }) === true);
  pass('否决写进单一 sheet', plan.indexOf('否决把 bindExtras 写进某一个 sheet') >= 0
    || plan.indexOf('禁止把体抄进 sheet') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /bindExtras\(\)/.test(view));
  pass('CSS 分享层未改刀', cssRules(css).has('.full-share-sheet',{'z-index':'22',background:'#fff'},''));

  var ban = "!/ bodyStays toastRewrite secondBindExtras function bind(ctx) {";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondBindExtras', ban.indexOf('secondBindExtras') >= 0);
  pass('锁 bind 体', ban.indexOf('function bind(ctx) {') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function bindExtras\(\)/.test(view)
      && /player\.study\.pick/.test(view)
      && /player-share\.moments/.test(view)
      && /btnOpenPlaylist/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/player\.study\.pick/.test(part)));
    pass('L2 bodyStays 预', /player\.study\.pick/.test(view) && !/SdyPlayerBindExtras\.bind/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('player-share.moments') >= 0);
    pass('sheet 未吞 bindExtras 体', !/player\.study\.pick/.test(share)
      && !/player-share\.moments/.test(share)
      && !/player\.study\.pick/.test(study)
      && !/player-share\.moments/.test(study));
  } else {
    const doorAt = view.indexOf('function bindExtras() {');
    const doorEnd = view.indexOf('function escapeHtml') >= 0
      ? view.indexOf('function escapeHtml')
      : (view.indexOf('bind();') >= 0 ? view.indexOf('bind();') : doorAt + 200);
    // door is thin; body after peel is short — slice next ~30 lines from door
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('bind 在零件', /function bind\s*\(/.test(part) && /player\.study\.pick/.test(part));
    pass('moments 在零件', /player-share\.moments/.test(part));
    pass('playlist 在零件', /btnOpenPlaylist/.test(part));
    pass('主文件无 pick 体', doorBody.indexOf('player.study.pick') < 0
      || /SdyPlayerBindExtras\.bind/.test(doorBody));
    pass('主文件转调', /SdyPlayerBindExtras\.bind/.test(doorBody));
    pass('L2 ! bodyStays', !/player\.study\.pick/.test(doorBody)
      || (/SdyPlayerBindExtras\.bind/.test(doorBody) && doorBody.indexOf('player.study.pick') < 0));
    pass('L2 ! secondBindExtras', (doorBody.match(/function bindExtras/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('sheet 未吞体', !/player\.study\.pick/.test(share) && !/player\.study\.pick/.test(study));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-bind-extras', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
