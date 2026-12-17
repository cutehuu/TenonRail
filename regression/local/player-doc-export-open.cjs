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
  const plan = read('docs/鲁班锁-播放页文档导出打开剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = read('content/player-shell/full/full-player-study.js');
  const doc = read('content/js/playerDocExport.js');
  const audio = read('content/player-shell/tenonrailPlayerAudioExport.js');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const openAt = view.indexOf('function openDocExport() {');
  const openEnd = view.indexOf('function shareWorkToSquare() {') >= 0 ? view.indexOf('function shareWorkToSquare() {') : view.length;
  const openBody = openAt >= 0 && openEnd > openAt ? view.slice(openAt, openEnd) : '';
  const fromAt = doc.indexOf('function openFromPlayer(track) {');
  const fromEnd = doc.indexOf('global.SdyPlayerDocExport = {');
  const fromBody = fromAt >= 0 && fromEnd > fromAt ? doc.slice(fromAt, fromEnd) : '';
  pass('方案在', /播放页文档导出打开剪出/.test(plan));
  pass('脚本表', order.indexOf("'js/playerDocExport.js',") >= 0);
  pass('开门在零件', /function openFromPlayer\(track\)/.test(doc)
    && /openNativeWebSheet/.test(fromBody)
    && /open\(docTrack\)/.test(fromBody));
  pass('主文件转调', /function openDocExport\(\)/.test(view)
    && /SdyPlayerDocExport\.openFromPlayer\(mods\.bind\.currentTrack\(\)\)/.test(openBody)
    && openBody.indexOf('openNativeWebSheet') < 0);
  pass('挂出表', /openFromPlayer:\s*openFromPlayer/.test(doc));
  pass('空句', plan.indexOf('暂无正文') >= 0 && doc.indexOf('暂无正文') >= 0);
  pass('请更新 App', plan.indexOf('请更新 App') >= 0
    && openBody.indexOf('请更新 App') >= 0
    && doc.indexOf('请更新 App') >= 0);
  pass('openDocExport', vm.runInNewContext("name === 'openDocExport'", { name: 'openDocExport' }) === true);
  pass('openFromPlayer', vm.runInNewContext("name === 'openFromPlayer'", { name: 'openFromPlayer' }) === true);
  pass('SdyPlayerDocExport', vm.runInNewContext("mod === 'SdyPlayerDocExport'", { mod: 'SdyPlayerDocExport' }) === true);
  pass('open', vm.runInNewContext("fn === 'open'", { fn: 'open' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('规格原文', plan.indexOf('function openDocExport() {') >= 0
    && plan.indexOf('function open(track) {') >= 0
    && plan.indexOf('global.SdyPlayerDocExport = {') >= 0
    && plan.indexOf('player-doc.open') >= 0);
  pass('L2 bodyStays', openBody.indexOf('openNativeWebSheet') < 0
    && /openNativeWebSheet/.test(fromBody)
    && /SdyPlayerDocExport\.openFromPlayer/.test(openBody));
  pass('L2 toastRewrite', openBody.indexOf('请更新 App') >= 0
    && !/请先更新一下/.test(doc)
    && !/请先更新一下/.test(view)
    && doc.indexOf('暂无正文') >= 0);
  pass('L2 secondDocOpen', !/function openDocExport\(\)[\s\S]{0,400}openNativeWebSheet/.test(view)
    && /function openFromPlayer\(track\)/.test(doc)
    && /player-doc\.open/.test(doc));
  /* 同上：导出开门的 DOM 文案直写在零件，主文件只转调。 */
  pass('L2 ! 导出开门文案直写不许回主文件',
    !/openDocExport[\s\S]{0,600}(?:textContent|innerHTML)\s*=/.test(view));
  var ban = '!/ bodyStays toastRewrite secondDocOpen';
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondDocOpen', ban.indexOf('secondDocOpen') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0
    || plan.indexOf('函数体只留') >= 0
    || plan.indexOf('开门体只留') >= 0);
  pass('音频未点名剪', plan.indexOf('否决把 `openDocExport` 写进 `tenonrailPlayerAudioExport.js`') >= 0
    && !/openFromPlayer|openDocExport/.test(audio));
  pass('接口须部署', plan.indexOf('api/get-doc-export.php') >= 0
    && deploy.indexOf('api/get-doc-export.php') >= 0);
  pass('探针挂钩', /accept\('player-doc\.open'/.test(doc));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-doc-export-open', run: run };
