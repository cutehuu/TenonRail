const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';
const cssRules = require('../lib/css-rules.cjs');
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { isOtaHeavyAsset, buildNativeOtaManifest } = require('../../scripts/mobile-native-ota-index.cjs');
/* L2 译闸：isOtaHeavyAsset buildNativeOtaManifest store-only stripped
   防：字体被当成可热更成员（热更清单里没有字体，换字体只能随壳走）
   防：服务端源码文件被塞进热更清单
   记一笔真相：splash-pack 白名单保留的开屏动图是故意进包的，整包 16MB 的量级就来自它们
   !/"path":\s*"fonts\//
   !/"path":\s*"[^"]+\.php"/
*/

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

function readNativeRuntime(root) {
  const dir = path.join(baseFor(root, 'content/js/native'), 'content', 'js', 'native');
  const parts = fs.readdirSync(dir).filter((n) => n.endsWith('.js')).sort().map((n) => {
    return fs.readFileSync(path.join(dir, n), 'utf8');
  });
  parts.push(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailNativeApp.js'), 'content', 'js', 'tenonrailNativeApp.js'), 'utf8'));
  return parts.join('\n');
}

function hasZhuokai(files) {
  return (files || []).some((f) => /zhuokai|xuandong|dakai/i.test(String((f && (f.path || f.name)) || f || '')));
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;

  function fail(msg) {
    ok = false;
    lines.push('[FAIL] ' + msg);
  }
  function pass(msg, cond) {
    if (arguments.length > 1 && !cond) { fail(msg); return; }
    lines.push('[OK] ' + msg);
  }

  /* 反锁：热更清单里不许出现字体与服务端文件（字体只随壳走；.php 进清单等于把源码发出去）。
     开屏动图里被 splash-pack 白名单保留的几张是故意进包的，16MB 整包量级就来自它们，不设反锁。 */
  const manifestText = JSON.stringify((buildNativeOtaManifest(path.join(root, 'mobile', 'www', 'app', 'tenonrail')) || {}).files || []);
  pass('L2 forbid 字体成员进热更清单', !/"path":\s*"fonts\//.test(manifestText));
  pass('L2 forbid 服务端源码成员进热更清单', !/"path":\s*"[^"]+\.php"/.test(manifestText));

  if (fs.existsSync(path.join(baseFor(root, 'content/chazuo-assets/images/hetang.gif'), 'content/chazuo-assets/images/hetang.gif'))) {
    fail('hetang.gif must not ship in content (store pond)');
  } else {
    pass('hetang.gif is store-only');
  }
  if (fs.existsSync(path.join(baseFor(root, 'content/chazuo-assets/images/bilu.jpg'), 'content/chazuo-assets/images/bilu.jpg'))) {
    fail('bilu.jpg must not ship in content (store fireplace)');
  } else {
    pass('bilu.jpg is store-only');
  }
  if (fs.existsSync(path.join(baseFor(root, 'content/chazuo-assets/images/volumetric-cloud.gif'), 'content/chazuo-assets/images/volumetric-cloud.gif'))) {
    fail('volumetric-cloud.gif must not ship in content');
  } else {
    pass('volumetric-cloud.gif stripped');
  }
  if (!isOtaHeavyAsset({ path: 'fonts/zhuokai.ttf', size: 9917076 })) {
    fail('isOtaHeavyAsset must treat fonts/zhuokai.ttf as heavy');
  } else {
    pass('isOtaHeavyAsset skips fonts/zhuokai.ttf');
  }
  if (!isOtaHeavyAsset({ path: 'fonts/dakai.ttf', size: 5223120 })) {
    fail('isOtaHeavyAsset must treat fonts/dakai.ttf as heavy');
  } else {
    pass('isOtaHeavyAsset skips fonts/dakai.ttf');
  }
  if (!isOtaHeavyAsset({ path: 'fonts/XuandongKaishu.otf', size: 8149348 })) {
    fail('isOtaHeavyAsset must treat fonts/XuandongKaishu.otf as heavy');
  } else {
    pass('isOtaHeavyAsset skips fonts/XuandongKaishu.otf');
  }
  if (isOtaHeavyAsset({ path: 'vendor/fontawesome/webfonts/fa-solid-900.ttf', size: 200000 })) {
    fail('Font Awesome ttf under vendor/ must stay in OTA');
  } else {
    pass('vendor Font Awesome ttf is not treated as heavy');
  }

  const apkDakai = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'assets', 'public', 'app', 'tenonrail', 'fonts', 'dakai.ttf');
  if (fs.existsSync(apkDakai)) {
    fail('dakai.ttf must not ship in APK (download on pick)');
  } else {
    pass('dakai.ttf is not in the APK bundle');
  }
  const apkXuan = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'assets', 'XuandongKaishu.otf');
  if (fs.existsSync(apkXuan)) {
    fail('XuandongKaishu.otf must not ship in APK (download with wave)');
  } else {
    pass('XuandongKaishu.otf is not in the APK assets root');
  }

  const bundle = path.join(root, 'mobile', 'www', 'app', 'tenonrail');
  if (!fs.existsSync(bundle)) {
    fail('missing mobile/www/app/tenonrail');
  } else {
    const manifest = buildNativeOtaManifest(bundle, { app: 'tenonrail' });
    if (hasZhuokai(manifest.files)) {
      fail('OTA index from APK bundle still lists zhuokai');
    } else {
      pass('APK bundle OTA index has no zhuokai (' + (manifest.files || []).length + ' files)');
    }
  }

  const published = path.join(root, 'app', 'mobile', 'native', 'manifest.json');
  if (fs.existsSync(published)) {
    try {
      const j = JSON.parse(fs.readFileSync(published, 'utf8'));
      if (hasZhuokai(j.files)) fail('app/mobile/native/manifest.json still lists zhuokai');
      else pass('published native manifest has no zhuokai');
    } catch (e) {
      fail('cannot parse app/mobile/native/manifest.json');
    }
  } else {
    lines.push('[INFO] no published native manifest on disk (ok before first publish)');
  }

  const exportSrc = read(root, 'scripts/content-export-html.cjs');
  if (!exportSrc || !/enabled:\s*false/.test(exportSrc)) {
    fail('content-export-html.cjs must set Native SW enabled: false');
  } else {
    pass('Native export disables Service Worker');
  }

  const otaClient = read(root, 'mobile/www/tenonrailNativeOta.js');
  if (!otaClient || !/function isOtaHeavyAsset/.test(otaClient) || !/bootFast/.test(otaClient) || !/hotUpdate/.test(otaClient)) {
    fail('tenonrailNativeOta.js missing isOtaHeavyAsset / bootFast / hotUpdate');
  } else if (!/function persistBackgroundHotError/.test(otaClient) || !/isNetworkFetchError\(err\)/.test(otaClient)) {
    fail('OTA background fetch abort/Failed to fetch must not be recorded as OTA failure');
  } else if (!/repairGhostAppliedRevision/.test(otaClient) || !/skipOtaUseLocal/.test(otaClient) || !/noop-diff-bundled/.test(otaClient)) {
    fail('OTA must repair ghost applied rev and not claim OTA applied without files');
  } else if (
    /Promise\.resolve\(otaManifest\)/.test(otaClient)
    || !/never treat ota-manifest as APK bundled index/.test(otaClient)
    || !/otaRev >= bundledRev/.test(otaClient)
  ) {
    fail('cold start must not treat ota-manifest as APK index (would reopen old bundled UI)');
  } else if (!/OTA_DOWNLOAD_CONCURRENCY/.test(otaClient) || !/function downloadTodoParallel/.test(otaClient)) {
    fail('OTA downloads must run in parallel (downloadTodoParallel)');
  } else {
    pass('OTA client keeps timeout/cache/heavy-skip APIs');
    pass('OTA network abort is not recorded as failure');
    pass('OTA ghost applied revision is repaired before skip-local');
    pass('OTA cold start prefers current dir over APK when ota-manifest exists');
    pass('OTA downloads are parallelized');
  }

  const unpack = read(root, 'scripts/upload-native-deploy-fast.cjs');
  if (!unpack || !/withUnpackIpAutoHeal/.test(unpack)) {
    fail('upload-native-deploy-fast.cjs must auto-heal unpack IP denials');
  } else {
    pass('unpack IP auto-heal wired');
  }

  const otaApp = readNativeRuntime(root);
  const cycleSrc = read(root, 'content/js/tenonrailCycleTable.js');
  const otaStay = read(root, 'content/js/tenonrailShellOtaStay.js');
  const apkGateJs = read(root, 'content/js/tenonrailApkGate.js') || '';
  const apkSrc = String(otaApp || '') + apkGateJs;
  const stageFn = otaApp && otaApp.match(/function applyOtaDiskStay[\s\S]*?function stageOtaHotReload[\s\S]*?function hideOtaRefreshBanner/);
  if (
    !otaApp ||
    !/showOtaErrorBanner/.test(otaApp) ||
    !/function applyOtaDiskStay/.test(otaApp) ||
    !/accept\('ota\.stay'/.test(otaStay)
  ) {
    fail('OTA must apply on disk and stay; errors must surface without remount');
  } else if (
    /function applyOtaHotReload/.test(otaApp)
    || /holdSplashForEntry/.test(otaApp)
    || /sameOtaDir/.test(otaApp)
    || /accept\('ota\.reload'/.test(otaApp)
    || /accept\('ota\.replace'/.test(otaApp)
    || /targetOta && !onOta/.test(otaApp)
  ) {
    fail('OTA must not remount after first content entry (no replace/reload/hold-splash doors)');
  } else if (!/function isRunningFromOtaDir/.test(otaApp) || !/force: true/.test(otaApp)) {
    fail('OTA disk check on resume / 2.5s still required; must not remount');
  } else if (
    /#tenonrail_ota=/.test(otaApp)
    || /searchParams\.set\('_sdy_ota'/.test(otaApp)
    || !/split\('#'\)\[0\]\.split\('\?'\)\[0\]/.test(otaApp)
  ) {
    fail('OTA / engine URL strip must stay naked (query/hash causes #BAD66F green screen)');
  } else if (
    !/function toAbsoluteAppEntryUrl/.test(otaApp)
    || !/origin \+ '\/' \+ String\(url\)/.test(otaApp)
    || !/if \(global\.document && !global\.document\.hidden\)/.test(otaApp)
  ) {
    fail('relative OTA entry must stay origin-absolute; login keyboard must not count as background');
  } else if (
    !stageFn
    || /showOtaRefreshBanner/.test(stageFn[0])
    || /scheduleOtaHotReload/.test(stageFn[0])
    || /location\.replace/.test(stageFn[0])
    || /location\.reload/.test(stageFn[0])
  ) {
    fail('OTA success must stay on the current page; no click-to-refresh remount');
  } else if (
    !/__SDY_ON_OTA_BACKGROUND_READY__/.test(otaApp)
    || !/tenonrail-ota-background-ready/.test(otaApp)
    || !/consumePendingBackgroundHot/.test(otaApp)
  ) {
    fail('bootFast background OTA must still write disk and notify; must not remount');
  } else if (
    !/__SDY_OTA_POLL_BOUND__/.test(otaApp)
  ) {
    fail('OTA poll must remain so disk updates keep happening');
  } else if (
    !/function markStalePageReload/.test(otaClient)
    || !/localRevisionMax\(appliedRev, bundled, otaManifest\)/.test(otaClient)
  ) {
    fail('OTA client must keep markStalePageReload as a no-op stay hook');
  } else if (
    !/hydrateOtaRevisionFromMeta/.test(otaApp)
    || /otaRev < bundledRev/.test(otaClient)
  ) {
    fail('cold start must pick local entry once; do not block bootFast on new APK vs old disk OTA');
    } else if (
    !/showApkRequiredPrompt/.test(apkSrc)
    || !/version_tenonrail\.php/.test(apkSrc)
    || !/apkGate\.required/.test(apkSrc)
    || !/openExternalUrl\(/.test(apkSrc)
    || !/resolveApkRequired\(\{\s*force:\s*true\s*\}\)/.test(apkSrc)
    || !/function promptApkIfRequired/.test(apkSrc)
    /* 2026-10-23 环 P 把周期数字收进 `content/js/tenonrailCycleTable.js`，native-ota.js 里不再有 `, 30000)` 这一形。
       判据不放宽，改成同时核两件事：这条 30 秒提示仍在（表里 `ota.apkPrompt: 30000`）＋该文件确实向表注册了这个 key。
       这是改锁不绕闸：把裸字面换成"周期与注册各自有据"。 */
    || !/every\('ota\.apkPrompt'/.test(otaApp)
    || !/'ota\.apkPrompt': 30000,/.test(cycleSrc)
    /* 2026-11-14 升级判定拆分：required 收窄为「低于最低可用壳」，optional 承接「有新版本」。
       断言同步要求两条同时在场（原断言只验一条 required），约束更强。 */
    || !/apkGate\.required = !!\(local > 0 && minSup > 0 && local < minSup\)/.test(apkSrc)
    || !/apkGate\.optional = !!\(local > 0 && latest > local && !apkGate\.required\)/.test(apkSrc)
    || !/function settleApkGateAccept/.test(apkSrc)
  ) {
    fail('when APK version_code is higher, re-check on poll/resume and prompt download (do not cache first miss)');
  } else {
    pass('OTA applies on disk and does not remount the content page');
    pass('OTA capacitor file URLs stay naked');
    pass('OTA success has no click-to-refresh remount');
    pass('OTA background-ready writes disk only');
  }

  const exportHtml = read(root, 'scripts/content-export-html.cjs');
  if (
    !exportHtml
    || !/function nativeAssetUrl/.test(exportHtml)
    || /tenonrail-app-config\.js\?v='/.test(exportHtml)
    || /all\.min\.css\?v=' \+ faVer/.test(exportHtml)
  ) {
    fail('native index export must not put ?v= on scripts/css (Capacitor file URL)');
  } else {
    pass('native index export omits ?v= on Capacitor assets');
  }

  const nativeAppJs = readNativeRuntime(root);
  if (
    !nativeAppJs
    || !/function withNativeSafeCacheBust/.test(nativeAppJs)
    || /loadScriptOnce\(url \+ \(url\.indexOf\('\?'\)/.test(nativeAppJs)
  ) {
    fail('native dynamic script loader must not append ?v= on Capacitor URLs');
  } else {
    pass('native dynamic script loader omits ?v= on Capacitor URLs');
  }

  const buildInfo = read(root, 'content/js/tenonrailAppBuildInfo.js');
  if (
    !buildInfo ||
    !/function shouldShowOtaFailure/.test(buildInfo) ||
    !/failed to fetch/i.test(buildInfo) ||
    !/source === 'ota'/.test(buildInfo)
  ) {
    fail('build info must hide OTA false positives and not treat APK page as OTA rev');
  } else {
    pass('build info hides OTA network false positives');
  }
  if (!buildInfo || !/tenonrail-engine-flag-btn/.test(buildInfo) || !/setNativeEngineFlag/.test(buildInfo)) {
    fail('personal center must expose native engine on/off (B1b, no console)');
  } else if (/tenonrail-engine-probe-btn/.test(buildInfo) || /engineProbe/.test(buildInfo) || /探测原声/.test(buildInfo)) {
    fail('personal center must not keep the retired engine probe button');
  } else if (/探测原声|tenonrail-engine-probe-btn/.test(require('../lib/index-src.cjs').bundle() || '')) {
    fail('profile markup must not keep the retired engine probe button');
  } else {
    pass('B1b native engine flag is tappable in personal center');
    pass('B1a engine probe button removed');
  }

  const playerCore = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read(root, 'content/player-shell/' + n + '.js'); }).join('\n');
  if (
    !playerCore ||
    !/_isSignedUrlStale/.test(playerCore) ||
    !/TenonRailPlayback/.test(playerCore)
  ) {
    fail('playerCore must check signed URL expiry and start MediaPlaybackService');
  } else if (
    !/_onTrackEnded/.test(playerCore) ||
    !/getLoopMode/.test(playerCore) ||
    !/tenonrail_loop_mode_v1/.test(playerCore) ||
    /audio\.loop\s*=/.test(playerCore)
  ) {
    fail('playerCore must implement list/single/once loop without audio.loop');
  } else if (
    !/_loadNative/.test(playerCore) ||
    !/_nativePlaying/.test(playerCore) ||
    !/tenonrail_native_engine_v1/.test(playerCore) ||
    !/_pendingNativeSeek/.test(playerCore) ||
    !/PlayerCore\.prototype\.pause/.test(playerCore) ||
    !/U\.isWaveVisualMode\(\) && track\._audioProxyUrl && !U\.isOfflinePlayUrl\(url\)/.test(playerCore) ||
    !/!isNativeEngineFlagOn\(\)/.test(playerCore)
  ) {
    fail('playerCore B1b must route native engine via shadow state and flag');
  } else if (/function stripHtmlAudio[\s\S]*?function withStreamFlag/.test(playerCore)
    && (playerCore.match(/function stripHtmlAudio[\s\S]*?function withStreamFlag/) || [''])[0].indexOf('audio.load(') !== -1) {
    fail('stripHtmlAudio must not call audio.load() on empty src (WebView process crash)');
  } else if (!/this\.emit\('trackchange', track\);\s*\r?\n\s*return this\._resolvePlayUrl/.test(playerCore)) {
    fail('playerCore.load must emit trackchange before waiting for get_audio');
  } else if (/return \/OSSAccessKeyId\|Expires=\/i\.test\(src\)/.test(playerCore)) {
    fail('native signed URL without expiresAt must not be treated as always stale');
  } else if (
    !/if \(this\._nativePlaying\) \{\s*this\.pause\(\);/.test(playerCore)
    || !/typeof plug\.pause !== 'function'/.test(playerCore)
  ) {
    fail('native toggle must pause without reloading; load must pause engine when switching tracks');
    } else if (
      !/_reloadNativeFreshUrl/.test(playerCore)
      || !/autoplay: shouldPlay/.test(playerCore)
      || !/_wantPlaying/.test(playerCore)
      || !/_haltIfNotWanted/.test(playerCore)
      || !/_onAppForeground/.test(playerCore)
      || !/resumeIfWanted/.test(playerCore)
      || !/_bindNativePluginListeners/.test(playerCore)
      || !/engineError/.test(playerCore)
    ) {
      fail('playerCore B1c must refresh stale signed URLs and bind engine error/ended listeners');
    } else if (
      !/engineSkip/.test(playerCore)
      || !/_setNativeQueueLive/.test(playerCore)
      || !/coverUrl:/.test(playerCore)
      || !/engineFavorite/.test(playerCore)
      || !/syncNativeChrome/.test(playerCore)
    ) {
      fail('playerCore B2 must bind engineSkip/favorite, setQueueLive, and pass cover/artist');
    } else {
    pass('playerCore signed-URL expiry + playback keep-alive');
    pass('playerCore loop modes list/single/once');
    pass('playerCore B1b native engine shadow state');
    pass('stripHtmlAudio does not audio.load() empty src');
    pass('native pause/switch does not treat OSS URL as always stale');
    pass('playerCore B1c stale refresh + engine listeners');
    pass('playerCore B2 engineSkip + queueLive + coverUrl');
  }

  const sleepTimer = read(root, 'content/player-shell/sleepTimer.js');
  const versionPhp = versionJsText(root);
  if (
    !sleepTimer ||
    !/tenonrail_sleep_ends_at_v1/.test(sleepTimer) ||
    !/已停止播放/.test(sleepTimer) ||
    !/core\.pause/.test(sleepTimer) ||
    !/sleep-timer-menu/.test(sleepTimer) ||
    !/自定义/.test(sleepTimer) ||
    !versionPhp ||
    !/player-shell\/sleepTimer\.js/.test(versionPhp)
  ) {
    fail('sleep timer must use endsAt deadline, pause on expire, and be in version.php');
  } else {
    pass('sleep timer deadline + version.php');
  }

  const divineMgr = read(root, 'content/js/divineModeEarlyInit/mixins/track-listener.js');
  /* 判据是「取到 core 并监听播放态」，不是「必须写成 window.SdyPlayerCore.getCore」。
     M4 把取法换成门牌（coreFacade.getCore()）后，锁全名会把合规改动判成红（2026-11-16z 实测）。 */
  if (!divineMgr || !/\.getCore\(/.test(divineMgr) || !/handlePlaybackStateChange\(\!\!playing\)/.test(divineMgr)) {
    fail('divine long-lyrics buttons must listen to PlayerCore playstate');
  } else {
    pass('divine handlePlaybackStateChange listens to PlayerCore');
  }

  const modeRegistry = read(root, 'content/player-shell/mode/playerModeRegistry.js');
  const immersiveModes = read(root, 'content/player-shell/mode/immersivePlayerModes.js');
  const chazuoBridge = read(root, 'content/player-shell/mode/chazuoDivineBridge.js');
  const versionPhpModes = versionJsText(root);
  const versionPhpRaw = read(root, 'content/version.php');
  const chazuoLoader = read(root, 'content/player-shell/mode/chazuoDivineLoader.js');
    if (
    !modeRegistry ||
    !/migrateModeId/.test(modeRegistry) ||
    !/id:\s*'color'/.test(modeRegistry) ||
    !/id:\s*'image'/.test(modeRegistry) ||
    !/IMMERSIVE_MODE_IDS/.test(modeRegistry) ||
    !versionPhpModes ||
    !/chazuoDivineBridge/.test(versionPhpModes) ||
    !/chazuoDivineLoader/.test(versionPhpModes) ||
    !/chazuoPluginRunner/.test(versionPhpModes) ||
    !/tenonrailChazuoAssetBase/.test(versionPhpModes) ||
    !/player-lyrics-chazuo/.test(versionPhpRaw) ||
    !immersiveModes ||
    !/id:\s*'starfield'/.test(immersiveModes) ||
    /id:\s*'divine'/.test(immersiveModes) ||
    !chazuoBridge ||
    !/SdyChazuoPluginRunner/.test(chazuoBridge) ||
    !chazuoLoader ||
    !/divineModeEarlyInit\.js/.test(chazuoLoader) ||
    !/DivineModeAutoInitDisabled/.test(chazuoLoader) ||
    /songduke\.com\/js\/divineModeEarlyInit/.test(chazuoLoader)
  ) {
    fail('player modes must use bundled chazuo divine stack (no remote /js load)');
  } else {
    pass('player modes color/image + bundled chazuo divine');
  }

  const lyricsPanel = lyricsPanelSrc.bundle(root);
  if (
    !lyricsPanel ||
    !/translationMode/.test(lyricsPanel) ||
    !/pinyinMode/.test(lyricsPanel)
  ) {
    fail('lyrics panel must persist pinyin/translation prefs');
  } else {
    pass('lyrics panel prefs persisted');
  }

  const focusTrap = read(root, 'content/js/loginModalFocusTrap.js');
  if (
    !focusTrap ||
    !/isSleepTimerUiOpen/.test(focusTrap) ||
    !/classList\.contains\('is-open'\)/.test(focusTrap)
  ) {
    fail('sleep timer modal inert must track is-open class, not display:block lag');
  } else {
    pass('sleep timer inert clears on menu close');
  }

  const contentApp = read(root, 'content/js/tenonrailPlayWork.js');
  if (!contentApp || !/String\(cur\.id\) === String\(workId\)/.test(contentApp)) {
    fail('playWork seek must match current track.id');
  } else if (!/\.seek\(t\)/.test(contentApp) || /el\.audio\.currentTime = t/.test(contentApp)) {
    fail('playWork progress restore must use PlayerCore.seek, not html audio');
  } else {
    pass('playWork progress seek is guarded by track.id');
    pass('playWork progress restore uses PlayerCore.seek');
  }

  const syncEngine = read(root, 'content/sync/syncEngine.js');
  if (
    !syncEngine ||
    !/function scheduleRetry/.test(syncEngine) ||
    !/outboxChain/.test(syncEngine) ||
    !/bindRetryLifecycle/.test(syncEngine)
  ) {
    fail('sync outbox must serialize writes and retry with backoff');
  } else {
    pass('sync outbox serial enqueue + retry');
  }

  const svc = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'MediaPlaybackService.java');
  const plug = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'PlaybackKeepAlivePlugin.java');
  const act = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'MainActivity.java');
  if (!fs.existsSync(svc) || !fs.existsSync(plug) || !fs.existsSync(act)) {
    fail('missing MediaPlaybackService / PlaybackKeepAlivePlugin');
  } else {
    const notifJava = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'SdyMediaNotification.java');
    const readyJava = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'SdyPluginReady.java');
    const queueJava = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'SdyEngineQueue.java');
    const nowJava = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'SdyEnginePrepareNow.java');
    const plugSrc = fs.readFileSync(plug, 'utf8')
      + '\n'
      + (fs.existsSync(readyJava) ? fs.readFileSync(readyJava, 'utf8') : '');
    const svcSrc = fs.readFileSync(svc, 'utf8')
      + '\n'
      + (fs.existsSync(notifJava) ? fs.readFileSync(notifJava, 'utf8') : '')
      + '\n'
      + (fs.existsSync(queueJava) ? fs.readFileSync(queueJava, 'utf8') : '')
      + '\n'
      + (fs.existsSync(nowJava) ? fs.readFileSync(nowJava, 'utf8') : '');
    const actSrc = fs.readFileSync(act, 'utf8');
    if (!/void prepare\(/.test(plugSrc) || !/ACTION_ENGINE_PREPARE/.test(svcSrc) || !/SdyNativePlayerEngine/.test(svcSrc)) {
      fail('MediaPlaybackService must host ExoPlayer engine (B1a prepare/play)');
    } else if (!/getMainLooper/.test(plugSrc)) {
      fail('plugin getState must read ExoPlayer on the main looper');
    } else if (!/sLaunching/.test(svcSrc) || !/PENDING/.test(svcSrc)) {
      fail('MediaPlaybackService must queue prepare/play/seek instead of a second startForegroundService');
    } else if (!/if \(sInstance != null\)[\s\S]*MAIN\.post[\s\S]*handleAction/.test(svcSrc)) {
      fail('live MediaPlaybackService must post handleAction, not a second startService/startForegroundService');
    } else if (!/setKeepAlive/.test(plugSrc) || !/put\("enabled"/.test(plugSrc) || !/engineError/.test(svcSrc)) {
      fail('plugin prepare/play must wait for ExoPlayer ready and expose enabled + engineError');
    } else if (!/playAndWait\([\s\S]*MAIN\.post/.test(svcSrc) || !/(attachWaiterNow|parkWaiter)/.test(svcSrc)) {
      fail('B1c ready-wait must read ExoPlayer on the main looper (same crash as getState off-thread)');
    } else if (!/ACTION_ENGINE_PREPARE[\s\S]*MAIN\.post[\s\S]*engine\.prepare/.test(svcSrc)) {
      fail('prepare must not build ExoPlayer inside onStartCommand (click-to-play crash)');
    } else if (/DecoratedMediaCustomViewStyle|SeekBar/.test(svcSrc)) {
      fail('Huawei SystemUI kills the app if notification RemoteViews contain SeekBar');
    } else if (/preferCustomNotificationLayout/.test(svcSrc)) {
      fail('notification layout must not branch by manufacturer');
    } else if (!/buildCompactViews/.test(svcSrc) || !/tenonrail_media_notification_compact/.test(svcSrc) || !/DecoratedCustomViewStyle/.test(svcSrc) || !/buildCustomMediaNotification/.test(svcSrc) || !/setCustomContentView/.test(svcSrc) || !/setCustomBigContentView/.test(svcSrc) || !/setCustomHeadsUpContentView/.test(svcSrc) || !/heartBitmap/.test(svcSrc) || !/setShowWhen\(false\)/.test(svcSrc) || !/setWhen\(0\)/.test(svcSrc)) {
      fail('all OEMs use custom compact+expanded notification (cover, progress, heart)');
    } else if (!/seekPending\(/.test(svcSrc) || !/tenonrail_notif_seek_0/.test(svcSrc) || !/bindProgressSeekHits/.test(svcSrc)) {
      fail('custom notification progress must bind tap-to-seek hit zones without SeekBar');
    } else if (!/playPauseBitmap/.test(svcSrc) || !/skipBitmap/.test(svcSrc) || /setImageViewResource\(\s*R\.id\.tenonrail_notif_play/.test(svcSrc)) {
      fail('transport buttons must be solid black bitmaps, not system ic_media gray outlines');
    } else if (!/buildSystemMediaNotification/.test(svcSrc) || !/buildBareNotification/.test(svcSrc) || !/getSessionCompatToken/.test(svcSrc)) {
      fail('custom notification must fall back to system MediaStyle then bare');
    } else if (!/MediaSession/.test(svcSrc) || !/SdySessionPlayer/.test(svcSrc)) {
      fail('B2 MediaPlaybackService must host MediaSession');
    } else if (!/setQueueLive/.test(plugSrc) || !/engineSkip/.test(plugSrc) || !/coverUrl/.test(plugSrc) || !/engineFavorite/.test(plugSrc) || !/setChrome/.test(plugSrc)) {
      fail('B2 plugin must pass cover/artist, setQueueLive, emit engineSkip/favorite');
    } else if (!/onUiForeground/.test(svcSrc) || !/onUiForeground/.test(actSrc) || !/isPlaying/.test(plugSrc)) {
      fail('returning to the app must not auto-resume ExoPlayer after audio-focus pause');
    } else {
      pass('Android media foreground service present');
      pass('Android B1a ExoPlayer engine actions present');
      pass('plugin getState reads ExoPlayer on main looper');
      pass('FGS launch coalesced (no second startForegroundService while ExoPlayer builds)');
      pass('live engine follow-up posts handleAction (no second startService)');
      pass('plugin prepare waits for READY and reports engine enabled');
      pass('B1c ready-wait reads ExoPlayer on main looper');
      pass('media notification falls back to bare if MediaStyle throws');
      pass('prepare builds ExoPlayer after onStartCommand returns');
      pass('all OEMs custom compact+expanded notification; MediaStyle only as fallback');
      pass('B2 plugin queueLive + engineSkip + cover/artist + favorite');
    }
  }

    const engineJava = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'SdyNativePlayerEngine.java');
  const focusJava = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'SdyEngineFocus.java');
  if (!fs.existsSync(engineJava)) {
    fail('missing SdyNativePlayerEngine');
  } else {
    const engineSrc = fs.readFileSync(engineJava, 'utf8')
      + '\n'
      + (fs.existsSync(focusJava) ? fs.readFileSync(focusJava, 'utf8') : '');
    if (!/pendingPlay/.test(engineSrc) || !/getPlayWhenReady\(\)/.test(engineSrc)) {
      fail('native engine must queue play() before prepare() and report playWhenReady as playing');
    } else if (/tenonrail_engine_probe|asset:\/\/probe/.test(engineSrc)) {
      fail('native engine must not map URLs to retired probe wav');
    } else if (!/pendingSeekSec/.test(engineSrc) || !/isPrefOn/.test(engineSrc) || !/onPlayerError/.test(engineSrc)) {
      fail('native engine must queue seek until seekable and report player errors');
    } else if (!/setHandleAudioBecomingNoisy\(true\)/.test(engineSrc) || !/setAudioAttributes\(attrs, true\)/.test(engineSrc)) {
      fail('B2 engine must handle audio focus and becoming-noisy');
    } else if (!/void notifyPlaybackChanged\([\s\S]*mainHandler\.post/.test(engineSrc)) {
      fail('engine must post playback-changed off the ExoPlayer listener (click-to-play crash)');
    } else if (!/Snapshot snapshot\(\)[\s\S]*getMainLooper/.test(engineSrc)) {
      fail('engine snapshot must refuse off-main ExoPlayer access');
    } else if (/replaceMediaItem/.test(engineSrc) || !/sessionMetadata\(/.test(engineSrc)) {
      fail('metadata must not replaceMediaItem; Session reads sessionMetadata');
    } else if (!/onPlaybackStateChanged\([\s\S]*mainHandler\.post[\s\S]*flushWaitersOk/.test(engineSrc)) {
      fail('engine must post flushWaitersOk off the ExoPlayer listener (click-to-play crash)');
    } else {
      pass('native engine pendingPlay + playWhenReady snapshot');
      pass('retired engine probe wav is not in Java prepare');
      pass('native engine queued seek + pref gate + player error');
      pass('B2 engine audio focus + becoming-noisy');
      pass('engine posts playback-changed off ExoPlayer listener');
      pass('engine snapshot refuses off-main player access');
      pass('metadata uses sessionMetadata not replaceMediaItem');
      pass('engine posts flushWaitersOk off ExoPlayer listener');
    }
  }
  const notifLayout = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'res', 'layout', 'tenonrail_media_notification.xml');
  if (!fs.existsSync(notifLayout)) {
    fail('missing tenonrail_media_notification layout');
  } else {
    const notifXml = fs.readFileSync(notifLayout, 'utf8');
    if (/ic_launcher_background|tenonrail_ic_heart|SeekBar|@mipmap\/ic_launcher/.test(notifXml)) {
      fail('media notification layout must not embed app vectors, launcher mipmap, or SeekBar (Huawei SystemUI crash)');
    } else if (/tenonrail_notif_app/.test(notifXml)) {
      fail('expanded notification must not draw a second app icon inside the custom card');
    } else if (!/tenonrail_notif_cover/.test(notifXml) || !/72dp/.test(notifXml) || !/tenonrail_notif_progress/.test(notifXml) || !/tenonrail_notif_fav/.test(notifXml) || !/16sp/.test(notifXml)) {
      fail('media notification must use NetEase-like proportions: 72dp cover, large title, progress, app logo, favorite');
    } else if (!/tenonrail_notif_seek_0/.test(notifXml) || !/tenonrail_notif_seek_9/.test(notifXml) || !/44dp/.test(notifXml)) {
      fail('media notification must have tap-to-seek hit ImageViews and larger 44dp transport buttons');
    } else {
      pass('media notification layout uses large cover, app logo, ImageView progress, tap-to-seek hits, no SeekBar');
    }
  }
  const compactLayout = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'res', 'layout', 'tenonrail_media_notification_compact.xml');
  if (!fs.existsSync(compactLayout)) {
    fail('missing tenonrail_media_notification_compact layout (Samsung rejects tall collapsed custom views)');
  } else {
    const compactXml = fs.readFileSync(compactLayout, 'utf8');
    if (/SeekBar|tenonrail_ic_heart|@mipmap\/ic_launcher/.test(compactXml)) {
      fail('compact notification must not embed SeekBar or launcher vectors');
    } else if (!/48dp/.test(compactXml) || !/tenonrail_notif_cover/.test(compactXml) || !/tenonrail_notif_play/.test(compactXml)) {
      fail('compact notification must be a short cover+title+play row');
    } else {
      pass('compact notification layout is short enough for Samsung SystemUI');
    }
  }
  const notifJava = (read(root, 'mobile/android/app/src/main/java/com/tenonrail/app/MediaPlaybackService.java') || '')
    + '\n'
    + (read(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyMediaNotification.java') || '');
  if (
    !/R\.drawable\.tenonrail_ic_heart_on/.test(notifJava)
    || !/R\.drawable\.tenonrail_ic_heart/.test(notifJava)
    || /s \* -0\.18f/.test(notifJava)
  ) {
    fail('notification heart must rasterize tenonrail_ic_heart in-process, not a cubic path');
  } else {
    pass('notification heart uses standard tenonrail_ic_heart bitmaps');
  }
  const heartOffXml = read(root, 'mobile/android/app/src/main/res/drawable/tenonrail_ic_heart.xml') || '';
  const heartOffFill = (heartOffXml.match(/android:fillColor="([^"]+)"/) || [])[1] || '';
  const heartOffHollow = /#00000000|#00[0-9A-Fa-f]{6}|@android:color\/transparent/.test(heartOffFill);
  if (!/android:strokeColor/.test(heartOffXml) || !/android:strokeWidth/.test(heartOffXml) || !heartOffHollow) {
    fail('unfavorited tenonrail_ic_heart must be a hollow stroke, not a solid gray fill');
  } else {
    pass('unfavorited notification heart is outline stroke');
  }
  const customNotif = (notifJava.match(/Notification buildCustomMediaNotification\([^)]*boolean[\s\S]*?return builder\.build\(\);/) || [''])[0];
  if (!customNotif || /setLargeIcon/.test(customNotif) || /tenonrail_notif_app/.test(customNotif) || /appLogoBitmap/.test(notifJava)) {
    fail('custom notification must not setLargeIcon or bind a second app logo');
  } else {
    pass('custom notification cover stays in RemoteViews only');
  }
  const { assertNativeApkVersion } = require('../../scripts/assert-native-apk-version.cjs');
  const apkVer = assertNativeApkVersion(root);
  if (!apkVer.ok) {
    apkVer.errors.forEach(fail);
  } else {
    pass('native APK versionCode matches PHP and was bumped if Java/Manifest/layout changed');
  }

  const sessionPlayer = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app', 'SdySessionPlayer.java');
  const gradleApp = read(root, 'mobile/android/app/build.gradle');
  if (!fs.existsSync(sessionPlayer) || !/seekToNext/.test(fs.readFileSync(sessionPlayer, 'utf8'))) {
    fail('B2 SdySessionPlayer must intercept seekToNext for JS queue');
  } else if (!gradleApp || !/media3-session:1\.4\.1/.test(gradleApp) || !/media3-exoplayer:1\.4\.1/.test(gradleApp)) {
    fail('app build.gradle must include media3 exoplayer + session 1.4.1');
  } else {
    pass('B2 session player intercepts next/prev');
    pass('media3 exoplayer + session 1.4.1');
  }
  const probeWav = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'res', 'raw', 'tenonrail_engine_probe.wav');
  if (fs.existsSync(probeWav)) {
    fail('retired tenonrail_engine_probe.wav must be deleted from APK res/raw');
  } else {
    pass('retired probe wav is not in APK res/raw');
  }

  const audioAccess = read(root, 'content/js/tenonrailAudioAccess.js');
  if (!audioAccess || !/\/api\/get_audio\.php/.test(audioAccess) || !/nativeRequestHeaders/.test(audioAccess) || /mediaOrigin\(\) \+ '\/api\/get_audio/.test(audioAccess) || !/prefetchTrackUrl/.test(audioAccess)) {
    fail('audio access must call tenonrail /api/get_audio.php with native session headers');
  } else {
    pass('audio access uses tenonrail session get_audio');
  }

  const nativeApp = readNativeRuntime(root);
  if (!nativeApp || !/X-TenonRail-Session/.test(nativeApp) || /headers\.Cookie\s*=\s*'PHPSESSID=/.test(nativeApp)) {
    fail('native fetch must send X-TenonRail-Session, not forbidden Cookie header');
  } else if (/engineProbe/.test(nativeApp) || /asset:\/\/probe/.test(nativeApp)) {
    fail('native app must not keep retired engineProbe / asset://probe');
  } else if (!/syncEnginePrefFromFlag/.test(nativeApp) || !/removeAllListeners/.test(nativeApp)) {
    fail('native app must sync tenonrail_player_engine pref and drop plugin listeners before OTA replace');
  } else if (!/setQueueLive/.test(nativeApp)) {
    fail('native app must hide lock-screen skip keys before OTA replace');
  } else if (!/v === '0' \|\| v === 'off'/.test(nativeApp)
    || /getItem\(ENGINE_LS\) === '1'/.test(nativeApp)) {
    fail('native engine default-on: missing key is on; only 0/off disables');
  } else {
    pass('native session uses X-TenonRail-Session header');
    pass('retired engineProbe API removed');
    pass('engine pref sync + removeAllListeners before reload');
    pass('native app setQueueLive false before OTA replace');
    pass('native engine default-on unless explicit 0/off');
  }

  const sessionPhp = read(root, 'includes/tenonrail_session.php');
  if (!sessionPhp || !/HTTP_X_tenonrail_SESSION/.test(sessionPhp) || !/session_id\(\$adoptSid\)/.test(sessionPhp)) {
    fail('PHP session_start must restore native session id from header');
  } else {
    pass('PHP restores native session from X-TenonRail-Session');
  }

  const getAudio = read(root, 'api/get_audio.php');
  if (
    !getAudio
    || !/audioAccessEvaluate/.test(getAudio)
    || /tenonrail_proxy_chazuo|wwwroot\/songduke\.com\/api\/get_audio/.test(getAudio)
  ) {
    fail('get_audio.php must be self-contained under /tenonrail/ (no tea-house require/proxy)');
  } else {
    pass('get_audio.php is self-contained in tenonrail');
  }

  const audioAccessPhp = read(root, 'includes/audio-access.php');
  if (
    !audioAccessPhp
    || !/function audioAccessRememberWechatShareWork/.test(audioAccessPhp)
    || !/tenonrail_wx_share_work_id/.test(audioAccessPhp)
    || !/请先登录后再播放/.test(audioAccessPhp)
  ) {
    fail('wechat share play must remember one work id and still require login for others');
  } else {
    pass('wechat share play allows only the shared work without login');
  }

  const homeShell = require('../lib/home-shell-src.cjs').bundle(root);
  if (
    !homeShell
    || !/catalog\.php/.test(homeShell)
    || /openSearch\(c\.name\)/.test(homeShell)
    || /openSearch\(item\.name\)/.test(homeShell)
    || /ctx\.openCategory\(hit\)/.test(homeShell)
  ) {
    fail('home catalog must use catalog.php IDs, not name search / genre collision');
  } else {
    pass('home catalog opens by catalog.php id');
  }

  const homeCss = read(root, 'content/css/content-app.css');
  const styles=cssRules(homeCss || ''),whiteIcon=/brightness\(0\) invert\(1\)/;
  if (
    !homeCss
    || !styles.has('.home-content-slider',{height:/100dvh/},'')
    || !styles.has('.mini-player',{background:'#fff'},'')
    || !styles.has('.app',{'padding-bottom':/56px \+ var\(--tenonrail-sab\)/},'')
    || !styles.has('.panel-player .full-jiaohu-btn img',{filter:whiteIcon},'')
    || !styles.has('.panel-player .full-jiaohu-btn.is-on img',{filter:'none'},'')
    || !styles.has('.full-player-jiaohu',{bottom:'var(--fp-jiaohu-lift)'},'')
    || !styles.has('.full-player-progress',{bottom:'var(--fp-progress-lift)','z-index':'21'},'')
    || !styles.has('.full-player-transport',{'pointer-events':'none'},'')
    || !styles.has('.full-tool-btn--sleep',{'z-index':'22'},'')
    || !styles.has('.full-player-progress.progress-wrap',{'margin-bottom':'0'},'')
    || !styles.has('.full-player-transport img',{filter:whiteIcon},'')
  ) {
    fail('home catalog slider height; mini-player white pill; jiaohu white on dark; no progress-wrap overlap; transport icons white');
  } else {
    pass('home catalog slider height + mini-player white pill + player icon colors');
  }

  const searchApp = read(root, 'content/js/content-app.js') + read(root, 'content/js/searchPage.js');
  const searchPhp = require('../lib/index-src.cjs').bundle();
  if (
    !searchApp
    || !searchPhp
    || !/function openSearchPage/.test(searchApp)
    || !/id="panel-search"/.test(searchPhp)
    || !/id="search-input"/.test(searchPhp)
    || !/id="user-search"/.test(searchPhp)
    || /el\.searchBar\.hidden = false/.test(searchApp)
  ) {
    fail('search icon must open dedicated search page (乙项目-style), not inline search-bar');
  } else {
    pass('search opens dedicated search page');
  }

  const catalogPhp = read(root, 'api/content/catalog.php');
  const catalogQuery = read(root, 'includes/media/catalog_query.php');
  if (
    !catalogPhp
    || !catalogQuery
    || /wwwroot\/songduke|songduke\.com\/api\/load_/.test(catalogQuery)
    || !/tuijian/.test(catalogQuery)
    || !/kind === 'random'/.test(catalogPhp)
  ) {
    fail('catalog.php must be self-contained and support types/random');
  } else {
    pass('catalog API is self-contained (genre/author/collection/ancient/type/random)');
  }

  const statusBar = read(root, 'mobile/android/app/src/main/java/com/tenonrail/app/StatusBarPlugin.java');
  const nativeAppApk = apkSrc;
  if (
    !statusBar
    || !/openExternalUrl/.test(statusBar)
    || !/isAllowedExternalUrl/.test(statusBar)
    || !/DownloadManager/.test(statusBar)
    || !/VISIBILITY_VISIBLE_NOTIFY_COMPLETED/.test(statusBar)
    || !/ACTION_DOWNLOAD_COMPLETE/.test(statusBar)
    || !/promptInstall/.test(statusBar)
    || !/findReusableApk/.test(statusBar)
    || !/installing/.test(statusBar)
    || !nativeAppApk
    || !/isExternalApkHref/.test(nativeAppApk)
    || !/host\.slice\(-11\) === '\.songdu\.yun'/.test(nativeAppApk)
    || /host\.slice\(-10\) === '\.songdu\.yun'/.test(nativeAppApk)
    || !/aliyuncs\.com/.test(nativeAppApk)
    || !/openExternalUrl/.test(nativeAppApk)
    || !/已有相同版本/.test(nativeAppApk)
  ) {
    fail('in-app APK download must reuse the same-version file and auto-install');
  } else {
    pass('in-app APK download uses DownloadManager');
    pass('same-version APK skip re-download and install');
  }

  const apkManifest = read(root, 'mobile/android/app/src/main/AndroidManifest.xml');
  if (!apkManifest || !/REQUEST_INSTALL_PACKAGES/.test(apkManifest) || !/POST_NOTIFICATIONS/.test(apkManifest)) {
    fail('APK auto-install after download requires REQUEST_INSTALL_PACKAGES');
  } else {
    pass('APK install permission present for post-download installer');
  }

  const apkOss = read(root, 'scripts/upload-tenonrail-apk-oss.cjs');
  if (!apkOss || !/apk\/tenonrail-/.test(apkOss) || !/method: 'PUT'/.test(apkOss) || /x-oss-object-acl/.test(apkOss)) {
    fail('APK must PUT apk/tenonrail-{code}.apk without object public ACL');
  } else {
    pass('APK OSS object is apk/tenonrail-{code}.apk');
  }
  /* 2026-11-19 真机事故：只按 php 里的号给对象起名、不读包内真版号 ⇒
     dist/ 里 11-17 的 696/2.0.17 被传成了 apk/tenonrail-698.apk。
     用户「装了 2.0.19」实际是 2.0.17，检查更新永远红点、装完还是 2.0.17。
     两道闸：上传前读包内 versionCode；发货门三处同源（包内 === gradle === php）。 */
  const apkShippedGate = read(root, 'scripts/assert-shipped-apk.cjs') || '';
  if (
    !apkOss
    || !/assertLocalApkVersion\(localApk, code\)/.test(apkOss)
    || !/assertLocalApkVersion\(vLocal, code\)/.test(apkOss)
    || !/function assertVersionTriplet/.test(apkShippedGate)
    || !/'dump',\s*'badging'/.test(apkShippedGate)
    || !/assertVersionTriplet\(apk\)/.test(apkShippedGate)
  ) {
    fail('APK 版号必须核「包内实物」：上传前读 versionCode，发货门三处同源（包内 === gradle === php）');
  } else {
    pass('APK 包内版号 = gradle = php（上传前 + 发货门两处核）');
  }
  const apkUp = read(root, 'scripts/upload-tenonrail-apk-ftp.cjs');
  if (!apkUp || !/tenonrail\.apk/.test(apkUp)) {
    fail('APK FTP must use ASCII remote name tenonrail.apk');
  } else {
    pass('APK remote name is tenonrail.apk');
  }

  const apkVerPhp = read(root, 'includes/tenonrail_app_version.php');
  if (!apkVerPhp || !/apk_filename/.test(apkVerPhp) || !/鲁班锁v/.test(apkVerPhp) || !/tenonrail_apk_oss_key/.test(apkVerPhp) || !/apk_url_oss/.test(apkVerPhp) || !/\$ver\['apk_url'\] = \$ftp/.test(apkVerPhp)) {
    fail('APK must keep example.invalid apk_url for old shells and apk_url_oss for OSS');
  } else {
    pass('APK save name is Chinese with version');
    pass('apk_url FTP + apk_url_oss signed GET');
  }
  const release = require('../../scripts/lib/tenonrail-release-decide.cjs').decide(root, '打壳发版', 'HEAD');
  const orchestratorSrc = read(root, 'scripts/deploy-orchestrator.cjs') || '';
  const verifiedTail = ['publish_ota', 'deploy_pack', 'upload_fast', 'verify', 'prune_ota'];
  const presets = require('../../scripts/deploy-orchestrator.cjs').PRESETS;
  function holdsOrder(preset, expected) {
    return expected.every((step, index) => preset.indexOf(step) >= 0
      && (index === 0 || preset.indexOf(expected[index - 1]) < preset.indexOf(step)));
  }
  if (release.preset !== 'store' || !release.bumpShell
      || !/upload-tenonrail-apk-oss\.cjs/.test(orchestratorSrc)
      || !holdsOrder(presets.store, ['apk_build', 'apk_upload', ...verifiedTail])) {
    fail('完整发版必须打壳并传 APK，接着以同一编排发布、核验和清理 OTA');
  } else {
    pass('完整发版按编排实际顺序上传 APK 到 OSS');
  }
  if (!/upload-native-deploy-fast\.cjs/.test(orchestratorSrc)
      || !holdsOrder(presets.ota_fast, ['assert_oss_apk', ...verifiedTail])
      || presets.ota_fast.includes('apk_upload')) {
    fail('热更必须验已有壳并使用同轮服务端包，发布后核验再清理');
  } else {
    pass('热更走已验 APK、服务端同包上传、线上回读及校验后清理');
  }

  const webRoot = read(root, 'scripts/upload-web-root-ftp.cjs');
  if (!webRoot || /deploy-sftp|loadDeployLocalEnv/.test(webRoot)
      || !/process\.exitCode = 7/.test(webRoot)) {
    fail('旧网页直传入口必须在任何生产传输前拒绝');
  } else {
    pass('网页发布只经主仓中控台');
  }

  const statusJava = read(root, 'mobile/android/app/src/main/java/com/tenonrail/app/StatusBarPlugin.java');
  const nativeJs = String(readNativeRuntime(root) || '')
    + String(read(root, 'content/js/tenonrailApkGate.js') || '');
  if (
    !statusJava
    || !/safeApkFileName/.test(statusJava)
    || !/purgeOlderApks/.test(statusJava)
    || !/scheduleSilentApkSweep/.test(statusJava)
    || !/APK_SWEEP_AFTER_MS = 20000/.test(statusJava)
    || !/"tenonrail-apk-sweep"/.test(statusJava)
    || !/isOurApkFileName/.test(statusJava)
    || !/"filename"/.test(statusJava)
    || !nativeJs
    || !/rememberApkFileName/.test(nativeJs)
    || !/filename: saveAs/.test(nativeJs)
  ) {
    fail('APK download must save as 鲁班锁v{version}.apk');
  } else {
    pass('APK download uses versioned Chinese filename');
  }

  const crashApi = read(root, 'api/crash-log.php');
  const crashInc = [read(root, 'includes/tenonrail_crash_log.php')].concat(
    fs.readdirSync(path.join(baseFor(root, 'includes/crash-log'), 'includes', 'crash-log')).filter((n) => n.endsWith('.php')).sort().map((n) => {
      return read(root, 'includes/crash-log/' + n);
    })
  ).join('\n');
  const crashJs = read(root, 'content/js/tenonrailCrashLog.js');
  const crashJava = read(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyCrashLogStore.java');
  const crashPlug = read(root, 'mobile/android/app/src/main/java/com/tenonrail/app/CrashLogPlugin.java');
  const crashMain = read(root, 'mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java');
  const crashDeploy = read(root, 'scripts/deploy-native-app-server.cjs');
  const crashVersion = versionJsText(root);
  if (
    !crashApi
    || !/tenonrail_crash_log_insert/.test(crashApi)
    || !/items/.test(crashApi)
    || !crashInc
    || !/tenonrail_crash_logs/.test(crashInc)
    || !/tenonrail_crash_log_send_html/.test(crashInc)
    || !/tenonrail_crash_log_issue_desk/.test(crashInc)
    || !/tenonrail_crash_log_is_chazuo/.test(crashInc)
    || !/tenonrail_crash_log_should_skip_sample/.test(crashInc)
    || !/alerts/.test(crashInc)
    || !/鲁班锁排障台/.test(crashInc)
    || !/tenonrail_crash_log_probe_area/.test(crashInc)
    || !/view === 'probes'/.test(crashApi)
    || !/tenonrail_accept_probes\.json/.test(crashDeploy)
    || !crashJs
    || !/tenonrail_crash_outbox_v1/.test(crashJs)
    || !crashJava
    || !/getFD\(\)\.sync/.test(crashJava)
    || !/errorCodeName/.test(read(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerEngine.java') || '')
    || !crashPlug
    || !/TenonRailCrashLog/.test(crashPlug)
    || !crashMain
    || !/CrashLogPlugin/.test(crashMain)
    || !crashDeploy
    || !/api\/crash-log\.php/.test(crashDeploy)
    || !/tenonrail_crash_log\.php/.test(crashDeploy)
    || !crashVersion
    || !/js\/tenonrailCrashLog\.js/.test(crashVersion)
  ) {
    fail('crash logs must persist locally, upload on next launch, and be in deploy + version.php');
  } else {
    pass('crash log outbox + table + deploy whitelist');
  }

  const prefPhp = read(root, 'includes/tenonrail_user_listen_pref.php') || '';
  const worksApi = read(root, 'api/content/works.php') || '';
  const reportListen = read(root, 'api/report_listen.php') || '';
  const deployList = read(root, 'scripts/deploy-native-app-server.cjs') || '';
  if (
    !/function tenonrailBuildHomeRecommend/.test(prefPhp)
    || !/function tenonrail_home_rec_random_ids/.test(prefPhp)
    || !/CRC32\(CONCAT/.test(prefPhp)
    || /ORDER BY RAND\s*\(/.test(prefPhp)
    || !/tenonrail_listen_pref_has_profile/.test(prefPhp)
  ) {
    fail('home recommend pref must score per-dim, CRC32 seed, no ORDER BY RAND()');
  } else {
    pass('tenonrailBuildHomeRecommend + CRC32 + no RAND()');
  }
  if (!/tenonrail_user_listen_pref\.php/.test(deployList)) {
    fail('includes/tenonrail_user_listen_pref.php must be in DEPLOY_FILES');
  } else {
    pass('listen pref PHP is in deploy whitelist');
  }
  if (!/tenonrail_user_privacy\.php/.test(deployList)) {
    fail('includes/tenonrail_user_privacy.php must be in DEPLOY_FILES');
  } else {
    pass('user privacy PHP is in deploy whitelist');
  }
  if (!/tenonrail_message_ws_notify\.php/.test(deployList)) {
    fail('includes/tenonrail_message_ws_notify.php must be in DEPLOY_FILES');
  } else {
    pass('message ws notify PHP is in deploy whitelist');
  }
  if (
    !/api\/get-videos\.php/.test(deployList)
    || !/api\/get-video\.php/.test(deployList)
    || !/api\/video_proxy\.php/.test(deployList)
    || !/api\/work-like\.php/.test(deployList)
    || !/api\/work-like-get\.php/.test(deployList)
    || !/tenonrail-work-likes\.php/.test(deployList)
    || !/api\/library\/comments\.php/.test(deployList)
  ) {
    fail('video feed/play/like/comments PHP must be in DEPLOY_FILES');
  } else {
    pass('video PHP is in deploy whitelist');
  }
  if (
    !/tenonrail_chazuo_behavior\.php/.test(deployList)
    || !/api\/user-stats\.php/.test(deployList)
    || !/api\/user-ranking\.php/.test(deployList)
    || !/api\/log-user-event\.php/.test(deployList)
  ) {
    fail('chazuo behavior stats PHP must be in DEPLOY_FILES');
  } else {
    pass('user-stats + ranking + behavior include in deploy whitelist');
  }
  if (!/tenonrailBuildHomeRecommend/.test(worksApi) || !/pool/.test(worksApi) || !/\$excludeIds/.test(worksApi)) {
    fail('works.php recommend must pass pool + exclude to tenonrailBuildHomeRecommend');
  } else {
    pass('works.php recommend uses pool= and exclude=');
  }
  const prefCall = reportListen.indexOf('tenonrail_listen_pref_add');
  const vipShort = reportListen.indexOf("['is_vip']");
  if (
    prefCall < 0
    || vipShort < 0
    || prefCall > vipShort
    || !/logged_in/.test(reportListen)
  ) {
    fail('report_listen must write pref for logged-in users before VIP quota return');
  } else {
    pass('report_listen writes pref before VIP short-circuit');
  }
  if (
    !/tenonrail_rec_open_id/.test(homeShell)
    || !/tenonrail_rec_pool/.test(homeShell)
    || !/[&?]pool=/.test(read(root, 'content/js/tenonrailHomeRecommend.js'))
    || /var keepGrid/.test(homeShell)
    || /keepGrid =/.test(homeShell)
  ) {
    fail('homeShell must lock open_id, send pool=, and never keepGrid');
  } else {
    pass('homeShell open_id + pool= + no keepGrid');
  }
  if (
    !/pendingWorkId/.test(audioAccess)
    || !/work_id:\s*workId/.test(audioAccess)
    || !/trackchange/.test(audioAccess)
  ) {
    fail('audio access must flush listen seconds by pendingWorkId / work_id');
  } else {
    pass('listen report binds work_id across HTML and native core');
  }

  const verifySrc = read(root, 'scripts/verify-native-app-server.cjs');
  if (
    !verifySrc
    || !/headOnly:\s*!!check\.minBytes/.test(verifySrc)
    || !/method:\s*check\.minBytes \? 'HEAD'/.test(verifySrc)
    || !/opts\.headOnly/.test(verifySrc)
    || /body \+= c/.test(verifySrc) && !/headOnly/.test(verifySrc)
  ) {
    fail('verify-native-app-server must HEAD the APK (Content-Length), not GET the whole file');
  } else {
    pass('verify APK check uses HEAD / headOnly');
  }

  /* 2026-11-19 版本检查与个人中心修复：活路动作令牌必须在本刀点名的件里读得到
     （§4.2-174）。行为断言等落刀后同轮补，这里只钉动作面在件，不开空断言。 */
  const otaJs = read(root, 'content/js/native/native-ota.js');
  const profUpd = read(root, 'content/js/tenonrailProfileUpdate.js');
  const navJs = read(root, 'content/js/tenonrailContentNav.js');
  const statsJs = read(root, 'content/js/profileUserStats.js');
  if (!/function reloadAppliedOta\(opts\)/.test(otaJs)
    || !/function hasPendingOtaReload\(\)/.test(otaJs)) {
    fail('活路动作 reloadAppliedOta(opts)／hasPendingOtaReload() 读不到');
  } else {
    pass('live acts reloadAppliedOta(opts) / hasPendingOtaReload() 在件面');
  }
  if (!/function initCheckUpdate\(\)/.test(profUpd)
    || !/function continueOtaOrLatest\(\)/.test(profUpd)) {
    fail('活路动作 initCheckUpdate()／continueOtaOrLatest() 读不到');
  } else {
    pass('live acts initCheckUpdate() / continueOtaOrLatest() 在件面');
  }
  if (!/function resolveActiveRevision\(opts\)/.test(buildInfo)) {
    fail('活路动作 resolveActiveRevision(opts) 读不到');
  } else {
    pass('live act resolveActiveRevision(opts) 在件面');
  }
  if (!/function showProfileTab\(box\)/.test(navJs)) {
    fail('活路动作 showProfileTab(box) 读不到');
  } else {
    pass('live act showProfileTab(box) 在件面');
  }
  if (!/function scheduleUserRetry\(\)/.test(statsJs)) {
    fail('活路动作 scheduleUserRetry() 读不到');
  } else {
    pass('live act scheduleUserRetry() 在件面');
  }

  return { ok, lines };
}

module.exports = { name: 'local/hotupdate-guards', run };
