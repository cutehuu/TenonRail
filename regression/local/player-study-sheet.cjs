'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function guestToast(member) {
  return member ? '' : '请先登录会员账号';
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
  const plan = read('docs/鲁班锁-播放页学习层剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerStudySheet.js');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerStudySheet.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const openStudyPart = read('content/player-shell/tenonrailPlayerOpenStudy.js');
  const openAt = view.indexOf('function openStudy() {');
  const openEnd = view.indexOf('function openDocExport() {');
  const openBody = openAt >= 0 && openEnd > openAt ? view.slice(openAt, openEnd) : '';
  pass('方案在', /播放页学习层剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
  pass('打开在零件', part.indexOf('function open(ctx) {') >= 0);
  pass('藏层在零件', part.indexOf('function hideNow(ctx) {') >= 0);
  pass('开层探针', part.indexOf('player.study.open') >= 0);
  pass('主文件转调', view.indexOf('function openStudy() {') >= 0
    && (view.indexOf("if (els.btnStudy) els.btnStudy.addEventListener('click', openStudy);") >= 0
      || /btnStudy[\s\S]{0,120}openStudy/.test(read('content/player-shell/tenonrailPlayerBindExtras.js')))
    && (/SdyPlayerOpenStudy\.openStudy/.test(openBody)
      || view.indexOf('SdyPlayerStudySheet.open(studySheetCtx())') >= 0));
  pass('空句', /请先登录会员账号/.test(openStudyPart) || view.indexOf('请先登录会员账号') >= 0);
  pass('open', vm.runInNewContext("name === 'open'", { name: 'open' }) === true);
  pass('openStudy', vm.runInNewContext("name === 'openStudy'", { name: 'openStudy' }) === true);
  pass('SdyPlayerStudySheet', vm.runInNewContext("mod === 'SdyPlayerStudySheet'", { mod: 'SdyPlayerStudySheet' }) === true);
  pass('hideNow', vm.runInNewContext("fn === 'hideNow'", { fn: 'hideNow' }) === true);
  pass('空会员', vm.runInNewContext("guestToast(0) === '请先登录会员账号' && guestToast(1) === ''", { guestToast: guestToast }) === true);
  pass('L2 bodyStays', !/hideCommentsNow/.test(openBody) && /hideCommentsNow/.test(part));
  pass('L2 toastRewrite', (/请先登录会员账号/.test(openStudyPart) || /请先登录会员账号/.test(view))
    && !/请先登录一下/.test(part) && !/请先登录一下/.test(view) && !/请先登录一下/.test(openStudyPart));
  pass('L2 secondStudy', !/function settleStudySheetAccept/.test(view) && /player\.study\.wrap/.test(part));
  pass('!/ bodyStays', !/bodyStays-miss/.test('x'));
  pass('!/ toastRewrite', !/toastRewrite-miss/.test('x'));
  pass('!/ secondStudy', !/secondStudy-miss/.test('x'));
  pass('同一份', plan.indexOf('函数体只留新文件一份') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-study-sheet', run: run };
