'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 原生页结构精炼：锁行为指纹。搬家可以，改 reason/时长/公式则红。
 */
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

  const planRel = 'docs/鲁班锁-原生页结构精炼实施方案.md';
  const plan = read(planRel);
  const js = read('content/js/tenonrailNativePlayer.js');
  const acc = read('content/js/nativePlayerAccept.js');
  const accSheet = read('content/js/nativePlayerAcceptSheet.js');
  const color = read('content/js/nativePlayerColor.js');
  const host = read('content/js/nativePlayerHost.js');
  const openJs = read('content/js/nativePlayerOpen.js')
    + '\n'
    + read('content/js/nativePlayerAttach.js')
    + '\n'
    + read('content/js/nativePlayerMode.js')
    + '\n'
    + read('content/js/nativePlayerPush.js');
  const enterJs = read('content/js/nativePlayerEnter.js');
  const page = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
  const followChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java');
  const probe = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeCore.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLayout.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeFog.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyrics.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyricPaint.java');
  const state = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java');
  const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineTee.java');
  const cover = read('mobile/android/app/src/main/java/com/your-project/app/SdyCoverCache.java');
  const debt = read('regression/locks/player-native-debt.cjs');

  pass(
    'refine plan exists',
    /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan) && /不要改现有行为/.test(plan)
  );
  pass('no ViaPlugin', !/ViaPlugin/.test(js) && !/ViaPlugin/.test(acc) && !/ViaPlugin/.test(accSheet) && !/ViaPlugin/.test(color) && !/ViaPlugin/.test(host) && !/ViaPlugin/.test(openJs));
  pass(
    'enter early reasons unchanged',
    /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
      && /reason: 'no-track'/.test(enterJs)
      && (/reason: 'open-failed'/.test(enterJs) || /reason: 'open-failed'/.test(openJs))
  );
  pass(
    'conceal hide and reveal show',
    /function concealWebPlayerPage\(/.test(host)
      && /panel\.hidden = true/.test(host)
      && /function revealWebPlayerAfterNative\(/.test(host)
      && /SdyStateWrite\.reveal\(panel\)/.test(host)
      && !/function concealWebPlayerPage\(/.test(js)
  );
  pass('sheet duration 240', /SHEET_MS = 240/.test(page));
  pass('chrome heartbeat choreographer', /Choreographer/.test(page) && /positionPulse/.test(page) && /pulseClock/.test(page) && !/postDelayed\(chromeTick, 250\)/.test(page) && !/postDelayed\(this, 500\)/.test(page));
  pass('follow pulse 3000', /followReadPulse\.setDuration\(3000\)/.test(followChrome) && !/void stopFollowReadPulse\(/.test(page));
  pass(
    'chromeLayout fakeLandscape land',
    /static String chromeLayout\(\) \{\s*if \(fakeLandscape\) \{\s*return "land";/.test(state)
  );
  pass('engine still prepareSeq pcm referer', /prepareSeq/.test(eng) && /buildPcmTee\(\)/.test(eng) && /songduke\.com/.test(eng));
  pass(
    'cover download UA follows appUserAgent',
    /SdyCrashLogStore\.appUserAgent\(ctx\)/.test(cover)
      && !/TenonRailApp\/1\.3\.3/.test(cover)
  );
  pass("debt lock file still present", /name: 'locks\/player-native-debt'/.test(debt));
  pass(
    'plan forbids shrinking PENDING',
    /PENDING 条数本刀不得减少/.test(plan) || /PENDING 不减少/.test(plan)
  );
  const coverChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyCoverChrome.java');
  const bgFn = coverChrome;
  pass(
    'knife A bindBgCover pageView',
    /pageView\(R\.id\.sdy_native_player_bg\)/.test(bgFn)
      && /pageView\(R\.id\.sdy_native_player_scrim\)/.test(bgFn)
      && !/overlay\.findViewById/.test(bgFn)
  );
  pass(
    'knife B bags on State not Page fields',
    /static boolean sleepOn;/.test(state)
      && /static boolean favorited;/.test(state)
      && /static boolean studyAllowed;/.test(state)
      && !/private static boolean sleepOn;/.test(page)
      && !/private static boolean studyAllowed;/.test(page)
  );
  pass(
    'knife C ModeRow on State parse on State',
    /static final class ModeRow \{/.test(state)
      && /static final List<ModeRow> modes/.test(state)
      && /Math\.min\(arr\.length\(\), 20\)/.test(state)
      && /function setModes/.test(page) === false
      && /static void setModes\(String modesJson, String activeId\)/.test(state)
      && !/static void setModes\(/.test(page)
      && !/static void bindCommentBadge\(/.test(page)
      && !/private static final class ModeRow/.test(page)
  );
  pass(
    'knife D color helpers in nativePlayerColor.js',
    /function resolveColorHex\(coverUrl\)/.test(color)
      && /function setNativeGlBg\(on, kind, coverHex\)/.test(color)
      && /#bbc7a4/.test(color)
      && /#88c710/.test(color)
      && !/function resolveColorHex\(coverUrl\)/.test(js)
      && /TenonRailNativePlayerColor/.test(openJs)
  );
  pass(
    'knife E host conceal reveal bgHost',
    /function concealWebPlayerPage\(/.test(host)
      && /panel\.hidden = true/.test(host)
      && /SdyStateWrite\.reveal\(panel\)/.test(host)
      && /function prepareNativeBgHost\(/.test(host)
      && /function teardownNativeBgHost\(/.test(host)
      && /TenonRailNativePlayerHost/.test(openJs)
      && !/function prepareNativeBgHost\(/.test(js)
  );
  pass(
    'knife F accept sheet split',
    /function settleNativeSheetAccept\(/.test(accSheet)
      && /extra\.sheetKind = env\.nativeWebSheetKind/.test(accSheet)
      && /acceptOnce\('native-sheet\.open'/.test(accSheet)
      && !/function settleNativeSheetAccept\(/.test(acc)
      && /function acceptOnce\(probe, extra\)/.test(acc)
      && /TenonRailNativePlayerAcceptSheet/.test(openJs)
  );
  pass(
    'knife G probe reads State/Chrome; Page dead one-liners gone',
    /out\.put\("chromeLayout", SdyPlayerState\.chromeLayout\(\)\)/.test(probe)
      && /out\.put\("lockAutoHidden", SdyPlayerState\.lockAutoHidden \? 1 : 0\)/.test(probe)
      && /out\.put\("jiaohuGap", SdyPlayerChrome\.lastJiaohuGap\)/.test(probe)
      && /out\.put\("commentCount", SdyPlayerState\.commentCount\)/.test(probe)
      && /out\.put\("lockOpen", SdyPlayerState\.lockIconOpen\)/.test(probe)
      && !/static int chromeJiaohuGapPx/.test(page)
      && !/static int chromeCommentCount/.test(page)
      && !/static boolean chromeLockOpen/.test(page)
      && !/static boolean chromeLockAutoHidden/.test(page)
      && !/SdyNativePlayerPage\.chromeLayout\(\)/.test(probe)
      && !/SdyNativePlayerPage\.chromeLockAutoHidden\(\)/.test(probe)
      && !/SdyNativePlayerPage\.chromeJiaohuGapPx\(\)/.test(probe)
      && !/SdyNativePlayerPage\.chromeCommentCount\(\)/.test(probe)
      && !/SdyNativePlayerPage\.chromeLockOpen\(\)/.test(probe)
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-page-refine', run };
