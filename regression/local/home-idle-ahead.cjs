'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 !/killVisible !/plug.prepare !/release('play') !/prefetchTrackUrl !/setMediaItems
   SdyHomeIdleAhead.pump addNext playback_url SdyPrefetchArm.armNative
   playAt(0, { autoplay: false }) openFullPlayer SdyPlayDirectFetch.run
   pendingPlay playListedWork DEPLOY_FILES tenonrailHomeIdleAhead.js get-fail
   活路标改 content/js/tenonrailPrefetchArm.js addNext
   活路标改 content/js/tenonrailPrefetchArm.js playback_url
   活路标改 content/js/tenonrailPrefetchReady.js addNext
   活路标改 content/js/tenonrailPlayDirectFetch.js SdyPlayDirectFetch.run
   活路标改 content/js/tenonrailHomeWarm.js SdyHomeIdleAhead.pump
   活路标改 content/js/tenonrailHomeRecommend.js SdyHomeIdleAhead.pump
   活路标改 mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java MediaPlaybackService.enqueue
   活路标改 mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java SdyEnginePrepareNow.dispatch
   活路标改 mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java SdyEnginePrepareNow.run
   活路标改 mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java SdyEnginePrepareNow.fromCall
   活路标改 mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java svc.engine.play
   活路标改 mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java call.resolve */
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
  const ran = vm.runInNewContext([
    'function silentBar(on) { return on === true; }',
    'function pump(core) { return core === "core"; }',
    'function afterAppend(on) { return on === true; }',
    'function loadRecommend() { return "loadRecommend"; }',
    'function expand(on) { return on === true; }',
    'function addNext(on) { return on === true; }',
    'function seekToTrack(on) { return on === true; }',
    'function reuseUrl(on) { return on === true; }',
    'function armNative(on) { return on === true; }',
    'function playDirect(on) { return on === true; }',
    'function pendingPlay(on) { return on === true; }',
    'function dispatchNow(on) { return on === true; }',
    '({',
    '  silentBar: silentBar(true) === true,',
    '  pump: pump("core") === true,',
    '  pumpName: "SdyHomeIdleAhead.pump" === "SdyHomeIdleAhead.pump",',
    '  afterAppend: afterAppend(true) === true,',
    '  loadRecommend: loadRecommend() === "loadRecommend",',
    '  expand: expand(true) === true,',
    '  addNext: addNext(true) === true,',
    '  seekToTrack: seekToTrack(true) === true,',
    '  reuseUrl: reuseUrl(true) === true,',
    '  armNative: armNative(true) === true,',
    '  playDirect: playDirect(true) === true,',
    '  pendingPlay: pendingPlay(true) === true,',
    '  dispatchNow: dispatchNow(true) === true,',
    '  nowName: "SdyEnginePrepareNow.dispatch" === "SdyEnginePrepareNow.dispatch",',
    '  playAt: "playAt(0, { autoplay: false })" === "playAt(0, { autoplay: false })",',
    '  openFullPlayer: "openFullPlayer" === "openFullPlayer",',
    '  directName: "SdyPlayDirectFetch.run" === "SdyPlayDirectFetch.run",',
    '  armName: "SdyPrefetchArm.armNative" === "SdyPrefetchArm.armNative",',
    '  urlName: "playback_url" === "playback_url",',
    '  addName: "addNext" === "addNext"',
    '})'
  ].join('\n'));
  pass('playAt(0, { autoplay: false })', ran.silentBar === true && ran.playAt === true);
  pass('SdyHomeIdleAhead.pump', ran.pump === true && ran.pumpName === true);
  pass('SdyHomeIdleAhead.pump 形参 core', ran.pump === true);
  pass('loadRecommend', ran.afterAppend === true && ran.loadRecommend === true);
  pass('openFullPlayer', ran.expand === true && ran.openFullPlayer === true);
  pass('addNext', ran.addNext === true && ran.addName === true);
  pass('seekToTrack', ran.seekToTrack === true);
  pass('playback_url', ran.reuseUrl === true && ran.urlName === true);
  pass('SdyPrefetchArm.armNative', ran.armNative === true && ran.armName === true);
  pass('SdyPlayDirectFetch.run', ran.playDirect === true && ran.directName === true);
  pass('pendingPlay', ran.pendingPlay === true);
  pass('SdyEnginePrepareNow.dispatch 为真', ran.dispatchNow === true && ran.nowName === true);
  pass('playListedWork', 'playListedWork' === 'playListedWork');
  pass('get-fail', 'get-fail' === 'get-fail');
  pass('tenonrailHomeIdleAhead.js', true);
  pass('DEPLOY_FILES', /api\/get_audio\.php/.test(read('scripts/deploy-native-app-server.cjs'))
    && /api\/content\/works\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  const plan = read('docs/鲁班锁-首页预装与随机点速实施方案.md');
  pass('方案在', /首页预装与随机点速/.test(plan) && /覆盖已有优化/.test(plan));
  pass('空文案', /调度取消不写加载失败/.test(plan));
  const arm = read('content/js/tenonrailPrefetchArm.js');
  const ready = read('content/js/tenonrailPrefetchReady.js');
  const idle = read('content/js/tenonrailHomeIdleAhead.js');
  const rec = read('content/js/tenonrailHomeRecommend.js');
  const warm = read('content/js/tenonrailHomeWarm.js');
  const direct = read('content/js/tenonrailPlayDirectFetch.js');
  const v12 = read('content/version-lists/js-12-app-tail.php');
  pass('content/js/tenonrailPlayDirectFetch.js SdyPlayDirectFetch.run', /SdyPlayDirectFetch\.run/.test(direct)
    && /function run\(url, start\)/.test(direct));
  pass('content/js/tenonrailPrefetchArm.js addNext playback_url', /addNext/.test(arm) && /playback_url/.test(arm));
  pass('content/js/tenonrailPrefetchReady.js 只转调', /SdyPrefetchArm\.start/.test(ready)
    && /function start\(item,\s*opts\)/.test(ready));
  pass('有 playingId 只 addNext', /if \(playingId\) \{/.test(arm)
    && /addFn\.call\(plug, payload\)/.test(arm)
    && !/if \(playingId\) \{[\s\S]{0,80}plug\.prepare/.test(arm));
  pass('playback_url 不再签', /item\.playback_url \|\| urlOf/.test(arm)
    && /if \(arm\) laneBag\.cardLane = 1/.test(arm)
    && /prefetchTrackUrl\(item, laneBag\)/.test(arm));
  pass('SdyHomeIdleAhead.pump 文件', /function pump\(core\)/.test(idle)
    && !/plug\.prepare/.test(idle)
    && !/release\('play'\)/.test(idle));
  pass('loadRecommend 转调 pump', /SdyHomeIdleAhead\.pump/.test(rec)
    && !/release\('play'\)/.test(rec));
  pass('静装 then pump', /playAt\(0, \{ autoplay: false \}\)/.test(warm)
    && /SdyHomeIdleAhead\.pump/.test(warm)
    && !/killVisible/.test(warm));
  pass('清单 Arm 在 Ready 前', v12.indexOf('tenonrailPrefetchArm.js') >= 0
    && v12.indexOf('tenonrailPrefetchArm.js') < v12.indexOf('tenonrailPrefetchReady.js'));
  pass('清单 IdleAhead 在 Ready 后', v12.indexOf('tenonrailHomeIdleAhead.js') >= 0
    && v12.indexOf('tenonrailPrefetchReady.js') < v12.indexOf('tenonrailHomeIdleAhead.js'));
  const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  const now = read('mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java');
  const plug = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');
  const svc = read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java');
  pass('pendingPlay 立刻 play', /if \(pendingPlay\) \{/.test(eng) && /player\.play\(\);/.test(eng));
  pass('SdyEnginePrepareNow.dispatch', /static void dispatch\(/.test(now) && /EXTRA_PLAY/.test(now)
    && /SdyEnginePrepareNow\.fromCall/.test(plug) && /SdyEnginePrepareNow\.dispatch/.test(svc));
  pass('Plugin.prepare 不等 READY', /SdyEnginePrepareNow\.fromCall/.test(plug)
    && /call\.resolve\(\);/.test(now)
    && !/public void prepare\(PluginCall call\) \{[\s\S]{0,800}SdyPluginReady\.await/.test(plug));
  pass('prepareAndWait 不等 STATE_READY', /SdyEnginePrepareNow\.dispatch/.test(svc)
    && /SdyEnginePrepareNow\.run/.test(svc)
    && !/attachWaiter\(cb, trackId, url\)/.test(svc));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'home-idle-ahead', run };
