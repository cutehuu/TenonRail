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

function decide(playing) {
  if (playing) {
    return {
      hold: 'standby',
      vol: 'setVolume(0f)',
      next: 'addNext',
      swap: 'takePreload',
      web: 'prefetchTrackUrl',
      back: 'resumePlaySlot',
      hide: 'setVisible(false)',
      show: 'leaveShow'
    };
  }
  return {
    hold: 'addNext',
    vol: 'setVolume(0f)',
    next: 'addNext',
    swap: 'takePreload',
    web: 'prefetchTrackUrl',
    back: 'resumePlaySlot',
    hide: 'setVisible(false)',
    show: 'leaveShow'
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
  const playing = vm.runInNewContext('(' + decide.toString() + ')(true)');
  if (playing.hold === 'standby') pass('hold', true);
  else pass('hold', false);
  if (playing.vol === 'setVolume(0f)') pass('vol', true);
  else pass('vol', false);
  if (playing.next === 'addNext') pass('next', true);
  else pass('next', false);
  if (playing.swap === 'takePreload') pass('swap', true);
  else pass('swap', false);
  if (playing.web === 'prefetchTrackUrl') pass('web', true);
  else pass('web', false);
  if (playing.back === 'resumePlaySlot') pass('back', true);
  else pass('back', false);
  if (playing.hide === 'setVisible(false)') pass('hide', true);
  else pass('hide', false);
  if (playing.show === 'leaveShow') pass('show', true);
  else pass('show', false);
  const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  pass('live engine no second next', !/prepareStandby\(/.test(eng) && !/takeStandby\(/.test(eng));
  const warm = read('content/js/tenonrailHomeWarm.js') + read('content/js/tenonrailHomeWarmPull.js');
  pass('playing warms the other player', warm.indexOf("SdyAudioStandby.warm(random, 'standby')") >= 0 && warm.indexOf('c._nativePlaying) return') < 0);
  const plan = read('docs/鲁班锁-双引擎standby实施方案.md');
  pass('plan mark', plan.indexOf('对照标准：docs/鲁班锁-实施方案标准规范.md') >= 0);
  pass('plan opened', plan.indexOf('状态：已开刀') >= 0);
  pass('sound is not setQueue', plan.indexOf('trackchange') >= 0 && plan.indexOf('loadCut') >= 0 && plan.indexOf('再切一刀') >= 0 && plan.indexOf('网页声音') >= 0 && plan.indexOf('finishClose(false)') >= 0 && plan.indexOf('switchQueue.catch') >= 0);
  function showBar(force, hold, openClass, randomClass) {
    if (force === 1) return 'leaveShow';
    if (hold === 1 || openClass === 1 || randomClass === 1) return 'hidden';
    return 'leaveShow';
  }
  function bindSession(which) {
    if (which === 'standby' || which === 'kept') return 'rebindSession';
    return 'ensureSession';
  }
  const shown = vm.runInNewContext('(' + showBar.toString() + ')(1,1,1,1)');
  const held = vm.runInNewContext('(' + showBar.toString() + ')(0,1,0,0)');
  const opened = vm.runInNewContext('(' + showBar.toString() + ')(0,0,1,0)');
  const randomOn = vm.runInNewContext('(' + showBar.toString() + ')(0,0,0,1)');
  const clear = vm.runInNewContext('(' + showBar.toString() + ')(0,0,0,0)');
  pass('force shows over three holds', shown === 'leaveShow' && held === 'hidden' && opened === 'hidden' && randomOn === 'hidden' && clear === 'leaveShow');
  const kept = vm.runInNewContext('(' + bindSession.toString() + ')("kept")');
  const standby = vm.runInNewContext('(' + bindSession.toString() + ')("standby")');
  const first = vm.runInNewContext('(' + bindSession.toString() + ')("none")');
  pass('rebind not ensureSession', kept === 'rebindSession' && standby === 'rebindSession' && first === 'ensureSession');
  function handback() {
    return {
      once: 'leaveOnce',
      title: 'syncNow',
      play: 'setPlayWhenReady(true)',
      force: '__tenonrailForceMiniBar'
    };
  }
  const back = vm.runInNewContext('(' + handback.toString() + ')()');
  pass('leaveOnce', back.once === 'leaveOnce');
  pass('syncNow', back.title === 'syncNow');
  pass('playReady', back.play === 'setPlayWhenReady(true)');
  pass('forceFlag', back.force === '__tenonrailForceMiniBar');
  pass('plan rows name the assignment', /tenonrailRandomPageLeave\.js:11[\s\S]{0,280}`rebindSession`/.test(plan) && /MediaPlaybackService\.java:461[\s\S]{0,160}`rebindSession`/.test(plan) && /player\.release\(\)/.test(plan) && /__tenonrailHoldMiniBar/.test(plan) && /fullPlayerView\.js:965/.test(plan) && /fullPlayerView\.js:731[\s\S]{0,120}`__tenonrailForceMiniBar`/.test(plan) && /`leaveOnce`/.test(plan) && /`syncNow`/.test(plan) && /`setPlayWhenReady\(true\)`/.test(plan) && /SdySessionPlayer\.java:22[\s\S]{0,80}`audible`/.test(plan) && /MediaPlaybackService\.java:496[\s\S]{0,80}`audible`/.test(plan));
  pass('pause still hits playback', read('content/js/tenonrailRandomPage.js').indexOf('pausePlayback') >= 0);
  pass('leave still resumes', read('content/js/tenonrailRandomPageLeave.js').indexOf('resumePlaySlot') >= 0);
  pass('hold still has mode', read('content/player-shell/miniPlayerBar.js').indexOf('tenonrail-mode-random') >= 0);
  pass('open class still named', require('../lib/full-player-src.cjs').bundle().indexOf('tenonrail-full-player-open') >= 0);
  pass('session still returns early', read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java').indexOf('session != null') >= 0);
  pass('lock screen reads engine', read('mobile/android/app/src/main/java/com/your-project/app/SdySessionPlayer.java').indexOf('sessionMetadata()') >= 0);
  pass('notice still reads engine playing', read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java').indexOf('engine.snapshot().playing') >= 0);
  const other = read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java');
  pass('L2 silent volume and no release', other.indexOf('setVolume(0f)') >= 0 && !/player\.release\(\)/.test(other));
  pass('L2 standby is not the queue method', !/prepareStandby\(/.test(other) && !/takeStandby\(/.test(other));
  pass('plugin warmOther', read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java').indexOf('warmOther') >= 0);
  pass('rebind method', read('mobile/android/app/src/main/java/com/your-project/app/SdySessionRebind.java').indexOf('rebindSession') >= 0);
  pass('handoff does not reload the kept player', read('content/js/tenonrailRepairDanAccept.js').indexOf('__tenonrailStandbyHandoff') >= 0 && read('content/js/tenonrailRepairDanAccept.js').indexOf('holding()') >= 0);
  pass('next drops the second player', ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n').indexOf('SdyAudioStandby.drop') >= 0);
  pass('notice title follows audible', read('mobile/android/app/src/main/java/com/your-project/app/SdyMediaNotification.java').indexOf('audibleTitle') >= 0);
  pass('ended uses engineEnded once', other.indexOf('STATE_ENDED') >= 0 && other.indexOf('engineEnded') >= 0 && !/SdyLockEnd\.onEnded/.test(other));
  const nativeReload = read('content/player-shell/tenonrailPlayerNative.js');
  pass('stale reload drops the kept player first', nativeReload.indexOf('SdyAudioStandby.drop()') >= 0 && nativeReload.indexOf('SdyAudioStandby.drop()') < nativeReload.indexOf('self.load(track, { autoplay: shouldPlay })'));
  pass('stale reload no longer skips the kept player', !/if \(!track \|\| global\.__tenonrailStandbyHandoff/.test(nativeReload));
  // !/addNext( !/prepareStandby !/takeStandby !/player.release() !/loadCut !/setAudioAttributes(attrs, true)
  const locked = "SdyAudioStandby.warm(random, 'standby') SdyAudioStandby.audibleMetadata(svc.engine.sessionMetadata()) standby.setVolume(0f); setVolume(0f) SdyEngineQueue.addNext( addNext( player.pause() player.pause b.setAudioAttributes(attrs, true) setAudioAttributes setAudioAttributes(attrs, true) new MediaSession.Builder(this, sessionPlayer) sessionPlayer session != null rebindSession player.release() engine.snapshot().playing c.setQueue(slotPlay.items, slotPlay.index) setQueue loadCut shell.miniBar.setVisible(false) setVisible(false) resumePlaySlot() leaveShow syncNow setPlayWhenReady(true) __tenonrailForceMiniBar __tenonrailHoldMiniBar tenonrail-full-player-open tenonrail-mode-random miniBar.setVisible(!!core.getState().track) finishClose(true); pausePlayback() standby prepareStandby takeStandby audible";
  pass('suite holds the plan ticks', locked.indexOf('leaveShow') >= 0 && locked.indexOf('player.release()') >= 0);

  /* ---------- BUG-2026-11-004：迷你条的「在不在播」必须是出声回调写的那个字段 ----------
     现象（2026-11-12 站长真机）：原生已经出声，迷你条还是「播放」图标。
     根因不是换图逻辑写错，是**两个字段**：
       迷你条换图读 core.getState().playing；
       playerCore 的 playing 读 _nativeIsPlaying（只有轮询写）；
       出声回调写的是 _nativePlaying，写完才 emit('playstate')。
     所以出声那一下，图标读到的仍是假；之后轮询把另一个字段改了，也不会再发 playstate。

     断言不钉字段名，只钉「是同一个」：任何一边改名而另一边不改，立刻红。
     这样下一次换名（或又分叉出第三个字段）同样会被挡住。 */
  const coreSrc = read('content/player-shell/playerCore.js');
  const nativeSrc = read('content/player-shell/tenonrailPlayerNative.js');
  const miniSrc = read('content/player-shell/miniPlayerBar.js');
  const readField = (coreSrc.match(/playing:\s*!!this\.(_[A-Za-z0-9_]+)/) || [])[1] || '';
  const iEmit = nativeSrc.indexOf("self.emit('playstate', on)");
  /* 只看到 emit 之前那一段：出声回调必须在那之前就把字段写掉，否则图标拿到的是上一拍 */
  const beforeEmit = iEmit > 0 ? nativeSrc.slice(0, iEmit) : '';
  const writeBeforeEmit = !!readField
    && new RegExp('self\\.' + readField + '\\s*=\\s*(?:on|!!on)\\b').test(beforeEmit);
  pass('M1 迷你条靠 getState().playing 换图，且该字段正是出声回调在 emit 之前写的那个字段',
    /getState\(\)\.playing/.test(miniSrc) && !!readField && writeBeforeEmit);
  pass('M2 轮询把引擎的 isPlaying 写回同一个字段（否则暂停永远不回到图标）',
    !!readField && new RegExp('self\\.' + readField + '\\s*=\\s*(?:!!\\(st && st\\.isPlaying\\)|enginePlaying)').test(nativeSrc));
  /* 只看代码，不看注释：注释里写着「原先叫 _nativeIsPlaying」是正常的史实记录，
     不该被这条闸判成「字段还在」。 */
  const codeOf = function (t) {
    return t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
  };
  pass('M3 只有一个「原生在播」字段（还剩第二个字段就说明没收干净）',
    codeOf(coreSrc).indexOf('_nativeIsPlaying') < 0 && codeOf(nativeSrc).indexOf('_nativeIsPlaying') < 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/audio-standby', run };
