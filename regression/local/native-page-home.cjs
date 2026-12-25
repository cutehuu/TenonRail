'use strict';
const cssRules = require('../lib/css-rules.cjs');
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
/**
 * 原生页归位（全面优秀合同）：未开刀锁正门/冻结/债在点名处；
 * 已开刀按字母锁主人；已收口锁结构+扩展表+脉冲不增活。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function attachIsForwardOnly(attach) {
  return /TenonRailNativePlayerOpen\.runAttach/.test(attach)
    && !/function openNativePlayerUi/.test(attach);
}

function attachHasBizFns(attach) {
  return /\bfunction\s+[A-Za-z_$][\w$]*\s*\(/.test(
    String(attach || '').replace(/function runAttach\s*\([^)]*\)/g, '')
  );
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

  const planRel = 'docs/鲁班锁-原生页归位实施方案.md';
  const plan = read(planRel);
  const excellencePlan = read('docs/鲁班锁-原生页真优秀实施方案.md');
  const peelPlan = read('docs/鲁班锁-原生页巨石剥层实施方案.md');
  const archPlan = read('docs/鲁班锁-原生页优秀架构实施方案.md');
  const js = read('content/js/tenonrailNativePlayer.js');
  const host = read('content/js/nativePlayerHost.js');
  const openJs = read('content/js/nativePlayerOpen.js');
  const attachJs = read('content/js/nativePlayerAttach.js');
  const enterJs = read('content/js/nativePlayerEnter.js');
  const clock = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
  const life = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
  const state = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java');
  const session = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java');
  const chrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java');
  const studyPart = read('mobile/android/app/src/main/java/com/your-project/app/SdyStudyChromePart.java');
  const action = read('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java');
  const sleep = read('mobile/android/app/src/main/java/com/your-project/app/SdyLoopSleepChrome.java');
  const glHost = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java');
  const coverHex = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlCoverHex.java');
  const renderer = read('mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java');
  const plugin = read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java');
  const ver = versionJsText();
  const verList = versionJsList();
  function vIdx(rel) { return verList.indexOf(rel); }
  const excellenceGate = read('regression/local/native-page-excellence.cjs');
  const feelGate = read('regression/local/native-page-feel.cjs');
  const closed = /状态：\*\*已收口/.test(plan);

  pass('home plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass(
    'home plan open or closed',
    /状态：\*\*未开刀/.test(plan) || /状态：\*\*刀 [A-Z、, ]+已开/.test(plan) || closed
  );
  pass('excellence stays closed', /状态：\*\*已收口/.test(excellencePlan));
  pass('peel stays frozen', /状态：\*\*已剥完/.test(peelPlan));
  pass('arch stays closed', /状态：\*\*已收口/.test(archPlan));
  pass(
    'enter reasons unchanged',
    /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
      || /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(js)
  );
  pass('reveal hidden false', /SdyStateWrite\.reveal\(panel\)/.test(host));
  pass('conceal hidden true', /panel\.hidden = true/.test(host));
  pass('no ViaPlugin', !/ViaPlugin/.test(js) && !/ViaPlugin/.test(enterJs) && !/ViaPlugin/.test(openJs));
  pass(
    'plugin still page show',
    /SdyNativePlayerPage\.show\(act,/.test(plugin)
      && /SdyNativePlayerPage\.updateTrack\(/.test(plugin)
      && /SdyNativePlayerPage\.hide\(true\)/.test(plugin)
  );
  pass('plan splits runAttach by cluster', /禁止把 `runAttach` 整包留在 Attach/.test(plan)
    || /自己不再 `function` 业务/.test(plan));
  pass('plan locks pulse 500', /500/.test(plan) && /位置脉冲里不上报 acceptOnce/.test(plan));
  pass('plan locks extend tables', /ACTION_CLICK_ROWS/.test(plan) && /KIND_ROWS/.test(plan));
  pass('plan empty copy probe none', /本域还没有结算探针/.test(plan));
  pass('plan empty copy passport', /护照不算填满/.test(plan));
  pass('plan empty copy no files', /本域没有源文件/.test(plan));
  pass('plan empty copy no-plugin layer', /停在网页全屏播放页，不揭空原生层/.test(plan));
  pass('plan empty copy no-plugin short', /停在网页全屏播放页/.test(plan));
  pass('plan empty copy keep-web', /揭 `#panel-player`（`hidden=false`）/.test(plan));
  pass('plan empty copy tick showing', /overlay 未 showing 时不续心跳/.test(plan));
  pass('plan empty copy tick paused', /playing 时才走位置脉冲，暂停则停，时间停在最后一拍/.test(plan));
  pass('plan empty copy module create', /剥出模块 create 失败则该簇不挂，正门仍早退不揭空层/.test(plan));
  pass('plan empty copy kind', /chrome kind 对不上表时只走失败枝，不调用 fillColumnPage/.test(plan));
  pass('plan empty copy page plugin', /Page 上只留 Plugin 入口 static，chrome 度量不在 Page/.test(plan));
  pass('plan empty copy no pulse accept', /位置脉冲里不上报 acceptOnce/.test(plan));
  pass('plan empty copy no curve', /没有真机曲线时不挡进页，脉冲仍 500/.test(plan));
  pass('plan empty copy closeout sample', /收口时无真机曲线样本不算已收口/.test(plan));
  pass('plan empty copy no frameMs', /perf extra 无 frameMs 时不算卡顿结案/.test(plan));
  pass('plan splits close chrome probe', /bindNativePlayerUiClosed/.test(plan) && /AcceptChrome/.test(plan));
  pass('plan attach registry', /注册表/.test(plan));
  pass('plan engine notif split', /SdyMediaNotification/.test(plan) && /SdyEngineFocus|Tee/.test(plan));
  pass('plan splits probe files', /AcceptSheet 只留两个 sheet settle/.test(plan));
  pass('plan thins plugin', /PlayerUiExport\.java/.test(plan) && /TenonRailPlayerUi/.test(plan));
  pass('plan choreographer pulse', /Choreographer/.test(plan) && /p95 > 33/.test(plan));
  pass('plan no ship until closeout', /本方案全程不发版/.test(plan));
  pass('plan AJ notif move risk', /concat Service/.test(plan) && /SdyMediaNotification/.test(plan) && /hotupdate-guards/.test(plan));
  pass(
    'plan each-knife risk table',
    /## 4\.1 各刀风险与降低/.test(plan)
      && /\| A \|/.test(plan)
      && /\| B\+C\+D \|/.test(plan)
      && /\| J\+AF \|/.test(plan)
      && /\| P \|/.test(plan)
      && /\| AH \|/.test(plan)
      && /\| AJ \|/.test(plan)
      && /\| R \|/.test(plan)
      && /先扩\/对上/.test(plan)
  );

  const openedKnives = ((plan.match(/状态：\*\*刀 ([^*]+)已开/) || [])[1] || '');
  function knifeOn(letter) {
    return openedKnives.split(/[、,，\s]+/).filter(Boolean).indexOf(letter) >= 0;
  }

  if (!closed && !knifeOn('A')) {
    pass(
      'debt open still holds runAttach',
      /function runAttach\(host, globalArg\)/.test(openJs)
        && /function openNativePlayerUi\(track\)/.test(openJs)
        && attachIsForwardOnly(attachJs)
        && /function prepareNativePlayerOpen\(/.test(openJs)
    );
  }
  if (!closed && !knifeOn('K')) {
    pass('debt clock still setQueue', /static void setQueue\(String queueJson/.test(clock));
  }
  if (!closed && !knifeOn('L')) {
    pass('debt clock still playSheetIn', /static void playSheetIn\(\)/.test(clock));
  }
  if (!closed && !knifeOn('M')) {
    pass('debt clock still ensureBack', /static void ensureBack\(Activity/.test(clock)
      && /Clock\.ensureBack/.test(life));
  }
  if (!closed && !knifeOn('Q')) {
    pass(
      'debt excellence still line caps',
      (knifeOn('A') || /lineCount\(attachNow\) <= 180/.test(excellenceGate))
        && /lineCount\(lifeN\) <= 300/.test(excellenceGate)
        && /lineCount\(clockNow\) <= 350/.test(excellenceGate)
    );
  }
  if (!closed && !knifeOn('Y')) {
    pass(
      'debt accept sheet still mixed',
      /function settleNativeLyricsAccept/.test(read('content/js/nativePlayerAcceptSheet.js'))
        && /function settleNativeSheetAccept/.test(read('content/js/nativePlayerAcceptSheet.js'))
    );
  }
  if (!closed && !knifeOn('Z')) {
    pass(
      'debt accept cloud still mixed',
      /function settleNativeFogJankAccept/.test(read('content/js/nativePlayerAcceptCloud.js'))
    );
  }
  if (!closed && !knifeOn('AA')) {
    pass(
      'debt plugin still has export bodies',
      /public void shareToWeChat\(/.test(plugin) && /FileProvider/.test(plugin)
    );
  }
  if (!closed && !knifeOn('AC')) {
    pass(
      'debt close still one bind fn',
      /function bindNativePlayerUiClosed\(/.test(read('content/js/nativePlayerClose.js'))
        && /function markNativeSheetOutChrome\(/.test(read('content/js/nativePlayerClose.js'))
    );
  }
  if (!closed && !knifeOn('AD')) {
    pass(
      'debt accept chrome still mixed',
      /function settleNativeChromeMinimalAccept/.test(read('content/js/nativePlayerAcceptChrome.js'))
        && /function settleNativeFxPinAccept/.test(read('content/js/nativePlayerAcceptChrome.js'))
    );
  }
  if (!closed && !knifeOn('AI')) {
    pass(
      'debt engine still mixed',
      /TeeAudioProcessor/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
    );
  }
  if (!closed && !knifeOn('AH')) {
    pass('debt clock still 500 poll', /postDelayed\(this, 500\)/.test(clock));
  }
  if (!closed && !knifeOn('AJ')) {
    pass(
      'debt notif still in service',
      /buildCompactViews\(/.test(read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java'))
    );
  }

  if (knifeOn('A') || closed) {
    pass(
      'knife A open has no runAttach fn',
      /function openNativePlayerUi\(track\)/.test(openJs)
        && /function closeNativePlayerUi\(opts\)/.test(openJs)
        && !/function runAttach\(host, globalArg\)/.test(openJs)
    );
    pass(
      'knife A attach owns runAttach',
      /function runAttach\(/.test(attachJs)
        && !attachIsForwardOnly(attachJs)
        && /TenonRailNativePlayerAttach\.runAttach/.test(js)
    );
    pass(
      'knife A script order',
      vIdx("js/nativePlayerOpen.js") < vIdx("js/nativePlayerAttach.js")
        && vIdx("js/nativePlayerAttach.js") < vIdx("js/tenonrailNativePlayer.js")
    );
  }

  if (knifeOn('B') || closed) {
    pass(
      'knife B host owns host-class fns',
      /function setNativePlayerUiHostClass/.test(host)
        && /function afterFrame/.test(host)
        && /panel\.hidden = true/.test(host)
        && !/function setNativePlayerUiHostClass/.test(attachJs)
        && !/function afterFrame/.test(attachJs)
        && !/function readHomeTopChrome/.test(attachJs)
    );
  }
  if (knifeOn('C') || closed) {
    const colorJs = read('content/js/nativePlayerColor.js');
    pass(
      'knife C color owns opaque/href/spec',
      /function isOpaqueCssColor/.test(colorJs)
        && /#bbc7a4/.test(colorJs)
        && /function specPaintHex/.test(colorJs)
        && !/function isOpaqueCssColor/.test(attachJs)
        && !/function specPaintHex/.test(attachJs)
    );
  }
  if (knifeOn('D') || closed) {
    const glJs = read('content/js/nativePlayerGl.js');
    pass(
      'knife D gl owns plugins',
      /function glBgPlugin/.test(glJs)
        && /TenonRailGlBg/.test(glJs)
        && /function nativeActiveBgPlugin/.test(glJs)
        && /function punchNativeGlPaint/.test(glJs)
        && !/function glBgPlugin/.test(attachJs)
        && !/function nativeActiveBgPlugin/.test(attachJs)
    );
  }
  if (knifeOn('E') || closed) {
    const modeJs = read('content/js/nativePlayerMode.js');
    pass(
      'knife E mode owns surface/orient',
      /function nativeModeSpec/.test(modeJs)
        && /key === 'minimal'/.test(modeJs)
        && /function syncNativePlayerUiForMode/.test(modeJs)
        && /function reportModeSurface/.test(modeJs)
        && /kind \|\| 'layout'/.test(modeJs)
        && !/function syncNativePlayerUiForMode/.test(attachJs)
        && !/function reportModeSurface/.test(attachJs)
        && !/function nativeChromeState/.test(attachJs)
    );
  }
  if (knifeOn('F') || closed) {
    const pushJs = read('content/js/nativePlayerPush.js');
    pass(
      'knife F push owns update/loop',
      /function updateNativePlayerUi/.test(pushJs)
        && /function pushNativeLoop/.test(pushJs)
        && /plug\.updateTrack\(fields\)/.test(pushJs)
        && !/function updateNativePlayerUi/.test(attachJs)
        && !/function pushNativeLoop/.test(attachJs)
        && !/function pushNativePlayerUiAfterCover/.test(attachJs)
    );
  }
  if (knifeOn('G') || closed) {
    const cuesJs = read('content/js/nativePlayerCues.js');
    pass(
      'knife G cues owns lyric pref/accept',
      /function nativeLyricPref/.test(cuesJs)
        && /function reportNativeLyricsAccept/.test(cuesJs)
        && /'native-lyrics\.' \+ \(phase/.test(cuesJs)
        && /function verifyNativeLyricsDrawn/.test(cuesJs)
        && !/function nativeLyricPref/.test(attachJs)
        && !/function reportNativeLyricsAccept/.test(attachJs)
        && !/function verifyNativeLyricsDrawn/.test(attachJs)
    );
  }
  if (knifeOn('H') || closed) {
    const closeJs = read('content/js/nativePlayerClose.js');
    pass(
      'knife H close owns open helpers',
      /function prepareNativePlayerOpen/.test(closeJs)
        && /function setNativePlayerUiSuspended/.test(closeJs)
        && /function overlayCapable/.test(closeJs)
        && /function stopNativeAmbient/.test(closeJs)
        && /keepWeb/.test(closeJs)
        && !/function prepareNativePlayerOpen/.test(attachJs)
        && !/function setNativePlayerUiSuspended/.test(attachJs)
        && !/function overlayCapable/.test(attachJs)
        && !/function stopNativeAmbient/.test(attachJs)
    );
  }

  if (knifeOn('J') || closed) {
    pass('knife J attach has no leftover biz fn', /function runAttach\(/.test(attachJs) && !attachHasBizFns(attachJs));
    pass(
      'knife J leftovers live in clusters',
      /function setNativePlayerUiHostClass/.test(host)
        && /function isOpaqueCssColor/.test(read('content/js/nativePlayerColor.js'))
        && /function glBgPlugin/.test(read('content/js/nativePlayerGl.js'))
        && /function updateNativePlayerUi/.test(read('content/js/nativePlayerPush.js'))
        && /function nativeLyricPref/.test(read('content/js/nativePlayerCues.js'))
        && /function leaveNativeSurface/.test(read('content/js/nativePlayerClose.js'))
        && /function nativeToast/.test(read('content/js/nativePlayerClose.js'))
        && /keepWeb/.test(read('content/js/nativePlayerClose.js'))
    );
  }

  if (knifeOn('K') || closed) {
    pass(
      'knife K queue on state',
      /static void setQueue\(String queueJson/.test(state)
        && !/static void setQueue\(String queueJson/.test(clock)
    );
  }
  const lifeOwnsSheet = /static void playSheetIn\(View \w+, boolean \w+, int \w+\)/.test(life)
    && /playSheetIn\(overlay, miniExpand, generation\);/.test(life);
  if (knifeOn('L') || closed) {
    pass(
      'knife L sheet toast on life',
      lifeOwnsSheet && /static void toast\(String msg\)/.test(life)
        && /SHEET_MS/.test(life)
        && !/static void playSheetIn\(/.test(clock)
        && !/void toast\(String msg\)/.test(clock)
    );
  }
  if (knifeOn('M') || closed) {
    pass(
      'knife M back on life',
      /static void ensureBack\(Activity/.test(life)
        && !/static void ensureBack\(Activity/.test(clock)
        && !/Clock\.ensureBack/.test(life)
    );
  }
  if (knifeOn('N') || closed) {
    const bindChrome = clock.match(/static void bindChrome\(\) \{[\s\S]*?\n    \}/);
    pass(
      'knife N clock face in BIND_ROWS',
      !!bindChrome
        && /for\s*\(/.test(bindChrome[0])
        && !/titleView\.setText/.test(bindChrome[0])
        && /BIND_ROWS/.test(clock)
    );
  }
  if (knifeOn('O') || closed) {
    pass(
      'knife O clock only pulse family',
      !/static void setLoopLabel\(/.test(clock)
        && !/static boolean noteLyricTouch\(/.test(clock)
        && !/static void revealLockBtn\(\)/.test(clock)
    );
  }
  if (knifeOn('P') || closed) {
    pass(
      'knife P study pins leave action',
      !/static void pinCloudStudy\(\)/.test(action)
        && !/static void pinCloudMyRead\(\)/.test(action)
        && /static void pinCloudStudy\(\)/.test(studyPart)
    );
  }
  pass(
    'long lyric hides study',
    cssRules(read('content/css/content-app.css')).has('body.portrait-long-mode #full-btn-study',{display:'none'},'')
      && /chromeLayout\(\)\) && !SdyPlayerState\.lyricLong/.test(studyPart)
  );
  if (knifeOn('S') || closed) {
    pass(
      'knife S sleep pin on loop sleep',
      !/static void pinCloudSleep\(\)/.test(chrome)
        && /static void pinCloudSleep\(\)/.test(sleep)
    );
  }
  if (knifeOn('T') || closed) {
    const fx = read('mobile/android/app/src/main/java/com/your-project/app/SdyFxChrome.java');
    pass(
      'knife T fx pin owner',
      !!fx && /static void pinShortFxRow\(\)/.test(fx) && !/static void pinShortFxRow\(\)/.test(action)
    );
  }
  if (knifeOn('U') || closed) {
    pass(
      'knife U session shell fields',
      !/CHROME_TEXT_IDS/.test(session)
        && !/static final int SHEET_MS/.test(session)
        && /CHROME_TEXT_IDS/.test(chrome)
    );
  }
  if (knifeOn('V') || closed) {
    pass(
      'knife V color parse leaves host',
      !/static int parseRgb\(/.test(glHost)
        && /static int parseRgb\(/.test(coverHex)
        && /onDrawFrame/.test(renderer)
    );
  }
  if (knifeOn('Q') || closed) {
    pass(
      'knife Q excellence drops line-cap stuffing',
      !/lineCount\(attachNow\) <= 180/.test(excellenceGate)
        && !/lineCount\(lifeN\) <= 300/.test(excellenceGate)
        && !/lineCount\(clockNow\) <= 350/.test(excellenceGate)
        && !/lineCount\(glHost\) <= 450/.test(excellenceGate)
    );
    pass(
      'knife Q feel reads clock pulse',
      /Choreographer/.test(feelGate)
        && !/postDelayed\(this, 500\)/.test(clock)
        && /SdyNativePlayerClock\.java/.test(feelGate)
    );
  }
  if (knifeOn('Y') || closed) {
    const sheet = read('content/js/nativePlayerAcceptSheet.js');
    pass(
      'knife Y sheet file only sheet settles',
      /function settleNativeSheetAccept/.test(sheet)
        && /function settleNativeSheetReleaseAccept/.test(sheet)
        && !/function settleNativeLyricsAccept/.test(sheet)
        && !/function settleNativeSeekColorAccept/.test(sheet)
    );
  }
  if (knifeOn('Z') || closed) {
    pass(
      'knife Z cloud file no fog jank',
      !/function settleNativeFogJankAccept/.test(read('content/js/nativePlayerAcceptCloud.js'))
        && !/function settleNativeGlBgAccept/.test(read('content/js/nativePlayerAcceptCloud.js'))
    );
  }
  if (knifeOn('AA') || closed) {
    const exp = read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiExport.java');
    pass(
      'knife AA plugin forwards export',
      !!exp
        && /shareToWeChat/.test(exp)
        && /@CapacitorPlugin\(name = "TenonRailPlayerUi"\)/.test(plugin)
        && !/FileProvider/.test(plugin)
    );
  }
  if (knifeOn('AE') || closed) {
    pass(
      'knife AE ambient and probe dispatch',
      /SdyAmbientAudio\.pluginToggle/.test(plugin)
        && /SdyAmbientAudio\.pluginStop/.test(plugin)
        && !/SdyAmbientAudio\.toggle\(getContext\(\)/.test(plugin)
        && /SdyPlayerProbe\.fill\(out, kind, hits\)/.test(plugin)
        && !/private static void putLayout\(/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java'))
        && /static void put\(JSObject out, boolean hits\)/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLayout.java'))
    );
  }
  if (knifeOn('AB') || closed) {
    const curve = path.join(baseFor(repoRoot(), 'scripts', 'tenonrail-native-perf-curve.cjs'), 'scripts', 'tenonrail-native-perf-curve.cjs');
    const allow = read('regression/local/accept-sample-allow.json');
    const fixture = JSON.parse(read('regression/local/native-perf-curve-fixture.json') || '{}');
    const curveMod = require(curve);
    const pts = curveMod.pointsFromDump(fixture);
    pass(
      'knife AB perf curve and sample',
      fs.existsSync(curve)
        && /native-perf\.tick/.test(allow)
        && /native-perf\.tick/.test(host)
        && pts.length >= 3
        && !/native-perf\.tick/.test(clock)
        && !/acceptOnce/.test(clock)
    );
  }
  if (knifeOn('AC') || closed) {
    const closeJs = read('content/js/nativePlayerClose.js');
    pass(
      'knife AC close bind not mixed with sheet chrome',
      /function bindNativePlayerUiClosed\(/.test(closeJs)
        && !/function markNativeSheetOutChrome\(/.test(closeJs)
    );
  }
  if (knifeOn('AD') || closed) {
    pass(
      'knife AD accept chrome file no fx pin',
      !/function settleNativeFxPinAccept/.test(read('content/js/nativePlayerAcceptChrome.js'))
    );
  }
  if (knifeOn('AF') || closed) {
    pass(
      'knife AF attach registry',
      /ATTACH_MODS/.test(attachJs)
        && /for\s*\(/.test(attachJs)
        && /TenonRailNativePlayerGl/.test(attachJs)
        && /TenonRailNativePlayerColor/.test(attachJs)
        && /TenonRailNativePlayerHost/.test(attachJs)
        && /TenonRailNativePlayerSleep/.test(attachJs)
        && /TenonRailNativePlayerMode/.test(attachJs)
        && /TenonRailNativePlayerTrack/.test(attachJs)
        && /TenonRailNativePlayerCloud/.test(attachJs)
        && /TenonRailNativePlayerOpen/.test(attachJs)
        && /TenonRailNativePlayerCues/.test(attachJs)
        && /TenonRailNativePlayerWebSheet/.test(attachJs)
        && /TenonRailNativePlayerSheet/.test(attachJs)
        && /TenonRailNativePlayerFx/.test(attachJs)
        && /TenonRailNativePlayerClose/.test(attachJs)
        && /TenonRailNativePlayerCloseChrome/.test(attachJs)
        && /TenonRailNativePlayerCloseAction/.test(attachJs)
        && /TenonRailNativePlayerPush/.test(attachJs)
        && /TenonRailNativePlayerAction/.test(attachJs)
        && /TenonRailNativePlayerGeom/.test(attachJs)
        && !/function oprop\(/.test(attachJs)
        && !/function clprop\(/.test(attachJs)
    );
  }
  if (knifeOn('AG') || closed) {
    pass(
      'knife AG old reasons stay',
      /not-native/.test(enterJs) && /no-plugin/.test(enterJs) && /no-track/.test(enterJs) && /open-failed/.test(enterJs)
        && /no-open-fn/.test(openJs) && /closed-during-open/.test(openJs)
    );
  }
  if (knifeOn('AH') || closed) {
    pass(
      'knife AH choreographer not 500 poll',
      /Choreographer/.test(clock)
        && !/postDelayed\(this, 500\)/.test(clock)
        && /startPositionPulse/.test(clock)
    );
  }
  if (knifeOn('AI') || closed) {
    const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
    pass(
      'knife AI engine no tee in file',
      !/TeeAudioProcessor/.test(eng)
        && !/setHandleAudioBecomingNoisy/.test(eng)
        && /SdyEngineTee\.renderersFactory/.test(eng)
        && /SdyEngineFocus\.apply/.test(eng)
        && /class SdyEngineTee/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineTee.java'))
        && /class SdyEngineFocus/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineFocus.java'))
    );
  }
  if (knifeOn('AJ') || closed) {
    const svc = read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java');
    const notif = read('mobile/android/app/src/main/java/com/your-project/app/SdyMediaNotification.java');
    pass(
      'knife AJ notif owner',
      !!notif && /buildCompactViews/.test(notif) && !/buildCompactViews\(/.test(svc) && !/SeekBar/.test(notif)
    );
  }
  if (knifeOn('X') || closed) {
    const pulse = clock.match(/positionPulse = new Choreographer\.FrameCallback\(\) \{[\s\S]*?\n    \};/)
      || clock.match(/positionPulse = new Runnable\(\) \{[\s\S]*?\n    \};/);
    const pulseClock = clock.match(/static void pulseClock\(\) \{[\s\S]*?\n    \}/);
    const body = String(pulse && pulse[0] || '') + String(pulseClock && pulseClock[0] || '');
    pass(
      'knife X pulse stays lean',
      /Choreographer/.test(clock)
        && !/acceptOnce/.test(body)
        && !/new Handler\(/.test(body)
        && !/SdyGlBgHost\./.test(body)
    );
  }

  if (closed) {
    const sheet = read('content/js/nativePlayerAcceptSheet.js');
    const cloudAcc = read('content/js/nativePlayerAcceptCloud.js');
    const closeJs = read('content/js/nativePlayerClose.js');
    const accChrome = read('content/js/nativePlayerAcceptChrome.js');
    const exp = read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiExport.java');
    const liveDump = JSON.parse(read('regression/local/native-perf-curve-live.json') || '{}');
    const curveMod = require(path.join(baseFor(repoRoot(), 'scripts', 'tenonrail-native-perf-curve.cjs'), 'scripts', 'tenonrail-native-perf-curve.cjs'));
    const livePts = curveMod.pointsFromDump(liveDump);
    pass(
      'closed owners complete',
      !/function runAttach\(host, globalArg\)/.test(openJs)
        && /function runAttach\(/.test(attachJs)
        && !attachHasBizFns(attachJs)
        && /static void setQueue\(String queueJson/.test(state)
        && !/static void setQueue\(String queueJson/.test(clock)
        && lifeOwnsSheet
        && /static void ensureBack\(Activity/.test(life)
        && !/static void pinCloudSleep\(\)/.test(chrome)
        && !/static int parseRgb\(/.test(glHost)
    );
    pass(
      'closed live curve sample',
      livePts.length >= 3
        && /native-ui\.handoff|native-perf\.tick|native-fog\.jank/.test(JSON.stringify(liveDump))
    );
    pass(
      'closed accept sheet split',
      /function settleNativeSheetAccept/.test(sheet)
        && !/function settleNativeLyricsAccept/.test(sheet)
    );
    pass(
      'closed accept cloud split',
      !/function settleNativeFogJankAccept/.test(cloudAcc)
    );
    pass(
      'closed plugin export',
      /class PlayerUiExport/.test(exp)
        && !/FileProvider/.test(plugin)
    );
    pass(
      'closed close bind split',
      /function bindNativePlayerUiClosed\(/.test(closeJs)
        && !/function markNativeSheetOutChrome\(/.test(closeJs)
    );
    pass(
      'closed accept chrome split',
      !/function settleNativeFxPinAccept/.test(accChrome)
    );
    pass(
      'closed W extend tables',
      /ACTION_CLICK_ROWS/.test(action)
        && /KIND_ROWS/.test(chrome)
        && !attachHasBizFns(attachJs)
    );
  }

  return { name: 'native-page-home', ok, lines };
}

module.exports = { name: 'native-page-home', run };
