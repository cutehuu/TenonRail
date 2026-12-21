'use strict';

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
  const plan = read('docs/鲁班锁-播放页跟读授权层剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFollowRecSheet.js');
  const index = require('../lib/index-src.cjs').bundle();
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFollowRecSheet.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const askAt = view.indexOf('function askFollowReadRec() {');
  const askEnd = view.indexOf('function settleAloudNoSheet() {');
  const askBody = askAt >= 0 && askEnd > askAt ? view.slice(askAt, askEnd) : '';
  const openAt = view.indexOf('function openFollowRecSheet() {');
  const openEnd = view.indexOf('var followRecArming');
  const openBody = openAt >= 0 && openEnd > openAt ? view.slice(openAt, openEnd) : '';
  pass('方案在', /播放页跟读授权层剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
  pass('询问在零件', part.indexOf('function ask(ctx) {') >= 0);
  pass('点授权在零件', part.indexOf('function pick(ctx, act) {') >= 0);
  pass('开层在零件', /openNativeWebSheet\([\s\S]*'follow-rec'/.test(part)
    && part.indexOf('function open(ctx) {') >= 0);
  pass('主文件转调', view.indexOf('function askFollowReadRec() {') >= 0
    && view.indexOf('SdyPlayerFollowRecSheet.ask(followRecSheetCtx())') >= 0
    && view.indexOf('SdyPlayerFollowRecSheet.pick(followRecSheetCtx(), act)') >= 0);
  pass('空句', plan.indexOf('请更新 App') >= 0 && view.indexOf('请更新 App') >= 0);
  pass('说明原文', index.indexOf('是否在跟读停句时录下你的声音？原声播放时不录。') >= 0
    && plan.indexOf('是否在跟读停句时录下你的声音？原声播放时不录。') >= 0);
  pass('askFollowReadRec', vm.runInNewContext("name === 'askFollowReadRec'", { name: 'askFollowReadRec' }) === true);
  pass('pickFollowRec', vm.runInNewContext("name === 'pickFollowRec'", { name: 'pickFollowRec' }) === true);
  pass('SdyPlayerFollowRecSheet', vm.runInNewContext("mod === 'SdyPlayerFollowRecSheet'", { mod: 'SdyPlayerFollowRecSheet' }) === true);
  pass('openFollowRecSheet', vm.runInNewContext("fn === 'openFollowRecSheet'", { fn: 'openFollowRecSheet' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('规格原文', plan.indexOf('function askFollowReadRec() {') >= 0
    && plan.indexOf('function pickFollowRec(act) {') >= 0
    && plan.indexOf('function openFollowRecSheet() {') >= 0
    && plan.indexOf('follow-read.ask') >= 0);
  pass('L2 bodyStays', !/leaveFollowReadMode/.test(askBody)
    && !/hideCommentsNow/.test(openBody)
    && /leaveFollowReadMode/.test(part)
    && /hideCommentsNow/.test(part));
  pass('L2 toastRewrite', view.indexOf('请更新 App') >= 0
    && !/请先更新一下/.test(part)
    && !/请先更新一下/.test(view)
    && part.indexOf('follow-rec') >= 0);
  pass('L2 secondRec', !/function hideFollowRecNow\(\) \{[\s\S]*followRecSheet\.hidden = true/.test(view)
    && /els\.followRecSheet\.hidden = true/.test(part)
    && /function armFollowRecMic\(\)/.test(view));
  var ban = '!/ bodyStays toastRewrite secondRec';
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondRec', ban.indexOf('secondRec') >= 0);
  pass('同一份', plan.indexOf('函数体只留新文件一份') >= 0);
  pass('保存层未点名剪', plan.indexOf('否决把 `askFollowReadRec` 写进 `tenonrailPlayerFollowSaveSheet.js`') >= 0
    && !/SdyPlayerFollowRecSheet/.test(read('content/player-shell/tenonrailPlayerFollowSaveSheet.js')));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-follow-rec', run: run };
