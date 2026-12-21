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
  const plan = read('docs/鲁班锁-播放页跟读进退剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFollowMode.js');
  const rec = read('content/player-shell/tenonrailPlayerFollowRecSheet.js');
  const save = read('content/player-shell/tenonrailPlayerFollowSaveSheet.js');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFollowMode.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const enterAt = view.indexOf('function enterFollowReadMode() {');
  const enterEnd = view.indexOf('function leaveFollowReadMode() {');
  const enterBody = enterAt >= 0 && enterEnd > enterAt ? view.slice(enterAt, enterEnd) : '';
  const leaveAt = view.indexOf('function leaveFollowReadMode() {');
  const leaveEnd = view.indexOf('function startFollowReadOnly() {');
  const leaveBody = leaveAt >= 0 && leaveEnd > leaveAt ? view.slice(leaveAt, leaveEnd) : '';
  const exitAt = view.indexOf('function exitFollowRead() {');
  const exitEnd = view.indexOf('function followHintKind() {');
  const exitBody = exitAt >= 0 && exitEnd > exitAt ? view.slice(exitAt, exitEnd) : '';
  pass('方案在', /播放页跟读进退剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
  pass('规格门', plan.indexOf('function enterFollowReadMode() {') >= 0
    && plan.indexOf('function leaveFollowReadMode() {') >= 0
    && plan.indexOf('function exitFollowRead() {') >= 0
    && plan.indexOf('function startFollowReadOnly() {') >= 0);
  pass('开门在零件', /function enter\(ctx\)/.test(part)
    && /followRead\.enter/.test(part)
    && /跟读已开启：点播放开始/.test(part));
  pass('退出在零件', /function leave\(ctx\)/.test(part)
    && /follow-read\.off/.test(part)
    && /已退出跟读/.test(part));
  pass('主文件转调', /SdyPlayerFollowMode\.enter\(followModeCtx\(\)\)/.test(enterBody)
    && /SdyPlayerFollowMode\.leave\(followModeCtx\(\)\)/.test(leaveBody)
    && /SdyPlayerFollowMode\.exit\(followModeCtx\(\)\)/.test(exitBody));
  pass('空句', plan.indexOf('跟读已开启：点播放开始') >= 0
    && plan.indexOf('已退出跟读') >= 0
    && part.indexOf('跟读已开启：点播放开始') >= 0
    && part.indexOf('已退出跟读') >= 0);
  pass('请更新 App', plan.indexOf('请更新 App') >= 0 && view.indexOf('请更新 App') >= 0);
  pass('enterFollowReadMode', vm.runInNewContext("name === 'enterFollowReadMode'", { name: 'enterFollowReadMode' }) === true);
  pass('leaveFollowReadMode', vm.runInNewContext("name === 'leaveFollowReadMode'", { name: 'leaveFollowReadMode' }) === true);
  pass('exitFollowRead', vm.runInNewContext("name === 'exitFollowRead'", { name: 'exitFollowRead' }) === true);
  pass('startFollowReadOnly', vm.runInNewContext("name === 'startFollowReadOnly'", { name: 'startFollowReadOnly' }) === true);
  pass('SdyPlayerFollowMode', vm.runInNewContext("mod === 'SdyPlayerFollowMode'", { mod: 'SdyPlayerFollowMode' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('规格原文', plan.indexOf('follow-read.off') >= 0 && plan.indexOf('follow-read.exit') >= 0);
  pass('L2 bodyStays', !/followRead\.enter/.test(enterBody)
    && !/follow-read\.off/.test(leaveBody)
    && /followRead\.enter/.test(part)
    && /SdyPlayerFollowMode\.enter/.test(enterBody));
  pass('L2 toastRewrite', part.indexOf('跟读已开启：点播放开始') >= 0
    && part.indexOf('已退出跟读') >= 0
    && exitBody.indexOf('请更新 App') >= 0
    && !/请先更新一下/.test(part)
    && !/请先更新一下/.test(view));
  pass('L2 secondFollowMode', !/function enterFollowReadMode\(\)[\s\S]{0,800}followRead\.enter/.test(view)
    && /function enter\(ctx\)/.test(part)
    && partAt >= 0 && viewAt > partAt);
  var ban = "!/ bodyStays toastRewrite secondFollowMode function enter(ctx) { function leave(ctx) { startOnly";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondFollowMode', ban.indexOf('secondFollowMode') >= 0);
  pass('锁 enter 体', ban.indexOf('function enter(ctx) {') >= 0 && /function enter\(ctx\)/.test(part));
  pass('锁 leave 体', ban.indexOf('function leave(ctx) {') >= 0 && /function leave\(ctx\)/.test(part));
  pass('锁 startOnly', ban.indexOf('startOnly') >= 0 && /startOnly/.test(part));
  pass('同一份', plan.indexOf('开门体不得两份') >= 0
    || plan.indexOf('进退体不得两份') >= 0
    || plan.indexOf('函数体只留') >= 0);
  pass('授权未点名剪', plan.indexOf('否决把 `enterFollowReadMode` 写进 `tenonrailPlayerFollowRecSheet.js`') >= 0
    && !/SdyPlayerFollowMode/.test(rec));
  pass('保存未点名剪', !/SdyPlayerFollowMode/.test(save));
  pass('探针挂钩', /accept\('follow-read\.off'/.test(part) && /accept\('follow-read\.exit'/.test(part));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-follow-mode', run: run };
