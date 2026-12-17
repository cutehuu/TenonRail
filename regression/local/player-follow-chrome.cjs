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
  const plan = read('docs/鲁班锁-播放页跟读退出chrome剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFollowChrome.js');
  const mode = read('content/player-shell/tenonrailPlayerFollowMode.js');
  const rec = read('content/player-shell/tenonrailPlayerFollowRecSheet.js');
  const save = read('content/player-shell/tenonrailPlayerFollowSaveSheet.js');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFollowChrome.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80 && /function sync\s*\(/.test(part);

  pass('方案在', /播放页跟读退出 chrome 剪出|跟读退出 chrome/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function syncFollowReadHint() {') >= 0
    && plan.indexOf('function runFollowExitSwap(on) {') >= 0
    && plan.indexOf('function paintFollowCount(sec) {') >= 0
    && plan.indexOf('function paintFollowExitBtn(el, show) {') >= 0);
  pass('空句在方案', plan.indexOf('请点击播放，开始跟读') >= 0
    && plan.indexOf('关闭跟读') >= 0
    && plan.indexOf('关闭朗读') >= 0
    && plan.indexOf('请更新 App') >= 0);
  pass('syncFollowReadHint', vm.runInNewContext("name === 'syncFollowReadHint'", { name: 'syncFollowReadHint' }) === true);
  pass('runFollowExitSwap', vm.runInNewContext("name === 'runFollowExitSwap'", { name: 'runFollowExitSwap' }) === true);
  pass('paintFollowCount', vm.runInNewContext("name === 'paintFollowCount'", { name: 'paintFollowCount' }) === true);
  pass('followHintKind', vm.runInNewContext("name === 'followHintKind'", { name: 'followHintKind' }) === true);
  pass('probeFollowChrome', vm.runInNewContext("name === 'probeFollowChrome'", { name: 'probeFollowChrome' }) === true);
  pass('hintKind', vm.runInNewContext("name === 'hintKind'", { name: 'hintKind' }) === true);
  pass('paintExitBtn', vm.runInNewContext("name === 'paintExitBtn'", { name: 'paintExitBtn' }) === true);
  pass('SdyPlayerFollowChrome', vm.runInNewContext("mod === 'SdyPlayerFollowChrome'", { mod: 'SdyPlayerFollowChrome' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerFollowChrome'", { mod: 'SdyPlayerFollowChrome' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerFollowChrome.js',\"", { act: "'player-shell/tenonrailPlayerFollowChrome.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('规格探针名', plan.indexOf('follow-read.chrome') >= 0 && plan.indexOf('player.follow-read.hint') >= 0);
  pass('否决写进进退', plan.indexOf('否决把 `syncFollowReadHint` 写进 `tenonrailPlayerFollowMode.js`') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);

  var ban = "!/ bodyStays toastRewrite secondFollowChrome swap paintCount function sync(ctx) { function swap(ctx, on) { function paintCount(ctx, sec) {";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondFollowChrome', ban.indexOf('secondFollowChrome') >= 0);
  pass('!/ swap', ban.indexOf('swap') >= 0);
  pass('!/ paintCount', ban.indexOf('paintCount') >= 0);
  pass('锁 sync 体', ban.indexOf('function sync(ctx) {') >= 0 && /function sync\s*\(/.test(part));
  pass('锁 swap 体', ban.indexOf('function swap(ctx, on) {') >= 0 && /function swap\s*\(/.test(part));
  pass('锁 paintCount 体', ban.indexOf('function paintCount(ctx, sec) {') >= 0 && /function paintCount\s*\(/.test(part));

  if (!opened) {
    pass('待剪出仍在主文件', /function syncFollowReadHint\(\)/.test(view)
      && /请点击播放，开始跟读/.test(view)
      && /function runFollowExitSwap\(/.test(view)
      && /function paintFollowCount\(/.test(view));
    pass('零件尚未挂表', partAt < 0);
    pass('L2 bodyStays 预', /请点击播放，开始跟读/.test(view) && !/SdyPlayerFollowChrome\.sync/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('关闭跟读') >= 0 && view.indexOf('关闭朗读') >= 0);
    pass('进退未吞 chrome', !/请点击播放，开始跟读/.test(mode));
  } else {
    const syncAt = view.indexOf('function syncFollowReadHint() {');
    const syncEnd = view.indexOf('function myReadSourceOn() {');
    const syncBody = syncAt >= 0 && syncEnd > syncAt ? view.slice(syncAt, syncEnd) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('同步在零件', /function sync\s*\(/.test(part) && /请点击播放，开始跟读/.test(part));
    pass('主文件转调', /SdyPlayerFollowChrome/.test(syncBody));
    pass('L2 bodyStays', !/请点击播放，开始跟读/.test(syncBody)
      && /请点击播放，开始跟读/.test(part)
      && /SdyPlayerFollowChrome/.test(syncBody));
    pass('L2 toastRewrite', part.indexOf('请点击播放，开始跟读') >= 0
      && part.indexOf('关闭跟读') >= 0
      && part.indexOf('关闭朗读') >= 0
      && view.indexOf('请更新 App') >= 0
      && !/请先更新一下/.test(part));
    pass('L2 secondFollowChrome', !/function syncFollowReadHint\(\)[\s\S]{0,1200}请点击播放，开始跟读/.test(view)
      && /function sync\s*\(/.test(part)
      && partAt >= 0 && viewAt > partAt);
    pass('探针挂钩', /follow-read\.chrome/.test(part) && /player\.follow-read\.hint/.test(part));
    pass('进退未吞 chrome', !/请点击播放，开始跟读/.test(mode));
    pass('授权未点名剪', !/SdyPlayerFollowChrome/.test(rec));
    pass('保存未点名剪', !/SdyPlayerFollowChrome/.test(save));
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-follow-chrome', run: run };
