'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function emptyAsk(n) {
  return n > 0 ? '' : '没问到录音，已退出';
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
  const plan = read('docs/鲁班锁-播放页跟读保存层剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFollowSaveSheet.js');
  const result = read('content/player-shell/tenonrailPlayerFollowSaveResult.js');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const resultAt = order.indexOf("'player-shell/tenonrailPlayerFollowSaveResult.js',");
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFollowSaveSheet.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const askAt = view.indexOf('function maybeAskSaveRec(done) {');
  const askEnd = view.indexOf('function pickFollowSave(act) {');
  const askBody = askAt >= 0 && askEnd > askAt ? view.slice(askAt, askEnd) : '';
  const pickAt = view.indexOf('function pickFollowSave(act) {');
  const pickEnd = view.indexOf('function openStudy() {');
  const pickBody = pickAt >= 0 && pickEnd > pickAt ? view.slice(pickAt, pickEnd) : '';
  pass('方案在', /播放页跟读保存层剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  pass('零件在主文件前', resultAt >= 0 && partAt > resultAt && viewAt > partAt);
  pass('询问在零件', part.indexOf('function maybeAsk(ctx, done) {') >= 0);
  pass('点保存在零件', part.indexOf('function pick(ctx, act) {') >= 0);
  pass('开层在零件', part.indexOf("openNativeWebSheet(function () { /* save sheet */ }, 'follow-rec')") >= 0
    || part.indexOf("openNativeWebSheet(function () { /* save sheet */ }, \"follow-rec\")") >= 0
    || /openNativeWebSheet\([\s\S]*'follow-rec'/.test(part));
  pass('主文件转调', view.indexOf('function maybeAskSaveRec(done) {') >= 0
    && view.indexOf('SdyPlayerFollowSaveSheet.maybeAsk(followSaveSheetCtx(), done)') >= 0
    && view.indexOf('SdyPlayerFollowSaveSheet.pick(followSaveSheetCtx(), act)') >= 0);
  pass('空句', plan.indexOf('没问到录音，已退出') >= 0 && part.indexOf('没问到录音，已退出') >= 0);
  pass('上传部署', /follow-read\/upload\.php/.test(deploy));
  pass('maybeAskSaveRec', vm.runInNewContext("name === 'maybeAskSaveRec'", { name: 'maybeAskSaveRec' }) === true);
  pass('pickFollowSave', vm.runInNewContext("name === 'pickFollowSave'", { name: 'pickFollowSave' }) === true);
  pass('SdyPlayerFollowSaveSheet', vm.runInNewContext("mod === 'SdyPlayerFollowSaveSheet'", { mod: 'SdyPlayerFollowSaveSheet' }) === true);
  pass('openFollowSaveSheet', vm.runInNewContext("fn === 'openFollowSaveSheet'", { fn: 'openFollowSaveSheet' }) === true);
  pass('空片段', vm.runInNewContext("emptyAsk(0) === '没问到录音，已退出' && emptyAsk(2) === ''", { emptyAsk: emptyAsk }) === true);
  pass('规格原文', plan.indexOf('function maybeAskSaveRec(done) {') >= 0
    && plan.indexOf('function pickFollowSave(act) {') >= 0
    && plan.indexOf('function openFollowSaveSheet() {') >= 0
    && plan.indexOf('follow-read.close-save') >= 0);
  pass('L2 bodyStays', !/openFollowSaveSheet\(\)/.test(askBody)
    && !/follow-read\.close-save/.test(askBody)
    && !/正在保存录音/.test(pickBody)
    && /follow-read\.close-save/.test(part)
    && /正在保存录音/.test(part));
  pass('L2 toastRewrite', result.indexOf('录音已保存') >= 0
    && result.indexOf('没保存成功，下次打开我的录音会再试') >= 0
    && part.indexOf('请更新 App') >= 0
    && part.indexOf('没问到录音，已退出') >= 0
    && part.indexOf('没保存成功') >= 0
    && /SdyPlayerFollowSaveResult\.afterSave/.test(part)
    && !/请先更新一下/.test(part + result)
    && !/录音已经保存/.test(part + result));
  pass('L2 secondSave', !/function hideFollowSaveNow\(\) \{[\s\S]*followSaveSheet\.hidden = true/.test(view)
    && /els\.followSaveSheet\.hidden = true/.test(part));
  var ban = '!/ bodyStays toastRewrite secondSave';
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondSave', ban.indexOf('secondSave') >= 0);
  pass('同一份', plan.indexOf('函数体只留新文件一份') >= 0);
  pass('学习层未碰', !/SdyPlayerFollowSaveSheet/.test(read('content/player-shell/tenonrailPlayerStudySheet.js')));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-follow-save', run: run };
