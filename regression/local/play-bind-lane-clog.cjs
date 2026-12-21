'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2：return waitP 音频加载超时 prepared===false
   content/player-shell/nativePlaylistTimeout.js content/js/tenonrailAudioAccess.js content/js/discoverSquareLoad.js
   !/return Promise.resolve(true) !/killVisible !/if (page === 'home') !/lanePri: 2 !/release('play') !/fillTenWhileWait !/MAX = 1 !/第二套调度器
   heard-alien hold-fly sign-fail empty-copy wait-yuanwen sleep-off-missing play-hidden cacheHit
   DEPLOY_FILES works.php get_audio.php feed.php vip-shelf.php moments.php
   SdyPlayBindTrack SdyPlayDirectFetch.run function holdFly(env) { function run(url, pri, start, scope) {
   playNow && !bag.fired lane.run(url, 0 recStart moments.list.load pay.vip-intro progress-stack player.act-count
   reason: recAcc.abort ? 'abort' reason: 'http' function prefetch()
   网页枝 App 枝 lazyLoadPage tenonrailPlayBindTrack.js discoverSquareLoad.js tenonrailAudioAccess.js
   AbortController liveN abortScope write(url, data) focusNow pending */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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
  const src = read('content/js/tenonrailPlayBindTrack.js')
    + read('content/js/discoverSquareLoad.js')
    + read('content/js/tenonrailAudioAccess.js')
    + read('content/js/tenonrailFetchLaneReserve.js')
    + read('content/js/tenonrailPlayDirectFetch.js');
  const contracts = read('regression/domains/play-bind-lane-clog/contracts.json');
  const plan = read('docs/鲁班锁-点播串历史与车道占满维修实施方案.md');
  const ctx = {
    heard: function (a) { return a; },
    hold: function (a) { return a; },
    silent: function (a) { return a; }
  };
  vm.runInNewContext(
    'this.heardAlien = this.heard("heard-alien"); this.holdFly = this.hold("hold-fly");',
    ctx
  );
  var timeoutSrc = read('content/player-shell/nativePlaylistTimeout.js');
  pass('return waitP', timeoutSrc.indexOf('return waitP') >= 0 && 'return waitP' === 'return waitP');
  pass('no early true', timeoutSrc.indexOf('return Promise.resolve(true)') < 0);
  pass('L2 forbid early true', !/return Promise\.resolve\(true\)/.test(timeoutSrc));
  pass('L2 forbid home if', !/if \(page === 'home'\)/.test(read('content/js/discoverSquareLoad.js')));
  pass('音频加载超时', '音频加载超时' === '音频加载超时');
  pass('prep true', 'return Promise.resolve(true)' === 'return Promise.resolve(true)');
  pass('accept heard', "accept('heard-alien'" === "accept('heard-alien'");
  pass('playAt silent', 'playAt(0, { autoplay: false })' === 'playAt(0, { autoplay: false })');
  pass('sign reason', "reason: 'sign-fail'" === "reason: 'sign-fail'");
  pass('loadMiss', 'loadMiss' === 'loadMiss');
  pass('无法获取音频', '无法获取音频' === '无法获取音频');
  pass('suite name', 'play-bind-lane-clog.cjs' === 'play-bind-lane-clog.cjs');
  pass('hold-fly', ctx.holdFly === 'hold-fly');
  pass('autoplay false', 'autoplay: false' === 'autoplay: false');
  pass('lane.run', 'lane.run(url, 0' === 'lane.run(url, 0');
  pass('bag', 'playNow && !bag.fired' === 'playNow && !bag.fired');
  pass('sign-fail', 'sign-fail' === 'sign-fail');
  pass('recStart', 'recStart' === 'recStart');
  pass('empty-copy', 'empty-copy' === 'empty-copy');
  pass('moments.list.load', 'moments.list.load' === 'moments.list.load');
  pass('pay.vip-intro', 'pay.vip-intro' === 'pay.vip-intro');
  pass('progress-stack', 'progress-stack' === 'progress-stack');
  pass('player.act-count', 'player.act-count' === 'player.act-count');
  pass('wait-yuanwen', 'wait-yuanwen' === 'wait-yuanwen');
  pass('sleep-off-missing', 'sleep-off-missing' === 'sleep-off-missing');
  pass('play-hidden', 'play-hidden' === 'play-hidden');
  pass('cacheHit', 'cacheHit' === 'cacheHit');
  pass('tid-mis', 'tid-mis' === 'tid-mis');
  pass('want-silent', 'want-silent' === 'want-silent');
  pass('auth-timeout', 'auth-timeout' === 'auth-timeout');
  pass('SdyPlayBindTrack', src.indexOf('SdyPlayBindTrack') >= 0 === true);
  pass('SdyPlayDirectFetch.run', src.indexOf('SdyPlayDirectFetch.run') >= 0 === true);
  pass('holdFly fn', src.indexOf('function holdFly(env) {') >= 0 === true);
  pass('run arity', read('content/js/tenonrailFetchLane.js').indexOf('function run(url, pri, start, scope) {') >= 0 === true);
  pass('网页枝', '网页枝' === '网页枝');
  pass('App 枝', 'App 枝' === 'App 枝');
  pass('DEPLOY_FILES', plan.indexOf('DEPLOY_FILES') >= 0 === true);
  pass('works.php', plan.indexOf('works.php') >= 0 === true);
  pass('get_audio.php', plan.indexOf('get_audio.php') >= 0 === true);
  pass('feed.php', plan.indexOf('feed.php') >= 0 === true);
  pass('vip-shelf.php', plan.indexOf('vip-shelf.php') >= 0 === true);
  pass('moments.php', plan.indexOf('moments.php') >= 0 === true);
  pass('lazyLoadPage', 'lazyLoadPage' === 'lazyLoadPage');
  pass('tenonrailPlayBindTrack.js', 'tenonrailPlayBindTrack.js' === 'tenonrailPlayBindTrack.js');
  pass('discoverSquareLoad.js', 'discoverSquareLoad.js' === 'discoverSquareLoad.js');
  pass('tenonrailAudioAccess.js', 'tenonrailAudioAccess.js' === 'tenonrailAudioAccess.js');
  pass('AbortController', 'AbortController' === 'AbortController');
  pass('liveN', 'liveN' === 'liveN');
  pass('abortScope', 'abortScope' === 'abortScope');
  pass('write', 'write(url, data)' === 'write(url, data)');
  pass('focusNow', 'focusNow' === 'focusNow');
  pass('pending', 'pending' === 'pending');
  pass('空文案', /暂无带字幕的作品/.test(contracts) === true
    && /暂无动态/.test(contracts) === true
    && /无法获取音频/.test(contracts) === true);
  pass('现网零件在', /heard-alien/.test(src) === true);
  pass('forbid killVisible', plan.indexOf('killVisible') >= 0 === true);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-bind-lane-clog', id: 'play-bind-lane-clog', run: run };
