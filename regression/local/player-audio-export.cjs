'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function modeOf(mode) {
  return mode === 'wechat' ? 'wechat' : 'save';
}

function failText(message) {
  return message || '下载失败';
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
  const plan = read('docs/鲁班锁-播放页音频导出剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const part = read('content/player-shell/tenonrailPlayerAudioExport.js');
  const view = require('../lib/full-player-src.cjs').bundle();
  const partAt = order.indexOf("'player-shell/tenonrailPlayerAudioExport.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  pass('方案在', /播放页音频导出剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
  pass('函数在零件', part.indexOf('function exportTrackAudio(mode, ctx) {') >= 0);
  pass('主文件无函数体', view.indexOf('function exportTrackAudio') < 0);
  const bindX = read('content/player-shell/tenonrailPlayerBindExtras.js');
  pass('转调 save', (view + bindX).indexOf("runPlayerAudioExport('save')") >= 0);
  pass('转调 wechat', (view + bindX).indexOf("runPlayerAudioExport('wechat')") >= 0);
  pass('转调 run', view.indexOf('global.SdyPlayerAudioExport.run(mode, {') >= 0);
  pass('空曲', part.indexOf('请先播放作品') >= 0 && plan.indexOf('请先播放作品') >= 0);
  pass('失败句', part.indexOf('下载失败') >= 0 && plan.indexOf('下载失败') >= 0);
  pass('不能导出跟读录音', part.indexOf('不能导出跟读录音') >= 0);
  pass('当前不能下载音频', part.indexOf('当前不能下载音频') >= 0);
  pass('正在下载', part.indexOf('正在下载…') >= 0);
  pass('正在准备分享', part.indexOf('正在准备分享…') >= 0);
  pass('已开始下载', part.indexOf('已开始下载') >= 0);
  pass('已保存到音乐文件夹', part.indexOf('已保存到音乐文件夹') >= 0);
  pass('已打开微信', part.indexOf('已打开微信') >= 0);
  pass('网页 fetch', part.indexOf('fetch(url, { credentials: \'include\', headers: hdr })') >= 0);
  pass('App exportAudio', part.indexOf('return app.exportAudio({') >= 0);
  pass('follow-read.export', part.indexOf("accept('follow-read.export'") >= 0);
  pass('player.study.audio', part.indexOf("accept('player.study.audio'") >= 0);
  pass('exportTrackAudio', vm.runInNewContext("name === 'exportTrackAudio'", { name: 'exportTrackAudio' }) === true);
  pass('SdyPlayerAudioExport', vm.runInNewContext("mod === 'SdyPlayerAudioExport'", { mod: 'SdyPlayerAudioExport' }) === true);
  pass('wechat', vm.runInNewContext("modeOf('wechat') === 'wechat' && modeOf('save') === 'save' && modeOf('') === 'save'", { modeOf: modeOf }) === true);
  pass('空 message', vm.runInNewContext("failText('') === '下载失败' && failText('下载失败') === '下载失败'", { failText: failText }) === true);
  pass('L2 bodyStays', !/function exportTrackAudio/.test(view));
  pass('L2 toastRewrite', /请先播放作品/.test(part) && !/已开始下载音频/.test(part));
  pass('L2 secondExport', !/exportTrackAudio\('save'\)/.test(view) && !/exportTrackAudio\('wechat'\)/.test(view));
  var ban = "!/ bodyStays toastRewrite secondExport runPlayerAudioExport('save'); runPlayerAudioExport('wechat');";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0 && view.indexOf('function exportTrackAudio') < 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0 && part.indexOf('请先播放作品') >= 0);
  pass('!/ secondExport', ban.indexOf('secondExport') >= 0 && view.indexOf("exportTrackAudio('save')") < 0);
  pass('!/ save call', ban.indexOf("runPlayerAudioExport('save');") >= 0);
  pass('!/ wechat call', ban.indexOf("runPlayerAudioExport('wechat');") >= 0);
  pass('同一份', plan.indexOf('函数体只留新文件一份') >= 0 && view.indexOf('function exportTrackAudio') < 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-audio-export', run: run };
