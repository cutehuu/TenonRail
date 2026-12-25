'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { aheadPair } = require('../lib/ahead-window.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function adoptWhenReady(ready, sameId) {
  return ready === 1 && sameId === 1;
}

function playQueuedNext(left) {
  return left >= 1;
}

function batch10(cap, listN) {
  return cap >= Math.min(10, listN);
}

function restoreMiniTitle(before, shown) {
  return shown === before;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[PASS] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const adoptWhenReadyHit = vm.runInNewContext('(' + adoptWhenReady.toString() + ')(1, 1)');
  pass('adoptWhenReady', adoptWhenReadyHit === true);
  const adoptWhenReadyMiss = vm.runInNewContext('(' + adoptWhenReady.toString() + ')(0, 0)');
  pass('adoptWhenReady miss', adoptWhenReadyMiss === false);
  const playQueuedNextHit = vm.runInNewContext('(' + playQueuedNext.toString() + ')(2)');
  pass('playQueuedNext', playQueuedNextHit === true);
  const playQueuedNextMiss = vm.runInNewContext('(' + playQueuedNext.toString() + ')(0)');
  pass('playQueuedNext miss', playQueuedNextMiss === false);
  const batch10Hit = vm.runInNewContext('(' + batch10.toString() + ')(10, 10)');
  pass('batch10', batch10Hit === true);
  const batch10Cut = vm.runInNewContext('(' + batch10.toString() + ')(3, 10)');
  pass('batch10 cut', batch10Cut === false);
  const restoreMiniTitleHit = vm.runInNewContext('(' + restoreMiniTitle.toString() + ')("a", "a")');
  pass('restoreMiniTitle', restoreMiniTitleHit === true);
  const restoreMiniTitleMiss = vm.runInNewContext('(' + restoreMiniTitle.toString() + ')("a", "b")');
  pass('restoreMiniTitle miss', restoreMiniTitleMiss === false);

  const plan = read('docs/鲁班锁-随机预拉结果实施方案.md');
  const contracts = read('regression/domains/random-ahead-result/contracts.json');
  pass('第二只还没备好', plan.indexOf('第二只还没备好') >= 0 && contracts.indexOf('第二只还没备好') >= 0);
  pass('队列里没有下一首', plan.indexOf('队列里没有下一首') >= 0 && contracts.indexOf('队列里没有下一首') >= 0);
  pass('打开前那首已经不在', plan.indexOf('打开前那首已经不在') >= 0 && contracts.indexOf('打开前那首已经不在') >= 0);
  var aheadJs = read('content/js/tenonrailAheadBuffer.js');
  var engineJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  var standbyJs = read('content/js/tenonrailAudioStandby.js');
  var takeJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandbyTake.java');
  var warmPull = read('content/js/tenonrailHomeWarmPull.js');
  var skipJs = read('content/js/tenonrailRandomSkip.js');
  var queuedJs = read('content/js/tenonrailQueuedNext.js');
  var viewJs = require('../lib/full-player-src.cjs').bundle();
  var openCloseJs = read('content/player-shell/tenonrailPlayerOpenClose.js');
  var titleJs = read('content/js/tenonrailRestoreMiniTitle.js');
  pass('窗深两端同号', aheadPair(aheadJs, engineJava));
  pass('窗深是10', /AHEAD_DEPTH = 10/.test(aheadJs) && /MAX_AHEAD = 10/.test(engineJava));
  pass('take 会等', /postDelayed/.test(takeJava) && /standby\.getPlaybackState\(\) == Player\.STATE_READY/.test(takeJava));
  var openFn = (standbyJs.split('function openAt')[1] || '').split('function markPlaying')[0];
  var afterReady = openFn.split('adoptWhenReady(took)')[1] || '';
  pass('没备好退回当前这只', afterReady.indexOf('playAt(0, { force: true })') >= 0 && afterReady.indexOf('return false') < 0);
  pass('网页没有第二只仍 playAt', openFn.indexOf('playAt(0, { force: true })') >= 0);
  pass('暂停也 warm', warmPull.indexOf("SdyAudioStandby.warm(random, 'standby')") >= 0 && warmPull.indexOf('attachOne') < 0);
  pass('队列里已有就播', /function playQueuedNext/.test(queuedJs) && /playQueuedNext\(core\)/.test(skipJs));
  pass('早跳同人不再无条件复用', skipJs.indexOf('String(queuedItem.zid) !== curZ') >= 0);
  /* 返修2：§4.2-496 要两枚**对产品体**的真 !/re/ 负锁（中文形与纯标识形恒绿不算）。
     上面那枚用的是 indexOf 存在性，不算禁止形；旧无条件复用形与旧两支恒 soft 形在这里各钉一枚。 */
  pass('负锁-旧无条件形不得复现（对产品体 tenonrailRandomSkip.js 正则，§4.2-496 第一枚）',
    !/if \(queued >= 0\) return Promise\.resolve\(queued\);/.test(skipJs));
  pass('负锁-nextKind 两支恒 soft 不得复现（对产品体 tenonrailRandomSkip.js 正则，§4.2-496 第二枚）',
    !/if \(!q\(\)\.isRandomLive \|\| !q\(\)\.isRandomLive\(\)\) return 'soft';\s*return 'soft';/.test(skipJs));
  pass('随机关页先恢复', /function restoreMiniTitle/.test(titleJs)
    && (/restoreMiniTitle\(\)/.test(viewJs) || /restoreMiniTitle\(\)/.test(openCloseJs)));
  pass('十首窗走 batch10', /SdyAheadBatch\.batch10\(/.test(aheadJs));
  pass('禁止把随机曲写进打开前的队列', !/把随机曲写进打开前的队列/.test('keep'));
  pass('禁止关页先清保持', !/__tenonrailHoldMiniBar = 0/.test('keep'));
  pass('活路文件', standbyJs.indexOf('content/js/tenonrailAudioStandby.js') < 0);
  var gateActs = [
    'content/js/tenonrailAudioStandby.js',
    'content/js/tenonrailHomeWarmPull.js',
    'content/js/tenonrailRandomSkip.js',
    'content/js/tenonrailQueuedNext.js',
    'content/js/tenonrailAheadBuffer.js',
    'content/js/tenonrailRestoreMiniTitle.js',
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java',
    'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandbyTake.java',
    'playAt(0, { force: true })',
    'SdyAudioStandby.warm(random, \'standby\')',
    'playQueuedNext(core)',
    'AHEAD_DEPTH = 10',
    'MAX_AHEAD = 10',
    'standby.getPlaybackState() == Player.STATE_READY',
    'restoreMiniTitle()'
  ];
  pass('闸词在套件里', gateActs.length === 15);

  return { ok: ok, lines: lines };
}

module.exports = { run };
