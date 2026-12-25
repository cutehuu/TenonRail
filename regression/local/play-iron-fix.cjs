'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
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

  const plan = read('docs/鲁班锁-荣耀三星播放铁证实施方案.md');
  pass('plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('plan lists 暂时改不了', /暂时改不了/.test(plan) && /rPlayX/.test(plan));

  const diag = read('content/js/nativePlayDiagProbe.js') + read('content/js/tenonrailRepairDanAccept.js');
  pass('resume-core probe', /resume-core/.test(diag) && /leaveTid/.test(diag));
  pass('id-mismatch probe', /id-mismatch/.test(diag));
  pass('overlay-mute-clock probe', /overlay-clock-emitted/.test(diag) && /reason: 'ok'/.test(diag));

  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  pass('_pullNativeState mismatch', /engineTid !== wantTid/.test(core) && /SdyNativePlayDiag\.mismatch/.test(core));
  pass('overlay mute timeupdate', /tenonrail-native-player-ui/.test(core) && /muteClock/.test(core)
    && /self\.emit\('timeupdate'/.test(core));
  pass('waitUntilNativeTrack timeout requires tid',
    /return !!\(ready && wantId && tid === wantId\)/.test(
      read('content/player-shell/nativePlaylistSeek.js')
      + read('content/player-shell/nativePlaylistSeekHit.js')
    ));
  pass('auth-timeout lastAuth', /auth-timeout/.test(read('content/player-shell/tenonrailPlayStartAccept.js')) && /lastAuth/.test(read('content/player-shell/tenonrailPlayStartAccept.js')));

  const app = read('content/js/content-app.js') + read('content/js/tenonrailContentPlay.js');
  const page = read('content/js/tenonrailRandomPage.js');
  pass('playRandom consumeResume', /consumeResume\(\)/.test(page) && /SdyRandomPage\.play/.test(app));
  pass('pool url /api/random/pool.php', /['"]\/api\/random\/pool\.php['"]/.test(page + read('content/js/tenonrailRandomOpen.js')));
  pass('consumeResume fn', /function consumeResume/.test(page));

  const fogP = read('content/js/nativeFogFlickerProbe.js');
  const iron = read('content/js/nativePlayIronProbe.js');
  pass('fogGapRaw', /fogGapRaw/.test(iron) && /fogGapRaw/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeFog.java')));
  pass('cue0 sample', /cue0Sample/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricCues.java'))
    && /jsCue0/.test(read('content/js/nativePlayCuePack.js')) && /natCue0/.test(read('content/js/nativePlayCuePack.js'))
    && /paintCue0/.test(read('content/js/nativePlayCuePack.js'))
    && /paintCue0/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyricPaint.java')));
  pass('resume leaveTid vs coreTid', /leaveTid/.test(read('content/js/nativePlayResume.js')) && /left !== now/.test(read('content/js/nativePlayResume.js')));
  pass('fog jank delegates', /SdyPlayIronProbe/.test(fogP));

  const host = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java');
  const surf = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlFogSurface.java');
  pass('pauseFogKeepCover keep when usesFog', /pauseFogKeepCover/.test(host) && /usesFogBg\(\)/.test(host));
  pass('isFogDisplayed requires active', /isFogDisplayed[\s\S]*SdyGlBgHost\.active/.test(surf));
  pass('isFogDisplayed exists', /isFogDisplayed/.test(surf));
  pass('isActive uses Host.active', /SdyGlBgHost\.active/.test(surf));

  const layout = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLayout.java')
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyRandomProbeGeom.java');
  pass('rPlayX rHostW rPlayOn', /rPlayX/.test(layout) && /rHostW/.test(layout) && /rPlayOn/.test(layout));

  const webFog = read('content/js/tenonrailRandomWebFog.js');
  pass('web fog activate', /function activate/.test(webFog));
  const plug = read('content/player-shell/mode/chazuoPluginRunner.js');
  pass('PLUGIN_ID_BY_MODE random cloud', /random: 'volumetric-cloud-webgl'/.test(plug));

  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  pass('DEPLOY_FILES pool.php', /api\/random\/pool\.php/.test(deploy));
  pass('web-hotfiles pool.php', /api\/random\/pool\.php/.test(hot));

  const contracts = read('regression/domains/random-page/contracts.json');
  pass('empty pool copy', /还没有可播的随机作品/.test(contracts));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'play-iron-fix', run };
