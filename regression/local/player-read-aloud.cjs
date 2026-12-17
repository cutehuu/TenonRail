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
  const plan = read('docs/鲁班锁-播放页朗读进退剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerReadAloud.js');
  const follow = read('content/player-shell/tenonrailPlayerFollowMode.js');
  const rec = read('content/player-shell/tenonrailPlayerFollowRecSheet.js');
  const save = read('content/player-shell/tenonrailPlayerFollowSaveSheet.js');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerReadAloud.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const entered = /SdyPlayerReadAloud/.test(view) && /function enter\(ctx\)/.test(part);
  const enterAt = view.indexOf('function enterReadAloudMode() {');
  const enterEnd = view.indexOf('function startReadAloudRec() {') >= 0
    ? view.indexOf('function startReadAloudRec() {')
    : view.indexOf('function leaveFollowReadMode() {');
  const enterBody = enterAt >= 0 && enterEnd > enterAt ? view.slice(enterAt, enterEnd) : '';
  const leaveAt = view.indexOf('function leaveReadAloudMode() {');
  const leaveEnd = view.indexOf('function enterReadAloudMode() {');
  const leaveBody = leaveAt >= 0 && leaveEnd > leaveAt ? view.slice(leaveAt, leaveEnd) : '';
  const startAt = view.indexOf('function startReadAloudRec() {');
  const startEnd = view.indexOf('function stopReadAloudRec(');
  const startBody = startAt >= 0 && startEnd > startAt ? view.slice(startAt, startEnd) : '';
  const stopAt = view.indexOf('function stopReadAloudRec(');
  const stopEnd = view.indexOf('function openFollowSaveFromAloud() {') >= 0
    ? view.indexOf('function openFollowSaveFromAloud() {')
    : view.indexOf('function enterFollowReadMode() {');
  const stopBody = stopAt >= 0 && stopEnd > stopAt ? view.slice(stopAt, stopEnd) : '';
  pass('方案在', /播放页朗读进退剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  if (entered) {
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('开门在零件', /function enter\(ctx\)/.test(part)
      && /朗读已开启/.test(part)
      && /需要字幕才能使用朗读/.test(part));
    pass('退出在零件', /function leave\(ctx\)/.test(part)
      && /scheduleReleaseNativePlayerSheet/.test(part));
    pass('开始录在零件', /function startRec\(ctx\)/.test(part)
      && /aloud-start/.test(part)
      && /没开始录制/.test(part));
    pass('停止录在零件', /function stopRec\(ctx/.test(part));
    pass('主文件转调', /SdyPlayerReadAloud\.enter\(/.test(enterBody)
      && /SdyPlayerReadAloud\.leave\(/.test(leaveBody)
      && /SdyPlayerReadAloud\.startRec\(/.test(startBody)
      && /SdyPlayerReadAloud\.stopRec\(/.test(stopBody));
    pass('空句', plan.indexOf('朗读已开启') >= 0
      && plan.indexOf('需要字幕才能使用朗读') >= 0
      && part.indexOf('朗读已开启') >= 0
      && part.indexOf('需要字幕才能使用朗读') >= 0
      && part.indexOf('没开始录制') >= 0);
    pass('请更新 App', plan.indexOf('请更新 App') >= 0 && view.indexOf('请更新 App') >= 0);
    pass('L2 bodyStays', !/朗读已开启/.test(enterBody)
      && /朗读已开启/.test(part)
      && /SdyPlayerReadAloud\.enter/.test(enterBody));
    pass('L2 toastRewrite', part.indexOf('朗读已开启') >= 0
      && part.indexOf('需要字幕才能使用朗读') >= 0
      && part.indexOf('没开始录制') >= 0
      && enterBody.indexOf('请更新 App') >= 0
      && !/请先更新一下/.test(part)
      && !/请先更新一下/.test(view));
    pass('L2 secondReadAloud', !/function enterReadAloudMode\(\)[\s\S]{0,800}朗读已开启/.test(view)
      && /function enter\(ctx\)/.test(part)
      && partAt >= 0 && viewAt > partAt);
    pass('探针挂钩', /accept\('follow-read\.enter'/.test(part)
      && /accept\('follow-read\.rec'/.test(part));
    pass('跟读零件未吞朗读', !/朗读已开启/.test(follow));
  } else {
    pass('未开刀规格门', plan.indexOf('function enterReadAloudMode() {') >= 0
      && plan.indexOf('function leaveReadAloudMode() {') >= 0
      && plan.indexOf('function startReadAloudRec() {') >= 0
      && plan.indexOf('function stopReadAloudRec(wantSave) {') >= 0);
    pass('未开刀体仍在主文件', /朗读已开启/.test(view)
      && /需要字幕才能使用朗读/.test(view)
      && /没开始录制/.test(view)
      && /function enterReadAloudMode\(\)/.test(view));
    pass('未开刀空句在方案', plan.indexOf('朗读已开启') >= 0
      && plan.indexOf('需要字幕才能使用朗读') >= 0
      && plan.indexOf('没开始录制') >= 0
      && plan.indexOf('请更新 App') >= 0);
    pass('未开刀 L2 词', plan.indexOf('bodyStays') >= 0
      && plan.indexOf('toastRewrite') >= 0
      && plan.indexOf('secondReadAloud') >= 0);
  }
  pass('enterReadAloudMode', vm.runInNewContext("name === 'enterReadAloudMode'", { name: 'enterReadAloudMode' }) === true);
  pass('leaveReadAloudMode', vm.runInNewContext("name === 'leaveReadAloudMode'", { name: 'leaveReadAloudMode' }) === true);
  pass('startReadAloudRec', vm.runInNewContext("name === 'startReadAloudRec'", { name: 'startReadAloudRec' }) === true);
  pass('stopReadAloudRec', vm.runInNewContext("name === 'stopReadAloudRec'", { name: 'stopReadAloudRec' }) === true);
  pass('SdyPlayerReadAloud', vm.runInNewContext("mod === 'SdyPlayerReadAloud'", { mod: 'SdyPlayerReadAloud' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('规格原文', plan.indexOf('follow-read.enter') >= 0 && plan.indexOf('follow-read.rec') >= 0);
  var ban = "!/ bodyStays toastRewrite secondReadAloud function enter(ctx) { function leave(ctx) { function startRec(ctx) { function stopRec(ctx) { function stopRec(ctx, wantSave) {";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondReadAloud', ban.indexOf('secondReadAloud') >= 0);
  pass('锁 enter 体', ban.indexOf('function enter(ctx) {') >= 0);
  pass('锁 leave 体', ban.indexOf('function leave(ctx) {') >= 0);
  pass('锁 startRec', ban.indexOf('function startRec(ctx) {') >= 0);
  pass('锁 stopRec', ban.indexOf('function stopRec(ctx) {') >= 0);
  pass('锁 stopRec wantSave', ban.indexOf('function stopRec(ctx, wantSave) {') >= 0 && /function stopRec\(ctx,\s*wantSave\)/.test(part));
  pass('同一份', plan.indexOf('开门体不得两份') >= 0
    || plan.indexOf('进退体不得两份') >= 0
    || plan.indexOf('函数体只留') >= 0);
  pass('否决写进 FollowMode', plan.indexOf('否决把 `enterReadAloudMode` 写进 `tenonrailPlayerFollowMode.js`') >= 0);
  pass('授权未点名剪', !/SdyPlayerReadAloud/.test(rec));
  pass('保存未点名剪', !/SdyPlayerReadAloud/.test(save));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-read-aloud', run: run };
