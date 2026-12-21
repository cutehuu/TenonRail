const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';

const fs = require('fs');
const path = require('path');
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

  const plan = read('docs/鲁班锁-开页字幕跟进度实施方案.md');
  pass('plan opened', /已开/.test(plan) && /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('empty copy in plan', /开页字幕行还是空的，先听这一首/.test(plan));
  pass('contracts', /歌词包空则本曲先听，字后补/.test(read('regression/domains/play-open-cues/contracts.json')));

  const open = read('content/js/nativePlayerOpen.js');
  const cues = read('content/js/nativePlayerCues.js');
  const split = read('content/js/nativePlayerAcceptSplit.js');
  const enter = read('content/js/nativePlayerEnter.js');
  const panel = lyricsPanelSrc.bundle();
  const paint = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java')
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricHighlight.java');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  const video = require('../lib/video-pager-src.cjs').bundle();
  const fx = read('content/js/nativePlayerFx.js');
  const fog = read('content/js/nativePlayerEnterFog.js');

  pass('lite open present', /lite: true/.test(open));
  pass('lite pack uses cuesFromTrack 20', /nativePlayerCuesPayload\(track, false, 20\)/.test(cues));
  pass('split env sleep', /env\.settleSleepNavAccept\(st\)/.test(split) && /env\.settleFollowChromeAccept\(st\)/.test(split));
  pass('enter four words', /not-native/.test(enter) && /no-plugin/.test(enter) && /no-track/.test(enter) && /open-failed/.test(enter));
  pass('highlight empty return', /cues\.isEmpty\(\)/.test(paint));
  pass('DEPLOY work.php', deploy.indexOf("'api/content/work.php'") !== -1);
  pass('hotfiles work.php', hot.indexOf("'api/content/work.php'") !== -1);
  pass('video kick two paths', /function kick\(/.test(video) && /runNativeAnim/.test(video) && /runStripAnim/.test(video));
  pass('deferHeavy waits hasSrt', /deferHeavy = !shared\.hasSrt && global\.SdyLyricsMode\.isClassicShellMode\(/.test(panel));
  pass('play.open.cues overlay', /play\.open\.cues/.test(read('content/js/nativePlayerGif.js')) && /play\.open\.cues/.test(cues));
  pass('gif held then pin', /spec\.bg === 'gif'/.test(fog) && /pinHeldGifVisual/.test(fx) === false && /pinHeldGifVisual/.test(read('content/js/nativePlayerGif.js')));
  pass('skipLite by nCue', /skipLite = !!\(opts\.lite && !\(lyrics\.cues/.test(read('content/js/nativePlayerPush.js')));
  pass('visual pair', /play-open-cues/.test(read('regression/local/visual-same-spec.json')));
  pass('capability', /play.open.cues/.test(read('regression/local/capability-items.json')));
  pass('fetch work path', /api\/content\/work\.php/.test(cues));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-open-cues', run };
