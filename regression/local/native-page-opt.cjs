'use strict';

/**
 * 原生页优化方案锁：正门不得被拆成 ViaPlugin；attach / enter / conceal 必须还在。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const { versionJsList, versionJsText } = require('../lib/version-js.cjs');

function readRel(root, rel) {
  return fs.readFileSync(path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const acc = readRel(root, 'content/js/nativePlayerAccept.js');
  const color = readRel(root, 'content/js/nativePlayerColor.js');
  const host = readRel(root, 'content/js/nativePlayerHost.js');
  const openJs = readRel(root, 'content/js/nativePlayerOpen.js')
    + '\n'
    + readRel(root, 'content/js/nativePlayerAttach.js')
    + '\n'
    + readRel(root, 'content/js/nativePlayerMode.js')
    + '\n'
    + readRel(root, 'content/js/nativePlayerPush.js');
  const enterJs = readRel(root, 'content/js/nativePlayerEnter.js');
  const js = readRel(root, 'content/js/tenonrailNativePlayer.js');
  const app = readRel(root, 'content/js/native/native-player-bridge.js');
  const verList = versionJsList();
  function vIdx(rel) { return verList.indexOf(rel); }
  const ver = versionJsText();
  const pageOnly = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerPage.java');
  const session = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerSession.java')
    + '\n'
    + readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerLife.java')
    + '\n'
    + readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerClock.java')
    + '\n'
    + readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerSeek.java');
  const page = pageOnly + '\n' + session;
  const action = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyActionChrome.java');
  const badge = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyCommentBadge.java');
  const followChrome = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyFollowReadChrome.java');
  const state = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerState.java');
  const eng = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerEngine.java')
    + '\n'
    + readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyEngineTee.java');
  const crashStore = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyCrashLogStore.java');

  pass('attach export', /TenonRailNativePlayer = \{ attach: attach \}/.test(js));
  pass('enterNativeSurface', /function enterNativeSurface\(/.test(js));
  pass('leaveNativeSurface', /function leaveNativeSurface\(/.test(js));
  pass(
    'openNativePlayerUi',
    /function openNativePlayerUi\(/.test(openJs)
      && /function openNativePlayerUi\(/.test(openJs)
      && !/function openNativePlayerUi\(/.test(js)
  );
  pass(
    'closeNativePlayerUi keepWeb',
    /function closeNativePlayerUi\(/.test(openJs)
      && /keepWeb/.test(openJs)
      && /function closeNativePlayerUi\(/.test(openJs)
      && !/function closeNativePlayerUi\(/.test(js)
  );
  pass('conceal hides panel-player', /function concealWebPlayerPage\(/.test(host)
    && /getElementById\('panel-player'\)/.test(host)
    && /panel\.hidden = true/.test(host)
    && /takeCreated/.test(openJs) && /TenonRailNativePlayerHost/.test(openJs));
  pass('reveal expands panel', /function revealWebPlayerAfterNative\(/.test(host)
    && /SdyStateWrite\.reveal\(panel\)/.test(host)
    && /takeCreated/.test(openJs) && /TenonRailNativePlayerHost/.test(openJs));
  pass('handoff probe', /acceptOnce\('native-ui\.handoff'/.test(enterJs) || /accept\('native-ui\.handoff'/.test(enterJs));
  pass('accept module create', /TenonRailNativePlayerAccept = \{ create: create \}/.test(acc)
    && /ATTACH_MODS/.test(openJs));
  const sheetAcc = readRel(root, 'content/js/nativePlayerAcceptSheet.js');
  pass(
    'accept sheet module create',
    /TenonRailNativePlayerAcceptSheet = \{ create: create \}/.test(sheetAcc)
      && /function settleNativeSheetAccept\(/.test(sheetAcc)
      && /extra\.sheetKind = env\.nativeWebSheetKind/.test(sheetAcc)
      && /TenonRailNativePlayerAcceptSheet/.test(openJs)
      && !/function settleNativeSheetAccept\(/.test(acc)
  );
  pass('no ViaPlugin in native player js', !/ViaPlugin/.test(js) && !/ViaPlugin/.test(acc) && !/ViaPlugin/.test(color) && !/ViaPlugin/.test(host) && !/ViaPlugin/.test(openJs) && !/ViaPlugin/.test(sheetAcc) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerAcceptUi.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerAcceptCloud.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerAcceptOrient.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerAcceptChrome.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerAcceptFollow.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerAcceptMode.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerSleep.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerMode.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerCloud.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerSheet.js')) && !/ViaPlugin/.test(readRel(root, 'content/js/nativePlayerTrack.js')));
  pass('NativeApp bind attach', /function bindNativePlayer\(/.test(app) && /np\.attach\(/.test(app));
  pass(
    'color module holds hex helpers',
    /function resolveColorHex\(coverUrl\)/.test(color)
      && /function resolveFogHex\(coverUrl\)/.test(color)
      && /function setNativeGlBg\(on, kind, coverHex\)/.test(color)
      && /#bbc7a4/.test(color)
      && /TenonRailNativePlayerColor = \{ create: create \}/.test(color)
      && !/function resolveColorHex\(coverUrl\)/.test(js)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerColor/.test(openJs)
  );
  pass('version.php lists color then accept then native player before NativeApp',
    /js\/nativePlayerColor\.js/.test(ver)
    && /js\/nativePlayerHost\.js/.test(ver)
    && /js\/nativePlayerOpen\.js/.test(ver)
    && /js\/nativePlayerAccept\.js/.test(ver)
    && /js\/nativePlayerAcceptUi\.js/.test(ver)
    && /js\/nativePlayerAcceptCloud\.js/.test(ver)
    && /js\/nativePlayerAcceptOrient\.js/.test(ver)
    && /js\/nativePlayerAcceptChrome\.js/.test(ver)
    && /js\/nativePlayerAcceptFollow\.js/.test(ver)
    && /js\/nativePlayerAcceptMode\.js/.test(ver)
    && /js\/nativePlayerAcceptSheet\.js/.test(ver)
    && /js\/nativePlayerFx\.js/.test(ver)
    && /js\/nativePlayerClose\.js/.test(ver)
    && /js\/nativePlayerCloseAction\.js/.test(ver)
    && /js\/nativePlayerPush\.js/.test(ver)
    && /js\/nativePlayerGl\.js/.test(ver)
    && /js\/nativePlayerAction\.js/.test(ver)
    && /js\/nativePlayerGeom\.js/.test(ver)
    && /js\/nativePlayerSleep\.js/.test(ver)
    && /js\/nativePlayerMode\.js/.test(ver)
    && /js\/nativePlayerCloud\.js/.test(ver)
    && /js\/nativePlayerSheet\.js/.test(ver)
    && /js\/nativePlayerTrack\.js/.test(ver)
    && /js\/nativePlayerEnter\.js/.test(ver)
    && /js\/tenonrailNativePlayer\.js/.test(ver)
    && vIdx("js/nativePlayerColor.js") < vIdx("js/nativePlayerHost.js")
    && vIdx("js/nativePlayerHost.js") < vIdx("js/nativePlayerOpen.js")
    && vIdx("js/nativePlayerOpen.js") < vIdx("js/nativePlayerAccept.js")
    && vIdx("js/nativePlayerAccept.js") < vIdx("js/nativePlayerAcceptUi.js")
    && vIdx("js/nativePlayerAcceptUi.js") < vIdx("js/nativePlayerAcceptCloud.js")
    && vIdx("js/nativePlayerAcceptCloud.js") < vIdx("js/nativePlayerAcceptOrient.js")
    && vIdx("js/nativePlayerAcceptOrient.js") < vIdx("js/nativePlayerAcceptChrome.js")
    && vIdx("js/nativePlayerAcceptChrome.js") < vIdx("js/nativePlayerAcceptFollow.js")
    && vIdx("js/nativePlayerAcceptFollow.js") < vIdx("js/nativePlayerAcceptMode.js")
    && vIdx("js/nativePlayerAcceptMode.js") < vIdx("js/nativePlayerAcceptSheet.js")
    && vIdx("js/nativePlayerAcceptSheet.js") < vIdx("js/nativePlayerCues.js")
    && vIdx("js/nativePlayerCues.js") < vIdx("js/nativePlayerWebSheet.js")
    && vIdx("js/nativePlayerWebSheet.js") < vIdx("js/nativePlayerFx.js")
    && vIdx("js/nativePlayerFx.js") < vIdx("js/nativePlayerClose.js")
    && vIdx("js/nativePlayerClose.js") < vIdx("js/nativePlayerCloseAction.js")
    && vIdx("js/nativePlayerCloseAction.js") < vIdx("js/nativePlayerPush.js")
    && vIdx("js/nativePlayerPush.js") < vIdx("js/nativePlayerGl.js")
    && vIdx("js/nativePlayerGl.js") < vIdx("js/nativePlayerAction.js")
    && vIdx("js/nativePlayerAction.js") < vIdx("js/nativePlayerGeom.js")
    && vIdx("js/nativePlayerGeom.js") < vIdx("js/nativePlayerSleep.js")
    && vIdx("js/nativePlayerSleep.js") < vIdx("js/nativePlayerMode.js")
    && vIdx("js/nativePlayerMode.js") < vIdx("js/nativePlayerCloud.js")
    && vIdx("js/nativePlayerCloud.js") < vIdx("js/nativePlayerSheet.js")
    && vIdx("js/nativePlayerSheet.js") < vIdx("js/nativePlayerTrack.js")
    && vIdx("js/nativePlayerTrack.js") < vIdx("js/nativePlayerEnterColor.js")
    && vIdx("js/nativePlayerEnterColor.js") < vIdx("js/nativePlayerEnterFog.js")
    && vIdx("js/nativePlayerEnterFog.js") < vIdx("js/nativePlayerEnter.js")
    && vIdx("js/nativePlayerEnter.js") < vIdx("js/nativePlayerAttach.js")
    && vIdx("js/nativePlayerAttach.js") < vIdx("js/tenonrailNativePlayer.js")
    && vIdx("js/tenonrailNativePlayer.js") < vIdx("js/tenonrailNativeApp.js"));
  pass('Page show/hide', /static void show\(/.test(page) && /static void hide\(/.test(page));
  pass('Page pageView cache', /static <T extends View> T pageView\(int id\)/.test(page) && /pageViews\.get\(id\)/.test(session));
  pass('Page bindChrome', /void bindChrome\(/.test(session));
  const chromeFn = (session.match(/static void bindChrome\(\) \{[\s\S]*?\n    static void startPositionPulse/) || [''])[0];
  pass(
    'bindChrome main chrome uses pageView',
    /pageView\(R\.id\.tenonrail_native_player_title\)/.test(chromeFn)
      && /pageView\(R\.id\.tenonrail_native_player_artist\)/.test(chromeFn)
      && /pageView\(R\.id\.tenonrail_native_player_play\)/.test(chromeFn)
      && /pageView\(R\.id\.tenonrail_native_player_time\)/.test(chromeFn)
      && /pageView\(R\.id\.tenonrail_native_player_duration\)/.test(chromeFn)
      && /pageView\(R\.id\.tenonrail_native_player_seek\)/.test(chromeFn)
      && /pageView\(R\.id\.tenonrail_native_player_cover\)/.test(chromeFn)
  );
  pass(
    'bindChrome does not findViewById main chrome',
    !/overlay\.findViewById\(R\.id\.tenonrail_native_player_title\)/.test(chromeFn)
      && !/overlay\.findViewById\(R\.id\.tenonrail_native_player_seek\)/.test(chromeFn)
      && !/overlay\.findViewById\(R\.id\.tenonrail_native_player_cover\)/.test(chromeFn)
  );
  pass('bindChrome heartbeat is engine pulse not 250', !/postDelayed\(chromeTick, 250\)/.test(chromeFn) && /onIsPlayingChanged/.test(eng));
  const coverChrome = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyCoverChrome.java');
  const bgFn = coverChrome;
  pass(
    'bindBgCover uses pageView for bg and scrim',
    /pageView\(R\.id\.tenonrail_native_player_bg\)/.test(bgFn)
      && /pageView\(R\.id\.tenonrail_native_player_scrim\)/.test(bgFn)
  );
  pass(
    'bindBgCover does not overlay.findViewById',
    !/overlay\.findViewById/.test(bgFn)
  );
  pass(
    'bindBgCover visibility formula unchanged',
    /usesImmersiveChrome\(\) \|\| SdyPlayerMode\.current\(\)\.usesImage\(\) \|\| !SdyPlayerState\.imageMode/.test(bgFn)
      && /bg\.setVisibility\(View\.GONE\)/.test(bgFn)
      && /bg\.setVisibility\(View\.VISIBLE\)/.test(bgFn)
      && /scrim\.setVisibility\(View\.GONE\)/.test(bgFn)
      && /scrim\.setVisibility\(View\.VISIBLE\)/.test(bgFn)
      && /MediaPlaybackService\.enginePlayerCover\(\)/.test(bgFn)
  );
  pass(
    'follow queue comment live on SdyPlayerState',
    /static boolean followReadOn;/.test(state)
      && /static final List<QueueRow> queue/.test(state)
      && /static int commentCount;/.test(state)
      && !/private static boolean followReadOn;/.test(page)
      && !/private static int commentCount;/.test(page)
      && !/private static int queueIndex/.test(page)
  );
  pass(
    'sleep fav study myRead fx live on SdyPlayerState',
    /static boolean sleepOn;/.test(state)
      && /static boolean favorited;/.test(state)
      && /static boolean studyAllowed;/.test(state)
      && /static boolean myReadAllowed;/.test(state)
      && /static boolean fxHasEffect;/.test(state)
      && !/private static boolean sleepOn;/.test(page)
      && !/private static boolean favorited;/.test(page)
      && !/private static boolean studyAllowed;/.test(page)
      && !/private static boolean fxHasEffect;/.test(page)
  );
  pass(
    'setActionChrome arity unchanged',
    (/ACTION_CHROME_KEYS/.test(action)
      && /static void setActionChrome\(JSObject /.test(action)
      && !/boolean fav, boolean cached, int comments/.test(action)
      && !/static void setActionChrome\(/.test(page))
      || /static void setActionChrome\(boolean fav, boolean cached, int comments, boolean study, boolean followRead, boolean followRec, boolean followArmed, boolean followPause, boolean myRead, int count, boolean readPlaying, boolean readLock, boolean followAloud\)/.test(action)
        && !/static void setActionChrome\(/.test(page)
  );
  pass(
    'modes table lives on SdyPlayerState',
    /static final class ModeRow \{/.test(state)
      && /static final List<ModeRow> modes/.test(state)
      && /static String modeKey = ""/.test(state)
      && !/private static final class ModeRow/.test(page)
      && !/private static final List<ModeRow> modes/.test(page)
      && !/private static String modeKey/.test(page)
  );
  pass(
    'parseModeRows rules unchanged',
    /static List<ModeRow> parseModeRows\(String modesJson\)/.test(state)
      && /Math\.min\(arr\.length\(\), 20\)/.test(state)
      && /optString\("id", ""\)\.trim\(\)/.test(state)
      && /optBoolean\("immersive", false\)/.test(state)
      && /SdyPlayerMode\.putJson\(spec\)/.test(state)
      && /addFallbackMode\("color", "纯色模式", false\)/.test(state)
      && /addFallbackMode\("starfield", "静谧星空", true\)/.test(state)
      && /parseModeRows\(modesJson\)/.test(state)
      && !/private static List<SdyPlayerState\.ModeRow> parseModeRows/.test(page)
      && !/static void setModes\(/.test(page)
      && !/static void bindCommentBadge\(/.test(page)
  );
  pass(
    'setModes arity unchanged',
    /static void setModes\(String modesJson, String activeId\)/.test(state)
  );
  pass(
    'bindCommentBadge lives on SdyCommentBadge',
    /static void bindCommentBadge\(\)/.test(badge)
      && /commentCount <= 0/.test(badge)
      && /"99\+"/.test(badge)
      && /SdyCommentBadge\.bindCommentBadge\(\)/.test(action)
      && !/static void bindCommentBadge\(/.test(page)
  );
  pass(
    'chromeLayout still fakeLandscape then layout',
    /static String chromeLayout\(\) \{\s*if \(fakeLandscape\) \{\s*return "land";/.test(state)
  );
  pass(
    'finishHide clears boundAct only when activity finishing',
    /(?:s\(\)\.)?boundAct\.isFinishing\(\) \|\| (?:s\(\)\.)?boundAct\.isDestroyed\(\)[\s\S]*(?:s\(\)\.)?boundAct = null/.test(page)
      && /static void show\(/.test(page)
  );
  pass(
    'follow pulse duration unchanged',
    /followReadPulse\.setDuration\(3000\)/.test(followChrome)
      && !/void stopFollowReadPulse\(/.test(page)
      && /void startFollowReadPulse\(/.test(followChrome)
      && /SdyFollowReadChrome\.applyFollowReadHint\(/.test(page)
  );
  pass('Engine prepareSeq', /prepareSeq/.test(eng) && /class TrackWaiter/.test(eng));
  pass(
    'engine UA follows package versionName not 1.3.3',
    /setUserAgent\(SdyCrashLogStore\.appUserAgent\(appCtx\)\)/.test(eng)
      && !/TenonRailApp\/1\.3\.3/.test(eng)
      && /static String appUserAgent\(Context app\)/.test(crashStore)
      && /getPackageInfo\(app\.getPackageName\(\), 0\)\.versionName/.test(crashStore)
  );
  pass(
    'engine ensure keeps Referer and pcm tee',
    /Referer", REFERER/.test(eng)
      && /https:\/\/songduke\.com\//.test(eng)
      && /buildPcmTee\(\)/.test(eng)
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'native-page-opt', run };
