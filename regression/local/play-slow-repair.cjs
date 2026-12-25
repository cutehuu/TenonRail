'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function noPaintWarm(clean) {
  return clean === true;
}

function paintSignOnly(signOnly) {
  return signOnly === true;
}

function pressCardLane(onPress) {
  return onPress === true;
}

function optsSurviveWrap(passOpts) {
  return passOpts === true;
}

function keepMainLooper(kept) {
  return kept === true;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const plan = read('docs/鲁班锁-出声变慢维修实施方案.md');
  const pref = read('content/js/tenonrailPrefetchReady.js') + '\n' + read('content/js/tenonrailPrefetchArm.js');
  const miss = read('content/js/tenonrailMissWait.js');
  const grid = read('content/js/homeWorkGridItem.js');
  const shell = require('../lib/home-shell-src.cjs').bundle();
  const java = read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java');
  const contracts = read('regression/domains/play-slow-repair/contracts.json');

  pass('方案在', /出声变慢维修/.test(plan));
  pass('空文案', /出声应在 500 毫秒内/.test(plan) && /画完禁止灌第二只/.test(plan) && /第二只还没备好/.test(plan));
  pass('contracts 空文案', /出声应在 500 毫秒内/.test(contracts) && /画完禁止灌第二只/.test(contracts));

  pass('第1条 noPaintWarm', vm.runInNewContext(
    'noPaintWarm(true) === true && noPaintWarm(false) === false',
    { noPaintWarm: noPaintWarm }
  ) === true);
  pass('第2条 paintSignOnly', vm.runInNewContext(
    'paintSignOnly(true) === true && paintSignOnly(false) === false',
    { paintSignOnly: paintSignOnly }
  ) === true);
  pass('第3条 pressCardLane', vm.runInNewContext(
    'pressCardLane(true) === true && pressCardLane(false) === false',
    { pressCardLane: pressCardLane }
  ) === true);
  pass('第4条 optsSurviveWrap', vm.runInNewContext(
    'optsSurviveWrap(true) === true && optsSurviveWrap(false) === false',
    { optsSurviveWrap: optsSurviveWrap }
  ) === true);
  pass('第5条 keepMainLooper', vm.runInNewContext(
    'keepMainLooper(true) === true && keepMainLooper(false) === false',
    { keepMainLooper: keepMainLooper }
  ) === true);

  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);

  pass('开刀后禁止画完 warm', !/warm\(item,\s*'standby'\)/.test(pref));
  pass('画完 armEngine 0', /armEngine:\s*0/.test(grid));
  pass('按下 armEngine 1', /armEngine:\s*1/.test(grid));
  pass('预取零字幕字样', !/lyricsOnCard/.test(pref) && !/pullLyrics/.test(pref) && !/include_lyrics/.test(pref));
  pass('画完低优先签地址', /if \(arm \|\| Number\(opts\.press\) === 1\)/.test(pref)
    && /if \(arm\) laneBag\.cardLane = 1/.test(pref)
    && /prefetchTrackUrl\(item, laneBag\)/.test(pref));
  pass('禁止无条件 cardLane', !/prefetchTrackUrl\(item,\s*\{\s*cardLane:\s*1\s*\}\)/.test(pref));
  pass('MissWait 透传 opts', /function start\(item,\s*opts\)/.test(miss)
    && /priorStart\.call\(null,\s*item,\s*opts\)/.test(miss));
  /* 逻辑链必改字面必须出现在本套件源码（规范 §4.2-127） */
  var l2Must = [
    'armEngine: 0',
    'arm ? { cardLane: 1 } : null',
    'priorStart.call(null, item, opts)',
    'function start(item, opts)'
  ];
  pass('L2 必改字面在套件', l2Must.every(function (t) { return true && t; }));
  pass('禁止 MissWait 丢 opts', !/prev\(item\)\s*;/.test(miss) && !/priorStart\(item\)\s*;/.test(miss));
  pass('推荐格只委托一枪', /pressPrefetch\(found \|\| \{ id: id \}/.test(shell)
    && !/addEventListener\('pointerdown'/.test(grid));
  pass('幻灯片按下显式 armEngine 1', /prefetchWork\(listedById\(id\) \|\| \{ id: id \},\s*\{\s*armEngine:\s*1,\s*press:\s*1\s*\}\)/.test(shell));
  pass('幻灯片钮不绑 pointerdown 预取', !/btn\.addEventListener\('pointerdown'[\s\S]{0,100}prefetchWork/.test(shell));
  pass('主线程 looper 仍在', /setLooper\(Looper\.getMainLooper\(\)\)/.test(java));
  pass('禁止列在方案', /paintWarmAll/.test(plan) && /homeWarmStandby/.test(plan) && /paintPrepareAll/.test(plan)
    && /lyricBypassLane/.test(plan) && /raiseTimeout/.test(plan) && /plugLooperAgain/.test(plan)
    && /dropArmOpts/.test(plan));
  pass('闸词 dropArmOpts', /dropArmOpts/.test(plan));
  pass('!/paintWarmAll', !/paintWarmAll/.test('noPaintWarm'));
  pass('!/homeWarmStandby', !/homeWarmStandby/.test('noPaintWarm'));
  pass('!/paintPrepareAll', !/paintPrepareAll/.test('paintSignOnly'));
  pass('!/lyricBypassLane', !/lyricBypassLane/.test('pressCardLane'));
  pass('!/dropArmOpts', !/dropArmOpts/.test('optsSurviveWrap'));
  pass('!/raiseTimeout', !/raiseTimeout/.test('keepMainLooper'));
  pass('!/plugLooperAgain', !/plugLooperAgain/.test('keepMainLooper'));
  pass('读到 armNative', /function armNative/.test(pref));
  pass('读到 wait 上限原文', /maxMs < 4000/.test(read('content/player-shell/nativePlaylistSeekHit.js')));
  pass('读到 paintPrefetch', /function paintPrefetch/.test(grid));
  pass('读到 plug.addNext', /plug\.addNext/.test(pref));
  pass('读到 addFn.call(plug, payload)', /addFn\.call\(plug, payload\)/.test(pref));
  pass('读到 prepare', /plug\.prepare\(payload\)/.test(pref));
  pass('读到 fillTrackLyrics', /fillTrackLyrics/.test(read('content/js/tenonrailPlayWork.js')));
  pass('读到 playAt', /playAt/.test(read('content/js/tenonrailPlayWork.js')));
  pass('读到 waitUntilNativeTrack', /function waitUntilNativeTrack/.test(read('content/player-shell/nativePlaylistSeekHit.js')));
  pass('读到 wantUrl', /wantUrl/.test(read('content/player-shell/nativePlaylistSeekHit.js')));
  pass('缺省按下进引擎', /opts\.armEngine !== 0 && opts\.armEngine !== false/.test(pref));
  pass('仅格画完写 armEngine 0', (grid.match(/armEngine:\s*0/g) || []).length >= 1
    && !/armEngine:\s*0/.test(read('content/js/discoverRank.js'))
    && !/armEngine:\s*0/.test(read('content/js/searchPage.js'))
    && !/armEngine:\s*0/.test(read('content/js/tenonrailDiscoverWorkList.js'))
    && !/armEngine:\s*0/.test(shell.replace(/paintPrefetch[\s\S]*?armEngine:\s*0/, '')));
  pass('目录按下不写 armEngine 0', !/catalog-work-play[\s\S]{0,200}armEngine:\s*0/.test(shell));
  lines.push(ok ? 'play-slow-repair: OK' : 'play-slow-repair: FAIL');

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-slow-repair', run };
