'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 原生播放性能方案：刀 A–F 落地后的现网锁。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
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

  const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  const tee = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineTee.java');
  const plug = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');
  const sess = read('mobile/android/app/src/main/java/com/your-project/app/SdySessionPlayer.java');
  const svc = read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const focus = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineFocus.java');
  const clock = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
  const q = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayQueue.java');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  const contracts = read('regression/domains/player-native/contracts.json');
  const video = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativeVideoEngine.java');
  const opt = read('regression/local/native-page-opt.cjs');

  pass('REPEAT_MODE_OFF', /setRepeatMode\(Player\.REPEAT_MODE_OFF\)/.test(eng));
  pass('no ViaPlugin in engine', !/ViaPlugin/.test(eng));
  pass('LoadControl', /DefaultLoadControl/.test(eng) && /WAKE_MODE_NETWORK/.test(eng));
  pass('no replaceMediaItem', !/replaceMediaItem/.test(eng));
  pass('sessionMetadata', /sessionMetadata\(/.test(eng) && /getMediaMetadata/.test(sess));
  pass('userPaused', /boolean userPaused/.test(eng) && /userPaused\(\)/.test(eng));
  pass('onUiForeground no isPlaying pause', /onUiForeground/.test(svc) && !/if \(!svc\.engine\.isPlaying\(\)\) \{\s*svc\.engine\.pause\(\)/.test(svc));
  pass('audio no standby', !/prepareStandby\(/.test(eng) && !/takeStandby\(/.test(eng));
  pass('setMediaItems list', /setMediaItems\(/.test(eng));
  pass('video standby stays', /standby/.test(video));
  pass('Tee gate showing pcm', /isShowing\(\)/.test(tee) && /usesPcm\(\)/.test(tee));
  pass('clock 100ms', /postFrameCallbackDelayed\(this, 100\)/.test(clock));
  pass('emitSkip snap fallback', /skipFromSnap/.test(plug) && /sQueueLive/.test(plug));
  pass('SdyPlayQueue', /nextIndex/.test(q) && /playback_url/.test(q));
  pass('SPEECH content type', /AUDIO_CONTENT_TYPE_SPEECH/.test(focus));
  pass('DEPLOY_FILES api/get_audio.php', /'api\/get_audio\.php'/.test(deploy));
  pass('web-hotfiles get_audio', /api\/get_audio\.php/.test(hot));
  pass('engineEnded to _onTrackEnded', /engineEnded/.test(core) && /_onTrackEnded/.test(core));
  pass('prefetch addNext', (/prepareStandby|addNext/.test(read('content/js/tenonrailAheadBuffer.js'))
    || /prepareStandby/.test(read('content/player-shell/nativePlaylistSeek.js')))
    && /_maybePrefetchNative/.test(core));
  pass('overlay poll skip', /tenonrail-native-player-ui/.test(core) && /ticks % 8/.test(core));
  pass('setQueueSnapshot', /setQueueSnapshot/.test(core) && /setQueueSnapshot/.test(plug));
  pass('probes', /native-play\.gap/.test(read('content/player-shell/nativePlaylistTimeout.js'))
    && /native-play\.buffer/.test(read('content/js/nativePlayDiagProbe.js')));
  pass('contracts skip-dead copy', /锁屏切曲无反应，当前曲继续/.test(contracts));
  pass('native-page-opt still attach lock', /enterNativeSurface/.test(opt));
  pass('capability play.native.perf', /play\.native\.perf/.test(read('regression/local/capability-items.json')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-native-perf', run };
