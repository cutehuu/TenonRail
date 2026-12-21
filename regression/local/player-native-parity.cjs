'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 原生播放对标：列表+预签+workId 文件+结束不重 prepare。听书 standby 已删。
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
  const focus = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineFocus.java');
  const cache = read('content/js/tenonrailAudioCache.js');
  const disk = read('mobile/android/app/src/main/java/com/your-project/app/SdyWorkAudioFile.java');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const list = read('content/player-shell/nativePlaylist.js')
    + read('content/player-shell/nativePlaylistPrepare.js');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const contracts = read('regression/domains/player-native/contracts.json');
  const video = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativeVideoEngine.java');
  const q = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayQueue.java');
  const plug = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');

  pass('setMediaItems', /setMediaItems\(/.test(eng));
  pass('no audio prepareStandby', !/void prepareStandby\(/.test(eng));
  pass('video standby stays', /standby/.test(video));
  pass('SPEECH not MUSIC', /AUDIO_CONTENT_TYPE_SPEECH/.test(focus) && !/AUDIO_CONTENT_TYPE_MUSIC/.test(focus));
  pass('no SimpleCache in engine', !/SimpleCache/.test(eng));
  pass('workId disk file', /work-" \+ id/.test(disk) || /work-" \+ id/.test(disk.replace(/'/g, '"')));
  pass('offline cache keyed by work id', /work-' \+ String\(workId\)/.test(cache));
  pass('prefetch skips myRead', /myRead/.test(list) && /_maybePrefetchNative/.test(core));
  pass('addNext plugin', /void addNext\(/.test(eng) && /prepareStandby/.test(plug));
  pass('nextSigned queue', /nextSigned\(/.test(q) && /follow-read/.test(q));
  pass('skip prepare when same track', /didPrepare/.test(list) && /prepareOrSkip/.test(core));
  pass('probe list+cache', /native-play\.list/.test(list) && /noteCache/.test(cache));
  pass('DEPLOY_FILES get_audio', /'api\/get_audio\.php'/.test(deploy));
  pass('contracts no-crossfade', /交叉淡化不对标：正文会被吃掉，仍 SPEECH 硬切/.test(contracts));
  pass('contracts no-follow-neighbor', /跟读私有麦不进引擎播放列表邻居/.test(contracts));
  pass('contracts cache-key', /缓存键不是签名 URL：未命中仍走 get_audio 拉流/.test(contracts));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-native-parity', run };
