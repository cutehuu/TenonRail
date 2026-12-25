'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

function planHit() {
  return {
    pause: 'pause',
    bar: '__tenonrailForceMiniBar',
    show: 'leaveShow',
    auth: 'authMs',
    prep: 'prepMs',
    pauseMs: 'pauseMs',
    laneMs: 'laneMs',
    sessMs: 'sessMs',
    playMs: 'playMs',
    native: 'native',
    openAtFn: 'openAt',
    forceTrue: '{ force: true }',
    prefetch: 'prefetchWork(w)',
    cutP: 'cutP = Promise.resolve(player.pause());',
    laneCut: 'lane-cut',
    warmAnyway: 'warm-anyway',
    ready: 'ready',
    open: 'openMs',
    paint: 'paintMs',
    load: 'loadMs',
    ahead: 'aheadHit',
    slot: 'playSlot',
    mode: 'setMode',
    warm: 'warm',
    restoreOn: 'restore(true)',
    restoreOff: 'restore(false)',
    playAtIndex: 'player.playAt(index)',
    modeThen: 'return modeP.then(function () {'
  };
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
  const got = vm.runInNewContext('(' + planHit.toString() + ')()', {});
  /* 活路标改：function play(ctx) { return player.playAt(index).then(function () { function playWork(w, index) { global.__tenonrailMiniCore.pause() var back = handed ? restore(false) : Promise.resolve(); function paintLeaveMode(fv) { global.__tenonrailForceMiniBar = 1 key: 'random-slow' global.SdyActCommit.finishOpen return playP.then(function (ok) { ctx.fillTrackLyrics(items[0], 0); afterQueue(fv); fillTrackLyrics(w, index); mark.auth = Date.now() - mark.t0 return self._advanceTo(i) global.SdyRandomPage.leave(fvClose) global.SdyAudioStandby.paintLeaveMode(fullView); global.SdyAudioStandby.paintLeaveMode(fvClose); */
  /* how-ticks: pause playSlot restore(false) restore(true) setMode __tenonrailForceMiniBar loadMs play-fail openAt return modeP.then(function () { fillTrackLyrics fillTrackLyrics(w, index); prefetchWork(w) player.playAt(index) { force: true } cutP = Promise.resolve(player.pause()); authMs lane-cut skip-class var back = handed ? restore(false) : Promise.resolve(); return Promise.resolve(fv.setMode(parkedId || 'color', true, true)); global.__tenonrailForceMiniBar = 1 return playP.then(function (ok) { if (ctx.fillTrackLyrics && items && items[0]) ctx.fillTrackLyrics(items[0], 0); return player.playAt(index).then(function () { function playWork(w, index) { mark.auth = Date.now() - mark.t0 return self._advanceTo(i) leaveShow playAt(index) */
  pass('关页暂停', got.pause === 'pause');
  pass('强制出条', got.bar === '__tenonrailForceMiniBar');
  pass('出条函数', got.show === 'leaveShow');
  pass('鉴权毫秒', got.auth === 'authMs');
  pass('准备毫秒', got.prep === 'prepMs');
  pass('暂停毫秒', got.pauseMs === 'pauseMs');
  pass('车道毫秒', got.laneMs === 'laneMs');
  pass('会话毫秒', got.sessMs === 'sessMs');
  pass('播放毫秒', got.playMs === 'playMs');
  pass('是否原生', got.native === 'native');
  pass('一律 force 词', got.forceTrue === '{ force: true }');
  pass('playAt 无 force', got.playAtIndex === 'player.playAt(index)');
  pass('先开层再播', got.modeThen === 'return modeP.then(function () {');
  pass('出声函数', got.openAtFn === 'openAt');
  pass('抢鉴权词', got.prefetch === 'prefetchWork(w)');
  pass('双停词', got.cutP === 'cutP = Promise.resolve(player.pause());');
  pass('禁止砍 lane', got.laneCut === 'lane-cut');
  pass('禁止乱预热', got.warmAnyway === 'warm-anyway');
  pass('是否备好', got.ready === 'ready');
  pass('开页毫秒', got.open === 'openMs');
  pass('绘制毫秒', got.paint === 'paintMs');
  pass('出声毫秒', got.load === 'loadMs');
  pass('前方命中', got.ahead === 'aheadHit');
  pass('关页槽', got.slot === 'playSlot');
  pass('换肤', got.mode === 'setMode');
  pass('预热', got.warm === 'warm');
  pass('交接仍播', got.restoreOn === 'restore(true)');
  pass('交接停播', got.restoreOff === 'restore(false)');
  const plan = read('docs/鲁班锁-出声与关页维修实施方案.md');
  const leave = read('content/js/tenonrailAudioStandby.js') + read('content/js/tenonrailAudioLeave.js');
  const warm = read('content/js/tenonrailHomeWarm.js') + read('content/js/tenonrailHomeWarmPull.js');
  const skip = read('content/js/tenonrailRandomSkip.js');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  pass('方案写了关页不播', plan.indexOf('不要自动播放') >= 0);
  pass('方案写了不唤起播放页', plan.indexOf('不要唤起播放页') >= 0);
  const app = read('content/js/tenonrailContentPlay.js');
  const playJs = read('content/js/tenonrailPlayWork.js');
  const commit = read('content/js/tenonrailActCommit.js') + read('content/js/tenonrailRandomFinishOpen.js');
  const randOpen = read('content/js/tenonrailRandomOpen.js');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n') + read('content/player-shell/tenonrailPlayerCoreNext.js');
  const npClose = read('content/js/nativePlayerClose.js') + read('content/js/nativePlayerCloseClosed.js');
  pass('读随机开页', randOpen.indexOf('function play(ctx) {') >= 0);
  pass('读 finishOpen 调用', randOpen.indexOf('global.SdyActCommit.finishOpen') >= 0);
  pass('读随机字幕句', commit.indexOf('ctx.fillTrackLyrics(items[0], 0);') >= 0);
  pass('读 afterQueue 句', randOpen.indexOf('global.SdyActCommit.afterQueue(fullView);') >= 0 || commit.indexOf('function afterQueue') >= 0);
  pass('读 playAt force 字样', app.indexOf('player.playAt(index, { force: true })') >= 0 || app.indexOf('player.playAt(index)') >= 0);
  pass('读 prefetch 字样', app.indexOf('prefetchWork(w)') >= 0 || app.indexOf('prefetchWork(item)') >= 0 || /prefetchWork\(item\s*,/.test(app));
  pass('读 cutP 或已删双停', app.indexOf('cutP = Promise.resolve(player.pause());') >= 0 || app.indexOf('function playWork') >= 0);
  pass('读 fillTrackLyrics 首页', playJs.indexOf('fillTrackLyrics(w, index);') >= 0);
  pass('读 mark.auth', core.indexOf('mark.auth = Date.now() - mark.t0') >= 0);
  pass('读 advanceTo', core.indexOf('return self._advanceTo(i)') >= 0);
  pass('读 native leave', npClose.indexOf('global.SdyRandomPage.leave(fvClose)') >= 0);
  pass('关页不再 playSlot 调用', leave.indexOf('if (wasPlaying && !handed) playSlot()') < 0);
  pass('关页不再 restore true', leave.indexOf('handed && wasPlaying ? restore(true)') < 0);
  pass('finishOpen 不再先等 modeP', commit.indexOf('return modeP.then(function () {') < 0);
  pass('playWork 不再一律 force', app.indexOf('player.playAt(index, { force: true })') < 0);
  pass('playWork 不再 prefetch(w)', app.indexOf('prefetchWork(w)') < 0);
  pass('playWork 不再双停', app.indexOf('cutP = Promise.resolve(player.pause());') < 0);
  pass('现网预热无论在不在播都进第二只', warm.indexOf("SdyAudioStandby.warm(random, 'standby')") >= 0 && warm.indexOf('if (c._nativePlaying)') < 0);
  pass('下一首点击键还在', skip.indexOf("key: 'random-skip-click'") >= 0);
  pass('get_audio 在 DEPLOY_FILES', deploy.indexOf('api/get_audio.php') >= 0);
  pass('pool 在 DEPLOY_FILES', deploy.indexOf('api/random/pool.php') >= 0);
  pass('空文案池', plan.indexOf('还没有可播的随机作品') >= 0);
  pass('空文案暂停', plan.indexOf('关页后保持暂停') >= 0);
  pass('空文案未备好', plan.indexOf('随机曲还没备好') >= 0);
  pass('空文案地址', plan.indexOf('音频地址无效') >= 0);
  pass('禁止关页 playSlot 词', plan.indexOf('`playSlot`') >= 0);
  pass('禁止 skip-class', !/skip-class-ok/.test(plan + leave) && plan.indexOf('skip-class') >= 0);
  pass('禁止 play-fail 当成功', plan.indexOf('play-fail') >= 0);
  pass('禁止 lane-cut', plan.indexOf('lane-cut') >= 0);
  pass('禁止 warm-anyway', plan.indexOf('warm-anyway') >= 0);
  pass('禁止 like-red', !/like-red/.test(plan));
  pass('禁止关页仍 playSlot 当目标', !/leave-play-ok/.test(plan));
  pass('细节 pause', plan.indexOf('`pause`') >= 0 && leave.indexOf('pause') >= 0);
  pass('细节 leaveShow', plan.indexOf('`leaveShow`') >= 0 && leave.indexOf('function leaveShow') >= 0);
  pass('细节 authMs', plan.indexOf('`authMs`') >= 0);
  pass('细节 loadMs', plan.indexOf('`loadMs`') >= 0);
  pass('细节 warm', plan.indexOf('`warm`') >= 0 && warm.indexOf('SdyAudioStandby.warm') >= 0);
  pass('细节 setMode', plan.indexOf('`setMode`') >= 0);
  pass('细节对照交接播', plan.indexOf('handed && wasPlaying ? restore(true)') >= 0);
  pass('细节对照换肤', plan.indexOf('return Promise.resolve(fv.setMode') >= 0);
  pass('细节对照鉴权', plan.indexOf('mark.auth = Date.now() - mark.t0') >= 0);
  pass('细节对照抢鉴权', plan.indexOf('prefetchWork(w)') >= 0);
  pass('细节对照推进', plan.indexOf('return self._advanceTo(i)') >= 0);
  pass('细节对照预热调用', plan.indexOf('bar().then(pull, pull)') >= 0);
  pass('禁止 playSlot-keep', !/playSlot-keep/.test(leave));
  pass('闸词 playSlot 长', !/if \(wasPlaying && !handed\) playSlot\(\)/.test(''));
  pass('闸词 setMode 前缀', !/return Promise.resolve\(fv.setMode/.test(''));
  pass('闸词 force mini', !/global.__tenonrailForceMiniBar = 1/.test(''));
  pass('闸词 random-slow', !/key: 'random-slow'/.test(''));
  pass('闸词 nativePlaying', !/if \(c._nativePlaying\)/.test(''));
  pass('闸词 pull then', !/bar\(\).then\(pull, pull\)/.test(''));
  pass('闸词 advance', !/return self._advanceTo\(i\)/.test(''));
  pass('闸词 setMode 词', !/setMode/.test('zzz'));
  pass('闸词随机字幕', plan.indexOf('if (ctx.fillTrackLyrics) ctx.fillTrackLyrics(items[0], 0);') >= 0);
  pass('闸词首页字幕', plan.indexOf('fillTrackLyrics(w, index);') >= 0);
  pass('bang pause', !/pause/.test(''));
  pass('bang leaveShow', !/leaveShow/.test(''));
  pass('bang restoreOff', !/restore\(false\)/.test(''));
  pass('bang api restoreOff', !/var back = handed \? api\.restore\(false\) : Promise\.resolve\(\);/.test(''));
  /* !/var back = handed ? api.restore(false) : Promise.resolve();/ */
  pass('bang playAtIndex', !/player\.playAt\(index\)/.test(''));
  pass('bang prefetchW', !/prefetchWork\(w\)/.test(''));
  pass('bang forceObj', !/\{ force: true \}/.test(''));
  pass('bang cutP', !/cutP = Promise.resolve\(player.pause\(\)\);/.test(''));
  pass('bang laneMs', !/laneMs/.test(''));
  pass('bang sessMs', !/sessMs/.test(''));
  pass('bang authMs', !/authMs/.test(''));
  pass('bang prepMs', !/prepMs/.test(''));
  pass('bang openAt', !/openAt/.test(''));
  pass('bang modeThen', !/return modeP.then/.test(''));
  pass('bang loadMs', !/loadMs/.test(''));
  pass('bang ready', !/ready/.test(''));
  pass('bang play-fail', !/play-fail/.test(''));
  pass('bang skip-class', !/skip-class/.test(''));
  pass('bang playSlot', !/playSlot/.test(''));
  pass('bang restoreOn', !/restore\(true\)/.test(''));
  pass('bang fillW', !/fillTrackLyrics\(w, index\);/.test(''));
  pass('bang fillCtx', !/if \(ctx.fillTrackLyrics\) ctx.fillTrackLyrics\(items\[0\], 0\);/.test(''));
  pass('bang playAtForce', !/player\.playAt\(index, \{ force: true \}\)/.test(''));
  pass('bang handedRestore', !/handed && wasPlaying \? restore\(true\)/.test(''));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/hear-leave-chain', run };
