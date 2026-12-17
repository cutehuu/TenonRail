'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 原生页巨石剥层：刀 Z 已冻结。核必须留在 Page / NativePlayer；方案不得再加字母刀。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { pendingNames, feelGoldNames } = require('./crash-pending.cjs');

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

  const planRel = 'docs/鲁班锁-原生页巨石剥层实施方案.md';
  const plan = read(planRel);
  const js = read('content/js/tenonrailNativePlayer.js');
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
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
  const life = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
  const clock = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
  const cover = read('mobile/android/app/src/main/java/com/your-project/app/SdyCoverChrome.java');
  const loop = read('mobile/android/app/src/main/java/com/your-project/app/SdyLoopSleepChrome.java');
  const follow = read('mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java');
  const cloud = read('mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java');
  const action = read('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java');
  const fxChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyFxChrome.java');
  const lock = read('mobile/android/app/src/main/java/com/your-project/app/SdyLockChrome.java');
  const layout = read('mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java');
  const cues = read('content/js/nativePlayerCues.js');
  const sheet = read('content/js/nativePlayerWebSheet.js');
  const state = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java');
  const chrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java');
  const studyPart = read('mobile/android/app/src/main/java/com/your-project/app/SdyStudyChromePart.java');
  const myReadPart = read('mobile/android/app/src/main/java/com/your-project/app/SdyMyReadChromePart.java');
  const lyricsSrc = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java');
  const safe = read('mobile/android/app/src/main/java/com/your-project/app/SdyPageSafe.java');
  const visual = read('mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java');
  const badge = read('mobile/android/app/src/main/java/com/your-project/app/SdyCommentBadge.java');
  const fx = read('content/js/nativePlayerFx.js');
  const closeJs = read('content/js/nativePlayerClose.js')
    + '\n'
    + read('content/js/nativePlayerCloseChrome.js')
    + '\n'
    + read('content/js/nativePlayerCloseAction.js')
    + '\n'
    + read('content/js/nativePlayerCloseClosed.js');
  const pushJs = read('content/js/nativePlayerPush.js');
  const glJs = read('content/js/nativePlayerGl.js');
  const colorJs = read('content/js/nativePlayerColor.js');
  const actionJs = read('content/js/nativePlayerAction.js');
  const geomJs = read('content/js/nativePlayerGeom.js');
  const pendingSrc = read('regression/local/crash-pending.cjs');
  const noGap = read('regression/local/native-page-no-gap.cjs');

  pass('peel plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('peel plan frozen done', /状态：\*\*已剥完/.test(plan) && /刀 Z 已冻结/.test(plan));
  pass('peel plan has freeze knife Z', /刀 Z 冻结/.test(plan) && /不准再往本文加字母刀/.test(plan));
  pass('peel plan remainder core', /bindChrome/.test(plan) && /pageView/.test(plan) && /enterNativeSurface/.test(plan));
  const peelTable = (plan.split('## 4. 分刀')[1] || '').split('## 5.')[0] || '';
  const peelKnifeLetters = (peelTable.match(/^\| ([A-Z0]) /gm) || []).map(function (row) {
    return row.replace(/^\| /, '').trim();
  });
  pass(
    'peel freeze table knives locked',
    peelKnifeLetters.join(',') === '0,A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,Q,R,S,T,U,V,Z'
  );
  pass(
    'peel freeze core page stays',
    /static void show\(Activity/.test(life)
      && /static void hide\(boolean notifyJs\)/.test(life)
      && /void finishHide\(\)/.test(life)
      && /static void updateTrack\(/.test(life)
      && /static void onEngineChanged\(\)/.test(clock)
      && /void bindChrome\(\)/.test(clock)
      && /static <T extends View> T pageView\(int id\)/.test(life)
      && !/overlay\.postDelayed\(chromeTick, 250\)/.test(page)
      && !/overlay\.postDelayed\(chromeTick, 250\)/.test(life)
      && !/overlay\.postDelayed\(chromeTick, 250\)/.test(clock)
  );
  pass(
    'peel freeze core js stays',
    /function attach\(host\)/.test(js)
      && /function enterNativeSurface\(wantId\)/.test(js)
      && /function leaveNativeSurface\(\)/.test(js)
      && /TenonRailNativePlayer = \{ attach: attach \}/.test(js)
      && /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
      && /SdyStateWrite\.reveal\(panel\)/.test(host)
      && /panel\.hidden = true/.test(host)
      && !/ViaPlugin/.test(js)
  );
  pass('peel forbids deleting panel', /不删 `#panel-player`/.test(plan));
  pass('attach export', /TenonRailNativePlayer = \{ attach: attach \}/.test(js));
  pass(
    'enter reasons unchanged',
    /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
  );
  pass('reveal hidden false', /SdyStateWrite\.reveal\(panel\)/.test(host));
  pass('conceal hidden true', /panel\.hidden = true/.test(host));
  pass('chromeTick 250 gone', !/overlay\.postDelayed\(chromeTick, 250\)/.test(page));
  pass('follow pulse 3000', /followReadPulse\.setDuration\(3000\)/.test(follow));
  pass(
    'chromeLayout fakeLandscape land',
    /static String chromeLayout\(\) \{\s*if \(fakeLandscape\) \{\s*return "land";/.test(state)
  );
  pass('bindBgCover gone formula', /usesImmersiveChrome\(\) \|\| SdyPlayerMode\.current\(\)\.usesImage\(\) \|\| !SdyPlayerState\.imageMode/.test(cover));
  pass(
    'openNativeWebSheet lives on nativePlayerWebSheet',
    /function openNativeWebSheet\(/.test(sheet)
      && /function releaseNativePlayerSheet\(/.test(sheet)
      && /function nativeWebSheetKind\(/.test(sheet)
      && /return 'extras'/.test(sheet)
      && /panel\.hidden = true/.test(sheet)
      && !/function openNativeWebSheet\(/.test(js)
      && !/function releaseNativePlayerSheet\(/.test(js)
      && !/function nativeWebSheetKind\(/.test(js)
  );
  pass(
    'nativeParseSrt lives on nativePlayerCues',
    /function nativeParseSrt\(/.test(cues)
      && /function ensureNativePlayerLyrics\(/.test(cues)
      && /maxCues > 0 \? maxCues : 0/.test(cues)
      && !/function nativeParseSrt\(/.test(js)
      && !/function ensureNativePlayerLyrics\(/.test(js)
  );
  pass(
    'bindLoopSleepChrome lives on SdyLoopSleepChrome',
    /void bindLoopSleepChrome\(\)/.test(loop)
      && /void pinCloudSleep\(\)/.test(loop)
      && !/void bindLoopSleepChrome\(\)/.test(page)
      && !/void pinCloudSleep\(\)/.test(chrome)
      && !/void pinCloudSleep\(/.test(page)
      && /sdy_native_player_sleep/.test(loop)
  );
  pass(
    'bindCover lives on SdyCoverChrome',
    /void bindCover\(ImageView/.test(cover)
      && /void bindBgCover\(\)/.test(cover)
      && !/void bindCover\(ImageView/.test(page)
      && !/void bindBgCover\(\)/.test(page)
  );
  pass(
    'applyFollowReadHint lives on FollowReadChrome',
    /void applyFollowReadHint\(\)/.test(follow)
      && !/void applyFollowReadHint\(\)/.test(page)
      && /请点击播放，开始跟读/.test(follow)
  );
  pass('no ViaPlugin', !/ViaPlugin/.test(js));
  pass(
    'pendingNames aliases feelGold',
    pendingNames === feelGoldNames || (pendingNames.size === feelGoldNames.size && pendingNames.size >= 90)
  );
  pass('crash-pending alias in source', /const pendingNames = feelGoldNames/.test(pendingSrc));
  pass(
    'applyFollowExitBtn lives on FollowReadChrome',
    /void applyFollowExitBtn\(String kind\)/.test(follow)
      && /void setNoSrtHint\(boolean on\)/.test(follow)
      && /void pinCloudFollowCount\(\)/.test(follow)
      && /setDuration\(280\)/.test(follow)
      && /sdy_native_follow_exit/.test(follow)
      && !/void applyFollowExitBtn\(/.test(page)
      && !/void setNoSrtHint\(/.test(page)
      && !/void pinCloudFollowCount\(/.test(page)
      && !/void applyFollowNavLock\(/.test(page)
      && !/void applyMainPlayLock\(/.test(page)
  );
  pass(
    'paintCloudIcons lives on SdyCloudIcons',
    /void paintCloudIcons\(\)/.test(cloud)
      && /void setCloudFa\(View btn, int codePoint\)/.test(cloud)
      && /void paintCloudSleep\(TextView sleep\)/.test(cloud)
      && /void paintCloudAudioIcon\(\)/.test(cloud)
      && /SdyFaIcons\.VOLUME/.test(cloud)
      && /SdyFaIcons\.CHEVRON_DOWN/.test(cloud)
      && /0xFF4C9EFF/.test(cloud)
      && !/void paintCloudIcons\(/.test(page)
      && !/void setCloudFa\(/.test(page)
      && !/void paintCloudSleep\(/.test(page)
      && !/void paintCloudAudioIcon\(/.test(page)
  );
  pass(
    'setActionChrome lives on SdyActionChrome',
    /void setActionChrome\(/.test(action)
      && /ACTION_CHROME_KEYS/.test(action)
      && /void bindActionClicks\(\)/.test(action)
      && /void bindFxChrome\(\)/.test(action)
      && /void pinShortFxRow\(\)/.test(fxChrome)
      && !/void pinShortFxRow\(\)/.test(action)
      && /void pinCloudStudy\(\)/.test(studyPart)
      && /void pinCloudMyRead\(\)/.test(myReadPart)
      && !/void pinCloudStudy\(\)/.test(action)
      && !/void pinCloudMyRead\(\)/.test(action)
      && /topMargin = dp\(ctx, 112\)/.test(action)
      && /setMarginStart\(dp\(ctx, 110\)/.test(action)
      && /fxStart = lon \? 110 : 10/.test(action)
      && !/void setActionChrome\(/.test(page)
      && !/void bindActionClicks\(/.test(page)
      && !/void bindFxChrome\(/.test(page)
      && !/void pinShortFxRow\(/.test(page)
      && !/void pinCloudStudy\(/.test(page)
      && !/void pinCloudMyRead\(/.test(page)
  );
  pass(
    'toggleLock lives on SdyLockChrome',
    /void toggleLock\(\)/.test(lock)
      && /void applyLockUi\(\)/.test(lock)
      && /void setCloudFabMargin\(/.test(lock)
      && /MAIN\.postDelayed\(hideLockTick, 3000\)/.test(lock)
      && !/void toggleLock\(/.test(page)
      && !/void applyLockUi\(/.test(page)
      && !/void setCloudFabMargin\(/.test(page)
      && !/void scheduleHideLockBtn\(/.test(page)
      && !/void autoHideLockBtn\(/.test(page)
  );
  pass(
    'fillColumnPage lives on SdyPageLayout',
    /void fillColumnPage\(\)/.test(layout)
      && /void fillShellPage\(\)/.test(layout)
      && /void layoutCloudColumn\(\)/.test(layout)
      && /void parkGoneChrome\(View child\)/.test(layout)
      && /void applyWebSeekBar\(Context ctx\)/.test(layout)
      && (/KIND_ROWS/.test(chrome)
        || /else if \(SdyNativePlayerSession.current\(\).isMinimalMode\(\)\)/.test(chrome))
      && (/KIND_ROWS/.test(chrome)
        || /else if \(SdyNativePlayerSession.current\(\).shellChrome\(\)\)/.test(chrome))
      && !/void fillColumnPage\(\)/.test(page)
      && !/void fillShellPage\(\)/.test(page)
      && !/void layoutCloudColumn\(\)/.test(page)
      && !/void parkGoneChrome\(/.test(page)
      && !/void applyWebSeekBar\(/.test(page)
  );
  pass(
    'applyLyricFace lives on SdyPlayerLyrics',
    /void applyLyricFace\(TextView tv\)/.test(lyricsSrc)
      && /void applyLyricYiFace\(TextView tv\)/.test(lyricsSrc)
      && /void applyLyricGlyph\(TextView tv, String ch\)/.test(lyricsSrc)
      && /void stackLyricsOnFog\(boolean cloud\)/.test(lyricsSrc)
      && /void onCloudLyricAreaClick\(\)/.test(lyricsSrc)
      && /return 34;/.test(lyricsSrc)
      && /return 22;/.test(lyricsSrc)
      && !/void applyLyricFace\(/.test(page)
      && !/void stackLyricsOnFog\(/.test(page)
      && !/void onCloudLyricAreaClick\(/.test(page)
  );
  pass(
    'rememberCutout lives on SdyPageSafe',
    /void rememberCutout\(WindowInsetsCompat insets\)/.test(safe)
      && /void applyCloudLandSafe\(\)/.test(safe)
      && /void applyOverlaySysPad\(\)/.test(safe)
      && /void padCloudTop\(/.test(safe)
      && /void onHomeNavBottom\(int px\)/.test(safe)
      && !/Math\.max\([^,]+, 44\)/.test(safe)
      && !/void rememberCutout\(/.test(page)
      && !/void applyOverlaySysPad\(/.test(page)
      && !/void padCloudTop\(/.test(page)
  );
  pass(
    'applyVisual lives on SdyPageVisual',
    /void applyVisual\(\)/.test(visual)
      && /void setVisual\(String id, boolean immersiveHint\)/.test(visual)
      && /void applyModeFlags\(/.test(visual)
      && /usesColor\(\) && !SdyPlayerMode\.current\(\)\.usesImage\(\)/.test(visual)
      && (/KIND_ROWS/.test(chrome)
        || /else if \(SdyNativePlayerSession.current\(\).isMinimalMode\(\)\)/.test(chrome))
      && (/KIND_ROWS/.test(chrome)
        || /else if \(SdyNativePlayerSession.current\(\).shellChrome\(\)\)/.test(chrome))
      && !/void applyVisual\(\)/.test(page)
      && !/void setVisual\(/.test(page)
      && !/void applyModeFlags\(/.test(page)
  );
  pass(
    'setModes lives on SdyPlayerState',
    /void setModes\(String modesJson, String activeId\)/.test(state)
      && /Math\.min\(arr\.length\(\), 20\)/.test(state)
      && /addFallbackMode\("color", "纯色模式", false\)/.test(state)
      && /addFallbackMode\("starfield", "静谧星空", true\)/.test(state)
      && !/void setModes\(/.test(page)
      && !/fillFallbackModes/.test(page)
  );
  pass(
    'bindCommentBadge lives on SdyCommentBadge',
    /void bindCommentBadge\(\)/.test(badge)
      && /commentCount <= 0/.test(badge)
      && /"99\+"/.test(badge)
      && !/void bindCommentBadge\(/.test(page)
  );
  pass(
    'applyNativeVisual lives on nativePlayerFx',
    /function applyNativeVisual\(id, immersive\)/.test(fx)
      && /function applyNativeMode\(id\)/.test(fx)
      && /function nativeFxState\(\)/.test(fx)
      && /function toggleNativeFx\(kind\)/.test(fx)
      && /120/.test(fx)
      && /280/.test(fx)
      && /kind === 'effect'/.test(fx)
      && /kind === 'audio'/.test(fx)
      && /hasAudio: !!extras\.hasAudio/.test(fx)
      && /effectOn: !!extras\.hasEffect && !!env\.nativeEffectOn/.test(fx)
      && !/function applyNativeVisual\(/.test(js)
      && !/function toggleNativeFx\(/.test(js)
      && !/function nativeFxState\(/.test(js)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerFx/.test(openJs)
  );
  pass(
    'bindNativePlayerUiClosed lives on nativePlayerClose',
    /function bindNativePlayerUiClosed\(\)/.test(closeJs)
      && /function markNativeSheetOutChrome\(\)/.test(closeJs)
      && /function endNativePlayerSheetChrome\(\)/.test(closeJs)
      && /if \(keepWeb\) \{[\s\S]*env\.revealWebPlayerAfterNative\(\)/.test(closeJs)
      && /env\.teardownNativeBgHost\(\{ keepPlugins: env\.nativeCloseKeepWeb \}\)/.test(closeJs)
      && !/function bindNativePlayerUiClosed\(/.test(js)
      && !/function markNativeSheetOutChrome\(/.test(js)
      && !/function endNativePlayerSheetChrome\(/.test(js)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerClose/.test(openJs)
  );
  pass(
    'pushNativePlayerUi lives on nativePlayerPush',
    /function pushNativePlayerUi\(track, opts\)/.test(pushJs)
      && /function pushNativeCover\(track, fields\)/.test(pushJs)
      && /function pushNativePlayerQueue\(\)/.test(pushJs)
      && /function nativePlayerUiFields\(track, opts\)/.test(pushJs)
      && /env\.nativePlayerCuesPayload\(track, !!opts\.lite/.test(pushJs)
      && !/function pushNativePlayerUi\(/.test(js)
      && !/function pushNativeCover\(/.test(js)
      && !/function nativePlayerUiFields\(/.test(js)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerPush/.test(openJs)
      && /lite: true/.test(openJs)
  );
  pass(
    'punchNativeGlPaint lives on nativePlayerGl',
    /function punchNativeGlPaint\(\)/.test(glJs)
      && /function restoreNativeGlPaint\(\)/.test(glJs)
      && /function paintLayerTransparent\(el\)/.test(glJs)
      && /function clearLayerPaint\(el\)/.test(glJs)
      && /function canUseNativeGlBg\(\)/.test(glJs)
      && /#bbc7a4/.test(colorJs)
      && !/function punchNativeGlPaint\(/.test(js)
      && !/function canUseNativeGlBg\(/.test(js)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerGl/.test(openJs)
  );
  pass(
    'setNativeActionChrome lives on nativePlayerAction',
    /function setNativeActionChrome\(partial\)/.test(actionJs)
      && /plug\.setActionChrome\(env\.nativeActionChrome\)/.test(actionJs)
      && !/function setNativeActionChrome\(/.test(js)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAction/.test(openJs)
      && /setNativeActionChrome\.apply\(null, arguments\)/.test(read('content/js/native/native-player-bridge.js'))
  );
  pass(
    'hexLum lives on nativePlayerGeom',
    /function hexLum\(hex\)/.test(geomJs)
      && /function cssRgbLum\(str\)/.test(geomJs)
      && /function cornerBounds\(pts\)/.test(geomJs)
      && /function parseCornerPts\(csv\)/.test(geomJs)
      && /function parseLtrb\(csv\)/.test(geomJs)
      && /function ltrbOverlap\(a, b\)/.test(geomJs)
      && /0\.299 \* \(\(n >> 16\) & 255\) \+ 0\.587 \* \(\(n >> 8\) & 255\) \+ 0\.114 \* \(n & 255\)/.test(geomJs)
      && /a\.l < b\.r && a\.r > b\.l && a\.t < b\.b && a\.b > b\.t/.test(geomJs)
      && !/function hexLum\(/.test(js)
      && !/function cssRgbLum\(/.test(js)
      && !/function cornerBounds\(/.test(js)
      && !/function parseCornerPts\(/.test(js)
      && !/function parseLtrb\(/.test(js)
      && !/function ltrbOverlap\(/.test(js)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerGeom/.test(openJs)
  );
  pass('page static max still capped', /PAGE_STATIC_METHOD_MAX = 5/.test(noGap));
  pass('plan empty copy', /停在网页全屏播放页，不揭空原生层/.test(plan) && /揭 `#panel-player`/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-page-peel', run };
