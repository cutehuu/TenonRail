'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 维修单 2026-09-23 方案：开刀前锁现网挂钩。
 * 合同：docs/鲁班锁-维修单20260923实施方案.md
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)));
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

  const planRel = 'docs/鲁班锁-维修单20260923实施方案.md';
  const plan = read(planRel);
  pass(
    'repair-dan-20260923 plan exists with standard mark',
    exists(planRel) && /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan)
  );
  pass('plan says no new PHP DEPLOY_FILES', /DEPLOY_FILES/.test(plan) && /无新 PHP/.test(plan));

  pass(
    'gif hold overlayLive then applyNativeVisual',
    /overlayLive/.test(read('content/js/nativePlayerEnterGifHold.js'))
      && /holdGif/.test(read('content/js/nativePlayerEnterGifHold.js'))
      && /GifHold\.beforeVisual/.test(read('content/js/nativePlayerEnterFog.js'))
  );
  pass(
    'preview enter uses setMode force',
    /setMode\(id,\s*false,\s*true\)/.test(read('content/player-shell/mode/playerModeSheet.js'))
  );
  pass(
    'pack fetch uses catalog size',
    /packKnownBytes/.test(read('content/js/tenonrailThemeEngine.js'))
      && /function fetchPackBuffer/.test(read('content/js/tenonrailThemePackFetch.js'))
  );
  pass('short progress still probes progressInline', /progressInline/.test(read('content/js/nativePlayerAcceptSplit.js')));
  pass('Java still reports chromeProgressInline', /chromeProgressInline/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java')));
  pass('readHomeTopChrome still measures catH', /catH/.test(read('content/js/nativePlayerHost.js')));
  pass('close still catnav-short', /catnav-short/.test(read('content/js/tenonrailRepairDanRound.js')));
  pass('close showNav before catH', /prepHomeClose/.test(read('content/js/tenonrailRepairDanRound.js'))
    && /SdyRepairDanRound/.test(read('content/js/nativePlayerAcceptUi.js')));
  pass('emptyExtra still native-empty', /native-empty/.test(read('content/js/nativePlayCuePack.js')));
  pass('id-aligned native-empty clears lastNativeUiPushKey', /lastNativeUiPushKey = ''/.test(read('content/js/tenonrailRepairDanRound.js')));
  pass('fog-hollow waits fogCloudN', /fogCloudN > 0/.test(read('content/js/nativePlayerAcceptCloud.js'))
    && /fog-hollow/.test(read('content/js/nativePlayerAcceptCloud.js')));
  pass('java-miss extra has overlayLive', /overlayLive/.test(read('content/js/nativePlayerAcceptMode.js')));
  pass('web fog still activate', /async activate\(manager, context\)/.test(read('content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js')));
  pass('fireReuse still in SdyFireBg', /fireReuse = 1/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java')));
  pass('short progress pin time-seek-duration', /sdy_native_player_time/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyProgressRow.java'))
    && /SdyProgressRow\.applyShort/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java')));
  const shortStyle=cssRules(read('content/css/content-app.css'));
  pass('web short progress order 1-2-3', ['#full-time-current','#full-seek-bar','#full-time-duration'].every((item,i)=>
    shortStyle.has('.panel-player:not(.is-long-lyrics) '+item,{order:String(i+1)},'')));
  pass('portrait fire reuse only same path', /nextPath\.equals\(bgBmpPath\)/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java')));
  pass('enterNativeIfOpen still skip-closed', /native-skip-closed/.test(read('content/player-shell/mode/playerModeRegistry.js')));
  pass('player-skin-store still locks fetch and hold', /SdyThemePackFetch/.test(read('regression/local/player-skin-store.cjs'))
    && /nativePlayerEnterGifHold/.test(read('regression/local/player-skin-store.cjs')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/repair-dan-20260923', run };
