'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 原生页真优秀：未开刀只锁正门/指纹/旧合同冻结；已收口则锁 3.1 数字。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function lineCount(src) {
  return src.split(/\r?\n/).length;
}

function pageStaticMethods(page) {
  return page.match(
    /^\s+(?:private |public |protected )?static (?:synchronized )?(?:<[^>]+> )?[\w.<>,\[\]]+\s+\w+\s*\(/gm
  ) || [];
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

  const planRel = 'docs/鲁班锁-原生页真优秀实施方案.md';
  const plan = read(planRel);
  const peelPlan = read('docs/鲁班锁-原生页巨石剥层实施方案.md');
  const archPlan = read('docs/鲁班锁-原生页优秀架构实施方案.md');
  const js = read('content/js/tenonrailNativePlayer.js');
  const host = read('content/js/nativePlayerHost.js');
  const page = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java');
  const session = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java');
  const chrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java');
  const fabPart = read('mobile/android/app/src/main/java/com/your-project/app/SdyFabChromePart.java');
  const lyrics = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java');
  const glHost = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java');
  const coverHex = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlCoverHex.java');
  const plugin = read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java');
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
  const clicks = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricClicks.java');
  const closed = /状态：\*\*已收口/.test(plan);

  pass('excellence plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass(
    'excellence plan open or closed',
    /状态：\*\*未开刀/.test(plan) || /状态：\*\*刀 [A-Z、, ]+已开/.test(plan) || closed
  );
  pass('peel stays frozen', /状态：\*\*已剥完/.test(peelPlan));
  pass('arch stays closed', /状态：\*\*已收口/.test(archPlan));
  pass(
    'enter reasons unchanged',
    /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(js)
      || /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(
        read('content/js/nativePlayerEnter.js')
      )
  );
  pass('reveal hidden false', /SdyStateWrite\.reveal\(panel\)/.test(host));
  pass('conceal hidden true', /panel\.hidden = true/.test(host));
  pass('no ViaPlugin', !/ViaPlugin/.test(js) && !/ViaPlugin/.test(read('content/js/nativePlayerEnter.js')));
  pass(
    'plugin still page show',
    /SdyNativePlayerPage\.show\(act,/.test(plugin)
      && /SdyNativePlayerPage\.updateTrack\(/.test(plugin)
      && /SdyNativePlayerPage\.hide\(true\)/.test(plugin)
  );
  pass('plan locks numeric core', /≤850/.test(plan) && /≤220/.test(plan) && /≤200/.test(plan) && /≤80/.test(plan));
  pass('plan knife J click rows', /刀 J 点击表/.test(plan) && /ACTION_CLICK_ROWS/.test(plan));
  pass('plan knife L session split', /\| L Session 拆核/.test(plan) && /SdyNativePlayerLife/.test(plan));
  pass('plan knife M js split', /\| M 接线盘拆核/.test(plan) && /nativePlayerAttach\.js/.test(plan));
  pass('plan knife K slot rows', /\| K 摆放表/.test(plan) && /FAB_SLOT_ROWS/.test(plan));
  pass('plan knife N seek', /\| N Seek 抽出/.test(plan) && /SdyNativePlayerSeek/.test(plan));
  pass('plan knife O bind rows', /\| O 编排表/.test(plan) && /BIND_ROWS/.test(plan));
  pass('plan knife P kind rows', /\| P 种类表/.test(plan) && /KIND_ROWS/.test(plan));
  pass('plan knife Q action keys', /\| Q 互动字段表/.test(plan) && /ACTION_CHROME_KEYS/.test(plan));
  pass('plan empty copy probe none', /本域还没有结算探针/.test(plan));
  pass('plan empty copy no-plugin', /停在网页全屏播放页，不揭空原生层/.test(plan));

  const metrics = read('mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java');
  const layout = read('mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java');
  const lockChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyLockChrome.java');
  const openedKnives = ((plan.match(/状态：\*\*刀 ([^*]+)已开/) || [])[1] || '');
  if (/A/.test(openedKnives) || closed) {
    pass(
      'knife A session no chrome methods',
      !/\b(?:int|boolean|String|int\[\]) chrome[A-Z]/.test(session)
    );
    pass(
      'knife A overlay metrics owns chromeKind',
      /class SdyOverlayMetrics/.test(metrics)
        && /static String chromeKind\(/.test(metrics)
        && /chromeKind", SdyOverlayMetrics\.chromeKind/.test(probe)
    );
  }

  if (/B/.test(openedKnives) || closed) {
    pass(
      'knife B session no chrome apply forwards',
      !/\bvoid applyFabChrome\(/.test(session)
        && !/\bvoid applyJiaohuChrome\(/.test(session)
        && !/\bvoid applyPinyinChrome\(/.test(session)
        && !/\bvoid applyJiaohuRow\(/.test(session)
        && !/\bvoid applyShortChromeMetrics\(/.test(session)
        && !/\bvoid applyImmersiveChrome\(/.test(session)
    );
    pass(
      'knife B landHost owner is PageLayout',
      /static FrameLayout ensureLandHost\(/.test(layout)
        && /static void dropLandHost\(/.test(layout)
        && !/\bFrameLayout ensureLandHost\(/.test(session)
        && !/\bvoid dropLandHost\(/.test(session)
        && /SdyPageLayout\.ensureLandHost/.test(
          read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricLayout.java')
        )
        && /SdyPlayerChrome\.applyJiaohuChrome/.test(lockChrome)
        && /SdyPlayerChrome\.applyFabChrome/.test(lockChrome)
    );
  }

  if (/C/.test(openedKnives) || closed) {
    const pageFive = pageStaticMethods(page);
    pass(
      'knife C page five statics',
      pageFive.length === 5
        && /static void show\(/.test(page)
        && /static void hide\(/.test(page)
        && /static void updateTrack\(/.test(page)
        && /static void onEngineChanged\(/.test(page)
        && /static <T extends View> T pageView\(/.test(page)
    );
    pass(
      'knife C probe and chrome leave Page names',
      !/SdyNativePlayerPage\.(?!pageView|show|hide|updateTrack|onEngineChanged)/.test(probe)
        && !/SdyNativePlayerPage\.usesImmersiveChrome/.test(chrome)
        && /SdyNativePlayerPage\.show\(act,/.test(plugin)
        && /SdyNativePlayerPage\.updateTrack\(/.test(plugin)
        && /SdyNativePlayerPage\.hide\(true\)/.test(plugin)
    );
  }

  if (/D/.test(openedKnives) || closed) {
    pass(
      'knife D chrome kind questions read Session',
      /SdyNativePlayerSession\.current\(\)\.usesImmersiveChrome\(\)/.test(chrome)
        && /SdyNativePlayerSession\.current\(\)\.isMinimalMode\(\)/.test(chrome)
        && /SdyNativePlayerSession\.current\(\)\.shellChrome\(\)/.test(chrome)
        && /applyImmersiveKind\(overlay\);/.test(chrome)
        && /SdyPageLayout\.fillColumnPage\(\)/.test(chrome)
        && /SdyPageLayout\.fillShellPage\(\)/.test(chrome)
        && /chrome kind miss: do not call fillColumnPage/.test(chrome)
        && !/SdyNativePlayerPage\.usesImmersiveChrome\(\)/.test(chrome)
        && !/SdyNativePlayerPage\.isMinimalMode\(\)/.test(chrome)
        && !/SdyNativePlayerPage\.shellChrome\(\)/.test(chrome)
    );
    pass(
      'knife D probe fabs clicks have no Page name',
      !/SdyNativePlayerPage\./.test(probe)
        && !/SdyNativePlayerPage\./.test(fabs)
        && !/SdyNativePlayerPage\./.test(clicks)
    );
  }

  if (/E/.test(openedKnives) || closed) {
    const lifeNow = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
    const clockNow = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
    pass(
      'knife E session lines <= 850',
      lineCount(session) <= 850
        && (
          /N/.test(openedKnives) || closed
            ? /setOnSeekBarChangeListener/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java'))
            : /L/.test(openedKnives)
              ? /setOnSeekBarChangeListener/.test(lifeNow)
              : /setOnSeekBarChangeListener/.test(session)
        )
        && (
          /L/.test(openedKnives) || closed
            ? /void show\(Activity/.test(lifeNow)
            : /void show\(Activity/.test(session)
        )
    );
    pass(
      'knife E life clock not split yet',
      /L/.test(openedKnives) || closed || (!lifeNow && !clockNow)
    );
  }

  if (/F/.test(openedKnives) || closed) {
    const enterNow = read('content/js/nativePlayerEnter.js');
    const enterCode = String(enterNow || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    pass('knife F nativeplayer lines <= 220', lineCount(js) <= 220);
    pass(
      'knife F enter file <= 600',
      !!enterNow && lineCount(enterNow) <= 600
    );
    pass(
      'knife F reason in enter',
      /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterNow || '')
    );
    pass(
      'knife F no with env',
      !/with\s*\(\s*env\s*\)/.test(enterCode)
    );
  }

  if (/G/.test(openedKnives) || closed) {
    const paintNow = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java');
    pass('knife G lyrics lines <= 250', lineCount(lyrics) <= 250);
    pass(
      'knife G highlight applyCues names',
      /static void highlight\(/.test(lyrics)
        && /static void applyCues\(/.test(lyrics)
    );
    pass(
      'knife G 34 22 stay',
      /return 22;/.test(paintNow)
        && /return 34;/.test(paintNow)
    );
  }

  if (/H/.test(openedKnives) || closed) {
    pass(
      'knife H stock hex stay',
      /bbc7a4/.test(coverHex) && /0x747b66/.test(coverHex)
    );
  }

  if (/J/.test(openedKnives) || closed) {
    const actionNow = read('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java');
    const bindFn = actionNow.match(/static void bindActionClicks\(\) \{[\s\S]*?\n    \}/);
    pass(
      'knife J click table',
      /ACTION_CLICK_ROWS/.test(actionNow)
        && !!bindFn
        && /for\s*\(/.test(bindFn[0])
        && /emitAction\("play"\)/.test(actionNow)
        && !/setOnClickListener/.test(session)
    );
  }

  if (/K/.test(openedKnives) || closed) {
    const applyFab = fabPart.match(/public void apply\(SdyNativePlayerSession s\) \{[\s\S]*?\n    \}/);
    pass(
      'knife K slot table',
      /FAB_SLOT_ROWS/.test(fabPart)
        && !!applyFab
        && /for\s*\(/.test(applyFab[0])
        && /sdy_native_cloud_play, Gravity\.START \| Gravity\.BOTTOM, 56/.test(
          read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerFabs.java')
        )
        && /sdy_native_long_play, Gravity\.BOTTOM \| Gravity\.END, 56/.test(
          read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerFabs.java')
        )
    );
  }

  if (/L/.test(openedKnives) || closed) {
    const lifeNow = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
    const clockNow = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
    pass('knife L session shell <= 200', lineCount(session) <= 200);
    pass(
      'knife L life and clock files',
      !!lifeNow
        && !!clockNow
        && /void show\(Activity/.test(lifeNow)
        && /SdyActionChrome\.bindActionClicks\(\)/.test(lifeNow)
        && /void startPositionPulse\(/.test(clockNow)
        && /void bindChrome\(/.test(clockNow)
        && /SdyNativePlayerLife\.show\(/.test(session)
        && /SdyNativePlayerClock\.bindChrome\(/.test(session)
        && !/\bvoid apply[A-Z]/.test(session)
    );
  }

  if (/M/.test(openedKnives) || closed) {
    const attachNow = read('content/js/nativePlayerAttach.js');
    const fogNow = read('content/js/nativePlayerEnterFog.js');
    const colorNow = read('content/js/nativePlayerEnterColor.js');
    const enterM = read('content/js/nativePlayerEnter.js');
    pass('knife M nativeplayer lines <= 80', lineCount(js) <= 80);
    pass('knife M enter shell <= 80', !!enterM && lineCount(enterM) <= 80);
    pass(
      'knife M attach fog color',
      !!attachNow
        && /function runAttach\(/.test(attachNow)
        && !/TenonRailNativePlayerOpen\.runAttach/.test(attachNow)
        && !!fogNow
        && lineCount(fogNow) <= 320
        && !!colorNow
        && lineCount(colorNow) <= 320
        && /TenonRailNativePlayerAttach\.runAttach/.test(js)
        && /TenonRailNativePlayerEnterFog\.continueOpen/.test(enterM)
        && /function continueOpen\(/.test(fogNow)
        && /TenonRailNativePlayerEnterColor/.test(colorNow)
        && !/function runAttach\(global, wantId\)/.test(attachNow)
    );
  }

  if (/N/.test(openedKnives) || closed) {
    const seekNow = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
    const lifeN = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
    pass(
      'knife N seek extracted',
      !!seekNow
        && lineCount(seekNow) <= 160
        && /setOnSeekBarChangeListener/.test(seekNow)
        && /duration \* \(Math\.max\(0, Math\.min\(1000/.test(seekNow)
        && !/setOnSeekBarChangeListener/.test(lifeN)
        && /SdyNativePlayerSeek\.bind\(\)/.test(lifeN)
    );
  }

  if (/O/.test(openedKnives) || closed) {
    const clockO = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
    const bindChromeO = clockO.match(/void bindChrome\(\) \{[\s\S]*?\n    \}/);
    pass(
      'knife O bind rows',
      /BIND_ROWS/.test(clockO)
        && !!bindChromeO
        && /for\s*\(/.test(bindChromeO[0])
        && /SdyCoverChrome\.bindCover/.test(clockO)
        && /SdyVinyl\.apply\(/.test(clockO)
        && !/SdyCoverChrome\.bindCover/.test(bindChromeO[0])
    );
  }

  if (/P/.test(openedKnives) || closed) {
    const chromeP = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java');
    const applyP = chromeP.match(/static void apply\(\) \{[\s\S]*?\n    \}/);
    pass(
      'knife P kind rows',
      /KIND_ROWS/.test(chromeP)
        && !!applyP
        && /for\s*\(/.test(applyP[0])
        && /applyImmersiveKind\(overlay\);/.test(chromeP)
        && /SdyPageLayout\.fillColumnPage\(\)/.test(chromeP)
        && /SdyPageLayout\.fillShellPage\(\)/.test(chromeP)
        && /chrome kind miss: do not call fillColumnPage/.test(chromeP)
        && !/SdyPageLayout\.fillColumnPage/.test(applyP[0])
    );
  }

  if (/Q/.test(openedKnives) || closed) {
    const actionJsQ = read('content/js/nativePlayerAction.js');
    const actionJavaQ = read('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java');
    pass(
      'knife Q action chrome keys',
      /ACTION_CHROME_KEYS/.test(actionJsQ)
        && /ACTION_CHROME_KEYS/.test(actionJavaQ)
        && /favorited/.test(actionJsQ)
        && /SdyPlayerState\.favorited/.test(actionJavaQ)
        && /for \(String key : ACTION_CHROME_KEYS\)/.test(actionJavaQ)
        && /ACTION_CHROME_KEYS\.forEach/.test(actionJsQ)
        && !/boolean fav, boolean cached, int comments/.test(actionJavaQ)
    );
  }

  if (closed) {
    const statics = pageStaticMethods(page);
    const topFns = js.match(/^    function ([A-Za-z0-9_]+)\(/gm) || [];
    pass('closed session shell <= 200', lineCount(session) <= 200);
    pass('closed session no apply methods', !/\bvoid apply[A-Z]/.test(session));
    pass('closed session no chrome metrics', !/\b(?:int|boolean|String|int\[\]) chrome[A-Z]/.test(session));
    const life = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
    const clock = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
    pass(
      'closed life and clock files',
      !!life
        && !!clock
        && /void show\(Activity/.test(life)
        && /void startPositionPulse\(/.test(clock)
        && /void bindChrome\(/.test(clock)
    );
    pass(
      'closed page five statics',
      statics.length === 5
        && /static void show\(/.test(page)
        && /static void hide\(/.test(page)
        && /static void updateTrack\(/.test(page)
        && /static void onEngineChanged\(/.test(page)
        && /static <T extends View> T pageView\(/.test(page)
    );
    pass(
      'closed chrome reads session kind',
      /SdyNativePlayerSession\.current\(\)\.usesImmersiveChrome\(\)/.test(chrome)
        && /SdyNativePlayerSession\.current\(\)\.isMinimalMode\(\)/.test(chrome)
        && /SdyNativePlayerSession\.current\(\)\.shellChrome\(\)/.test(chrome)
        && !/SdyNativePlayerPage\.usesImmersiveChrome\(\)/.test(chrome)
        && !/SdyNativePlayerPage\.isMinimalMode\(\)/.test(chrome)
        && !/SdyNativePlayerPage\.shellChrome\(\)/.test(chrome)
    );
    pass(
      'closed no page from probe fabs clicks',
      !/SdyNativePlayerPage\./.test(probe)
        && !/SdyNativePlayerPage\./.test(fabs)
        && !/SdyNativePlayerPage\./.test(clicks)
    );
    const enterJs = read('content/js/nativePlayerEnter.js');
    const attachJs = read('content/js/nativePlayerAttach.js');
    const fogJs = read('content/js/nativePlayerEnterFog.js');
    const colorJs = read('content/js/nativePlayerEnterColor.js');
    pass('closed nativeplayer lines <= 80', lineCount(js) <= 80);
    pass(
      'closed nativeplayer three fns',
      topFns.length === 3
        && /function attach\(/.test(js)
        && /function enterNativeSurface\(/.test(js)
        && /function leaveNativeSurface\(/.test(js)
    );
    pass(
      'closed enter shell and branches',
      !!enterJs
        && lineCount(enterJs) <= 80
        && /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
        && !!attachJs
        && /function runAttach\(/.test(attachJs)
        && !/TenonRailNativePlayerOpen\.runAttach/.test(attachJs)
        && !!fogJs
        && lineCount(fogJs) <= 320
        && !!colorJs
        && lineCount(colorJs) <= 320
    );
    pass('closed lyrics lines <= 250', lineCount(lyrics) <= 250);
    const actionChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java');
    const bindFn = actionChrome.match(/static void bindActionClicks\(\) \{[\s\S]*?\n    \}/);
    pass(
      'closed click table',
      /ACTION_CLICK_ROWS/.test(actionChrome)
        && !!bindFn
        && /for\s*\(/.test(bindFn[0])
        && /SdyActionChrome\.bindActionClicks\(\)/.test(life)
        && !/setOnClickListener/.test(session)
        && !/setOnClickListener/.test(life.replace(/seek\.setOnSeekBarChangeListener[\s\S]*?\}\);/, ''))
    );
    const applyFab = fabPart.match(/public void apply\(SdyNativePlayerSession s\) \{[\s\S]*?\n    \}/);
    pass(
      'closed slot table',
      /FAB_SLOT_ROWS/.test(fabPart)
        && !!applyFab
        && /for\s*\(/.test(applyFab[0])
    );
    const seekJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
    pass(
      'closed seek extracted',
      !!seekJava
        && lineCount(seekJava) <= 160
        && /setOnSeekBarChangeListener/.test(seekJava)
        && !/setOnSeekBarChangeListener/.test(life)
    );
    const bindChromeFn = clock.match(/void bindChrome\(\) \{[\s\S]*?\n    \}/);
    pass(
      'closed bind rows',
      /BIND_ROWS/.test(clock) && !!bindChromeFn && /for\s*\(/.test(bindChromeFn[0])
    );
    const applyFn = chrome.match(/static void apply\(\) \{[\s\S]*?\n    \}/);
    pass(
      'closed kind rows',
      /KIND_ROWS/.test(chrome) && !!applyFn && /for\s*\(/.test(applyFn[0])
    );
    const actionJs = read('content/js/nativePlayerAction.js');
    pass(
      'closed action chrome keys',
      /ACTION_CHROME_KEYS/.test(actionJs)
        && /ACTION_CHROME_KEYS/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java'))
        && !/boolean fav, boolean cached, int comments/.test(
          read('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java')
        )
    );
  } else {
    pass('open plan not pretending closed numbers', !/状态：\*\*已收口/.test(plan));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-page-excellence', run };
