'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
/**
 * 原生页优秀架构：未点头不得改 reason/hidden/34/22/240/3000；未开刀时现网仍有 overlay 250。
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

  const planRel = 'docs/鲁班锁-原生页优秀架构实施方案.md';
  const plan = read(planRel);
  const peelPlan = read('docs/鲁班锁-原生页巨石剥层实施方案.md');
  const js = read('content/js/tenonrailNativePlayer.js');
  const openJs = read('content/js/nativePlayerOpen.js')
    + '\n'
    + read('content/js/nativePlayerAttach.js')
    + '\n'
    + read('content/js/nativePlayerMode.js')
    + '\n'
    + read('content/js/nativePlayerPush.js');
  const enterJs = read('content/js/nativePlayerEnter.js');
  const host = read('content/js/nativePlayerHost.js');
  const page = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java');
  const session = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
  const overlayJava = page + '\n' + session;
  const chrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java');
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
  const fabs = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerFabs.java');
  const followChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java');
  const pendingSrc = read('regression/local/crash-pending.cjs');
  const noGap = read('regression/local/native-page-no-gap.cjs');
  const peelGate = read('regression/local/native-page-peel.cjs');

  pass('arch plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('arch plan closed knife L', /状态：\*\*已收口/.test(plan) && /刀 L 冻结本文已开/.test(plan));
  pass('arch plan knife A open', /刀 A、B、C、D、E 已开/.test(plan));
  pass('arch plan knife F lyrics', /刀 F 歌词度量已开/.test(plan));
  pass('arch plan knife I sleep', /刀 I sleep 已开/.test(plan));
  pass('arch plan knife I mode', /刀 I mode 已开/.test(plan));
  pass('arch plan knife I cloud', /刀 I cloud 已开/.test(plan));
  pass('arch plan knife I sheet', /刀 I sheet 已开/.test(plan));
  pass('arch plan knife I track', /刀 I track 已开/.test(plan));
  pass('arch plan knife J open no with', /刀 J Open 去 with 已开/.test(plan));
  pass('arch plan knife J accept no with', /刀 J Accept 去 with 已开/.test(plan));
  pass('arch plan knife J acceptSheet no with', /刀 J AcceptSheet 去 with 已开/.test(plan));
  pass('arch plan knife J close no with', /刀 J Close 去 with 已开/.test(plan));
  pass('arch plan knife J host no with', /刀 J Host 去 with 已开/.test(plan));
  pass('arch plan knife J color no with', /刀 J Color 去 with 已开/.test(plan));
  pass('arch plan knife J fx no with', /刀 J Fx 去 with 已开/.test(plan));
  pass('arch plan knife J push no with', /刀 J Push 去 with 已开/.test(plan));
  pass('arch plan knife J gl no with', /刀 J Gl 去 with 已开/.test(plan));
  pass('arch plan knife J cues no with', /刀 J Cues 去 with 已开/.test(plan));
  pass('arch plan knife J webSheet no with', /刀 J WebSheet 去 with 已开/.test(plan));
  pass('arch plan knife J action no with', /刀 J Action 去 with 已开/.test(plan));
  pass('arch plan knife J chrome not all', /刀 J 成功路径不 all 已开/.test(plan));
  pass('arch plan knife J pulse no acceptOnce', /刀 J 脉冲禁 acceptOnce 已开/.test(plan));
  pass('arch plan knife J accept split orient', /刀 J Accept 拆 orient 已开/.test(plan));
  pass('arch plan knife J accept split cloud', /刀 J Accept 拆 cloud 已开/.test(plan));
  pass('arch plan knife J accept split ui', /刀 J Accept 拆 lock\/ui 已开/.test(plan));
  pass('arch plan knife J accept split chrome', /刀 J Accept 拆 chrome 已开/.test(plan));
  pass('arch plan knife J accept split follow', /刀 J Accept 拆 follow\/sleep 已开/.test(plan));
  pass('arch plan knife J accept split web-hidden', /刀 J Accept 拆 web-hidden 已开/.test(plan));
  pass('arch plan knife K max', /刀 K 体积下调已开/.test(plan));
  pass('arch plan knife M lyric facade', /刀 M 歌词门面已开/.test(plan));
  pass('arch plan knife M py facade', /刀 M 拼音门面已开/.test(plan));
  pass('arch plan knife M vinyl facade', /刀 M 唱片门面已开/.test(plan));
  pass('arch plan knife M cover facade', /刀 M 封面门面已开/.test(plan));
  pass('arch plan knife M lock facade', /刀 M 锁钮门面已开/.test(plan));
  pass('arch plan knife M orient facade', /刀 M 横屏钮门面已开/.test(plan));
  pass('arch plan knife M fabs facade', /刀 M Fabs门面已开/.test(plan));
  pass('arch plan knife M safe facade', /刀 M Safe门面已开/.test(plan));
  pass('arch plan knife M sleep facade', /刀 M Sleep门面已开/.test(plan));
  pass('arch plan knife M follow facade', /刀 M Follow门面已开/.test(plan));
  pass('arch plan knife M play facade', /刀 M Play门面已开/.test(plan));
  pass('arch plan knife M comment facade', /刀 M Comment门面已开/.test(plan));
  pass('arch plan knife M audio facade', /刀 M Audio门面已开/.test(plan));
  pass('arch plan knife M overlay facade', /刀 M Overlay门面已开/.test(plan));
  pass('arch plan knife M column facade', /刀 M Column门面已开/.test(plan));
  pass('arch plan knife M scroll facade', /刀 M Scroll门面已开/.test(plan));
  pass('arch plan knife M progress facade', /刀 M Progress门面已开/.test(plan));
  pass('arch plan knife M mode facade', /刀 M Mode门面已开/.test(plan));
  pass('arch plan knife M slot facade', /刀 M Slot门面已开/.test(plan));
  pass('arch plan knife M title facade', /刀 M Title门面已开/.test(plan));
  pass('arch plan knife M close facade', /刀 M Close门面已开/.test(plan));
  pass('arch plan knife M actions facade', /刀 M Actions门面已开/.test(plan));
  pass('arch plan knife M fx facade', /刀 M Fx门面已开/.test(plan));
  pass('arch plan knife M pageBg facade', /刀 M PageBg门面已开/.test(plan));
  pass('arch plan knife M scrim facade', /刀 M Scrim门面已开/.test(plan));
  pass('arch plan knife M visibleLyrics facade', /刀 M VisibleLyrics门面已开/.test(plan));
  pass('arch plan knife M layout facade', /刀 M Layout门面已开/.test(plan));
  pass('arch plan knife M kind facade', /刀 M Kind门面已开/.test(plan));
  pass('arch plan knife M short facade', /刀 M Short门面已开/.test(plan));
  pass('arch plan knife M long facade', /刀 M Long门面已开/.test(plan));
  pass('arch plan knife M land facade', /刀 M Land门面已开/.test(plan));
  pass('arch plan knife M seekFirst facade', /刀 M SeekFirst门面已开/.test(plan));
  pass('arch plan knife M icon facade', /刀 M Icon门面已开/.test(plan));
  pass('arch plan knife M heiti facade', /刀 M Heiti门面已开/.test(plan));
  pass('arch plan knife M bodyFace facade', /刀 M BodyFace门面已开/.test(plan));
  pass('arch plan knife M myRead facade', /刀 M MyRead门面已开/.test(plan));
  pass('arch plan knife M bgKind facade', /刀 M BgKind门面已开/.test(plan));
  pass('arch plan knife M divine facade', /刀 M Divine门面已开/.test(plan));
  pass('arch plan knife M cue facade', /刀 M Cue门面已开/.test(plan));
  pass('arch plan knife M zhuokai facade', /刀 M Zhuokai门面已开/.test(plan));
  pass('arch plan knife M xuandong facade', /刀 M Xuandong门面已开/.test(plan));
  pass('arch plan knife M timeColor facade', /刀 M TimeColor门面已开/.test(plan));
  pass('arch plan knife M search facade', /刀 M Search门面已开/.test(plan));
  pass('arch plan knife M shortInRow facade', /刀 M ShortInRow门面已开/.test(plan));
  pass('arch plan knife M hostIndex facade', /刀 M HostIndex门面已开/.test(plan));
  pass('arch plan knife M download facade', /刀 M Download门面已开/.test(plan));
  pass('arch plan knife M loop facade', /刀 M Loop门面已开/.test(plan));
  pass('arch plan knife M skip facade', /刀 M Skip门面已开/.test(plan));
  pass('arch plan knife M fav facade', /刀 M Fav门面已开/.test(plan));
  pass('arch plan knife M webAbove facade', /刀 M WebAbove门面已开/.test(plan));
  pass('arch plan knife M hostBox facade', /刀 M HostBox门面已开/.test(plan));
  pass('arch plan knife M share facade', /刀 M Share门面已开/.test(plan));
  pass('arch plan knife M jiaohu facade', /刀 M Jiaohu门面已开/.test(plan));
  pass('arch plan knife M queue facade', /刀 M Queue门面已开/.test(plan));
  pass('arch plan knife M landHost facade', /刀 M LandHost门面已开/.test(plan));
  pass('arch plan knife M visBox facade', /刀 M VisBox门面已开/.test(plan));
  pass('arch plan knife M parent facade', /刀 M Parent门面已开/.test(plan));
  pass('arch plan knife M screen facade', /刀 M Screen门面已开/.test(plan));
  pass('arch plan knife M sheetHiding facade', /刀 M SheetHiding门面已开/.test(plan));
  pass('arch plan knife M winOpaque facade', /刀 M WinOpaque门面已开/.test(plan));
  pass('arch plan knife M inkOnPage facade', /刀 M InkOnPage门面已开/.test(plan));
  pass('arch plan knife M visTok facade', /刀 M VisTok门面已开/.test(plan));
  pass('arch plan knife M glyph facade', /刀 M Glyph门面已开/.test(plan));
  pass('arch plan knife M visibleLayoutBox facade', /刀 M VisibleLayoutBox门面已开/.test(plan));
  pass('arch plan knife M view facade', /刀 M View门面已开/.test(plan));
  pass('arch knife B clicks on ActionChrome', /emitAction\("play"\)/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java')) && /SdyActionChrome\.bindActionClicks\(\)/.test(session) && !/setOnClickListener/.test(session));
  pass('arch plan unfreezes ownership in this contract', /本方案是新合同/.test(plan) && /解冻/.test(plan));
  pass('peel plan stays frozen', /状态：\*\*已剥完/.test(peelPlan));
  pass('peel gate still locks letter table', /peel freeze table knives locked/.test(peelGate));
  pass('arch remainder core', /bindChrome/.test(plan) && /enterNativeSurface/.test(plan) && /SdyNativePlayerSession/.test(plan));
  pass('arch forbids with-env on new js', /新 JS 模块禁止 `with \(env\)`/.test(plan) || /新 JS 模块禁止 \*\*with/.test(plan) || /禁止 `with \(env\)`/.test(plan));
  pass('attach export', /TenonRailNativePlayer = \{ attach: attach \}/.test(js));
  pass(
    'enter reasons unchanged',
    /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
  );
  pass('reveal hidden false', /SdyStateWrite\.reveal\(panel\)/.test(host));
  pass('conceal hidden true', /panel\.hidden = true/.test(host));
  pass('session object holds overlay', /class SdyNativePlayerSession/.test(session) && /static SdyNativePlayerSession current\(\)/.test(session));
  pass('page show is one-line forward', /static void show\(Activity[^{]+\{[\s\n]+SdyNativePlayerSession\.current\(\)\.show\(/.test(page));
  pass('chromeTick 250 removed by knife C', !/overlay\.postDelayed\(chromeTick, 250\)/.test(overlayJava));
  pass(
    'knife C engine pulse',
    /onIsPlayingChanged/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /void startPositionPulse\(\)/.test(session)
      && /Choreographer/.test(session)
      && !/postDelayed\(this, 500\)/.test(session)
      && !/postDelayed\(positionPulse, 250\)/.test(session)
  );
  pass('arch plan knife C engine', /onIsPlayingChanged/.test(plan) && /SdyNativeVideoEngine/.test(plan) && /进度跟引擎/.test(plan));
  pass('no ViaPlugin', !/ViaPlugin/.test(js));
  pass(
    'pendingNames aliases feelGold',
    pendingNames === feelGoldNames || (pendingNames.size === feelGoldNames.size && pendingNames.size >= 90)
  );
  pass('crash-pending alias in source', /const pendingNames = feelGoldNames/.test(pendingSrc));
  pass(
    'knife D kinds named else fails',
    (/KIND_ROWS/.test(chrome)
      && /applyImmersiveKind\(overlay\);/.test(chrome)
      && /SdyPageLayout\.fillColumnPage\(\)/.test(chrome)
      && /SdyPageLayout\.fillShellPage\(\)/.test(chrome)
      && /chrome kind miss: do not call fillColumnPage/.test(chrome)
      && !/\}\s*else \{\s*SdyPageLayout\.fillColumnPage/.test(chrome))
      || (/usesImmersiveChrome\(\)\) \{\s*applyImmersiveKind\(overlay\);/.test(chrome)
        && /else if \(SdyNativePlayerSession.current\(\).isMinimalMode\(\)\)/.test(chrome)
        && /SdyPageLayout\.fillColumnPage\(\)/.test(chrome)
        && /else if \(SdyNativePlayerSession.current\(\).shellChrome\(\)\)/.test(chrome)
        && /chrome kind miss: do not call fillColumnPage/.test(chrome)
        && !/\}\s*else \{\s*SdyPageLayout\.fillColumnPage/.test(chrome))
  );
  pass(
    'knife E empty kind is layout',
    /kind == null \|\| kind\.isEmpty\(\) \? "layout"/.test(probe)
      && /kind \|\| 'layout'/.test(openJs)
  );
  const lyrics = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java');
  pass(
    'knife F lyric metrics on Lyrics',
    /static int chromeLyricsCount\(/.test(lyrics)
      && /static int chromeLyricMid\(/.test(lyrics)
      && /static int chromeLyricBottom\(/.test(lyrics)
      && /static String chromeLyricParent\(/.test(lyrics)
      && /static String chromeLyricStrokeHex\(/.test(lyrics)
      && /lyricBottom", SdyPlayerLyrics\.chromeLyricBottom/.test(probe)
      && /lyricsCount", SdyPlayerLyrics\.chromeLyricsCount/.test(probe)
      && /lyricStroke", SdyPlayerLyrics\.lyricStrokeCount/.test(probe)
      && /lyricStrokeHex", SdyPlayerLyrics\.chromeLyricStrokeHex/.test(probe)
      && /lyricBodyH", SdyPlayerLyrics\.lyricBodyH/.test(probe)
      && /lyricParent", SdyPlayerLyrics\.chromeLyricParent/.test(probe)
      && /lyricMid", SdyPlayerLyrics\.chromeLyricMid/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeLyric/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeLyricsCount/.test(probe)
  );
  pass(
    'knife M lyric chrome not on Page',
    !/static int chromeLyricsCount\(/.test(page)
      && !/static int chromeLyricMid\(/.test(page)
      && !/static int chromeLyricBottom\(/.test(page)
      && !/static String chromeLyricParent\(/.test(page)
      && !/static int chromeLyricStroke\(/.test(page)
      && !/static String chromeLyricStrokeHex\(/.test(page)
      && !/static int chromeLyricBodyH\(/.test(page)
      && /static void show\(Activity activity, String title, String artist, String cuesJson/.test(page)
      && /SdyNativePlayerPage\.show\(act,/.test(read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java'))
  );
  pass(
    'knife M py chrome not on Page',
    !/static int chromePyMaxW\(/.test(page)
      && !/static int chromePyNeed\(/.test(page)
      && !/static int chromePyHave\(/.test(page)
      && !/static String chromePyParent\(/.test(page)
      && !/static int chromePyVis\(/.test(page)
      && /pyParent", SdyOverlayMetrics\.chromePyParent/.test(probe)
      && /pyVis", SdyOverlayMetrics\.chromePyVis/.test(probe)
      && /pyMaxW", SdyPlayerLyrics\.pyMaxW/.test(probe)
      && /pyNeed", SdyDivineCharAnim\.lastPyNeed/.test(probe)
      && /pyHave", SdyDivineCharAnim\.lastPyHave/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromePy/.test(probe)
  );
  pass(
    'knife M vinyl chrome not on Page',
    !/static int chromeVinylTop\(/.test(page)
      && !/static int chromeVinylBottom\(/.test(page)
      && !/static int chromeArmDeg\(/.test(page)
      && !/static int chromeLabelDx\(/.test(page)
      && !/static int chromeGlowDx\(/.test(page)
      && !/static int chromeGlowDy\(/.test(page)
      && !/static int chromeGlowExtra\(/.test(page)
      && !/static int chromeLightOffY\(/.test(page)
      && /vinylTop", SdyVinyl\.topGY/.test(probe)
      && /vinylBottom", SdyVinyl\.bottomGY/.test(probe)
      && /armDeg", SdyVinyl\.armDeg/.test(probe)
      && /labelDx", SdyVinyl\.labelDx/.test(probe)
      && /glowDx", SdyVinyl\.glowDx/.test(probe)
      && /glowDy", SdyVinyl\.glowDy/.test(probe)
      && /glowExtra", SdyVinyl\.glowExtraDp/.test(probe)
      && /lightOffY", SdyVinyl\.lightOffYDp/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeVinyl/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeArmDeg/.test(probe)
  );
  pass(
    'knife M cover chrome not on Page',
    !/static int chromeCoverVis\(/.test(page)
      && /coverVis", SdyOverlayMetrics\.chromeCoverVis/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeCoverVis/.test(probe)
  );
  pass(
    'knife M lock chrome not on Page',
    !/static int chromeLockEnd\(/.test(page)
      && !/static boolean chromeLockShown\(/.test(page)
      && !/static int chromeLockBtnVis\(/.test(page)
      && !/static int chromeLockVisH\(/.test(page)
      && !/static int chromeLockGX\(/.test(page)
      && !/static int chromeLockGY\(/.test(page)
      && /lockEnd", SdyOverlayMetrics\.chromeLockEnd/.test(probe)
      && /lockVis", SdyOverlayMetrics\.chromeLockBtnVis/.test(probe)
      && /lockVisH", SdyOverlayMetrics\.chromeLockVisH/.test(probe)
      && /lockGX", SdyOverlayMetrics\.chromeLockGX/.test(probe)
      && /lockGY", SdyOverlayMetrics\.chromeLockGY/.test(probe)
      && /lockShown", SdyOverlayMetrics\.chromeLockShown/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeLock/.test(probe)
  );
  pass(
    'knife M orient chrome not on Page',
    !/static int chromeOrientStart\(/.test(page)
      && !/static int chromeOrientEnd\(/.test(page)
      && !/static int chromeOrientBtnVis\(/.test(page)
      && !/static int chromeOrientH\(/.test(page)
      && !/static int chromeOrientW\(/.test(page)
      && !/static int chromeOrientVisH\(/.test(page)
      && !/static int chromeOrientVisW\(/.test(page)
      && !/static int chromeOrientGX\(/.test(page)
      && !/static int chromeOrientGY\(/.test(page)
      && !/static String chromeOrientBox\(/.test(page)
      && !/static String chromeOrientVisBox\(/.test(page)
      && !/static String chromeOrientCorners\(/.test(page)
      && !/static String chromeOrientCover\(/.test(page)
      && !/static String chromeOrientHits\(/.test(page)
      && /orientStart", SdyOverlayMetrics\.chromeOrientStart/.test(probe)
      && /orientVis", SdyOverlayMetrics\.chromeOrientBtnVis/.test(probe)
      && /orientHits", SdyOverlayMetrics\.chromeOrientHits/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeOrient/.test(probe)
  );
  pass(
    'knife M fabs chrome not on Page',
    !/static int chromeFabZ\(/.test(page)
      && !/static String chromeFabPunch\(/.test(page)
      && !/static int chromeLandFabRot\(/.test(page)
      && !/static String chromeLandFabParent\(/.test(page)
      && /fabZ", SdyOverlayMetrics\.chromeFabZ/.test(probe)
      && /fabPunch", SdyOverlayMetrics\.chromeFabPunch/.test(probe)
      && /landFabRot", SdyOverlayMetrics\.chromeLandFabRot/.test(probe)
      && /landFabParent", SdyOverlayMetrics\.chromeLandFabParent/.test(probe)
      && /audioRot", SdyOverlayMetrics\.chromeLandFabRot/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeFab/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeLandFab/.test(probe)
  );
  pass(
    'knife M safe chrome not on Page',
    !/static int chromeOverlayPadBottom\(/.test(page)
      && !/static int chromeNavB\(/.test(page)
      && !/static int chromeCutT\(/.test(page)
      && !/static int chromeCutL\(/.test(page)
      && !/static int chromeCutR\(/.test(page)
      && !/static int chromeCutB\(/.test(page)
      && !/static String chromeCutBoxes\(/.test(page)
      && /overlayPadB", SdyOverlayMetrics\.chromeOverlayPadBottom/.test(probe)
      && /navB", SdyOverlayMetrics\.chromeNavB/.test(probe)
      && /cutT", SdyOverlayMetrics\.chromeCutT/.test(probe)
      && /cutBoxes", SdyOverlayMetrics\.chromeCutBoxes/.test(probe)
      && /SdyOverlayMetrics\.chromeCutT\(\)/.test(fabs)
      && !/SdyNativePlayerSession.current\(\).chromeOverlayPadBottom/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeNavB/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeCut/.test(probe)
  );
  pass(
    'knife M sleep chrome not on Page',
    !/static String chromeSleepVisTok\(/.test(page)
      && !/static int chromePlayerSleepVis\(/.test(page)
      && !/static int chromeCloudSleepVis\(/.test(page)
      && !/static int chromeSleepAlphaPct\(/.test(page)
      && !/static int chromeSleepGY\(/.test(page)
      && !/static int chromeSleepH\(/.test(page)
      && !/static String chromeSleepLabel\(/.test(page)
      && !/static int chromeSleepInk\(/.test(page)
      && !/static int chromeSleepOn\(/.test(page)
      && /playerSleepVis", SdyOverlayMetrics\.chromePlayerSleepVis/.test(probe)
      && /cloudSleepVis", SdyOverlayMetrics\.chromeCloudSleepVis/.test(probe)
      && /sleepGY", SdyOverlayMetrics\.chromeSleepGY/.test(probe)
      && /sleepTok", SdyOverlayMetrics\.chromeSleepVisTok/.test(probe)
      && /sleepAlpha", SdyOverlayMetrics\.chromeSleepAlphaPct/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeSleep/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromePlayerSleep/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeCloudSleep/.test(probe)
  );
  pass(
    'knife M follow chrome not on Page',
    !/static String chromeFollowStudyVis\(/.test(page)
      && !/static String chromeFollowHintVis\(/.test(page)
      && !/static String chromeFollowExitVis\(/.test(page)
      && !/static int chromeFollowHintAfterProgress\(/.test(page)
      && !/static int chromeFollowHintRot\(/.test(page)
      && !/static int chromeFollowRecDot\(/.test(page)
      && !/static String chromeFollowHintKind\(/.test(page)
      && !/static String chromeFollowExitKind\(/.test(page)
      && /followHintAfter", SdyOverlayMetrics\.chromeFollowHintAfterProgress/.test(probe)
      && /studyVis", SdyOverlayMetrics\.chromeFollowStudyVis/.test(probe)
      && /followExitKind", SdyOverlayMetrics\.chromeFollowExitKind/.test(probe)
      && /chromeFollowHintKind\(\)/.test(followChrome)
      && !/SdyNativePlayerSession.current\(\).chromeFollow/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeFollow/.test(followChrome)
  );
  pass(
    'knife M play chrome not on Page',
    !/static int chromePlayFabRot\(/.test(page)
      && !/static int chromePlayTop\(/.test(page)
      && !/static int chromePlayH\(/.test(page)
      && !/static int chromePlayVisH\(/.test(page)
      && !/static int chromePlayVisW\(/.test(page)
      && !/static int chromePlayGX\(/.test(page)
      && !/static int chromePlayGY\(/.test(page)
      && !/static int chromeTransportPlayH\(/.test(page)
      && !/static String chromePlayBox\(/.test(page)
      && !/static String chromePlayCorners\(/.test(page)
      && !/static String chromePlayCover\(/.test(page)
      && /playTop", SdyOverlayMetrics\.chromePlayTop/.test(probe)
      && /playBox", SdyOverlayMetrics\.chromePlayBox/.test(probe)
      && /transportPlayH", SdyOverlayMetrics\.chromeTransportPlayH/.test(probe)
      && /playCover", SdyOverlayMetrics\.chromePlayCover/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromePlay/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeTransportPlay/.test(probe)
  );
  pass(
    'knife M comment chrome not on Page',
    !/static int chromeCommentBadgeVis\(/.test(page)
      && !/static String chromeCommentBadgeText\(/.test(page)
      && !/static int chromeCommentWrapH\(/.test(page)
      && !/static int chromeCommentIconDy\(/.test(page)
      && !/static int chromeCommentBadgeTop\(/.test(page)
      && !/static int chromeCommentClip\(/.test(page)
      && /commentBadgeVis", SdyOverlayMetrics\.chromeCommentBadgeVis/.test(probe)
      && /commentBadgeText", SdyOverlayMetrics\.chromeCommentBadgeText/.test(probe)
      && /commentIconDy", SdyOverlayMetrics\.chromeCommentIconDy/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeComment/.test(probe)
  );
  pass(
    'knife M audio chrome not on Page',
    !/static int chromeAudioGX\(/.test(page)
      && !/static int chromeAudioGY\(/.test(page)
      && !/static int chromeAudioW\(/.test(page)
      && !/static int chromeAudioH\(/.test(page)
      && !/static int chromeAudioJiaohuDy\(/.test(page)
      && !/static int chromeAudioLoopDx\(/.test(page)
      && !/static int chromeAudioSleepDy\(/.test(page)
      && /audioGX", SdyOverlayMetrics\.chromeAudioGX/.test(probe)
      && /audioSleepDy", SdyOverlayMetrics\.chromeAudioSleepDy/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeAudio/.test(probe)
  );
  pass(
    'knife M overlay chrome not on Page',
    !/static int chromeOverlayBg\(/.test(page)
      && !/static int chromeOverlayRot\(/.test(page)
      && !/static int chromeOverlayBoxW\(/.test(page)
      && !/static int chromeOverlayBoxH\(/.test(page)
      && !/static int chromeOverlayFill\(/.test(page)
      && !/static int chromeOverlayClip\(/.test(page)
      && !/static String chromeOverlayTop\(/.test(page)
      && !/static int chromeOverlayVis\(/.test(page)
      && /overlayRot", SdyOverlayMetrics\.chromeOverlayRot/.test(probe)
      && /overlayVis", SdyOverlayMetrics\.chromeOverlayVis/.test(probe)
      && /overlayBg", SdyOverlayMetrics\.chromeOverlayBg/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeOverlay/.test(probe)
  );
  pass(
    'knife M column chrome not on Page',
    !/static int chromeColH\(/.test(page)
      && !/static String chromeColGravity\(/.test(page)
      && !/static int chromeColWrap\(/.test(page)
      && !/static int chromeColumnZ\(/.test(page)
      && /columnZ", SdyOverlayMetrics\.chromeColumnZ/.test(probe)
      && /colH", SdyOverlayMetrics\.chromeColH/.test(probe)
      && /colGravity", SdyOverlayMetrics\.chromeColGravity/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeCol/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeColumn/.test(probe)
  );
  pass(
    'knife M scroll chrome not on Page',
    !/static int chromeScrollH\(/.test(page)
      && !/static int chromeScrollWeight\(/.test(page)
      && !/static int chromeScrollTop\(/.test(page)
      && !/static int chromeScrollZ\(/.test(page)
      && /scrollWeight", SdyOverlayMetrics\.chromeScrollWeight/.test(probe)
      && /scrollH", SdyOverlayMetrics\.chromeScrollH/.test(probe)
      && /scrollZ", SdyOverlayMetrics\.chromeScrollZ/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeScroll/.test(probe)
  );
  pass(
    'knife M progress chrome not on Page',
    !/static int chromeProgressInline\(/.test(page)
      && !/static int chromeProgressTransportGap\(/.test(page)
      && !/static int chromeProgressVertical\(/.test(page)
      && /progressVertical", SdyOverlayMetrics\.chromeProgressVertical/.test(probe)
      && /progressInline", SdyOverlayMetrics\.chromeProgressInline/.test(probe)
      && /progressGap", SdyOverlayMetrics\.chromeProgressTransportGap/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeProgress/.test(probe)
  );
  pass(
    'knife M mode chrome not on Page',
    !/static String chromeModeStroke\(/.test(page)
      && !/static boolean chromeModeTopShown\(/.test(page)
      && !/static int chromeModeBtnVis\(/.test(page)
      && !/static int chromeModeYiGap\(/.test(page)
      && /modeBtnVis", SdyOverlayMetrics\.chromeModeBtnVis/.test(probe)
      && /modeStroke", SdyOverlayMetrics\.chromeModeStroke/.test(probe)
      && /modeYiGap", SdyOverlayMetrics\.chromeModeYiGap/.test(probe)
      && /modeTop", SdyOverlayMetrics\.chromeModeTopShown/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeMode/.test(probe)
  );
  pass(
    'knife M slot chrome not on Page',
    !/static int chromeSlotW\(/.test(page)
      && !/static int chromeSlotH\(/.test(page)
      && /slotW", SdyOverlayMetrics\.chromeSlotW/.test(probe)
      && /slotH", SdyOverlayMetrics\.chromeSlotH/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeSlot/.test(probe)
  );
  pass(
    'knife M title chrome not on Page',
    !/static int chromeTitleGY\(/.test(page)
      && /titleGY", SdyOverlayMetrics\.chromeTitleGY/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeTitle/.test(probe)
  );
  pass(
    'knife M close chrome not on Page',
    !/static int chromeCloseGY\(/.test(page)
      && !/static boolean chromeCloseShown\(/.test(page)
      && /closeGY", SdyOverlayMetrics\.chromeCloseGY/.test(probe)
      && /closeShown", SdyOverlayMetrics\.chromeCloseShown/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeClose/.test(probe)
  );
  pass(
    'knife M actions chrome not on Page',
    !/static int chromeActionsGY\(/.test(page)
      && !/static int chromeActionsVis\(/.test(page)
      && /actionsGY", SdyOverlayMetrics\.chromeActionsGY/.test(probe)
      && /actionsVis", SdyOverlayMetrics\.chromeActionsVis/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeActions/.test(probe)
  );
  pass(
    'knife M fx chrome not on Page',
    !/static int chromeFxGX\(/.test(page)
      && /fxGX", SdyOverlayMetrics\.chromeFxGX/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeFxGX/.test(probe)
  );
  pass(
    'knife M pageBg chrome not on Page',
    !/static boolean chromePageBgOn\(/.test(page)
      && /pageBgOn", SdyOverlayMetrics\.chromePageBgOn/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromePageBgOn/.test(probe)
  );
  pass(
    'knife M scrim chrome not on Page',
    !/static boolean chromeScrimOn\(/.test(page)
      && /scrimOn", SdyOverlayMetrics\.chromeScrimOn/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeScrimOn/.test(probe)
  );
  pass(
    'knife M visibleLyrics chrome not on Page',
    !/static int chromeVisibleLyrics\(/.test(page)
      && /visibleLyrics", SdyOverlayMetrics\.chromeVisibleLyrics/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeVisibleLyrics/.test(probe)
  );
  pass(
    'knife M layout chrome not on Page',
    !/static String chromeLayout\(/.test(page)
      && !/SdyNativePlayerSession.current\(\).chromeLayout\(\)/.test(probe)
      && /SdyOverlayMetrics\.chromeLayout\(\)/.test(
        read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricClicks.java')
      )
  );
  pass(
    'knife M kind chrome not on Page',
    !/static String chromeKind\(/.test(page)
      && /chromeKind", SdyOverlayMetrics\.chromeKind/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeKind\(\)/.test(probe)
  );
  pass(
    'knife M short chrome not on Page',
    !/static boolean chromeShort\(/.test(page)
      && !/SdyNativePlayerSession.current\(\).chromeShort\(\)/.test(probe)
  );
  pass(
    'knife M long chrome not on Page',
    !/static boolean chromeLong\(/.test(page)
      && !/SdyNativePlayerSession.current\(\).chromeLong\(\)/.test(probe)
  );
  pass(
    'knife M land chrome not on Page',
    !/static boolean chromeLand\(/.test(page)
      && !/SdyNativePlayerSession.current\(\).chromeLand\(\)/.test(probe)
  );
  pass(
    'knife M seekFirst chrome not on Page',
    !/static int chromeSeekFirst\(/.test(page)
      && /seekFirst", SdyOverlayMetrics\.chromeSeekFirst/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeSeekFirst/.test(probe)
  );
  pass(
    'knife M icon chrome not on Page',
    !/static String chromeIconInkHex\(/.test(page)
      && !/static int chromeIconInk\(/.test(page)
      && !/static int chromeIconTextOn\(/.test(page)
      && /iconInk", SdyOverlayMetrics\.chromeIconInkHex/.test(probe)
      && /iconTextOn", SdyOverlayMetrics\.chromeIconTextOn/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeIconInk/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeIconTextOn/.test(probe)
  );
  pass(
    'knife M heiti chrome not on Page',
    !/static String chromeHeitiName\(/.test(page)
      && !/static int chromeHeitiEqSans\(/.test(page)
      && /heitiName", SdyOverlayMetrics\.chromeHeitiName/.test(probe)
      && /heitiEqSans", SdyOverlayMetrics\.chromeHeitiEqSans/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeHeiti/.test(probe)
  );
  pass(
    'knife M bodyFace chrome not on Page',
    !/static String chromeBodyFace\(/.test(page)
      && /bodyFace", SdyOverlayMetrics\.chromeBodyFace/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeBodyFace/.test(probe)
  );
  pass(
    'knife M myRead chrome not on Page',
    !/static String chromeMyReadVisTok\(/.test(page)
      && /myReadVis", SdyOverlayMetrics\.chromeMyReadVisTok/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeMyRead/.test(probe)
  );
  pass(
    'knife M bgKind chrome not on Page',
    !/static String chromeBgKind\(/.test(page)
      && /bgKind", SdyOverlayMetrics\.chromeBgKind/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeBgKind/.test(probe)
  );
  pass(
    'knife M divine chrome not on Page',
    !/static int chromeDivineChars\(/.test(page)
      && /divineChars", SdyOverlayMetrics\.chromeDivineChars/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeDivine/.test(probe)
  );
  pass(
    'knife M cue chrome not on Page',
    !/static int chromeActiveCue\(/.test(page)
      && /activeCue", SdyOverlayMetrics\.chromeActiveCue/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeActiveCue/.test(probe)
  );
  pass(
    'knife M zhuokai chrome not on Page',
    !/static boolean chromeZhuokai\(/.test(page)
      && /zhuokai", SdyOverlayMetrics\.chromeZhuokai/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeZhuokai/.test(probe)
  );
  pass(
    'knife M xuandong chrome not on Page',
    !/static boolean chromeXuandong\(/.test(page)
      && /xuanFace", SdyOverlayMetrics\.chromeXuandong/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeXuandong/.test(probe)
  );
  pass(
    'knife M timeColor chrome not on Page',
    !/static int chromeTimeColorInt\(/.test(page)
      && /chromeTimeColorInt\(\)/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeTimeColorInt/.test(probe)
  );
  pass(
    'knife M search chrome not on Page',
    !/static int chromeSearchVis\(/.test(page)
      && /searchVis", SdyOverlayMetrics\.chromeSearchVis/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeSearchVis/.test(probe)
  );
  pass(
    'knife M shortInRow chrome not on Page',
    !/static boolean chromeShortInRow\(/.test(page)
      && /shortInRow", SdyOverlayMetrics\.chromeShortInRow/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeShortInRow/.test(probe)
  );
  pass(
    'knife M hostIndex chrome not on Page',
    !/static int chromeHostIndex\(/.test(page)
      && /hostIndex", SdyOverlayMetrics\.chromeHostIndex/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeHostIndex/.test(probe)
  );
  pass(
    'knife M download chrome not on Page',
    !/static int chromeDownloadVis\(/.test(page)
      && /downloadVis", SdyOverlayMetrics\.chromeDownloadVis/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeDownloadVis/.test(probe)
  );
  pass(
    'knife M loop chrome not on Page',
    !/static int chromeLoopBoxH\(/.test(page)
      && /loopBoxH", SdyOverlayMetrics\.chromeLoopBoxH/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeLoopBoxH/.test(probe)
  );
  pass(
    'knife M skip chrome not on Page',
    !/static int chromeSkipBoxH\(/.test(page)
      && /skipBoxH", SdyOverlayMetrics\.chromeSkipBoxH/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeSkipBoxH/.test(probe)
  );
  pass(
    'knife M fav chrome not on Page',
    !/static String chromeFavTintHex\(/.test(page)
      && /favTint", SdyOverlayMetrics\.chromeFavTintHex/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeFavTint/.test(probe)
  );
  pass(
    'knife M webAbove chrome not on Page',
    !/static int chromeWebAbove\(/.test(page)
      && /webAbove", SdyOverlayMetrics\.chromeWebAbove/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeWebAbove/.test(probe)
  );
  pass(
    'knife M hostBox chrome not on Page',
    !/static String chromeHostBox\(/.test(page)
      && /hostBox", SdyOverlayMetrics\.chromeHostBox/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeHostBox/.test(probe)
  );
  pass(
    'knife M share chrome not on Page',
    !/static int chromeShareVis\(/.test(page)
      && /shareVis", SdyOverlayMetrics\.chromeShareVis/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeShareVis/.test(probe)
  );
  pass(
    'knife M jiaohu chrome not on Page',
    !/static int chromeJiaohuModeVis\(/.test(page)
      && !/static boolean chromeJiaohuBelowLyrics\(/.test(page)
      && !/static int chromeJiaohuOrphan\(/.test(page)
      && /jiaohuModeVis", SdyOverlayMetrics\.chromeJiaohuModeVis/.test(probe)
      && /jiaohuBelow", SdyOverlayMetrics\.chromeJiaohuBelowLyrics/.test(probe)
      && /jiaohuOrphan", SdyOverlayMetrics\.chromeJiaohuOrphan/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeJiaohu/.test(probe)
  );
  pass(
    'knife M queue chrome not on Page',
    !/static int chromeQueueBtnVis\(/.test(page)
      && !/static int chromeQueueEnd\(/.test(page)
      && !/static int chromeTransportQueueVis\(/.test(page)
      && /queueBtnVis", SdyOverlayMetrics\.chromeQueueBtnVis/.test(probe)
      && /queueEnd", SdyOverlayMetrics\.chromeQueueEnd/.test(probe)
      && /transportQueueVis", SdyOverlayMetrics\.chromeTransportQueueVis/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeQueue/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeTransportQueue/.test(probe)
  );
  pass(
    'knife M landHost chrome not on Page',
    !/static int chromeLandHostW\(/.test(page)
      && !/static int chromeLandHostH\(/.test(page)
      && !/static int chromeLandHostZ\(/.test(page)
      && /landHostW", SdyOverlayMetrics\.chromeLandHostW/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeLandHost/.test(probe)
  );
  pass(
    'knife M visBox chrome not on Page',
    !/static int chromeVisBoxW\(/.test(page)
      && !/static int chromeVisBoxH\(/.test(page)
      && /visBoxW", SdyOverlayMetrics\.chromeVisBoxW/.test(probe)
      && /visBoxH", SdyOverlayMetrics\.chromeVisBoxH/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeVisBox/.test(probe)
  );
  pass(
    'knife M parent chrome not on Page',
    !/static int chromeParentH\(/.test(page)
      && /parentH", SdyOverlayMetrics\.chromeParentH/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeParentH/.test(probe)
  );
  pass(
    'knife M screen chrome not on Page',
    !/static int chromeScreenH\(/.test(page)
      && !/static int chromeScreenW\(/.test(page)
      && /screenH", SdyOverlayMetrics\.chromeScreenH/.test(probe)
      && /screenW", SdyOverlayMetrics\.chromeScreenW/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeScreen/.test(probe)
  );
  pass(
    'knife M sheetHiding chrome not on Page',
    !/static boolean chromeSheetHiding\(/.test(page)
      && /sheetHiding", SdyOverlayMetrics\.chromeSheetHiding/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeSheetHiding/.test(probe)
  );
  pass(
    'knife M winOpaque chrome not on Page',
    !/static boolean chromeWinOpaque\(/.test(page)
      && /winOpaque", SdyOverlayMetrics\.chromeWinOpaque/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeWinOpaque/.test(probe)
  );
  pass(
    'knife M inkOnPage chrome not on Page',
    !/static int chromeInkOnPage\(/.test(page)
      && /chromeInkOnPage\(\)/.test(probe)
      && !/SdyNativePlayerSession.current\(\).chromeInkOnPage/.test(probe)
  );
  pass(
    'knife M visTok chrome not on Page',
    !/static String chromeVisTok\(/.test(page)
      && !/SdyNativePlayerSession.current\(\).chromeVisTok/.test(probe)
  );
  pass(
    'knife M glyph chrome not on Page',
    !/static int chromeGlyphPx\(/.test(page)
      && /SdyOverlayMetrics\.chromeGlyphPx\(/.test(
        read('mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java')
      )
      && !/SdyNativePlayerSession.current\(\).chromeGlyphPx/.test(probe)
  );
  pass(
    'knife M visibleLayoutBox chrome not on Page',
    !/static int\[\] chromeVisibleLayoutBox\(/.test(page)
      && !/SdyNativePlayerSession.current\(\).chromeVisibleLayoutBox/.test(probe)
  );
  pass(
    'knife M view chrome not on Page',
    !/static boolean chromeViewShown\(/.test(page)
      && !/static int chromeViewW\(/.test(page)
      && !/static int chromeViewH\(/.test(page)
      && !/SdyNativePlayerSession.current\(\).chromeView/.test(probe)
  );
  const layout = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricLayout.java');
  pass(
    'knife G layout on SdyLyricLayout',
    /static void applyLayout\(\)/.test(layout)
      && /static void applyHostBox\(/.test(layout)
      && /static void stackLyricsOnFog\(boolean cloud\)/.test(layout)
      && /SdyLyricLayout\.applyLayout\(\);/.test(lyrics)
      && /SdyLyricLayout\.applyHostBox\(/.test(lyrics)
      && /SdyLyricLayout\.stackLyricsOnFog\(/.test(lyrics)
      && /static void applyCues\(/.test(lyrics)
      && /static void highlight\(/.test(lyrics)
      && /static void applyPaint\(\)/.test(lyrics)
      && !/setRotation\(90f\)/.test(lyrics)
  );
  const paint = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java');
  pass(
    'knife G paint on SdyLyricPaint',
    /static void applyPaint\(\)/.test(paint)
      && /setLayerType\(View\.LAYER_TYPE_NONE/.test(paint)
      && /SdyLyricPaint\.applyPaint\(\);/.test(lyrics)
      && !/LAYER_TYPE_NONE/.test(lyrics)
      && /static void applyCues\(/.test(lyrics)
      && /static void highlight\(/.test(lyrics)
  );
  const cues = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricCues.java');
  pass(
    'knife G cues on SdyLyricCues',
    /static void applyCues\(String cuesJson, boolean timed\)/.test(cues)
      && /new JSONArray\(cuesJson\)/.test(cues)
      && /SdyLyricCues\.applyCues\(cuesJson, timed\)/.test(lyrics)
      && !/new JSONArray\(/.test(lyrics)
      && /static void highlight\(/.test(lyrics)
      && /onCloudLyricAreaClick/.test(lyrics)
  );
  const clicks = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricClicks.java');
  pass(
    'knife G clicks on SdyLyricClicks',
    /static void onCloudLyricAreaClick\(\)/.test(clicks)
      && /isBelowLyricToggleLine/.test(clicks)
      && /SdyLyricClicks\.onCloudLyricAreaClick\(\);/.test(lyrics)
      && !/isBelowLyricToggleLine/.test(lyrics)
      && /static void highlight\(/.test(lyrics)
  );
  const fogSurface = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlFogSurface.java');
  const glHost = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java');
  const coverHex = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlCoverHex.java');
  pass(
    'knife H fog surface is slot not inner class',
    /final class SdyGlFogSurface extends GLSurfaceView/.test(fogSurface)
      && /new SdyGlCloudRenderer\(\)/.test(fogSurface)
      && /setRenderer\(renderer\)/.test(fogSurface)
      && /new SdyGlFogSurface\(activity\)/.test(glHost)
      && !/static final class SdyGlFogSurface/.test(glHost)
      && /0x747b66/.test(coverHex)
  );
  pass(
    'knife H cover sample on SdyGlCoverHex',
    /static int sampleCoverRgb\(String raw\)/.test(coverHex)
      && /cover-proxy\.php/.test(coverHex)
      && /sampleCoverRgb\(raw\)/.test(coverHex)
      && !/sampleCoverRgbAt/.test(glHost)
      && /bbc7a4/.test(coverHex)
      && /0x747b66/.test(coverHex)
  );
  const renderer = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java');
  pass(
    'knife H draw metrics on renderer',
    /static int fogLumMin\(\)/.test(renderer)
      && /static int fogJankP95\(\)/.test(renderer)
      && /fogLumMin", SdyGlCloudRenderer\.fogLumMin/.test(probe)
      && /fogJankP95", SdyGlCloudRenderer\.fogJankP95/.test(probe)
      && /SdyGlCloudRenderer\.fogLumMin\(\);/.test(glHost)
      && /bbc7a4/.test(coverHex)
  );
  pass(
    'knife H theme apply on renderer',
    /void setBaseFromRgb\(int rgb\)/.test(renderer)
      && /fog\.renderer\.setBaseFromRgb\(rgb\)/.test(glHost)
      && /static int fogBaseLum\(\)/.test(renderer)
      && /fogBaseLum", SdyGlCloudRenderer\.fogBaseLum/.test(probe)
      && /fogGray", SdyGlCloudRenderer\.fogGray/.test(probe)
      && /bbc7a4/.test(coverHex)
      && /0x747b66/.test(coverHex)
  );
  const webStack = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlWebStack.java');
  pass(
    'knife H web stack on SdyGlWebStack',
    /static void raiseWebForSheet\(\)/.test(webStack)
      && /raise\.bringToFront\(\)/.test(webStack)
      && /SdyGlWebStack\.raiseWebForSheet\(\);/.test(glHost)
      && /SdyGlWebStack\.prepareWebPaintForSheet\(\);/.test(glHost)
      && !/raise\.bringToFront/.test(glHost)
      && /bbc7a4/.test(coverHex)
  );
  const sleepJs = read('content/js/nativePlayerSleep.js');
  pass(
    'knife I sleep named env no with',
    /function sleepTimerApi\(/.test(sleepJs)
      && /function pushNativeSleep\(/.test(sleepJs)
      && /function bindNativeSleepChrome\(/.test(sleepJs)
      && /env\.nativePlayerUiPlugin\(\)/.test(sleepJs)
      && /env\.nativeSleepBound/.test(sleepJs)
      && !/with \(env\)/.test(sleepJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerSleep/.test(openJs)
      && !/function sleepTimerApi\(/.test(js)
      && !/function pushNativeSleep\(/.test(js)
      && !/function bindNativeSleepChrome\(/.test(js)
      && /lite: true/.test(read('content/js/nativePlayerOpen.js'))
  );
  const modeJs = read('content/js/nativePlayerMode.js');
  pass(
    'knife I mode named env no with',
    /function nativeModeSpec\(/.test(modeJs)
      && /function pushNativePlayerModes\(/.test(modeJs)
      && /function isClassicShellMode\(/.test(modeJs)
      && /env\.currentFullModeId\(\)/.test(modeJs)
      && /env\.acceptOnce\('native-mode\.list'/.test(modeJs)
      && !/with \(env\)/.test(modeJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerMode/.test(openJs)
      && !/function nativeModeSpec\(/.test(js)
      && !/function pushNativePlayerModes\(/.test(js)
      && !/function isClassicShellMode\(/.test(js)
      && /lite: true/.test(read('content/js/nativePlayerOpen.js'))
  );
  const cloudJs = read('content/js/nativePlayerCloud.js');
  pass(
    'knife I cloud named env no with',
    /function syncNativeCloudLyricsClass\(/.test(cloudJs)
      && /function nativeCloudChromeId\(/.test(cloudJs)
      && /function wrapNativeCloudLyrics\(/.test(cloudJs)
      && /function syncNativeCloudChrome\(/.test(cloudJs)
      && /env\.nativeUsesFog\(\)/.test(cloudJs)
      && !/with \(env\)/.test(cloudJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerCloud/.test(openJs)
      && !/function syncNativeCloudLyricsClass\(/.test(js)
      && !/function nativeCloudChromeId\(/.test(js)
      && !/function wrapNativeCloudLyrics\(/.test(js)
      && /lite: true/.test(read('content/js/nativePlayerOpen.js'))
  );
  const sheetJs = read('content/js/nativePlayerSheet.js');
  pass(
    'knife I sheet named env no with',
    /function openNativeSearchSheet\(/.test(sheetJs)
      && /function nativeWebSheetOpen\(/.test(sheetJs)
      && /function panelSheetDiag\(/.test(sheetJs)
      && /function bindNativeSheetHitProbe\(/.test(sheetJs)
      && /env\.openNativeWebSheet\(/.test(sheetJs)
      && !/with \(env\)/.test(sheetJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerSheet/.test(openJs)
      && !/function openNativeSearchSheet\(/.test(js)
      && !/function nativeWebSheetOpen\(/.test(js)
      && !/function panelSheetDiag\(/.test(js)
      && /lite: true/.test(read('content/js/nativePlayerOpen.js'))
  );
  const trackJs = read('content/js/nativePlayerTrack.js');
  pass(
    'knife I track named env no with',
    /function currentPlayerTrack\(/.test(trackJs)
      && /function trackHasPinyin\(/.test(trackJs)
      && /function nativeQueueSnapshot\(/.test(trackJs)
      && /env\.playerCore\(\)/.test(trackJs)
      && /env\.isClassicShellMode\(\)/.test(trackJs)
      && !/with \(env\)/.test(trackJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerTrack/.test(openJs)
      && !/function currentPlayerTrack\(/.test(js)
      && !/function trackHasPinyin\(/.test(js)
      && !/function nativeQueueSnapshot\(/.test(js)
      && /lite: true/.test(openJs)
  );
  pass(
    'knife J open named env no with',
    /function openNativePlayerUi\(/.test(openJs)
      && /lite: true/.test(openJs)
      && /keepWeb/.test(openJs)
      && /env\.nativePlayerUiPlugin\(\)/.test(openJs)
      && /env\.revealWebPlayerAfterNative\(\)/.test(openJs)
      && !/with \(env\)/.test(openJs)
      && /function openNativePlayerUi\(/.test(openJs)
  );
  const accJs = read('content/js/nativePlayerAccept.js');
  pass(
    'knife J accept named env no with',
    /function acceptOnce\(/.test(accJs)
      && !/function settleNativeWebModeAccept\(/.test(accJs)
      && !/with \(env\)/.test(accJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAccept/.test(openJs)
      && /function nativeUsesFog/.test(openJs)
  );
  const accSheetJs = read('content/js/nativePlayerAcceptSheet.js');
  pass(
    'knife J acceptSheet named env no with',
    /function settleNativeSheetReleaseAccept\(/.test(accSheetJs)
      && /env\.panelSheetDiag\(\)/.test(accSheetJs)
      && /env\.sheetAccept\('native-sheet\.release'/.test(accSheetJs)
      && /env\.acceptOnce\('native-sheet\.open'/.test(accSheetJs)
      && !/with \(env\)/.test(accSheetJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAcceptSheet/.test(openJs)
  );
  const closeJs = read('content/js/nativePlayerClose.js')
    + '\n'
    + read('content/js/nativePlayerCloseChrome.js')
    + '\n'
    + read('content/js/nativePlayerCloseAction.js')
    + '\n'
    + read('content/js/nativePlayerCloseClosed.js');
  pass(
    'knife J close named env no with',
    /function bindNativePlayerUiClosed\(/.test(closeJs)
      && /function markNativeSheetOutChrome\(\)/.test(closeJs)
      && /keepWeb/.test(closeJs)
      && /env\.revealWebPlayerAfterNative\(\)/.test(closeJs)
      && /env\.teardownNativeBgHost/.test(closeJs)
      && /env\.settleNativeCloseFlashAccept\(\)/.test(closeJs)
      && !/with \(env\)/.test(closeJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerClose/.test(openJs)
  );
  pass(
    'knife J host named env no with',
    /function concealWebPlayerPage\(/.test(host)
      && /panel\.hidden = true/.test(host)
      && /SdyStateWrite\.reveal\(panel\)/.test(host)
      && /env\.setNativePlayerUiHostClass\(true\)/.test(host)
      && /env\.settleNativeOpenPadAccept\(\)/.test(host)
      && /env\.fullPlayerApi\(\)/.test(host)
      && !/with \(env\)/.test(host)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerHost/.test(openJs)
  );
  const colorJs = read('content/js/nativePlayerColor.js');
  pass(
    'knife J color named env no with',
    /function setNativeGlBg\(on, kind, coverHex\)/.test(colorJs)
      && /#bbc7a4/.test(colorJs)
      && /#747b66/.test(colorJs)
      && /#88c710/.test(colorJs)
      && /env\.isNative\(\)/.test(colorJs)
      && /env\.glBgPlugin\(\)/.test(colorJs)
      && /env\.acceptOnce\('native-gl\.bg'/.test(colorJs)
      && !/with \(env\)/.test(colorJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerColor/.test(openJs)
  );
  const fxJs = read('content/js/nativePlayerFx.js');
  pass(
    'knife J fx named env no with',
    /function applyNativeVisual\(id, immersive\)/.test(fxJs)
      && /120/.test(fxJs)
      && /280/.test(fxJs)
      && /env\.nativePlayerUiPlugin\(\)/.test(fxJs)
      && /env\.acceptOnce\('native-fx\.toggle'/.test(fxJs)
      && /effectOn: !!extras\.hasEffect && !!env\.nativeEffectOn/.test(fxJs)
      && !/with \(env\)/.test(fxJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerFx/.test(openJs)
  );
  const pushNamed = read('content/js/nativePlayerPush.js');
  pass(
    'knife J push named env no with',
    /function nativePlayerUiFields\(track, opts\)/.test(pushNamed)
      && /!!opts\.lite/.test(pushNamed)
      && /env\.nativePlayerCuesPayload\(track, !!opts\.lite/.test(pushNamed)
      && /lyric\.yinduiyi/.test(pushNamed)
      && /env\.nativePlayerUiPlugin\(\)/.test(pushNamed)
      && !/with \(env\)/.test(pushNamed)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerPush/.test(openJs)
  );
  const glNamed = read('content/js/nativePlayerGl.js');
  pass(
    'knife J gl named env no with',
    /function punchNativeGlPaint\(\)/.test(glNamed)
      && /function canUseNativeGlBg\(\)/.test(glNamed)
      && /env\.isNative\(\)/.test(glNamed)
      && /env\.glBgPlugin\(\)/.test(glNamed)
      && /background = 'transparent'/.test(glNamed)
      && !/with \(env\)/.test(glNamed)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerGl/.test(openJs)
  );
  const cuesNamed = read('content/js/nativePlayerCues.js');
  pass(
    'knife J cues named env no with',
    /function nativePlayerCuesPayload\(track, lite, maxCues\)/.test(cuesNamed)
      && /maxCues > 0 \? maxCues : 0/.test(cuesNamed)
      && /cuesFromTrack/.test(cuesNamed)
      && /function nativeSplitPackFromPeek\(\) \{\s*return null;/.test(cuesNamed)
      && /if \(lite\) \{/.test(cuesNamed)
      && /env\.trackHasPinyin\(track\)/.test(cuesNamed)
      && /env\.settleNativeLyricsAccept/.test(cuesNamed)
      && !/with \(env\)/.test(cuesNamed)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerCues/.test(openJs)
  );
  const webSheetNamed = read('content/js/nativePlayerWebSheet.js');
  pass(
    'knife J webSheet named env no with',
    /function openNativeWebSheet\(openFn, kind\)/.test(webSheetNamed)
      && /return 'extras'/.test(webSheetNamed)
      && /panel\.hidden = true/.test(webSheetNamed)
      && /SdyStateWrite\.reveal\(panel\)/.test(webSheetNamed)
      && /env\.nativeModeSpec\(\)/.test(webSheetNamed)
      && /env\.sheetAccept\('native-sheet\.open'/.test(webSheetNamed)
      && !/with \(env\)/.test(webSheetNamed)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerWebSheet/.test(openJs)
  );
  const actionNamed = read('content/js/nativePlayerAction.js');
  pass(
    'knife J action named env no with',
    /function setNativeActionChrome\(partial\)/.test(actionNamed)
      && /plug\.setActionChrome\(env\.nativeActionChrome\)/.test(actionNamed)
      && /env\.nativeChromeState\('layout'\)/.test(actionNamed)
      && !/nativeChromeState\('all'\)/.test(actionNamed)
      && /env\.nativePlayerUiPlugin\(\)/.test(actionNamed)
      && !/with \(env\)/.test(actionNamed)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAction/.test(openJs)
  );
  pass(
    'knife J product success chrome not all',
    !/nativeChromeState\('all'\)/.test(js)
      && !/nativeChromeState\('all'\)/.test(accJs)
      && !/nativeChromeState\('all'\)/.test(accSheetJs)
      && !/nativeChromeState\('all'\)/.test(closeJs)
      && !/nativeChromeState\('all'\)/.test(actionNamed)
      && !/nativeChromeState\('all'\)/.test(read('content/js/nativePlayerSheet.js'))
      && /nativeChromeLayoutAndLyrics/.test(openJs)
      && /kind \|\| 'layout'/.test(openJs)
  );
  const accOrientJs = read('content/js/nativePlayerAcceptOrient.js');
  pass(
    'knife J accept orient family file',
    /TenonRailNativePlayerAcceptOrient = \{ create: create \}/.test(accOrientJs)
      && /function settleNativeOrientFogAccept\(/.test(accOrientJs)
      && /function settleNativeOrientBgAccept\(/.test(accOrientJs)
      && /env\.acceptOnce\('native-orient\.fab'/.test(accOrientJs)
      && /env\.acceptOnce\('native-orient\.fog'/.test(accOrientJs)
      && !/with \(env\)/.test(accOrientJs)
      && !/function settleNativeOrientFogAccept\(/.test(accJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAcceptOrient/.test(openJs)
      && /js\/nativePlayerAcceptOrient\.js/.test(versionJsText())
  );
  const accCloudJs = read('content/js/nativePlayerAcceptCloud.js')
    + '\n'
    + read('content/js/nativePlayerAcceptFog.js');
  pass(
    'knife J accept cloud family file',
    /TenonRailNativePlayerAcceptCloud = \{ create: create \}/.test(accCloudJs)
      && /function settleNativeCloudSceneAccept\(/.test(accCloudJs)
      && /function settleNativeFogJankAccept\(/.test(accCloudJs)
      && /env\.acceptOnce\('native-cloud\.chrome'/.test(accCloudJs)
      && /env\.acceptOnce\('native-fog\.jank'/.test(accCloudJs)
      && !/with \(env\)/.test(accCloudJs)
      && !/function settleNativeCloudSceneAccept\(/.test(accJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAcceptCloud/.test(openJs)
      && /js\/nativePlayerAcceptCloud\.js/.test(versionJsText())
  );
  const accUiJs = read('content/js/nativePlayerAcceptUi.js');
  pass(
    'knife J accept lock ui family file',
    /TenonRailNativePlayerAcceptUi = \{ create: create \}/.test(accUiJs)
      && /function settleNativeOpenPadAccept\(/.test(accUiJs)
      && /function settleWebFullPlayerAccept\(/.test(accUiJs)
      && /env\.acceptOnce\('native-ui\.open-pad'/.test(accUiJs)
      && /env\.acceptOnce\('native-lock\.hide'/.test(accUiJs)
      && !/with \(env\)/.test(accUiJs)
      && !/function settleNativeOpenPadAccept\(/.test(accJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAcceptUi/.test(openJs)
      && /js\/nativePlayerAcceptUi\.js/.test(versionJsText())
  );
  const accLockLyJs = read('content/js/nativePlayerAcceptLockLyrics.js');
  pass(
    'knife A accept lock lyrics vis',
    /TenonRailNativePlayerAcceptLockLyrics = \{ create: create \}/.test(accLockLyJs)
      && /env\.acceptOnce\('native-lock\.lyrics'/.test(accLockLyJs)
      && /TenonRailNativePlayerAcceptLockLyrics/.test(openJs)
      && /js\/nativePlayerAcceptLockLyrics\.js/.test(versionJsText())
  );
  const accChromeJs = read('content/js/nativePlayerAcceptChrome.js')
    + '\n'
    + read('content/js/nativePlayerAcceptSplit.js')
    + '\n'
    + read('content/js/nativePlayerAcceptImmersive.js')
    + '\n'
    + read('content/js/nativePlayerAcceptFx.js')
    + '\n'
    + read('content/js/nativePlayerAcceptFog.js')
    + '\n'
    + read('content/js/nativePlayerAcceptLyrics.js');
  pass(
    'knife J accept chrome family file',
    /TenonRailNativePlayerAcceptChrome = \{ create: create \}/.test(accChromeJs)
      && /function settleNativeChromeMinimalAccept\(/.test(accChromeJs)
      && /function settleNativeChromeSplitAccept\(/.test(accChromeJs)
      && /env\.acceptOnce\('native-chrome\.minimal'/.test(accChromeJs)
      && /env\.acceptOnce\('native-chrome\.split'/.test(accChromeJs)
      && /env\.acceptOnce\('native-fx\.pin'/.test(accChromeJs)
      && !/with \(env\)/.test(accChromeJs)
      && !/function settleNativeChromeSplitAccept\(/.test(accJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAcceptChrome/.test(openJs)
      && /js\/nativePlayerAcceptChrome\.js/.test(versionJsText())
  );
  const accFollowJs = read('content/js/nativePlayerAcceptFollow.js');
  pass(
    'knife J accept follow sleep family file',
    /TenonRailNativePlayerAcceptFollow = \{ create: create \}/.test(accFollowJs)
      && /function settleFollowChromeAccept\(/.test(accFollowJs)
      && /function settleSleepNavAccept\(/.test(accFollowJs)
      && /env\.acceptOnce\('follow-read\.sleep'/.test(accFollowJs)
      && /env\.acceptOnce\('native-chrome\.sleep'/.test(accFollowJs)
      && !/with \(env\)/.test(accFollowJs)
      && !/function settleSleepNavAccept\(/.test(accJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAcceptFollow/.test(openJs)
      && /js\/nativePlayerAcceptFollow\.js/.test(versionJsText())
  );
  const accModeJs = read('content/js/nativePlayerAcceptMode.js');
  pass(
    'knife J accept web-hidden family file',
    /TenonRailNativePlayerAcceptMode = \{ create: create \}/.test(accModeJs)
      && /function settleNativeWebModeAccept\(/.test(accModeJs)
      && /env\.acceptOnce\('native-mode\.web-hidden'/.test(accModeJs)
      && !/with \(env\)/.test(accModeJs)
      && !/function settleNativeWebModeAccept\(/.test(accJs)
      && /takeCreated/.test(openJs) && /TenonRailNativePlayerAcceptMode/.test(openJs)
      && /js\/nativePlayerAcceptMode\.js/.test(versionJsText())
      && /function acceptOnce\(/.test(accJs)
      && !/function settle/.test(accJs)
  );
  const lyricsJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java');
  const pulseClockFn = session.match(/static void pulseClock\(\) \{[\s\S]*?\n    \}/);
  const highlightFn = lyricsJava.match(/static void highlight\(double time\) \{[\s\S]*?\n    \}/);
  const corePoll = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  pass(
    'knife J pulseClock no CrashLog',
    !!pulseClockFn
      && !/CrashLog|acceptOnce/.test(pulseClockFn[0])
      && /SdyPlayerLyrics\.highlight\(snap\.currentTime\)/.test(pulseClockFn[0])
  );
  pass(
    'knife J highlight no CrashLog',
    !!highlightFn && !/CrashLog|acceptOnce/.test(highlightFn[0])
  );
  pass(
    'knife J positionPulse no CrashLog',
    /pulseClock\(\);/.test(session)
      && /Choreographer/.test(session)
      && !/postDelayed\(this, 500\)/.test(session)
      && !/CrashLog/.test(session)
  );
  pass(
    'knife J overlay poll skip timeupdate',
    /classList\.contains\('tenonrail-native-player-ui'\)/.test(corePoll)
      && /muteClock/.test(corePoll)
      && /self\.emit\('timeupdate'/.test(corePoll)
  );
  pass(
    'knife J skip_sample body stays',
    /function sdy_crash_log_should_skip_sample\(PDO \$pdo, array \$row\): bool/.test(
      read('includes/crash-log/crash-log-sample.php')
    )
  );
  pass(
    'knife J accept fail-only',
    /function acceptIsFailReason/.test(read('content/js/tenonrailCrashLog.js'))
      && /if \(!acceptIsFailReason\(reason\)\)/.test(read('content/js/tenonrailCrashLog.js'))
  );
  pass(
    'page static max is knife C live 5',
    /PAGE_STATIC_METHOD_MAX = 5/.test(noGap)
      && /pageStaticMethods === PAGE_STATIC_METHOD_MAX/.test(noGap)
      && (page.match(/^\s+(?:private |public |protected )?static (?:synchronized )?(?:<[^>]+> )?[\w.<>,\[\]]+\s+\w+\s*\(/gm) || []).length === 5
  );
  pass('plan empty copy probe none', /本域还没有结算探针/.test(plan));
  pass('plan empty copy no-plugin', /停在网页全屏播放页，不揭空原生层/.test(plan) && /揭 `#panel-player`/.test(plan));
  pass('plan empty tick', /overlay 未 showing 时不续心跳/.test(plan));
  pass('plan empty paused pulse', /playing 时才走位置脉冲，暂停则停，时间停在最后一拍/.test(plan));
  pass('plan empty create', /剥出模块 create 失败则该簇不挂，正门仍早退不揭空层/.test(plan));
  pass('plan empty kind', /chrome kind 对不上表时只走失败枝，不调用 fillColumnPage/.test(plan));
  pass('arch knives A M L present', /\| A 会话对象/.test(plan) && /\| M static 门面收口/.test(plan) && /\| L 冻结本文/.test(plan));
  pass('arch plan accept slim', /位置脉冲/.test(plan) && /acceptOnce/.test(plan) && /Accept 瘦身/.test(plan));
  pass('plan empty plugin facade', /Page 上只留 Plugin 入口 static，chrome 度量不在 Page/.test(plan));
  pass('plan empty no pulse accept', /位置脉冲里不上报 acceptOnce/.test(plan));
  const plugin = read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java');
  pass(
    'knife L core plugin to page',
    /SdyNativePlayerPage\.show\(act,/.test(plugin)
      && /SdyNativePlayerPage\.updateTrack\(/.test(plugin)
      && /SdyNativePlayerPage\.hide\(true\)/.test(plugin)
      && /static void show\(Activity/.test(page)
      && /static void hide\(/.test(page)
      && /static <T extends View> T pageView\(/.test(page)
  );
  pass(
    'knife L core session current',
    /class SdyNativePlayerSession/.test(session)
      && /static SdyNativePlayerSession current\(\)/.test(session)
  );
  pass(
    'knife L no extra letter knives',
    /刀 L 之后不准再往本文加字母刀/.test(plan)
      && !/\| N /.test(plan)
      && !/开工刀 N/.test(plan)
      && !/刀 N /.test(plan)
  );
  pass('knife L accept row closed', /\| 17 \| 本文收口后不再加刀 \| 已开 \| 刀 L \|/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-page-arch', run };
