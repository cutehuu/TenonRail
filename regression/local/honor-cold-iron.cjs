'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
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

  const plan = read('docs/鲁班锁-荣耀冷启开屏与播放铁证实施方案.md');
  pass('plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('cold start flow', /scheduleHideSplashWhenHomeReady/.test(plan) && /homeGridLaidOut/.test(plan));
  pass('sleep is web', /sleep-timer-menu/.test(plan) && /不是/.test(plan));
  pass('empty copy', /暂无带字幕的作品/.test(plan));
  pass('DEPLOY_FILES', /works\.php/.test(plan));

  const app = read('content/js/native/native-splash.js');
  const splash = read('content/js/tenonrailShellSplash.js');
  pass('splash tick 120', /tries >= 120/.test(splash));
  pass('timeout not wait loadOn', /tries >= 120/.test(splash)
    && !/tries >= 120 && \(!global\.SdyHomeChromeReady \|\| global\.SdyHomeChromeReady\.allowTimeoutHide\(\)\)/.test(splash));
  pass('homeGridLaidOut', /homeGridLaidOut/.test(app) && /home-work-item/.test(app));

  const home = require('../lib/home-shell-src.cjs').bundle();
  pass('lazyLoad on applySlide', /function applySlide[\s\S]*lazyLoadPage/.test(home));
  pass('empty grid copy', /暂无带字幕的作品/.test(read('content/js/tenonrailHomeRecommendApply.js')));
  pass('splash empty ready', /SdyHomeChromeReady/.test(app) && /tenonrailHomeChromeReady/.test(versionJsText()));
  pass('splash shell-first gate', /shellReady/.test(read('content/js/tenonrailHomeChromeReady.js'))
    && /shellReady/.test(app));
  pass('loadOn snap', /loadOn: loadingOn\(\)/.test(read('content/js/tenonrailHomeChromeReady.js')));
  pass('kick if loading already on', /if \(loadingOn\(\)\) recKicked = 1/.test(read('content/js/tenonrailHomeChromeReady.js')));
  pass('reveal no inset stall', /function revealHomeAfterPaint[\s\S]*afterSat\(\);/.test(app)
    && !/whenInsetsReady[\s\S]{0,180}\.then\(afterSat\)/.test(app));

  const sleepJs = read('content/js/sleepTimer.js') + read('content/js/nativePlayerWebSheet.js');
  pass('sleep-sheet probe', /native-play.sleep-sheet/.test(read('content/js/nativePlaySleepProbe.js')));
  pass('openNativeWebSheet sleep kind', /kind === 'sleep'|return 'sleep'/.test(sleepJs));

  const life = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
  const host = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java');
  pass('sleep skip revealWeb', /kind !== 'sleep'/.test(read('content/js/nativePlayerWebSheet.js')));
  pass('fog sheet keep', /prepareSheetOut[\s\S]*pauseFogSurface\(\)/.test(host) && /prepareSheetOut/.test(life));
  pass('fog-stuck not lie', /nativeUsesFog/.test(read('content/js/tenonrailNativeCloseBind.js')));
  pass('sheet web not grey', /usesFogBg\(\) \? Color.TRANSPARENT/.test(host));
  const randomChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyRandomChromePart.java');
  pass('random keep GL fog', /goneOverlayChrome[\s\S]*GLSurfaceView/.test(randomChrome));
  pass('random hide slot on fog', /sdy_native_gl_slot[\s\S]*usesFogBg\(\)/.test(randomChrome));
  pass('load cuts by engine tid', /_nativeTrackId \|\| this\._htmlTrackId/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('push track ui without waiting cover', /return Promise.resolve\(plug.updateTrack\(fields\)\)\.then\(function \(\) \{/.test(read('content/js/nativePlayerPush.js'))
    && !/Promise\.all\(\[coverP, uiP\]\)/.test(read('content/js/nativePlayerPush.js')));
  pass('random title prefers openTitle', /openTitle != null && !s.openTitle.isEmpty\(\)/.test(randomChrome));
  const { collectJsFiles } = require('../../scripts/lib/tenonrail-version-js-files.cjs');
  const jsFilesBlock = collectJsFiles(repoRoot()).join('\n');
  pass('pdf vendors not cold', !/html2canvas/.test(jsFilesBlock) && !/jspdf\.umd/.test(jsFilesBlock));
  pass('pdf vendor loader in jsFiles', /playerDocExportVendors\.js/.test(jsFilesBlock));
  pass('doc export lazy vendors', /function whenReady/.test(read('content/js/playerDocExportVendors.js')));

  return { ok, lines };
}

module.exports = { name: 'honor-cold-iron', run };
