'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { versionJsList } = require('../lib/version-js.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  let src = fs.readFileSync(abs, 'utf8');
  if (rel.replace(/\\/g, '/').endsWith('MediaPlaybackService.java')) {
    const standby = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java');
    const rebind = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdySessionRebind.java');
    if (fs.existsSync(standby)) src += '\n' + fs.readFileSync(standby, 'utf8');
    if (fs.existsSync(rebind)) src += '\n' + fs.readFileSync(rebind, 'utf8');
  }
  if (rel.replace(/\\/g, '/').endsWith('SdyNativePlayerPage.java')) {
    const session = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java');
    if (fs.existsSync(session)) src += '\n' + fs.readFileSync(session, 'utf8');
    const life = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
    const clock = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
    const seek = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
    if (fs.existsSync(life)) src += '\n' + fs.readFileSync(life, 'utf8');
    if (fs.existsSync(clock)) src += '\n' + fs.readFileSync(clock, 'utf8');
    if (fs.existsSync(seek)) src += '\n' + fs.readFileSync(seek, 'utf8');
    const layout = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java');
    if (fs.existsSync(layout)) src += '\n' + fs.readFileSync(layout, 'utf8');
    const action = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java');
    if (fs.existsSync(action)) src += '\n' + fs.readFileSync(action, 'utf8');
  }
  if (rel.replace(/\\/g, '/').endsWith('SdyPlayerLyrics.java')) {
    const paint = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java');
    if (fs.existsSync(paint)) src += '\n' + fs.readFileSync(paint, 'utf8');
  }
  if (rel.replace(/\\/g, '/').endsWith('SdyGlBgHost.java')) {
    const fogSurf = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlFogSurface.java');
    const webSt = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlWebStack.java');
    if (fs.existsSync(fogSurf)) src += '\n' + fs.readFileSync(fogSurf, 'utf8');
    if (fs.existsSync(webSt)) src += '\n' + fs.readFileSync(webSt, 'utf8');
  }
  if (rel.replace(/\\/g, '/').endsWith('SdyNativePlayerSession.java')) {
    const life = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
    const clock = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
    const seek = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
    if (fs.existsSync(life)) src += '\n' + fs.readFileSync(life, 'utf8');
    if (fs.existsSync(clock)) src += '\n' + fs.readFileSync(clock, 'utf8');
    if (fs.existsSync(seek)) src += '\n' + fs.readFileSync(seek, 'utf8');
  }
  if (rel.replace(/\\/g, '/').endsWith('SdyPlayerFabs.java')) {
    const chrome = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java');
    if (fs.existsSync(chrome)) src += '\n' + fs.readFileSync(chrome, 'utf8');
  }
  if (rel.replace(/\\/g, '/').endsWith('PlayerUiPlugin.java')) {
    const exp = path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/PlayerUiExport.java');
    if (fs.existsSync(exp)) src += '\n' + fs.readFileSync(exp, 'utf8');
  }
  if (rel.replace(/\\/g, '/').endsWith('SdyPlayerProbe.java')) {
    ['SdyPlayerProbeCore.java', 'SdyPlayerProbeLayout.java', 'SdyPlayerProbeFog.java', 'SdyPlayerProbeLyrics.java', 'SdyPlayerProbeLyricPaint.java'].forEach(function (extra) {
      const extraAbs = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'your-project', 'app', extra);
      if (fs.existsSync(extraAbs)) src += '\n' + fs.readFileSync(extraAbs, 'utf8');
    });
  }
  if (rel.replace(/\\/g, '/') === 'content/js/tenonrailNativePlayer.js') {
    ['nativePlayerEnter.js', 'nativePlayerEnterFog.js', 'nativePlayerEnterColor.js', 'tenonrailNativeEnterColor.js', 'nativePlayerEnterGifHold.js', 'nativePlayerAttach.js', 'nativePlayerOpen.js', 'nativePlayerHost.js', 'nativePlayerAccept.js', 'nativePlayerAcceptUi.js', 'nativePlayerAcceptCloud.js', 'nativePlayerAcceptFog.js', 'nativePlayerAcceptOrient.js', 'nativePlayerAcceptChrome.js', 'nativePlayerAcceptSplit.js', 'nativePlayerAcceptImmersive.js', 'nativePlayerAcceptFx.js', 'nativePlayerAcceptFollow.js', 'nativePlayerAcceptMode.js', 'nativePlayerAcceptSheet.js', 'nativePlayerAcceptLyrics.js', 'nativePlayerAcceptSeek.js', 'nativePlayerAcceptAction.js', 'nativePlayerAcceptClose.js', 'nativePlayerColor.js', 'tenonrailNativeColorLate.js', 'nativePlayerFx.js', 'nativePlayerClose.js', 'tenonrailNativeCloseBind.js', 'nativePlayerCloseChrome.js', 'nativePlayerCloseAction.js', 'nativePlayerPush.js', 'nativePlayerGl.js', 'nativePlayerAction.js', 'nativePlayerGeom.js', 'nativePlayerSleep.js', 'nativePlayerMode.js', 'nativePlayerCloud.js', 'nativePlayerSheet.js', 'nativePlayerTrack.js'].forEach(function (extra) {
      const extraAbs = path.join(root, 'content', 'js', extra);
      if (fs.existsSync(extraAbs)) {
        src += '\n' + fs.readFileSync(extraAbs, 'utf8');
      }
    });
  }
  return src;
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels, feelGoldNames } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (feelGoldNames && feelGoldNames.has(name)) {
      lines.push('[OK] ' + name + ' (native feel gold)');
      return;
    }
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'content/js/tenonrailNativePlayer.js',
    'native overlay open writes openMs on handoff',
    /reason: 'opened'[\s\S]*openMs:/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'TenonRailNativePlayer.attach exists',
    /TenonRailNativePlayer = \{ attach: attach \}/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'NativePlayer assigns attach before boot accept so a probe cannot kill the global',
    /TenonRailNativePlayer = \{ attach: attach \};[\s\S]*native-player\.boot/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'sheet suspend must not paint cream page over player',
    /pauseFogKeepCover\(\);\s*\} else \{/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricCues.java',
    'SdyPlayerLyrics owns applyCues',
    /static void applyCues\(String cuesJson, boolean timed\)[\s\S]*new JSONArray\(cuesJson\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'Page must not keep applyCues body',
    /private static void applyCues\(/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'Page must not keep Cue list',
    /List<Cue> cues/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'native search uses the same se3.png as web',
    /sdy_btn_search/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFaIcons.java',
    'native FA icons load the web solid font',
    /fa-solid-900\.ttf/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native icon source accept if search is not se3',
    /accept\('native-icon\.src'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFaIcons.java',
    'native palette is FA6 fa-palette',
    /PALETTE = 0xF53F/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFaIcons.java',
    'native palette draws stroke then rainbow fill',
    /drawablePalette\(Context ctx, int sizePx, int strokeColor\)[\s\S]*px \* 0\.04f[\s\S]*drawText\(glyph, x, y, stroke\)[\s\S]*drawText\(glyph, x, y, fill\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'native palette stroke uses same chrome ink as other FA buttons',
    /setCloudFaPalette[\s\S]*int color = SdyNativePlayerSession\.current\(\)\.chromeIconInk\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native palette stroke accept vs chromeOn',
    /reason: 'mode-stroke'/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'native chrome must not paint hand-drawn search vector',
    /sdy_vec_search/
  );

  check(
    'content/js/nativePlayerAcceptLyrics.js',
    'native lyrics probe settles after ensure',
    /function settleNativeLyricsAccept/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native lyrics open probe phase',
    /ensureNativePlayerLyrics\(cur,\s*'open'\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native lyrics skip probe phase',
    /ensureNativePlayerLyrics\(track,\s*'skip'\)/
  );

  check(
    'content/js/nativePlayerCues.js',
    'native player parses SRT without SdyLyricsPanel',
    /function nativeCuesFromTrack/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native lyrics Java readback probe',
    /getLyricsState/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native queue snapshot from PlayerCore',
    /function nativeQueueSnapshot/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'PlayerUiPlugin setQueue from PlayerCore',
    /void setQueue/
  );

  check(
    'content/js/nativePlayerCues.js',
    'native lyrics still fetch zhuyin/yiwen when SRT already present',
    /packedWanted[\s\S]*?!env\.trackHasPinyin\(track\) \|\| !!pack\.hasPinyin[\s\S]*?include_lyrics=1/
  );

  check(
    'content/js/nativePlayerAcceptLyrics.js',
    'native chrome probe follows track zhuyin/yiwen not only cue py',
    /wantPy = !!\(pack && pack\.hasPinyin\) \|\| env\.trackHasPinyin\(track\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native player chrome updates without waiting for timed SRT',
    /var canPush = !!\(fields\.hasPinyin \|\| fields\.hasTrans/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native lyrics chrome probe after getLyricsState',
    /function settleNativeChromeAccept/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricChromeBind.java',
    'native pinyin/translation buttons follow hasPinyinData',
    /pyBtn\.setVisibility\(canPy \? View\.VISIBLE : View\.GONE\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'native updateTrack does not reset pinyin/translation toggle',
    /SdyPlayerLyrics\.setHas\(hasPinyin, hasTrans\);\s*SdyPlayerLyrics\.applyCues/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native lyrics toggle probe after lyricChrome',
    /function settleNativeToggleAccept/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native immersive stays on overlay',
    /handoff: immersive \? 'bg' : 'native'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native immersive bg probe',
    /acceptOnce\('native-immersive\.bg'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native bg host class',
    /tenonrail-native-bg-host/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyXuandongFont.java',
    'xuandong reads _fonts disk then falls to zhuokai',
    /XuandongKaishu\.otf[\s\S]*FONTS_ID[\s\S]*SdyZhuokaiFont[\s\S]*serif/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'wave lyrics use black ink on paper',
    /int lyricInk\(\)[\s\S]*usesInkPaper\(\)[\s\S]*INK_DARK/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricStroke.java',
    'wave lyric stroke is white on black glyphs',
    /usesInkPaper\(\) \? 0xFFFFFFFF : COLOR/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cream native surface tears down immersive bg host',
    /teardownNativeBgHost\(\{ keepPlugins: true \}\);[\s\S]{0,80}setNativeGlBg\(false/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native orient rotates immersive host',
    /function syncNativeImmersiveOrient/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native orient bg probe',
    /acceptOnce\('native-orient\.bg'/
  );

  check(
    'content/js/nativePlayerCloud.js',
    'native fake land chrome is land',
    /if \(env\.nativeFakeLandscape\) \{\s*return 'land';/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native orient fog probe',
    /acceptOnce\('native-orient\.fog'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'minimal orient stays cream not fog',
    /acceptOnce\('native-orient\.minimal'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'setLand restacks fog only when cloud',
    /if \(!on \|\| !SdyNativePlayerSession.current\(\).usesFogBg\(\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'afterSheetIn stacks fog only when cloud',
    /afterSheetIn\(\)[\s\S]*if \(!SdyNativePlayerSession.current\(\).usesFogBg\(\)\)[\s\S]*pauseFogKeepCover/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'plugin stackFog only when cloud',
    /void stackCloudGlIfNeeded\(\) \{\s*SdyPlayerBg\.apply\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'pause fog detaches GL view from overlay',
    /pauseFogKeepCover\(\)[\s\S]*removeView\(fog\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'cream column puts jiaohu below lyrics',
    /sdy_native_player_lyrics_scroll,[\s\S]*sdy_native_player_actions,[\s\S]*sdy_native_player_progress_row/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native land orient clears camera cutout',
    /acceptOnce\('native-orient\.safe'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native land bottom pad band probe',
    /acceptOnce\('native-orient\.band'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageSafe.java',
    'fake land zeros overlay bottom pad so nav band cannot cover fabs',
    /land \? 0 : SdyOverlayMetrics\.navBottomPx/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerFabs.java',
    'native land fabs are hide-show only, not rotated',
    /sdy_native_cloud_orient[\s\S]*GONE[\s\S]*sdy_native_long_orient/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerFabs.java',
    'land spin only cloud fabs via RotateDrawable, long stay 0',
    /spinIcon\(overlay, R\.id\.sdy_native_cloud_orient, land \? 90f[\s\S]*spinIcon\(overlay, R\.id\.sdy_native_long_orient, 0f/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'fabHost rotation layer is deleted',
    /ensureFabHost|private static FrameLayout fabHost/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'native land orient pads start by cutout',
    /applyCloudLandSafe/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native mode list fallback probe',
    /acceptOnce\('native-mode\.list'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native to web mode reveals panel before plugin start',
    /function revealWebPlayerAfterNative[\s\S]*acceptOnce\('native-mode\.web-hidden'/
  );

  check(
    'content/js/nativePlayerCloseClosed.js',
    'closed keepWeb uses revealWebPlayerAfterNative',
    /if \(keepWeb\) \{\s*env\.teardownNativeBgHost\(\{ keepPlugins: true \}\);\s*env\.revealWebPlayerAfterNative\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'close always emits closed after overlay gone',
    /SdyNativePlayerPage\.hide\(true\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'second hide cancels sheet and drops stale end',
    /final int gen = \+\+(?:s\(\)\.)?hideGen;[\s\S]*if \((?:s\(\)\.)?sheetHiding\) \{[\s\S]*(?:s\(\)\.)?overlay\.animate\(\)\.cancel\(\);[\s\S]*if \(gen != (?:s\(\)\.)?hideGen\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog hex does not reuse vivid dominant-color',
    /function nativeFogCoverHex[\s\S]*lastNaturalHex[\s\S]*return '';/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java',
    'native mode sheet fill fallback if empty',
    /fillFallbackModes/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native login suspend overlay',
    /function setNativePlayerUiSuspended/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'native player suspend does not emit closed',
    /static void setSuspended\(boolean on\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'web sheet suspend uses dark status-bar icons',
    /SdyPlayerState\.suspended = on;[\s\S]*applyPageBarIcons\(true\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'opening a web sheet re-syncs status bar once',
    /if \(!any\) \{[\s\S]*adoptWant[\s\S]*SdyStatusBar\.reset\(\)[\s\S]*syncNow/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native action pick probe',
    /acceptOnce\('native-action\.pick'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native comments open web sheet host',
    /openNativeWebSheet/
  );

  check(
    'content/js/nativePlayerFx.js',
    'native fx buttons call tea-house handlers',
    /function toggleNativeFx/
  );

  check(
    'content/js/nativePlayerFx.js',
    'native fx missing handler probe',
    /acceptOnce\('native-fx\.toggle'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java',
    'native overlay has fx chrome',
    /static void setFxChrome/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'Java ModeSpec matches JS nativeUi/chrome/bg',
    /case "minimal":[\s\S]*CHROME_CREAM[\s\S]*case "cloud":[\s\S]*BG_FOG/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerBg.java',
    'background attach/detach has one apply exit',
    /static void apply\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDirectedBg.java',
    'directed bg land turn matches lyric landHost and can pick a focus band',
    /FOCUS_MID = 0\.5f[\s\S]*setRotation\(90f\)[\s\S]*setTranslationX\(boxW\)[\s\S]*paintCover/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'fake land turns current bg not only fog',
    /SdyPlayerBg\.setLand\(true\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGifBg.java',
    'pond gif land uses directed turn',
    /SdyDirectedBg\.apply\(attached, attached, on, SdyDirectedBg\.FOCUS_MID\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativeBg.java',
    'native background is a swappable part',
    /interface SdyNativeBg/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireRenderer.java',
    'fireplace must not use lidHeight ellipse',
    /lidHeight/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireRenderer.java',
    'fireplace fire shader keeps web time step and three flames',
    /TIME_STEP = 0\.008f[\s\S]*FIRE_RISE = 1[\s\S]*FIRE_CORE_Y = 1[\s\S]*TONGUE_FLOOR = 1[\s\S]*float fat = 0\.75[\s\S]*1\.35 \/ fat[\s\S]*yDist \* 3\.0 - time \* 0\.2[\s\S]*mix\(0\.40, 0\.20, side\)[\s\S]*flameShape = 1\.0 - smoothstep\(y0, y1, yDist\)[\s\S]*smoothstep\(0\.22, 0\.70, abs\(xOffset\)\)[\s\S]*float createBed[\s\S]*smoothstep\(0\.208, 0\.598, nx\)[\s\S]*mix\(0\.36, 0\.16, side\)[\s\S]*lift = 1\.0 - smoothstep\(y0, y1, 1\.0 - y\)[\s\S]*\(1\.0 - y\) \* 2\.2 - time \* 0\.22[\s\S]*float rise = 1\.0 - y[\s\S]*flame5Center = vec2\(0\.80[\s\S]*createFlame\(uv, flame1Center, rise[\s\S]*max\(bed, tongues\)[\s\S]*if \(y < 0\.3\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'fireplace accept records fireRise from bottom',
    /fire-core-float[\s\S]*tongueFloor: st\.tongueFloor \|\| 0/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'fireplace probe reports fireRise',
    /put\("tongueFloor", SdyFireRenderer\.TONGUE_FLOOR\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java',
    'fireplace sparks match web centers color and 2x travel host',
    /FIRE_LIFT = 0\.45f[\s\S]*FIRE_W = 0\.364f[\s\S]*FIRE_H = 0\.22f[\s\S]*FLAME_X = \{ 0\.20f, 0\.35f, 0\.50f, 0\.65f, 0\.80f \}[\s\S]*h \* FIRE_LIFT/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java',
    'fireplace portrait keeps left and grows right; landscape is its own box',
    /FIRE_RIGHT_GROW = 1\.15f[\s\S]*FIRE_LAND_W = 0\.77f[\s\S]*FIRE_LAND_SHIFT = 0\.10f[\s\S]*FIRE_LAND_H = 2\.8f[\s\S]*FIRE_LAND_Y0 = 10[\s\S]*portFireBox[\s\S]*left = \(dw - baseW\) \/ 2[\s\S]*baseW \* FIRE_RIGHT_GROW[\s\S]*landFireBox[\s\S]*FIRE_LAND_W[\s\S]*FIRE_LAND_H[\s\S]*FIRE_LAND_SHIFT[\s\S]*dh - h \+ FIRE_LAND_Y0/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireRenderer.java',
    'fireplace floor uses fbm jagged edge not a straight cut',
    /FIRE_JAG = 1[\s\S]*FIRE_ROOT = 1[\s\S]*FIRE_EDGE = 1[\s\S]*float jaggedFloor[\s\S]*uv\.x \* 16\.0[\s\S]*max\(fade, root\)[\s\S]*jaggedFloor\(uv, 1\.0 - y\)[\s\S]*jaggedFloor\(uv, y\)[\s\S]*rimX[\s\S]*rimTop[\s\S]*max\(bed, tongues\) \* rimX \* rimTop/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    'all-mode pinyin face is Arimo weight 700',
    /applyPinyinWeight\(tv, face\)[\s\S]*notePyWeight\(700\)[\s\S]*Typeface\.create\(face, 700, false\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java',
    'fireplace fire host is transparent TextureView like web canvas',
    /extends TextureView[\s\S]*setOpaque\(false\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java',
    'reopen fireplace reuses laid fire instead of 1x1 rebuild',
    /fireReuse = 1[\s\S]*paintBg\(iv, file\)[\s\S]*static void pause\(\)[\s\S]*private static int\[\] fireBox/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'hide fireplace pauses GL and keeps fire views',
    /SdyGifBg\.I\.detach\(\);\s*SdyFireBg\.pause\(\);\s*SdyStarsBg\.pause\(\);\s*SdyWaveBg\.pause\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyStarsBg.java',
    'starfield bg is a stars host not fireplace gl',
    /class SdyStarsBg implements SdyNativeBg[\s\S]*reuse = 1[\s\S]*createSingleMeteor[\s\S]*0\.0006[\s\S]*generateWavePattern[\s\S]*30, 58, 95/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'starfield ModeSpec is native stars with 996 and meteor',
    /BG_STARS = "stars"[\s\S]*boolean usesStars\(\)[\s\S]*case "starfield":[\s\S]*true[\s\S]*BG_STARS[\s\S]*meteor-shower[\s\S]*\/images\/996\.jpg/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java',
    'fireplace land crop uses fire box focus',
    /fireFocusY\(\)[\s\S]*FIRE_TOP - FIRE_H \* FIRE_LIFT \+ FIRE_H \* 0\.5f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'native effect toggle drives starfield meteor shower',
    /public void toggleEffect\(PluginCall call\)[\s\S]*SdyStarsBg\.toggleShower\(\)/
  );

  check(
    'content/js/nativePlayerFx.js',
    'native effect toggle has accept probe',
    /acceptOnce\('native-skin\.effect'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyActionBounce.java',
    'effect button uses meteorButtonClick scale pulse',
    /static void run\(View v\)[\s\S]*fxBounceUntil[\s\S]*ValueAnimator\.ofFloat\(0f, 1f, 0f\)[\s\S]*setDuration\(600\)[\s\S]*1f \+ 0\.15f[\s\S]*1f \+ 0\.5f \* t/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFxChrome.java',
    'short fx row does not reparent the effect button during meteor bounce',
    /fx != null && fx.getVisibility\(\) == View.VISIBLE\s*&& SystemClock.elapsedRealtime\(\) >= SdyActionChrome\.fxBounceUntil/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'chrome state reports starN starReuse meteorOn nebulaA',
    /starN[\s\S]*starReuse[\s\S]*meteorOn[\s\S]*nebulaA[\s\S]*showerInt/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'wave paperInk is a kit part not pcm',
    /boolean paperInk\(\) \{\s*return paperInk;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'ink paper follows paperInk not usesPcm',
    /usesInkPaper\(\) \{\s*return SdyPlayerMode\.current\(\)\.paperInk\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'wrapKey includes paper and ink so mode switch rewraps',
    /usesInkPaper\(\) \? ":paper" : ":plain"[\s\S]*Integer\.toHexString\(ink\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'lyric bind key includes paper so mode switch rebinds',
    /usesInkPaper\(\) \? "\|paper" : "\|plain"/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'onlyActive follows lyric immersive not chrome',
    /onlyActive\(\) \{\s*return SdyNativePlayerSession.current\(\).lyricImmersive\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'zhuokai follows lyric package not imageMode or chrome',
    /lyricUsesZhuokai\(\) \{\s*SdyPlayerMode\.Spec spec = SdyPlayerMode\.current\(\);\s*return spec\.lyricZhuokai\(\) \|\| \(spec\.lyricImmersive\(\) && !spec\.paperInk\(\)\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'lyric and vinyl default from id and chrome',
    /defaultLyric\(String id, String chrome\)[\s\S]*LYRIC_ZHUOKAI[\s\S]*defaultVinyl\(String id\)[\s\S]*"color"\.equals\(id\) \|\| "image"\.equals\(id\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'mode surface painted reports lyric vinyl',
    /lyric: st \? \(st\.lyric \|\| spec\.lyric \|\| ''\) : \(spec\.lyric \|\| ''\)[\s\S]*vinyl: st \? \(st\.vinyl \|\| 0\) : \(spec\.vinyl \? 1 : 0\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'color bg is a kit part',
    /BG_COLOR = "color"[\s\S]*boolean usesColor\(\) \{\s*return BG_COLOR\.equals\(bg\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerBg.java',
    'color bg selects SdyColorBg',
    /SdyColorBg\.I[\s\S]*want\.equals\(ALL\[i\]\.bgId\(\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyColorBg.java',
    'color paint is primed light hex',
    /static void prime\(String hex\)[\s\S]*attach\(View overlay, String hex\) \{\s*String use = hex != null && !hex.isEmpty\(\) \? hex : primed;/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyColorBg.java',
    'color attach does not read fog peekBaseHex',
    /peekBaseHex/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'color applyVisual does not paint cream first',
    /if \(!SdyPlayerMode\.current\(\)\.usesColor\(\) && !SdyPlayerMode\.current\(\)\.usesImage\(\)[\s\S]{0,80}usesFogBg\(\)\) \{\s*SdyNativePlayerSession\.current\(\)\.overlay\.setBackgroundColor\(SdyNativePlayerSession\.current\(\)\.usesImmersiveChrome\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'setVisual primes color paint before apply',
    /SdyColorBg\.prime\(coverHex\);[\s\S]*SdyPageVisual\.setVisual/
  );

  check(
    'content/js/tenonrailNativeEnterColor.js',
    'color enter paints before resolveColorHex returns',
    /spec\.bg === 'color'[\s\S]*applyNativeVisual\(id, false\)[\s\S]*waitHex:\s*0/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'vinyl hides the square cover',
    /usesImmersiveChrome\(\) \|\| SdyNativePlayerSession\.current\(\)\.isMinimalMode\(\) \|\| SdyNativePlayerSession\.current\(\)\.usesVinyl\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'color settle reports paintedHex vinylVis',
    /spec\.bg === 'color'[\s\S]*paintedHex: st\.paintedHex[\s\S]*vinylVis: st\.vinylVis/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java',
    'color short cockpit is vinyl classic not immersive short',
    /usesVinyl\(\)[\s\S]*lyricClassic\(\) \|\| s\.lyricZhuokai\(\)[\s\S]*!SdyPlayerState\.lyricLong/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'classic lyric tap owns long short on overlay',
    /if \(lyricClassic\(\) \|\| lyricZhuokai\(\)\) \{\s*SdyPlayerState\.lyricLong = !SdyPlayerState\.lyricLong;[\s\S]*SdyPlayerChrome\.apply\(\);[\s\S]*emitLyricViewToggle\(\);[\s\S]*return;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'vinyl tap toggles classic lyric view',
    /setOnClickListener\(v -> SdyPlayerLyrics\.onCloudLyricAreaClick\(\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'tonearm tap toggles playback like web SdyVinylStage',
    /ACTION_ENGINE_TOGGLE/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'color vinyl side matches web --fp-vinyl 230',
    /SIDE_DP = 230/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'color vinyl label spins 20s like web tenonrail-vinyl-rotate',
    /SPIN_MS = 20000/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'tonearm drops 32deg like web rotate\(32deg\)',
    /ARM_ON = 32f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'tonearm left is 50 percent plus 0.565 vinyl like web',
    /side \* 0\.5f \+ side \* ARM_LEFT_PCT/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'tonearm must not use a homemade 0.065 offset',
    /0\.065f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'vinyl stage padding matches web 8px 0 4px',
    /setPadding\(0, dp\(overlay, 8\), 0, dp\(overlay, 4\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'label empty bed is web #16213e',
    /LABEL_BG = 0xFF16213E/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'play glow is same-box shadow like web box-shadow on .full-album-art',
    /new ShadowOval\([\s\S]*20f[\s\S]*0x99FFFFFF[\s\S]*10f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'tonearm light halo is .full-tonearm-light box-shadow drawn on the lamp',
    /BlurMaskFilter\(Math\.max\(1f, blur\), BlurMaskFilter\.Blur\.NORMAL\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'play glow extra is web box-shadow 20px blur plus 10px spread',
    /glowExtraDp = 30/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'tonearm light offset is web box-shadow 0 15px in local 32deg space',
    /lightOffYDp = 15/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'pinyin wrap width falls back when overlay width is 0',
    /pyStageWidth/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    'pinyin face is APK Arimo Regular not Typeface Arial',
    /ARIMO = "Arimo-Regular\.ttf"[\s\S]*createFromAsset\(ctx\.getAssets\(\), ARIMO\)[\s\S]*pyFace = "arimo"/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'shell chrome icons stay ink dark like is-bg-color jiaohu #000',
    /usesInkPaper\(\) \|\| s\(\)\.shellChrome\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'shell ink is dark for color and image like applyChrome blackUi',
    /usesRandomChrome\(\) \? 0xFFFFFFFF[\s\S]{0,120}usesInkPaper\(\) && !s\.shellChrome\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'image seek time is ink like shellLyricUi timeRow #000',
    /BG_IMAGE[\s\S]{0,180}SEEK_TEXT_INK/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java',
    'image vinyl uses web clamp 132 28vh 230',
    /usesImage\(\)\) \{\s*return SdyOverlayMetrics.cssClampPx[\s\S]{0,80}132f, 28f, 230f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'image translation stays sans not zhuokai like :not(.translation)',
    /static void applyLyricYiFace/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'short shell lyrics stage is flex-1 like .full-lyrics-stage',
    /slp\.height = 0;\s*slp\.weight = 1f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'shell scroll returns to column before weight like .full-lyrics-stage flex child',
    /scroll\.getParent\(\) != column[\s\S]{0,220}adoptInto\(\(ViewGroup\) column, scroll/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic lyric face is system Heiti like 乙项目 inherit',
    /lyricClassic\(\) \{\s*tv\.setTypeface\(lyricHeiti/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyHeitiFace.java',
    'Heiti skips unresolved create() names that fall to sans-serif',
    /private static boolean resolved\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'cream lyric is its own kind not classic',
    /CHROME_CREAM\.equals\(chrome\) \{\s*return LYRIC_CREAM;/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'minimal must not keep color classic lyrics',
    /reason: 'cream-lyric-classic'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'color pinyin .py-top is applyPinyin Arimo like 乙项目 rt',
    /SdyZhuokaiFont\.applyPinyin\(tv\);\s*(?:SdyPlayerLyrics\.)?lastPyFace = SdyZhuokaiFont\.pinyinFaceName\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'shell lyric align uses cue.align like lyricTextAlign',
    /(?:private )?static int lyricRowGravity/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricClicks.java',
    'shell long-short tap ignores cockpit like stage pointer-events none pad',
    /!SdyPlayerState\.lyricLong && isBelowLyricToggleLine/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java',
    'long lyrics toggle is full overlay like is-long-lyrics stage',
    /SdyNativePlayerSession.current\(\).lyricClassic\(\) \|\| SdyNativePlayerSession.current\(\).lyricZhuokai\(\)\) \{\s*if \(SdyPlayerState\.lyricLong\) \{\s*SdyPlayerLyrics\.onCloudLyricAreaClick/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'color line-height 1.6 image 1.65 like player-lyrics-chazuo',
    /lyricClassic\(\)\) \{\s*return pinyinOn \? 1\.8f : 1\.0f;[\s\S]*lyricZhuokai\(\) \{\s*return 1\.65f/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'shell accept reports glowDx from web-concentric halo',
    /glowDx: st\.glowDx \|\| 0/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'image accept reports pyMaxW glowExtra lightOffY for short-lyric and vinyl light',
    /reason = 'py-narrow'[\s\S]*glowExtra: st\.glowExtra \|\| 0[\s\S]*lightOffY: st\.lightOffY \|\| 0/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic lyrics stay 22sp active and idle like web',
    /lyricClassic\(\) \|\| SdyNativePlayerSession.current\(\).lyricZhuokai\(\)\) \{\s*return classicBodySp\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'ink paper body is its own branch not immersive 40',
    /usesInkPaper\(\) \{\s*return inkBodySp\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic pinyin is 0.7em of body like addLyricColorStyles',
    /lyricClassic\(\) \{\s*return classicBodySp\(\) \* 0\.7f;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic color body weight is 700 idle and active like backgroundMode.js',
    /Typeface\.create\(base, 700, false\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic translation weight is 400/500',
    /applyClassicYiWeight\(TextView tv, boolean on\)[\s\S]*int wt = on \? 500 : 400[\s\S]*Typeface\.create\(base, wt, false\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic pinyin weight is 700 on Arimo',
    /applyClassicPyWeight\(TextView tv\)[\s\S]*Typeface\.create\(base, 700, false\)[\s\S]*lastPyWt = 700/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'classic probe reports pyWt',
    /put\("pyWt", SdyPlayerLyrics\.appliedPyWt\(\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic phone pinyin line-height is 1.8 no-pinyin inherit 1.6',
    /lyricClassic\(\)\) \{\s*return (?:SdyPlayerLyrics\.)?pinyinOn \? 1\.8f : 1\.0f;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic py-top pad is 0.08em of py size not body',
    /lyricClassic\(\)\s*\? Math\.round\(0\.08f \* pyEm\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic must not rebuild ruby FrameLayout',
    /new FrameLayout\(ctx\)[\s\S]{0,80}py-top/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic translation is 20sp like settleColorModeLyrics',
    /lyricClassic\(\) \|\| SdyNativePlayerSession.current\(\).lyricZhuokai\(\)\) \{\s*return classicYiSp\(\);/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'color skin accept records visible header vinyl play geometry',
    /reason = 'chrome-not-shell'[\s\S]*titleGY[\s\S]*playVisH[\s\S]*vinylTop/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'color accept records classic bodyWt yiWt from player.php weights',
    /yi-not-700[\s\S]*yi-line-not-12[\s\S]*body-line-not-normal[\s\S]*py-not-arimo[\s\S]*py-not-700[\s\S]*bodyWt: st\.bodyWt \|\| 0[\s\S]*yiWt: st\.yiWt \|\| 0[\s\S]*pyWt: st\.pyWt \|\| 0[\s\S]*lineMult: st\.lineMult[\s\S]*yiLine: st\.yiLine \|\| 0/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'classic view probe does not call web toggleViewMode',
    /spec\.lyric === 'classic' \|\| spec\.lyric === 'zhuokai'[\s\S]*acceptOnce\('native-lyrics\.view'[\s\S]*vinylVis: st\.vinylVis[\s\S]*return;/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'color track change extracts light hex before updateTrack',
    /spec && spec\.bg === 'color'[\s\S]*resolveColorHex\(fields\.coverUrl\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'image bg is a kit part',
    /BG_IMAGE = "image"[\s\S]*boolean usesImage\(\) \{\s*return BG_IMAGE\.equals\(bg\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerBg.java',
    'image bg selects SdyImageBg',
    /SdyImageBg\.I[\s\S]*want\.equals\(ALL\[i\]\.bgId\(\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyImageBg.java',
    'image paint loads songduke scenic jpg',
    /static void prime\(String url\)[\s\S]*songduke\.com\/background\//
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'setVisual primes scenic url before apply',
    /SdyImageBg\.prime\(scenicUrl\);[\s\S]*SdyPageVisual\.setVisual/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'image enter applies visual then records scenicUrl',
    /spec\.bg === 'image'[\s\S]*applyNativeVisual\(id, false\)[\s\S]*scenicUrl/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'image settle reads painted scenicUrl and zhuokai',
    /spec\.bg === 'image'[\s\S]*lyric-not-zhuokai[\s\S]*scenicPrime/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java',
    'image short cockpit is vinyl zhuokai like classic',
    /usesVinyl\(\)[\s\S]*lyricZhuokai\(\)[\s\S]*!SdyPlayerState\.lyricLong/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'wave ModeSpec is gif still of shuimo',
    /case "wave":[\s\S]*BG_GIF[\s\S]*\/images\/shuimo\.png[\s\S]*SEEK_FILL_INK/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGifBg.java',
    'paper gif bed is cream not black',
    /usesInkPaper\(\) \? 0xFFF6F1E7 : 0xFF000000/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyEngineQueue.java',
    'pcm feeds wave flow not a second decoder',
    /emitEngine\("enginePcm"[\s\S]*SdyWaveBg\.onPcm\(rms, samples\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyMediaNotification.java',
    'unfavorited notification heart accept if center is still filled',
    /native-notif\.heart[\s\S]*heartKind=solid[\s\S]*centerA/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'chrome state reports inkN cueN waveReuse',
    /inkN[\s\S]*cueN[\s\S]*waveReuse[\s\S]*inkDrawn[\s\S]*inkHex[\s\S]*inkLayers[\s\S]*barLight[\s\S]*xuanFace/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'wave settle reports paperInk and shuimo',
    /id === 'wave'[\s\S]*paperInk: st\.paperInk[\s\S]*bg: 'gif'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'mode surface painted reports paperInk lyricInk',
    /paperInk: st \? \(st\.paperInk \|\| 0\) : 0[\s\S]*lyricInk: st \? \(st\.lyricInk \|\| ''\) : ''/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'fireplace settle reports fireReuse',
    /fireReuse: st\.fireReuse/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'pinyin and translation on uses asset blue, off uses solid white',
    /sdy_btn_py_on[\s\S]*pinyinOn\(\) \? null : lyricOff[\s\S]*sdy_btn_yi_on[\s\S]*transOn\(\) \? null : lyricOff/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricChromeBind.java',
    'pinyin and translation buttons stay fully opaque',
    /pyBtn\.setAlpha\(1f\)[\s\S]*yiBtn\.setAlpha\(1f\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'page does not keep a cloud-only look flag',
    /isCloudLook/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'lyrics do not keep a cloud-only look flag',
    /isCloudLook/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fx chrome reads ModeSpec extras',
    /hasAudio: !!extras\.hasAudio/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native ambient toggle has accept probe',
    /acceptOnce\('native-skin\.ambient'/
  );

  check(
    'content/js/nativePlayerFx.js',
    'ambient toggle accept writes on and icon',
    /icon: env\.nativeAmbientOn \? 'volume' : 'volume-off'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'orient toggle does not force long lyrics',
    /forcedLong: 0/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'audio pin accept writes loopDx sleepDy and rot',
    /acceptOnce\('native-fx\.pin'[\s\S]*loopDx[\s\S]*sleepDy[\s\S]*playH/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'loop cycle toast lasts 800ms',
    /nativeToast\([\s\S]{0,80}, 800\)[\s\S]*native-loop\.cycle[\s\S]*toastMs: 800/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'toast can cancel after hideMs',
    /void toast\(String msg, int hideMs\)[\s\S]*postDelayed\([\s\S]*cancel\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native gif surface has accept probe',
    /acceptOnce\('native-skin\.bg'[\s\S]*reason: 'fire-opaque'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyAmbientAudio.java',
    'ambient player does not request audio focus',
    /setAudioAttributes\(attrs, false\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog kit is read from ModeSpec.bg',
    /function nativeUsesFog/
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'sync mode no longer hard-codes id === cloud',
    /var cloud = liveId === 'cloud'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'minimal and cloud short share applyCockpitChrome',
    /static void applyCockpitChrome\(\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'shared shell does not GONE cockpit mode/queue/sleep',
    /if \(!im\) \{[\s\S]*sdy_native_jiaohu_mode, View\.GONE/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'minimal chrome probe settles after visual',
    /function settleNativeChromeMinimalAccept/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'minimal pin probe after cloud switch',
    /title-not-close|lyric-past-play|column-wrap/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'cream column fill is the counterpart of wrapColumnBottom',
    /static void fillColumnPage\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'fillColumnPage is cream-named; leftover else must not be its only caller',
    /isMinimalMode\(\)[\s\S]{0,160}fillColumnPage\(\)|creamChrome\(\)[\s\S]{0,160}fillColumnPage\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'shell chrome has its own fillShellPage branch',
    /shellChrome\(\)[\s\S]{0,160}fillShellPage\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'fillShellPage exists for chrome=shell',
    /static void fillShellPage\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'cream image long lyrics pin the corner play after unparking',
    /classicLong && !locked[\s\S]*pinLongPlay/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricLayout.java',
    'cream image long lyrics box fills the scroll for full-screen tap',
    /boolean shellLong[\s\S]*setFillViewport\(\(mid && !chrome\) \|\| shellLong\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'layoutCloudColumn restacks vinyl after artist so title stays above record',
    /tenonrail-vinyl[\s\S]*indexOfChild\(artist\) \+ 1/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'follow-read hint sits in column order right after progress',
    /progress_row,\s*\n\s*R\.id\.sdy_native_follow_read_hint,\s*\n\s*R\.id\.sdy_native_player_transport/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'classic pinyin uses py-pair like combineTextWithPinyin',
    /setTag\(isPinyinDotChar\(ch\) \? "py-pair-gap" : "py-pair"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'shell pinyin uses alignPinyinToText like lyricsPanel.js',
    /static String\[\] alignPinyinToText\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'pinyin-on pair pad is 0.08em and pull -0.06em',
    /0\.08f \* bodyEm[\s\S]*-0\.06f \* bodyEm/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'translation gap is 5dp then 18dp pad like chazuo css',
    /dp\(ctx, 18\)[\s\S]*topMargin = dp\(ctx, 5\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'color accept extra measures visible titleGY',
    /titleGY: st.titleGY/
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'color-ok must not use self-written lyricFs=22',
    /Number\(st.lyricFs\) !== 22/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'leftover else must not call another kind function (handbook ⑬)',
    /usesImmersiveChrome\(\)\) \{\s*[\s\S]*?\s*\} else \{\s*SdyNativePlayerSession.current\(\).applyImmersiveLyricLayout\(\);\s*SdyNativePlayerSession.current\(\).fillColumnPage\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'sleep countdown ink follows page luminance',
    /sleep\.setTextColor\(SdyOverlayMetrics\.chromeInkOnPage\(\)\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'minimal sleep ink probe',
    /sleep-ink/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'fog resume after mode sheet',
    /sheet-black/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'paused fog surface resumes on setActive',
    /surfacePaused/
  );

  check(
    'content/js/nativePlayerFx.js',
    'setVisual pushes packNativeSpec so OTA skins do not need a Java case',
    /spec: env\.packNativeSpec\(id\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'of() reads LIVE spec before the hardcoded switch',
    /Spec live = LIVE\.get\(key\);[\s\S]*if \(live != null\)[\s\S]*return live;/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native mode sheet accept clear background',
    /reason:\s*'mode-sheet-clear'/
  );

  check(
    'content/js/nativePlayerSheet.js',
    'native search sheet uses the same raise path as other sheets',
    /function openNativeSearchSheet[\s\S]{0,220}openNativeWebSheet/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'release native sheet hides web panel while native UI is open',
    /function releaseNativePlayerSheet[\s\S]*nativePlayerUiOpen[\s\S]*panel\.hidden = true/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native sheet release accept leftover panel',
    /sheetAccept\('native-sheet\.release'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native sheet release accept leftover webAbove',
    /extra\.webAbove[\s\S]{0,220}sheetAccept\('native-sheet\.release'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native sheet tap accept on tingdan action',
    /sheetAccept\('native-sheet\.tap'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native sheet hit accept after sheet closed',
    /sheetAccept\('native-sheet\.hit'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCoverHex.java',
    'cover sample allows example.invalid host',
    /songdu\.yun/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'savePdf plugin method',
    /public void savePdf\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'share pdf to wechat sends application/pdf to WeChat package',
    /sharePdfToWeChat[\s\S]*application\/pdf[\s\S]*com\.tencent\.mm/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native share url uses example.com/your-project/?id=',
    /songduke\.com\/tenonrail\/\?id=/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'share to wechat sends ACTION_SEND only to WeChat package',
    /shareToWeChat[\s\S]*setPackage\("com\.tencent\.mm"\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native web sheet open treats login modal as a sheet',
    /function nativeWebSheetOpen[\s\S]*loginModal[\s\S]*classList\.contains\('show'\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'mode surface snapshot includes overlay z-order',
    /function reportModeSurface\(wantId\)[\s\S]*web-above[\s\S]*mode-sheet\.surface/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'mode surface waits for overlay then applies spec fog',
    /function enterNativeSurface\(wantId\)[\s\S]*spec\.bg === 'fog'[\s\S]*resolveFogHex/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native enter accepts when track is missing',
    /reason: 'no-track'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native owner hides the web player page instead of stacking it',
    /function concealWebPlayerPage\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native conceal waits until overlay open succeeds',
    /openNativePlayerUi\(track\)[\s\S]*open-failed[\s\S]*concealWebPlayerPage\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'stacked web player page is an accept failure',
    /reason = 'web-stacked'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native modePick only setMode; spec owns handoff',
    /fv\.setMode\(id\)[\s\S]*settleNativeWebModeAccept/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'release sheet must not conceal web after leaving native',
    /function releaseNativePlayerSheet\([^)]*\)[\s\S]*if \(!env\.nativePlayerUiOpen\) \{\s*return;/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'full-player-open waits until native overlay is ready',
    /nativeOverlayReady = true;[\s\S]*setFullPlayerOpenClass\(true\)/
  );

  check(
    'content/js/nativePlayerSheet.js',
    'native search marks the box active before unhiding the panel',
    /function openNativeSearchSheet\(fv\)[\s\S]*tenonrail-native-search-open[\s\S]*fv\.openSearch\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'sheet fog probe on cream',
    /native-sheet\.fog/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'fog sheet accept writes fogRun',
    /acceptOnce\('native-sheet\.fog'[\s\S]*fogRun/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'bg apply probe if fog stays on cream',
    /function settleNativeBgApplyAccept/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'mode flags do not keep a handwritten immersive id switch',
    /private static boolean isImmersiveId/
  );

  check(
    'content/js/nativePlayerCues.js',
    'native lyrics fetch when body cues lack pinyin',
    /function cuesBodyPyMissing[\s\S]*leadingLyricMetaCount[\s\S]*bodyPyGap && \(noZhuyin \|\| !String/
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'no opacity patch on native open',
    /panel\.style\.opacity = '0'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'native fog locks grain+facet combo',
    /fogPreset = 6/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'native player must not keep fog test buttons',
    /pickFogPreset|sdy_native_fog_preset/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'chromeLayout derives land from fakeLandscape',
    /static String chromeLayout\(\) \{\s*if \(fakeLandscape\) \{\s*return "land";/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/GlBgPlugin.java',
    'gl fog does not default cover to fallback green',
    /getString\("base", ""\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'fog renderer starts with a theme so native page is not black',
    /applyTheme\(0\.733f, 0\.780f, 0\.643f\)/
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'fog cover hex must not fall back to stock green',
    /function nativeFogCoverHex[\s\S]*return '#bbc7a4'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'sheet-in applies background only through SdyPlayerBg',
    /static void afterSheetIn\(\) \{[\s\S]*SdyPlayerBg\.apply\(\);/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'afterSheetIn must not hide WebView, cover extract runs there',
    /static void afterSheetIn\(\) \{[\s\S]*hideWeb\(\);[\s\S]*prepareSheetOut/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'closing a web sheet reapplies ModeSpec bg, never restacks fog blindly',
    /static void lowerWebAfterSheet\(\) \{[\s\S]*SdyPlayerBg\.apply\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog view cannot attach unless ModeSpec bg is fog',
    /static void stackFogInsideOverlay\(View overlay\) \{[\s\S]*usesFogBg\(\)/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'sheet close settles cream bg probe',
    /function releaseNativePlayerSheet\([^)]*\) \{[\s\S]*settleNativeBgApplyAccept/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'drop fab host path is deleted',
    /FrameLayout gone = fabHost/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'setActive on must not hide WebView before the sheet slides',
    /if \(on\) \{\s*hideWeb\(\)/
  );

  check(
    'content/js/nativePlayerOpen.js',
    'native open prepares host class before web sheet paint',
    /function openNativePlayerUi[\s\S]*setNativePlayerUiHostClass\(true\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'prepareWindowForOpen must not pad window with page color',
    /static void prepareWindowForOpen\(\) \{[\s\S]*?setBackgroundDrawable\(new ColorDrawable\(pageColorInt/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native open pad accept if homepage hid before sheet',
    /acceptOnce\('native-ui\.open-pad'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    'applyGlyph uses font-file cmap not Paint.hasGlyph when cmap parsed',
    /SdyFontCmap\.ensure[\s\S]*hasOutline/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    'fallback glyph drops by 20 percent of its box',
    /setTypeface\(systemCjk[\s\S]*h \* 0\.2f/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'glyph accept always sends cmapOk',
    /cmapOk: st\.cmapOk == null \? -1/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'fog accept always sends fogSpread',
    /fogSpread: snap\.fogSpread == null \? -1/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'landHost must not inherit theme home color over fog',
    /landHost = new FrameLayout\([\s\S]*landHost\.setBackground\(null\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'divine char count counts pinyin wrap',
    /TAG_WRAP \+ "-py"\)\.equals\(wrapTag\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'cloud wrap redoes pinyin when toggle changes',
    /wrapKey = \(pinyinOn \? TAG_WRAP \+ "-py" : TAG_WRAP\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'orient toggle sizes then paints land chrome',
    /layout = "land"[\s\S]*applyFakeLandscapeThenChrome\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'overlay slides from below before first visible frame',
    /slideIn[\s\S]*setTranslationY\(Math.max\(sheetHeightPx\(\), 1\)\)[\s\S]*setVisibility\(View.VISIBLE\)/
  );

  check(
    'content/js/nativePlayerOpen.js',
    'native overlay does not push web history stack',
    /function openNativePlayerUi\(track\) \{[\s\S]*?plug\.open\(env\.nativePlayerUiFields/
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'native overlay must not history-push native-player',
    /SdyOverlayStack\.push\('native-player'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native overlay missing accept',
    /overlay-missing/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'favorited shell heart keeps source red',
    /favorited && shellChrome\(\) \? null/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java',
    'comment badge overlaps icon like .full-comment-count absolute',
    /Gravity.CENTER\s*\);\s*inner\.setLayoutParams\(innerLp\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'comment badge clip extra',
    /reason: 'badge-clip'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'comment icon drop extra when badge pushes icon off the row',
    /reason: 'icon-drop'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native overlay enter is the only native apply',
    /function enterNativeSurface/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'immersive chrome hides cover',
    /cover.setVisibility\(usesImmersiveChrome\(\) \? View.GONE : View.VISIBLE\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'cloud native chrome paints image buttons',
    /static void paintCloudIcons/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'unlocked long-lyric lock shows open shackle',
    /lockIconOpen = !SdyPlayerState\.locked[\s\S]*?SdyFaIcons\.LOCK_OPEN : SdyFaIcons\.LOCK/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'cloud GL stacks under native overlay',
    /static void stackUnderOverlay/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'cloud fog hides WebView so Huawei can composite GL',
    /hideWeb\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java',
    'jiaohu chain hides transport on long and land',
    /static void applyCockpit\([\s\S]*sdy_native_player_transport/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud native chrome accept after overlay open',
    /function settleNativeCloudChromeAccept/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'short chrome orphan probe',
    /reason: 'short-orphaned'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab must stay on overlay',
    /reason: 'fab-rotated'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'long-lyric lock icon accept matches tea-house open-then-closed',
    /lock-open-when-locked[\s\S]*?lock-closed-when-open/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native GL turns on inside overlay',
    /plug\.setActive\(\{ on: true, kind: kind \|\| 'cloud'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud scene accept uses native lyrics count and GL',
    /st\.lyricsCount/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'cloud TextureView is first child of native overlay',
    /static void stackInsideOverlay/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog land follows fake landscape chrome',
    /setLand\(SdyNativePlayerSession.current\(\).isFakeLandscape\(\)\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land fabs no longer sit on a rotated fabHost',
    /dest = ensureFabHost\(\(FrameLayout\) overlay\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'short chrome buttons return to XML rows',
    /restoreColumnChrome\(\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'must not rotate a full-screen fab dock',
    /ensureFabDock|applyLandBox\(fabDock|applyLandBox\(landChrome/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerFabs.java',
    'land fabs pin on the still overlay at physical start',
    /void pinLand\(View overlay, int sat\) \{[\s\S]*Gravity.START \| Gravity.TOP/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'applyFabHostBox path is deleted',
    /private static void applyFabHostBox\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'adoptInto refreshes layout when already parented',
    /if \(child\.getParent\(\) == dest\) \{\s*if \(lp != null\) \{\s*child\.setLayoutParams\(lp\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land host children released before the host is dropped',
    /releaseLandHostChildren\(\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'lyric host must not use a hardware layer over SurfaceView',
    /landHost\.setLayerType\(View\.LAYER_TYPE_HARDWARE/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'overlay fabs are orient lock play',
    /void pinOverlayFabs\(\)[\s\S]*sdy_native_cloud_orient[\s\S]*sdy_native_cloud_lock[\s\S]*sdy_native_cloud_play/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'rotated strip must not take short chrome buttons',
    /void pinOverlayFabs\(\)[\s\S]{0,500}sdy_native_jiaohu_mode/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'must not adopt short chrome into land host',
    /sdy_native_jiaohu_mode[\s\S]{0,80}adoptInto/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'land fog keeps portrait pixel size and rotates sample',
    /p = vec2\(uRes\.y \/ unit - p\.y, p\.x\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'land UV must not swap aspect and stretch blobs into a line',
    /res = vec2\(uRes\.y, uRes\.x\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog must not delay setActive waiting for hex',
    /pendingOn = true/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog applies last cover hex when present',
    /if \(fog != null && useHex != null && !useHex.isEmpty\(\) && !SdyGlCoverHex\.isStockGreen\(useHex\)\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog must not force-show stock green',
    /forceShow = true/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'fake land hides system status bar',
    /void applySystemBars\(\)[\s\S]*hide\(WindowInsetsCompat\.Type\.statusBars\(\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'sheet in/out keeps system status bar so home does not jump',
    /if \(s\(\)\.sheetMoving \|\| s\(\)\.sheetHiding \|\| !s\(\)\.sheetInSettled\) \{\s*return false;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'fake land hides navigation bar strip',
    /void applySystemBars\(\)[\s\S]*hide\(WindowInsetsCompat\.Type\.navigationBars\(\)\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land status bar accept',
    /acceptOnce\('native-orient\.status'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'native fog samples cover pixels in Java',
    /static void pullCoverHex/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'native close emits after sheet out',
    /finishHide\(\);\s*PlayerUiPlugin\.emitClosed\(\)/
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'opened listener must not add full-player class before overlay ready',
    /addListener\('opened'[\s\S]{0,80}setFullPlayerOpenClass\(true\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'land host box locks visible size before system bars hide',
    /rememberVisBox\(\);[\s\S]*if \(SdyOverlayMetrics\.visBoxW <= 0 \|\| SdyOverlayMetrics\.visBoxH <= 0\) \{[\s\S]*applyLandHostBox\(\);[\s\S]*applySystemBars\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land overlay fills the window so the phone-bottom strip is fog, not page color',
    /lp\.width = ViewGroup\.LayoutParams\.MATCH_PARENT;\s*lp\.height = ViewGroup\.LayoutParams\.MATCH_PARENT;[\s\S]*applyOverlaySysPad\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land locks the shared parent to vis box before bars hide, WebView not resized',
    /applyParentBox\(\);\s*applyOverlayBox\(\);[\s\S]*applySystemBars\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land size chain sets fog land flag without restacking fog',
    /applyLandHostBox\(\);\s*SdyGlBgHost\.setLand\(true\);\s*applySystemBars\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'leave fake land restores the portrait short/long chrome',
    /chromeLayout = "short"\.equals\(back\) \|\| "long"\.equals\(back\) \? back : "long";/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'enter fake land saves portrait chrome from the field before flipping land',
    /if \(!fakeLandscape\) \{\s*String now = chromeLayout == null/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land layout does not size landHost; stackLyricsOnFog or vis box does',
    /setVis\(R\.id\.sdy_native_player_column, View\.GONE\);\s*SdyPlayerLyrics\.applyPaint\(\);\s*SdyPlayerLyrics\.applyLayout\(\);\s*SdyNativePlayerSession.current\(\).pinLandHostZ\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'fog on does not pin land host or restyle the seek bar',
    /SdyGlBgHost\.setActive\(true, hex\);\s*\} else \{\s*SdyGlBgHost\.markPendingOn\(\);\s*\}\s*return;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'overlay box sizes only and does not paint page color',
    /lp\.gravity = Gravity\.TOP \| Gravity\.START;\s*s\(\)\.overlay\.setLayoutParams\(lp\);\s*SdyPageSafe\.applyOverlaySysPad\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'short/long chrome does not restack fog or repaint overlay',
    /chromeLayout = next;\s*if \(isShowing\(\) && usesImmersiveChrome\(\)\) \{\s*applyImmersiveChrome\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'open/visual paints fog once then chrome once',
    /applyImmersiveBackground\(\);\s*applyImmersiveChrome\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLockChrome.java',
    'lock does not rerun full immersive chrome',
    /if \(SdyNativePlayerSession\.current\(\)\.usesImmersiveChrome\(\)\) \{\s*SdyPlayerChrome\.applyJiaohuChrome\(\);\s*SdyPlayerChrome\.applyFabChrome\(\);\s*SdyPlayerChrome\.applyPinyinChrome\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'open skips lock chrome when unlocked',
    /SdyPageVisual\.applyVisual\(\);\s*if \(SdyPlayerState\.locked\) \{\s*SdyLockChrome\.applyLockUi\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'visual skips lyric rebuild when cues already bound',
    /if \(!SdyPlayerLyrics\.viewsCurrent\(\)\) SdyPlayerLyrics\.bind\(false\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'short/long/land skip restack when lyrics already on host',
    /if \(!SdyNativePlayerSession.current\(\).lyricsOnLandHost\(\)\) \{\s*SdyPlayerLyrics\.applyLayout\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricLayout.java',
    'stack returns when scroll already in landHost',
    /if \(SdyNativePlayerSession.current\(\).lyricsOnLandHost\(\)\) \{\s*SdyPageLayout.applyLandHostBox\(\);\s*return;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'cloud icons skip when play/lock/py/size unchanged',
    /if \(key\.equals\(iconPaintKey\)\) \{\s*return;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'vis box remembered from parent measure only',
    /int w = parent\.getWidth\(\);\s*int h = parent\.getHeight\(\);[\s\S]*if \(sw > 0 && w > sw\) \{\s*w = sw;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'land relocks parent after hiding system bars',
    /applySystemBars\(\);\s*s\(\)\.overlay\.post\(SdyPageLayout::relockParentAfterBars\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog preset 6 skips applyScale when already set',
    /if \((?:SdyGlBgHost\.)?fogPreset == 6 && (?:SdyGlBgHost\.)?fog != null\) \{\s*return;/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'chrome split accept if lyrics left landHost',
    /lyrics-not-host/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'chrome split accept if short jiaohu showed download',
    /download-shown/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'chrome split accept if immersive buttons still have cream text',
    /icon-text/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'mode / queue / sleep / share emit to the web sheets',
    /emitAction\("mode"\)[\s\S]*emitAction\("queue"\)[\s\S]*emitAction\("sleep"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land overlay fills the window so fog covers the page-color strip',
    /lp\.width = ViewGroup\.LayoutParams\.MATCH_PARENT;\s*lp\.height = ViewGroup\.LayoutParams\.MATCH_PARENT;/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'web sheets raise WebView only after the sheet is in the tree',
    /function raiseNativeWebSheetWhenReady\(kind, left\)[\s\S]*nativeWebSheetOpen\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'plugin sheet hides homepage before raising web',
    /htmlPlug\.classList\.add\('tenonrail-native-sheet-open'\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'cream and immersive both hide the web-hidden download button',
    /setVis\(R\.id\.sdy_native_player_download, View\.GONE\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCommentBadge.java',
    'comment badge follows web: hide at 0, 99+ above 99',
    /void bindCommentBadge\(\)[\s\S]*commentCount <= 0[\s\S]*99\+/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'comment badge accept if count is on but badge hidden',
    /native-chrome\.comment/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'jiaohu accept if mode-to-translation gap is a leftover slot',
    /mode-yi-gap/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'web sheet accept if dim mask is still painted',
    /sheet-dim/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'web sheet accept if dismiss mask cannot receive clicks',
    /mask-dead/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'web sheet accept if cloud-lyrics shell flashes under the sheet',
    /sheet-lyrics-flash/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java',
    'short transport sizes after jiaohu vis so the queue is not dropped',
    /setVis\(R\.id\.sdy_native_transport_queue, show \? View\.VISIBLE : View\.GONE\)[\s\S]*applyShortChromeMetrics\(s\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'immersive bindChrome does not write play label over the icon',
    /playView != null && ctx != null && !(?:s\(\)\.)?usesImmersiveChrome\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java',
    'short jiaohu row matches web center+gap and flattens py/yi',
    /void applyJiaohuRow\([\s\S]*row\.setGravity\(Gravity\.CENTER\)[\s\S]*JIAOHU_IDS/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'jiaohu buttons are icon-square like web img boxes',
    /new LinearLayout\.LayoutParams\(\s*icon,\s*icon\s*\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land hosts follow the overlay box, not the old visBox lock',
    /int\[\] layoutBox\(\) \{\s*return rawLayoutBox\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'rotated lyric host uses the visible viewport, not the under-nav strip',
    /applyLandHostBox\(\) \{[\s\S]*visibleLayoutBox\(\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'dropFabHost path is deleted',
    /private static void dropFabHost\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'placeOverlayFab adopts into the still overlay',
    /adoptInto\(\(ViewGroup\) overlay, fab, lp\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'short transport shrinks like web flex-shrink when seven buttons overflow',
    /fitShortTransport\(/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab accept if the rotated host is taller than the visible box',
    /host-overflow/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'rawLayoutBox does not clamp overlay down to displayMetrics',
    /private static int\[\] rawLayoutBox\(\) \{[\s\S]*if \(dh > 0 && h > dh\)[\s\S]*private static void rememberVisBox/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'hidden jiaohu buttons park on overlay instead of orphan',
    /void parkGoneChrome\(View child\)[\s\S]*overlay\)\.addView\(child/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'short chrome sizes use CSS vh not physical pixels',
    /int cssClampPx\([\s\S]*cssVh = \(screenPx \/ density\) \/ 100f/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'jiaohu accept if a hidden button was orphaned from the tree',
    /jiaohu-orphan/
  );

  check(
    'content/js/nativePlayerAcceptOrient.js',
    'native land does not accept web host-portrait leftover',
    /if \(env\.nativePlayerUiOpen\) \{\s*return;\s*\}\s*if \(w > h && w > 0\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'cream transport uses the same short size function as immersive',
    /private static void applyShortLayout\(\) \{[\s\S]*applyShortChromeMetrics\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'cream and immersive share the same icon paint path',
    /static void paintCloudIcons\(\) \{\s*if \(SdyNativePlayerSession\.current\(\)\.overlay == null\) \{\s*return;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'sheet-in does not restack fog already inside overlay',
    /if \(!fogIsOverlayChild0\(overlay\)\) \{[\s\S]*stackFogInsideOverlay\(overlay\);/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land accept if parent still grew after vis box lock',
    /parent-not-vis/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog stays the first child of overlay so page color sits under the mist',
    /ViewGroup dest = \(ViewGroup\) overlay;[\s\S]*dest.addView\((?:SdyGlBgHost\.)?fog, 0, lp\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land accept if fog left the overlay box',
    /fog-not-overlay/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'fake land fog rotates UV in shader',
    /uniform float uLand;[\s\S]*if \(uLand > 0\.5\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud lyrics reuse web divine wrap',
    /function wrapNativeCloudLyrics/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'immersive lyrics dim inactive lines',
    /usesImmersiveChrome\(\)\) \{\s*block\.setAlpha\(0\.4f\);/s
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFogBg.java',
    'fog part stacks GL inside the overlay',
    /SdyGlBgHost\.stackInsideOverlay\(overlay\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'immersive lyrics dim inactive lines',
    /usesImmersiveChrome\(\)\) \{\s*block\.setAlpha\(0\.4f\);/s
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud chrome layout syncs short/long/land',
    /function syncNativeCloudChrome/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'immersive modes share native chrome sync',
    /function usesNativeImmersiveChrome/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'immersive chrome is split from background',
    /static void applyImmersiveChrome\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'SdyPlayerChrome.apply owns short/long/land vis',
    /static void apply\(\) \{[\s\S]*applyLayoutChrome\(\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'Page must not keep applySharedShell body',
    /private static void applySharedShell\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'fog background is a kind, not chrome',
    /private static void applyImmersiveBackground\(\)[\s\S]*usesFogBg\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land host is removed instead of only nulled',
    /dropLandHost\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'lyrics on land host count as overlay for accept',
    /s\(\)\.landHost != null && p == s\(\)\.landHost/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud accept requires fog background kind',
    /reason: 'bg-not-fog'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud accept requires immersive chrome on',
    /reason: 'chrome-off'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'native cloud has three chrome layouts',
    /static void setChromeLayout/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'player overlay pad uses home StatusBar nav bottom',
    /navBottomPx = StatusBarPlugin\.homeNavBottomPx\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'chrome state reports sleepGY sleepH navB overlayPadB',
    /put\("sleepGY"[\s\S]*put\("sleepH"[\s\S]*put\("navB"/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'chrome split accept records sleep vs nav bar',
    /settleSleepNavAccept[\s\S]*sleep-gone[\s\S]*sleep-under-nav[\s\S]*play-under-nav/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'short long land layouts are separate functions',
    /private static void applyShortLayout\(\)[\s\S]*private static void applyLongLayout\(\)[\s\S]*private static void applyLandLayout\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'pinyin chrome is not gone with actions',
    /static void applyPinyinChrome\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'immersive chrome runs layout jiaohu fab pinyin apart',
    /applyLayoutChrome\(\);\s*applyJiaohuChrome\(\);\s*applyFabChrome\(\);\s*applyPinyinChrome\(\);/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land host sits after fog not on top of fabs',
    /void pinLandHostZ\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land host is a linear strip not a covering frame',
    /landHost = new LinearLayout/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'no 56dp land lyric margin patch',
    /bottomMargin = dp\([^,]+, 56\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'no floor-44 cutout patch',
    /Math\.max\(fromCut, 44\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageSafe.java',
    'no floor-44 cutout patch on safe class',
    /Math\.max\([^,]+, 44\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land host must not bringToFront over chrome',
    /landHost\.bringToFront\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'chrome split accept is hooked',
    /function settleNativeChromeSplitAccept/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'immersive long lyrics accept status bar hidden after sheet in',
    /reason: 'status-on-long'[\s\S]*statusHidden/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java',
    'immersive long hides status bar only after sheet settled',
    /sheetMoving = true;[\s\S]{0,80}playSheetIn/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab probe writes on getChromeState throw',
    /native-orient\.fab[\s\S]*reason: 'state-throw'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'native cues prefer decorated cuesJson not JSArray',
    /String json = call\.getString\("cuesJson"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'cloud short jiaohu sits below lyrics like web',
    /int\[\] cloudOrder = \{[\s\S]*sdy_native_player_lyrics_scroll,[\s\S]*sdy_native_player_actions,[\s\S]*sdy_native_player_progress_row,[\s\S]*sdy_native_player_transport/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'cloud lyric tap emits view toggle',
    /static void onCloudLyricAreaClick/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricClicks.java',
    'lyric toggle ignores clicks below jiaohu minus 10px',
    /isBelowLyricToggleLine\(SdyNativePlayerSession\.current\(\)\.lastLyricTouchRawY\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land host stays unrotated inside the turned overlay',
    /box\.setRotation\(0f\);/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'lyric tap must not require cloud look',
    /locked \|\| !isCloudLook\(\)/
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'native cues do not stuff title pinyin as extras',
    /function fillNativeCueExtras/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud lyric view toggle accept',
    /native-lyrics\.view/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'native overlay slides with web sheet',
    /SHEET_MS = 240/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'chrome aliases must stay deleted',
    /private static boolean (chromeBottom|cloudShort|cloudLong|cloudLand|cloudBottomChrome)\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java',
    'fx chrome reads chromeLong only',
    /boolean lon = SdyOverlayMetrics\.chromeLong\(\);[\s\S]*setCloudFabMargin\(cloudFx/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFabChromePart.java',
    'fab chain delegates to SdyPlayerFabs',
    /SdyPlayerFabs\.apply\(overlay, land, lon, locked, lockAutoHidden\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerFabs.java',
    'lock auto-hide is owned by SdyPlayerFabs.apply',
    /boolean showLock = !\(locked && lockAutoHidden\);[\s\S]*sdy_native_cloud_lock/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLockChrome.java',
    'reveal lock goes through applyFabChrome',
    /void revealLockBtn\(\) \{[\s\S]*lockAutoHidden = false;[\s\S]*applyFabChrome\(\);/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'reveal must not pick a visible-only lock then fall back to top bar',
    /private static View activeLockBtn\(/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'lock hide/reveal accept probes',
    /function settleNativeLockHideAccept[\s\S]*native-lock\.hide[\s\S]*function settleNativeLockRevealAccept[\s\S]*native-lock\.reveal/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'land layout must not GONE jiaohu or fabs',
    /private static void applyLandLayout\(\) \{[\s\S]*sdy_native_player_actions[\s\S]*static void applyJiaohuChrome/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'landStrip remnant is deleted',
    /landStrip/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'chrome must not call hideLandStrip',
    /hideLandStrip|landStrip/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'empty native sheet shells are deleted',
    /bindModeViews|bindSleepViews|bindQueueViews|isModeSheetOpen|isSleepSheetOpen|isShareSheetOpen|isQueueSheetOpen|setModeSheetOpen|setSleepSheetOpen|setShareSheetOpen|setQueueSheetOpen|openModeChrome/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'chrome owns lastBtnPx size cache',
    /static int lastBtnPx;/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'page must not own lastBtnPx',
    /static int lastBtnPx/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'sheet hide emitClosed respects notifyJs',
    /finishHide\(\);\s*if \(notifyJs\) \{\s*PlayerUiPlugin\.emitClosed\(\);/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'getChromeState goes through nativeChromeState with kind',
    /function nativeChromeState\(kind, hits\)[\s\S]*opts\.hits = true/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'construction off does not call getChromeState',
    /function nativeChromeState\(kind, hits\) \{\s*if \(typeof (?:env\.)?isNativePlayerUiFlagOn === 'function' && !(?:env\.)?isNativePlayerUiFlagOn\(\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java',
    'java layout state is one chromeLayout derivation',
    /static String chromeLayout\(\) \{\s*if \(fakeLandscape\) \{\s*return "land";/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'overlayTop skips GONE children',
    /ch.getVisibility\(\) == View\.VISIBLE[\s\S]*return viewIdName\(ch\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java',
    'lyric pad/paint live in Lyrics',
    /static void applyPaint\(\)[\s\S]*setLayerType\(View\.LAYER_TYPE_NONE/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'corners and orientHits only when hits=true',
    /if \(hits\) \{[\s\S]*orientHits/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCoverHex.java',
    'cover sample only hits songduke cover-proxy',
    /cover-proxy\.php[\s\S]*return 0;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'fake land paints overlay then hosts then hides bars',
    /applyParentBox\(\);[\s\S]*applyOverlayBox\(\);[\s\S]*applyLandHostBox\(\);[\s\S]*applySystemBars\(\);/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'must not hide bars before measuring the land box',
    /if \(fakeLandscape\) \{\s*applySystemBars\(\);/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native plugin and lyric seek actions',
    /kind === 'plugin'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'web full player accept probes',
    /function settleWebFullPlayerAccept[\s\S]*?function vinylShouldShow[\s\S]*?is-bg-divine[\s\S]*?stage-blocked/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'native fx chrome plugin method',
    /public void setFxChrome/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/GlBgPlugin.java',
    'independent GL capacitor plugin',
    /@CapacitorPlugin\(name = "TenonRailGlBg"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'native fog is GLSurfaceView after WebView is gone',
    /new SdyGlFogSurface/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'native GL fog composites rising clouds on black',
    /col \* alpha/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog too-dark accept',
    /reason: 'too-dark'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'native GL fog runs continuously on GL thread',
    /RENDERMODE_CONTINUOUSLY/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native GL bg bridge',
    /function setNativeGlBg/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native GL bg accept probe',
    /acceptOnce\('native-gl\.bg'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native GL missing plugin accept',
    /reason: 'no-plugin'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native GL call-failed accept',
    /reason: 'call-failed'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native GL punches inline paint',
    /function punchNativeGlPaint/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native GL opaque-layer accept',
    /reason: 'opaque-layer'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'native GL fog keeps cover hue instead of teal dump',
    /chroma < 0\.04f[\s\S]*?1\.48f \+ 0\.12f[\s\S]*?0\.58f[\s\S]*?mistV = Math\.min\(0\.66f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'native GL fog default buffer is 0.4, preset 4 is 0.5',
    /fogPreset == 4 \? 50 : 40/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native close turns off GL before collapsing to mini',
    /function endNativePlayerSheetChrome[\s\S]*?setNativeGlBg\(false, 'off'\)[\s\S]*?settleNativeCloseFlashAccept/
  );

  check(
    'content/js/tenonrailRepairDanRound.js',
    'home top chrome accept after player open and close',
    /function settleHomeTopChromeAccept[\s\S]*botH[\s\S]*home-chrome\.close[\s\S]*home-chrome\.open/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog uses cover dominant not stock green',
    /function nativeFogCoverHex[\s\S]*?lastNaturalHex[\s\S]*?#88c710[\s\S]*?return '';/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog rise-shader accept extra',
    /fogShader: st\.fogShader/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'native GL fog caps near 60fps',
    /MIN_FRAME_MS = 16L[\s\S]*?now - lastDrawMs < MIN_FRAME_MS/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog hash stays in mediump range for Huawei',
    /precision highp float[\s\S]*?fract\(p \* vec2\(0\.1031, 0\.1030\)\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'native GL fog uses web surge band',
    /uv\.x \* ar[\s\S]*?folds = 3\.10[\s\S]*?densEnv = max\(envelope, botLift[\s\S]*?mix\(lo, hi, wisp\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'surge fog time uses real dt without faster rise',
    /UV_RISE = 0\.42f[\s\S]*?TIME_PER_SEC = 0\.035f \/ 0\.033f[\s\S]*?shaderTime \+= dt \* TIME_PER_SEC/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog top fades over a long gradient not a hard rim',
    /smoothstep\(0\.54, 1\.0, uv\.y\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog uses web preset branches',
    /uniform float uPreset;[\s\S]*?uPreset < 0\.5[\s\S]*?uPreset < 4\.5/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog is one mass with internal surge not islands',
    /folds = 3\.10[\s\S]*?dens = 0\.22 \+ 0\.84 \* n7305/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog must not cut the top with a short arched rim',
    /topEdge - 0\.20/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog must not stretch clumps into vertical streaks',
    /vec2\(2\.10, 1\.35\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog detail must not shrink folds by raising noise frequency',
    /folds \* mix\(3\.10, 4\.25/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog detail slider must not speed up the rise',
    /flowK = mix\(1\.00, 1\.60/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog must not fill valleys with high-frequency grain',
    /noise\(p \* 12\.0\)|noise\(p \* 18\.0\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog must not threshold the mass into mottled islands',
    /smoothstep\(edge, edge \+ 0\.16, peaks\)|wrinkleAmp|floorK/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog preset 4 uses 0.5 buffer scale',
    /fogPreset == 4 \? 50 : 40/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlFogSurface.java',
    'fog scale uses layout size not buffer size',
    /getMeasuredWidth\(\)[\s\S]*?setFixedSize/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'fog accept key includes detail level',
    /acceptFogBg[\s\S]*fogLumMid: snap\.fogLumMid[\s\S]*landHostH: snap\.landHostH/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog combo accept',
    /Number\(st\.fogPreset\) !== 6[\s\S]*reason = 'not-combo'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog frame-cost accept extra',
    /fogDetail: st\.fogDetail[\s\S]*?fogBufW: st\.fogBufW[\s\S]*?fogMs: st\.fogMs[\s\S]*?fogGap: st\.fogGap/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog 60fps budget accept',
    /native-fog\.frame[\s\S]*?draw-over-budget[\s\S]*?gap-wide/
  );

  check(
    'content/js/nativePlayerAcceptFog.js',
    'native fog 4s jank window accept',
    /settleNativeFogJankAccept[\s\S]*?native-fog\.jank[\s\S]*?fogJankP95[\s\S]*?p95 > 33/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'native GL fog collects 4s jank window',
    /JANK_WINDOW_MS = 4000L[\s\S]*?noteJank/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog vivid-theme accept extra',
    /fogGray: st\.fogGray[\s\S]*?fogLift: st\.fogLift/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'surge fog reports low contrast when spread is small',
    /fogShader === 'surge'[\s\S]*?low-contrast/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'surge fog accept extra includes multi-highlight spec',
    /fogLumLow: st\.fogLumLow[\s\S]*?fogLumMid: st\.fogLumMid[\s\S]*?fogLumTop: st\.fogLumTop[\s\S]*?fogLumSpan: st\.fogLumSpan[\s\S]*?fogPageLum: st\.fogPageLum[\s\S]*?fogMistLum: st\.fogMistLum/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'fog lum skips too-dark until sampled then flags too-dim',
    /lum-pending[\s\S]*?too-dark[\s\S]*?mist-not-drawn[\s\S]*?too-dim[\s\S]*?fogLumMax > 120[\s\S]*?too-bright[\s\S]*?fogLumMax > 180[\s\S]*?fog-full-screen[\s\S]*?fog-hollow[\s\S]*?fog-egg[\s\S]*?fog-mottle[\s\S]*?fog-hard-top[\s\S]*?fog-static/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'surge mist keeps chroma instead of lyric-white',
    /hsv\[2\] = Math\.min\(0\.78f, Math\.max\(0\.34f, hsv\[2\]\)\)[\s\S]*?mistV = Math\.min\(0\.86f, ph\[2\] \+ 0\.10f\)[\s\S]*?ph\[1\] \* 1\.12f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'surge page keeps cover light instead of near-black',
    /PAGE_K = 0\.86f[\s\S]*?pageColor \* mix\(0\.34, 0\.10, k\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'cloud jiaohu mode opens the web mode sheet',
    /sdy_native_jiaohu_mode[\s\S]*?emitAction\("mode"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog keeps WebView invisible so lyrics JS still runs',
    /web.setVisibility\(View.INVISIBLE\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog empty-cloud accept',
    /reason: 'fog2d-empty'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native fog web-still-on accept',
    /st\.webAbove === 1[\s\S]*snap\.reason = 'web-still-on'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'long chrome accept if land fabs were dropped with the host',
    /fabs-orphaned/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native mode action opens web seven-grid sheet',
    /kind === 'mode'[\s\S]*?openModeSheet/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native share action opens web share sheet',
    /kind === 'share'[\s\S]*?openShare/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native study action opens web study sheet',
    /kind === 'study'[\s\S]*?openStudy/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'native web sheet kind includes follow-rec',
    /full-follow-rec-sheet[\s\S]{0,200}return 'follow-rec'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native followOff action',
    /kind === 'followOff'[\s\S]{0,200}exitFollowRead/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native play action goes JS work toggle',
    /kind === 'play'[\s\S]{0,200}toggleWorkPlay/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'native main play emitAction play',
    /emitAction\("play"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java',
    'native follow-read wait-play hint',
    /请点击播放，开始跟读/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'release native sheet unsuspends even when player is open',
    /function releaseNativePlayerSheet\([^)]*\) \{[\s\S]*?setNativePlayerUiSuspended\(false, 'sheet'\)/
  );

  checkNot(
    'content/js/nativePlayerWebSheet.js',
    'release native sheet must not return early when player is open',
    /function releaseNativePlayerSheet\(\) \{[\s\S]*?fv\.isOpen\(\)\) \{\s*return;/
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'cloud layout sync must not accept-fail every toggle',
    /acceptOnce\('native-cloud\.layout'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'cloud mode button emits web mode sheet',
    /emitAction\("mode"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java',
    'cloud share button emits web share sheet',
    /emitAction\("share"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'cloud plugin fab stays gone',
    /sdy_native_cloud_plugin[\s\S]*?setVisibility\(View\.GONE\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'divine chars must not fade in from alpha 0',
    /view\.setAlpha\(0f\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'divine chars appear at full opacity then float',
    /view\.setAlpha\(1f\);[\s\S]*startFloat\(view, floatDuration, dip2\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'immersive lyric ink is pure white',
    /usesInkPaper\(\)[\s\S]*INK_DARK[\s\S]*usesImmersiveChrome\(\) \? 0xFFFFFFFF : ink/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'fog theme evenLum keeps cover hue in a mid band',
    /evenLum\(rgb\[0\], rgb\[1\], rgb\[2\], 0\.48f, 0\.58f\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native lyric ink accept if not white',
    /acceptOnce\('native-lyrics\.ink'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'cloud chars use web float 2.5 + index%3 * 0.15',
    /2\.5f \+ \(charIndex % 3\) \* 0\.15f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'cloud fade is 1000ms ease-out staggered 20ms',
    /fade\.setDuration\(1000\);[\s\S]*?setStartDelay\(\(startIndex \+ i\) \* 20L\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'cloud active line wraps divine chars',
    /SdyDivineCharAnim\.wrapActive\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricStroke.java',
    'immersive lyric stroke matches web 4-way 1px black',
    /paint\.setColor\(SdyLyricStroke\.color\(\)\)[\s\S]*translate\(left - d, top - d\)[\s\S]*translate\(left \+ d, top \+ d\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'divine chars pinyin and trans use stroke text views',
    /SdyLyricStroke\.create\(ctx\)[\s\S]*SdyLyricStroke\.create\(ctx\)[\s\S]*SdyLyricStroke\.create\(ctx\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native lyric stroke accept if wrap has no outline',
    /acceptOnce\('native-lyrics\.stroke'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'cloud fade starts at cue end minus 1s',
    /time >= cue\.end - 1\.0/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'immersive lyrics hide non-active lines',
    /private static boolean immersiveOnlyActive/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud scene accept fails if more than one lyric line shows',
    /reason: 'multi-line'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'immersive lyrics use web flex center',
    /box\.setGravity\(Gravity\.CENTER\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'divine chars use hardware layers like web translate3d',
    /LAYER_TYPE_HARDWARE/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud GL accept includes size and parent snapshot',
    /snap\.reason = 'tiny'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'cloud lyric tap does not seek like color mode',
    /if \(immersiveOnlyActive\(\)\) \{\s*if \(locked\) \{/s
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud view toggle accept vanished',
    /reason: 'vanished'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud scene accept checks native divineChars',
    /st\.divineChars/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    'native lyrics load APK 拙楷 not OTA',
    /public\/app\/tenonrail\/fonts\/zhuokai\.ttf/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    '拙楷 missing glyphs fall to CJK sans-serif not Latin HarmonyOS Sans',
    /setSystemFallback\("sans-serif"\)[\s\S]*applyGlyph[\s\S]*rawFace[\s\S]*systemCjk/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'divine wrap uses code points like web Array.from',
    /int cp = text\.codePointAt\(textIndex\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricHighlight.java',
    'lyric highlight keeps the latest overlapping cue',
    /if \(time >= cue\.start && time <= cue\.end\) \{\s*idx = i;\s*\}/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'divine view tags use app resource ids',
    /R\.id\.sdy_divine_faded/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'divine view tags must not use raw hex keys',
    /setTag\(0x/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud scene accept checks 拙楷',
    /reason: 'no-zhuokai'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'native pinyin uses web alignPinyinToText',
    /private static List<String> alignPinyinToText/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'native pinyin pair is web column stack',
    /setOrientation\(LinearLayout\.VERTICAL\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'cloud TextureView stacks on overlay root',
    /dest = overlay instanceof ViewGroup \? \(ViewGroup\) overlay/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'pinyin align drops extra tokens before first punct',
    /，。,．；;、：:！？!\\?/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud GL accept fails if shader did not link',
    /reason = 'no-shader'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud GL accept fails if column still covers fog',
    /reason = 'covered'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud fog accept fails if onDraw never ran',
    /reason = 'no-display'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud fog accept fails if global visible rect is empty',
    /reason = 'offscreen'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud fog accept fails if luminance has no contrast',
    /reason = 'flat'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud fog accept fails if a sibling covers the view',
    /reason = 'sibling-cover'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyRandomChromePart.java',
    'random chrome must not GONE the fog GL',
    /goneOverlayChrome[\s\S]*GLSurfaceView/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud fog accept success is visible not just drawn',
    /reason = hasFogVis \? 'visible' : 'drawn'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'GL fog records drawn and luminance spread',
    /drawn = true/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog host reports global visible rect and cover',
    /static String coverKind/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'cloud lyrics float on overlay like 网易云',
    /static void stackLyricsOnFog/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud GL accept fails if lyrics stay in full-screen column',
    /reason = 'lyrics-in-column'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'cloud pinyin toggle uses native align snapshot',
    /reason = 'py-misalign'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land fabs stay at overlay bottom like web fixed',
    /void pinOverlayFabs\(\)[\s\S]*Gravity\.BOTTOM \| Gravity\.START[\s\S]*Gravity\.BOTTOM \| Gravity\.END/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land lyrics must not use weight fill',
    /chromeLand\(\) \? 0 : ViewGroup\.LayoutParams\.WRAP_CONTENT/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land lyrics must not use weight 1',
    /chromeLand\(\) \? 1f : 0f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'land lyric host parent is reported as host',
    /if \(s\(\)\.landHost != null && p == s\(\)\.landHost\) \{\s*return "host"/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'land play cover hit-test exists',
    /String chromePlayCover\(\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab hit probe always reports cover and vis',
    /native-orient\.fab/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land fabs use the cutout inset, not a hardcoded 44dp',
    /void pinOverlayFabs\(\)[\s\S]*int sat = fakeLandscape && usesImmersiveChrome\(\) \? cutTopPx : 0;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'short chrome hides the download button like web',
    /setVis\(R\.id\.sdy_native_player_download, View\.GONE\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'sleep opens the web timer menu',
    /emitAction\("sleep"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java',
    'mode switch can skip the sheet slide',
    /static void setSheetSlide\(boolean on\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'loop icon follows list single once',
    /sdy_btn_loop_one[\s\S]*sdy_btn_loop_once[\s\S]*sdy_btn_loop_list/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLockChrome.java',
    'immersive lock auto-hides after 3s',
    /if \(SdyPlayerState\.locked\) \{\s*scheduleHideLockBtn\(\);/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'sheet out keeps the home topbar visible',
    /tenonrail-native-sheet-out/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land lyrics must not fill the host and cover fabs',
    /chromeLand\(\)\s*\?\s*ViewGroup\.LayoutParams\.MATCH_PARENT/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'close sheet keeps fog GL when usesFogBg',
    /static void prepareSheetOut\(View overlay\)[\s\S]{0,500}pauseFogSurface\(\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'close sheet does not paint cream under the sliding overlay',
    /static void prepareSheetOut\(View overlay\)[\s\S]{0,500}paintCreamPage\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog sheet-out Web stays transparent; home grey only off fog',
    /static void prepareSheetOut\(View overlay\)[\s\S]{0,500}usesFogBg\(\) \? Color.TRANSPARENT : 0xFFEEF2F7/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'close sheet tells JS to unhide home before the overlay slides',
    /PlayerUiPlugin\.emitSheetOut\(\);[\s\S]*page\.post\(\(\) -> \{[\s\S]*SdyGlBgHost\.prepareSheetOut\(overlay\)/
  );

  check(
    'content/js/nativePlayerOpen.js',
    'JS close marks sheet-out before the native hide call',
    /if \(!keepWeb\) \{\s*env\.markNativeSheetOutChrome\(\);/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'sheet-out probe records home visibility',
    /reason: homeVis === 'hidden' \? 'home-hidden' : 'page-white'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlWebStack.java',
    'web sheet raises the content-level WebView host',
    /static void raiseWebForSheet\(\)[\s\S]*findViewById\(android\.R\.id\.content\)[\s\S]*raise\.bringToFront/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlWebStack.java',
    'raiseWeb keeps the WebView transparent so overlay fog shows',
    /static void prepareWebPaintForSheet\(\)[\s\S]*web\.setBackgroundColor\(Color\.TRANSPARENT\)[\s\S]*setVisibility\(View\.VISIBLE\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlWebStack.java',
    'raiseWeb must not paint parents transparent',
    /static void raiseWebForSheet\(\)[\s\S]*raise\.setBackgroundColor\(Color\.TRANSPARENT\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land fabs stay on overlay with XML bottom start/end',
    /pinOverlayFabs\(\) \{[\s\S]*sdy_native_cloud_orient[\s\S]*Gravity\.BOTTOM \| Gravity\.START[\s\S]*Gravity\.BOTTOM \| Gravity\.END/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native sheet accept if overlay still covers the web host',
    /overlay-covers/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog waits for a real cover hex',
    /static String peekBaseHex\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'fog renderer does not start on stock green',
    /themeReady = false;/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'renderer must not default to stock green',
    /applyTheme\(0\.733f/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'fog resumes after being parked for sheet-out',
    /boolean parked = fog\.getVisibility\(\) != View\.VISIBLE/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'queue and mode emit web sheet actions',
    /emitAction\("queue"\)[\s\S]*emitAction\("mode"\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'immersive lyrics skip the whole-line py-line',
    /pinyinOn && !usesImmersiveChrome\(\) && cue\.py/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'native web sheet marks html so player stays visible',
    /tenonrail-native-sheet-open/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'study sheet is its own native web kind not the share node',
    /getElementById\('full-study-sheet'\)[\s\S]{0,80}return 'study'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyStudyQueuePin.java',
    'study fab pins under transport_queue not a separate sleep formula',
    /static void pin\([\s\S]*sdy_native_transport_queue[\s\S]*queueCenter/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'native web sheet silences playlist without closePlaylist',
    /function openNativeWebSheet\(openFn, kind\) \{\s*if \(kind !== 'queue'\) \{\s*hideNativePlaylistNow\(\);/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'releasing the queue must not tear down comments/share/study sheets',
    /function releaseNativePlayerSheet\(force\) \{\s*var liveKind = nativeWebSheetKind\(\);\s*if \(liveKind && liveKind !== 'queue' && !force\) \{/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native sheet accept if the page fill covers fog',
    /sheet-page-fill/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fabs accept if they sit under the cutout',
    /cutout-cover/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land fabs keep XML left/bottom on the rotated overlay',
    /pinOverlayFabs\(\) \{[\s\S]*sdy_native_cloud_orient[\s\S]*Gravity\.BOTTOM \| Gravity\.START/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageSafe.java',
    'land cutout inset never shrinks after status bars hide',
    /SdyOverlayMetrics\.cutTopPx = Math.max\(SdyOverlayMetrics\.cutTopPx, top\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageSafe.java',
    'land safe re-pins overlay fabs after cutout is remembered',
    /applyCloudLandSafe\(\) \{[\s\S]*pinPageFabs\(\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'land fab probe writes cutout bounding boxes',
    /fabPunch", SdyOverlayMetrics\.chromeFabPunch/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab accept names cutout-punch when the hole overlaps the button',
    /cutout-punch/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'land fab probe maps four corners and names views over the button body',
    /orientCorners", SdyOverlayMetrics\.chromeOrientCorners/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab accept names body-hit when a view overlaps the button',
    /body-hit/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fabs follow the still overlay, not a rotated fabHost',
    /function landFabsFollowPage\(st\) \{[\s\S]*=== 'overlay'/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab accept if playGX is on the physical right',
    /still-right/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab accept if the unrotated overlay buttons were not turned 90',
    /fab-upright/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land fabs on the still overlay turn 90 clockwise to face landscape down',
    /setFabRotation\(R\.id\.sdy_native_cloud_play, 90f\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'short transport accept if the queue button leaves the screen',
    /transport-overflow/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'web sheet accept if the homepage is still visible under the sheet',
    /sheet-home-flash/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'sheet raise paints the WebView behind the overlay first',
    /prepareWebPaintForSheet/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'revealWeb does not bring the WebView to front before home is hidden',
    /static void revealWebForSheet\(\) \{\s*prepareWebPaintForSheet\(\);/
  );

  check(
    'content/js/nativePlayerWebSheet.js',
    'sheet raise waits until panel-home is hidden',
    /if \(!nativeHomeHidden\(\) && left > 0\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'new fog stays unrotated inside the still overlay',
    /static void stackFogInsideOverlay\(View overlay\) \{[\s\S]*fog\.setRotation\(0f\)/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fog accept if the new fog did not counter-rotate inside the overlay',
    /fog-turned/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land accept if overlay is taller than the visible screen',
    /window-tall/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land accept if fog leaves a solid gap under the overlay',
    /fog-short-of-overlay/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land fab flush-left uses the 10dp orient button, not the 2dp play button',
    /flushLeft = orientB && orientB\.minX < 8/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'long lyrics accept if overlay fabs sit above the nav padding',
    /long-fab-raised/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'overlay fabs do not add overlay-minus-screen under the bottom margin',
    /bottomPx \+ under/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land accept if location box and visible box do not overlap',
    /box-mismatch/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land fab does not inset by overlay minus visible height',
    /landIn = oh - visH/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'land fog follows overlay MATCH_PARENT, not the 2273 vis box',
    /chromeVisibleLayoutBox\(\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'chrome state must not report deleted fabHostBox',
    /fabHostBox/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java',
    'chrome state fill lives in SdyPlayerProbe',
    /static void fill\(JSObject out, String kind\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'land strip factory stays deleted',
    /ensureLandStrip\(/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCoverHex.java',
    'cover hex uses a single thread pool',
    /ExecutorService COVER_HEX = Executors\.newSingleThreadExecutor/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricLayout.java',
    'lyric host is the only 90 degree layer',
    /host.setRotation\(90f\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'page must not still pin land fabs itself',
    /private static void pinLandFabs\(/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land accept if locked vis box grew with hidden bars',
    /vis-taller-than-screen/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'land accept if overlay left the locked vis box',
    /overlay-not-vis/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'chrome split accept if jiaohu stays on long or land',
    /jiaohu-on-long/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'jiaohu share uses the same jiaohu icon size as the rest of the row',
    /sdy_vec_share, jiaohuIcon/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native sheet accept if full-player fill covers fog',
    /sheet-fp-fill/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCoverHex.java',
    'fog cover hex prefers cover-proxy hex=1 not canvas fallback',
    /sampleCoverHexApi\(href\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'jiaohu icons follow jiaohu-h not a shared 26dp',
    /lastJiaohuPx > 0/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'short chrome transport uses CSS vh clamp like web and clears XML padding',
    /cssClampPx\(ctx, screenH, 56, 9f, 72\)[\s\S]*fitShortTransport\([\s\S]*sizeChromeRow\(transport/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'short transport spreads like web space-between',
    /spreadChromeRow\(transport\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdySeekPaint.java',
    'seek fill uses extracted cover color',
    /ColorStateList tint = ColorStateList\.valueOf\(fill\);[\s\S]*setProgressTintList\(tint\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'stacked fog must not be removed and re-added',
    /else if \(dest\.indexOfChild\(fog\) != 0\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java',
    'fog draw must not skip vsync frames',
    /now - lastDrawMs < MIN_FRAME_MS/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native open passes cover hex keyed to the current cover URL',
    /coverHex: nativeFogCoverHex\(/
  );

  check(
    'content/js/nativePlayerAcceptSeek.js',
    'seek color probe settles after chrome state',
    /function settleNativeSeekColorAccept/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'native cover bind does not reuse lastNaturalHex from another URL',
    /lastNaturalHexUrl/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'cover color bind keys hex to the current cover URL',
    /static void bindCoverColor/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'minimal seek uses a fixed cream stone color',
    /SEEK_FILL_CREAM = 0xFF8A8074/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java',
    'each native mode row lists seek fill track and text',
    /SEEK_TRACK_WHITE = 0x73FFFFFF[\s\S]*SEEK_FILL_WHITE,[\s\S]*SEEK_TRACK_WHITE,[\s\S]*SEEK_TEXT_WHITE/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'pond and other skins use white seek fill, fog stays cover, minimal stays cream',
    /seekBarFillInt\(\) \{[\s\S]*SdyPlayerMode\.current\(\)\.seekFill[\s\S]*SEEK_COVER/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyProgressRow.java',
    'short progress row is time-seek-time on one line',
    /setOrientation\(LinearLayout\.HORIZONTAL\)[\s\S]*sdy_native_player_seek[\s\S]*sdy_native_player_duration/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'pond seek accept fails if fill is not the mode table',
    /acceptOnce\('native-seek\.color'[\s\S]*skin-not-table/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'short progress accept fails if time and seek stay stacked',
    /acceptOnce\('native-seek\.row'[\s\S]*progress-stack/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java',
    'seek bar does not use fog theme color',
    /applyWebSeekBar[\s\S]{0,800}baseColorInt\(\)/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'ink chrome does not tint the seek bar',
    /SeekBar seek = overlay\.findViewById\(R\.id\.sdy_native_player_seek\);\s*if \(seek != null\) \{\s*ColorStateList tint/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'playlist title under status bar is an accept failure',
    /reason: 'title-in-status'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java',
    'prepare pauses current exo before setMediaItems',
    /pendingSeekSec = null;[\s\S]{0,400}player\.pause\(\);[\s\S]{0,400}player\.setMediaItems\(items, 0, 0\);/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'share sheet accept if playlist class is still shown',
    /native-sheet\.playlist/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
    'player ui writes skin files to tenonrail-skins',
    /saveSkinFile/
  );

  (function () {
    var L = versionJsList();
    var a = L.indexOf('js/tenonrailNativePlayer.js');
    var b = L.indexOf('js/tenonrailNativeApp.js');
    if (a >= 0 && b > a) lines.push('[OK] NativePlayer script loads before NativeApp');
    else staleOrFail('NativePlayer script loads before NativeApp');
  })();

  check(
    'mobile/android/app/src/main/AndroidManifest.xml',
    'follow-read RECORD_AUDIO',
    /android.permission.RECORD_AUDIO/
  );

  (function () {
    var L = versionJsList();
    var a = L.indexOf('js/personalHomeModule.js');
    var b = L.indexOf('js/vipIntroModule.js');
    var c = L.indexOf('js/profileUserStats.js');
    var redeem = L.indexOf('js/tenonrailProfileRedeem.js');
    var pwd = L.indexOf('js/tenonrailProfilePassword.js');
    var phone = L.indexOf('js/tenonrailProfilePhone.js');
    var apply = L.indexOf('js/tenonrailProfileApply.js');
    var d = L.indexOf('js/profileCenterModule.js');
    var ok = a >= 0 && b === a + 1 && c === b + 1
      && redeem > c && pwd > redeem && phone > pwd && apply > phone && d > apply
      && L.indexOf('js/tenonrailBehaviorLogger.js') < 0;
    if (ok) lines.push('[OK] version.php no longer lists tenonrailBehaviorLogger.js');
    else staleOrFail('version.php no longer lists tenonrailBehaviorLogger.js');
  })();

  check(
    'mobile/android/app/src/main/AndroidManifest.xml',
    'package visibility queries WeChat',
    /<queries>[\s\S]*com\.tencent\.mm/
  );

  checkNot(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'native overlay must not keep fog test row',
    /sdy_native_fog_preset/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'cloud lock sits at immersive bottom-left',
    /android:id="@\+id\/sdy_native_cloud_lock"/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'long-lyric lock uses round tea-house circle',
    /sdy_native_cloud_lock[\s\S]{0,400}?sdy_cloud_circle_fab/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'long-lyric orient uses round tea-house circle',
    /sdy_native_cloud_orient[\s\S]{0,400}?sdy_cloud_circle_fab/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'cloud mini play sits at immersive bottom-right',
    /android:id="@\+id\/sdy_native_cloud_play"/
  );

  checkNot(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'native mode/queue/sleep/share sheets are gone',
    /sdy_native_player_mode_sheet/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'pinyin bar is its own row',
    /android:id="@\+id\/sdy_native_py_bar"/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'cloud plugin and sleep sit like web short',
    /android:id="@\+id\/sdy_native_cloud_plugin"/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'lyric prev next are image buttons',
    /sdy_native_player_lyric_prev[\s\S]*?sdy_btn_lyric_prev/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'cloud GL has a slot under overlay chrome',
    /sdy_native_gl_slot/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'progress times sit on the same row as the seek bar',
    /sdy_native_player_progress_row[\s\S]*android:orientation="horizontal"[\s\S]*sdy_native_player_time[\s\S]*sdy_native_player_seek[\s\S]*sdy_native_player_duration/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'long lyrics has its own three fabs',
    /sdy_native_long_orient/
  );

  check(
    'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml',
    'seek bar sits between the two time codes',
    /sdy_native_player_time[\s\S]*sdy_native_player_seek[\s\S]*sdy_native_player_duration/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'pinyin toggle swaps body-py and body not py-top GONE',
    /applyPinyinToggleInPlace[\s\S]*body-py[\s\S]*setVisibility/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java',
    'pinyin click tries in-place before bind',
    /togglePinyin\(\);[\s\S]*applyPinyinToggleInPlace/
  );

  check(
    'content/js/tenonrailNativePlayer.js',
    'classic native lyrics compute first pack before sheet-in push',
    /nativePlayerCuesPayload\(cur, false, 20\)[\s\S]*whenSheetIn\(pushLyricHeavy\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java',
    'native lyrics first paint fills visible window then rest',
    /visWindow[\s\S]*addCueBlock[\s\S]*scheduleFill/
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/player-native-debt', run };
