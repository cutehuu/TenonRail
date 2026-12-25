'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { aheadPair } = require('../lib/ahead-window.cjs');

function read(rel) {
  let abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs) && /^docs\//.test(rel)) {
    const hist = path.join(baseFor(repoRoot(), rel || ''), 'docs', '历史方案', rel.slice(5));
    if (fs.existsSync(hist)) abs = hist;
  }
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

  const plan = read('docs/鲁班锁-灭屏连播收尾实施方案.md');
  pass('plan opened', /已开/.test(plan) && /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('plan no bigger LoadControl', /不加大 LoadControl/.test(plan) && /AUDIO_CONTENT_TYPE_SPEECH/.test(plan));
  pass('contracts dead copy', /锁屏没有下一首可播，当前曲结束/.test(read('regression/domains/play-lock-end/contracts.json')));

  const svc = read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java');
  const lock = read('mobile/android/app/src/main/java/com/your-project/app/SdyLockEnd.java');
  const qe = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineQueue.java');
  const pq = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayQueue.java');
  const skip = read('content/js/tenonrailRandomSkip.js');
  const list = read('content/player-shell/nativePlaylistSeek.js');
  const lockJs = read('content/player-shell/nativeLockEnd.js');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const focus = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineFocus.java');
  const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const oss = read('includes/oss-signed-url.php');

  pass('handleEnded not only queueLive', /SdyLockEnd\.onEnded/.test(svc)
    && /static void onEnded/.test(lock)
    && /advanceFromSnap\(svc, dir\)/.test(lock)
    && !/last && !PlaybackKeepAlivePlugin\.queueLive\(\)/.test(svc));
  pass('javaNext extra', /data.put\("javaNext"/.test(lock) && /onEngineEnded/.test(lockJs) && /Number\(ev.javaNext\)/.test(lockJs));
  pass('random ended not early', /!"ended"\.equals\(d\)/.test(lock));
  pass('rowStale 60s', /rowStale/.test(lock) && /< 60/.test(lock));
  pass('engineSkip ended', /dir === 'ended'/.test(core));
  pass('prefetchKind early depth ≥1', (/depth: depth, kind: 'soft'/.test(skip) || /depth: 1, kind: 'soft'/.test(skip))
    && !/live: true, depth: 0/.test(skip)
    && aheadPair(read('content/js/tenonrailAheadBuffer.js'), eng));
  pass('prefetch uses prefetchKind', /kindOf|prefetchKind/.test(read('content/js/tenonrailAheadBuffer.js'))
    && /SdyAheadBuffer\.fillNative/.test(list));
  pass('SPEECH stays', /AUDIO_CONTENT_TYPE_SPEECH/.test(focus) && !/AUDIO_CONTENT_TYPE_MUSIC/.test(focus));
  pass('LoadControl 15-50 still', /15_000, 50_000/.test(eng));
  pass('DEPLOY get_audio', deploy.indexOf("'api/get_audio.php'") !== -1);
  pass('oss default 900', /OSS_SIGNED_URL_TTL', '900'/.test(oss) || /'900'/.test(oss));
  pass('visual pair listed', /play-lock-end/.test(read('regression/local/visual-same-spec.json')));
  pass('capability item', /play.lock.end/.test(read('regression/local/capability-items.json')));
  pass('accept play.lock.end', /play\.lock\.end/.test(lockJs));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-lock-end', run };
