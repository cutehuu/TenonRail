'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel, withParts) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  let src = fs.readFileSync(abs, 'utf8');
  if (withParts && rel === 'content/js/tenonrailNativeApp.js') {
    const dir = path.join(root, 'content', 'js', 'native');
    src += '\n' + fs.readdirSync(dir).filter(function (n) {
      return n.endsWith('.js');
    }).sort().map(function (n) {
      return fs.readFileSync(path.join(dir, n), 'utf8');
    }).join('\n');
  }
  return src;
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    /* 2026-11-22：域债锁红最常见的原因不是产品回退，是「锁的件/函数已迁走、路径过期」
       （本件就踩过 tenonrailNativeApp.js → native-ota.js）。红时直接指路，别让人重查一遍。 */
    lines.push('[FAIL] ' + name + '（若该函数/字面已迁到别的件，改 check 的 rel/re 跟到新位置）');
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel, false);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel, true);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'content/js/tenonrailNativeApp.js',
    'native dynamic scripts skip ?v= on Capacitor',
    /function withNativeSafeCacheBust/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'NativeApp binds player via attach',
    /function bindNativePlayer\(\)[\s\S]*TenonRailNativePlayer/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'NativePlayer script inventory is accepted on boot',
    /native-player\.script[\s\S]*jsNames/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'NativeApp must not keep reveal body',
    /function revealWebPlayerAfterNative\(\) \{\s*setNativePlayerUiHostClass/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'NativeApp must not keep player acceptOnce',
    /function acceptOnce\(/
  );

  check(
    'content/js/tenonrailShellOtaStay.js',
    'OTA disk apply stays on the current page',
    /accept\('ota\.stay'/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk.oss accept when gate resolves apk_url',
    /function settleApkGateAccept\([\s\S]*accept\('apk\.oss'/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk download toast fires once per shell code',
    /dlToastCode[\s\S]*accept\('apk\.toast'/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'CNAME storage.example.invalid matches 11-char suffix',
    /host\.slice\(-11\) === '\.songdu\.yun'/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'in-app apk prefers OSS then ftp fallback',
    /function pickInAppApkUrl\([\s\S]{0,900}return oss;[\s\S]{0,200}return ftp;/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'in-app apk skips default OSS host (ApkDownloadForbidden)',
    /function ossApkQueryUrlAllowed\([\s\S]{0,400}oss-accelerate/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk.fallback accept when OSS plugin fails',
    /accept\('apk\.fallback'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'in-app reload skips native splash',
    /function consumeInappSkipSplash[\s\S]{0,280}sdy_inapp_skip_splash/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk-gate.href extra keeps full url',
    /accept\('apk-gate\.href'[\s\S]{0,180}href: String\(href \|\| ''\)/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'apk-gate.href must not slice href to 80',
    /apk-gate\.href'[\s\S]{0,200}href: String\(href \|\| ''\)\.slice\(0, 80\)/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'old shell silently enqueues site ftp after OSS queued',
    /js-old-shell/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'old example.com apk host still accepted internally',
    /host === 'songduke\.com'/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'public apk url canonicalizes to example.com/tenonrail',
    /function toPublicApkUrl\([\s\S]{0,280}https:\/\/songduke\.com\/tenonrail\/tenonrail\.apk/
  );

  check(
    'content/js/native/native-ota.js',
    'APK gate still runs OTA when required',
    /function checkOtaHotUpdate[\s\S]*var newApk = needApk[\s\S]*if \(newApk\) \{[\s\S]*offerOrAutoApk\(\);[\s\S]*return loadOtaEngine/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'boot APK gate does not start a content-page OTA fetch',
    /resolveApkRequired\(\{ force: true \}\)\.then\(function \(\) \{\s*(?:global\.SdyNativeOta\.)?consumePendingBackgroundHot/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'cold start must not call checkOtaHotUpdate',
    /function initNativeRuntime\([\s\S]*checkOtaHotUpdate\(/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'ota stay must not remount with location.replace',
    /function applyOtaFromProfile|applyOtaFromProfile\(/
  );

  check(
    'content/js/tenonrailShellOtaStay.js',
    'ota stay records silent no-replace',
    /replace: 0,[\s\S]{0,120}needReload:[\s\S]{0,80}pendingBtn:/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'profile ota refresh tap uses naked entry url',
    /function reloadAppliedOta\(/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'profile ota refresh replace uses toAbsoluteAppEntryUrl',
    /toAbsoluteAppEntryUrl\(pack && pack\.entryUrl\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'pending reload uses disk rev when stay pack missing',
    /function ensureNeedReloadPack\(/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'profile ota refresh accept',
    /accept\('profile\.ota-refresh'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'resume OTA check does not reload page',
    /checkOtaHotUpdate\(\{ from: 'resume' \}\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'stage OTA skips disk stay when APK required',
    /function stageOtaHotReload[\s\S]*apkGate\.required[\s\S]*return;[\s\S]*applyOtaDiskStay\(result, from\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'apk-gate.ota accept when continuing past required',
    /accept\('apk-gate\.ota'/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk download purge older versioned packages',
    /accept\('apk-gate\.purge'/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'OTA must not remount with ota.reload',
    /accept\('ota\.reload'/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'OTA must not remount with ota.replace',
    /accept\('ota\.replace'/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'splash hold door must be gone',
    /holdSplashForEntry/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'apk gate settles accept probe',
    /function settleApkGateAccept/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk gate construction switch follows version_code',
    /apkGate\.uiOn = isNativePlayerUiFlagOn\(\)/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk gate required follows min supported code',
    /apkGate\.required = !!\(local > 0 && minSup > 0 && local < minSup\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'native player switch checks latest shell not just plugin',
    /settlePlayerUiEnsureAccept\('stale-shell'\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'apk download url cache-busts by version_code',
    /function withApkCacheBust/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'native overlay gate reads ModeSpec nativeUi',
    /function nativeModeWantsUi/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk download OSS fail falls back via otherApkHostUrl',
    /oss-fallback[\s\S]{0,900}tryPlugin\(alt, false\)/
  );

  check(
    'mobile/capacitor.config.ts',
    'webview allowNavigation includes example.invalid',
    /allowNavigation: \[.*songdu\.yun/
  );

  check(
    'content/js/tenonrailShellOtaStay.js',
    'ota stay persist reload when disk rev is newer than this page（转调唯一判据）',
    /var need = typeof ctx\.pendingAfterApply === 'function'[\s\S]{0,220}target > 0 && target !== boot/
  );
  checkNot(
    'content/js/tenonrailShellOtaStay.js',
    '反向：stay 不许再自己算一套 need（判据只住 native-ota 一处，§4.2-634）',
    /var need = !!\(target > boot\);/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'reload flag clears only after this page is already the new rev',
    /boot >= want[\s\S]{0,120}tenonrail_ota_need_reload_v1/
  );

  check(
    'content/js/native/native-ota.js',
    'boot unknown 按已应用号判 pending 并必留一行（§4.2-490 原意守住＋§4.2-676 新契约）',
    /function hasPendingOtaReload\(\)[\s\S]{0,1600}开机号未知[\s\S]{0,500}appliedOtaRevision\(\)[\s\S]{0,700}ota\.pending-unknown/
  );
  checkNot(
    'content/js/native/native-ota.js',
    '反向：未知不许直接读成"不需要刷新"（把未知当健康就是本刀根因）',
    /if \(!boot\) \{[\s\S]{0,200}return false;/
  );
  check(
    'content/js/native/native-ota.js',
    'rememberPageBootRevision 取到才写号、取不到不锁死且必留痕（§4.2-676）',
    /function rememberPageBootRevision\(\)[\s\S]{0,900}if \(live\) \{[\s\S]{0,900}ota\.boot-rev-unknown/
  );
  checkNot(
    'content/js/native/native-ota.js',
    '反向：不许回到"静默 return、什么也不说"那一形',
    /if \(!live\) \{\s*return;/
  );
  checkNot(
    'content/js/native/native-ota.js',
    'must not treat disk live as this page already reloaded',
    /live >= want && \(!remote \|\| live >= remote\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'boot unknown must not invent pending from disk',
    /本页开机号未知时，不准用磁盘号凭空写成待刷新/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'page boot rev is remembered before content-app boot paints settings dots',
    /hydrateOtaRevisionFromMeta\(\);\s*(?:global\.SdyNativeOta\.)?rememberPageBootRevision\(\);[\s\S]{0,900}addEventListener\('DOMContentLoaded'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'profile ota refresh stays on profile and skips splash gif',
    /sdy_ota_skip_splash', '1'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'profile ota refresh holds two profile blocks then enters',
    /profile\.ota-refresh\.enter[\s\S]*risePx: 5[\s\S]*tenonrail-ota-refresh-hold/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'savePdf plugin wrapper',
    /function savePdf\(/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'sharePdfToWeChat plugin wrapper',
    /function sharePdfToWeChat\(/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'share to wechat accept probe',
    /accept\('player-share\.wechat'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'share work url uses example.com/tenonrail id',
    /https:\/\/songduke\.com\/tenonrail\/\?id=/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'share work url must not use example.com/your-project/?id=',
    /songduke\.com\/tenonrail\/\?id=/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'share copy accept probe',
    /accept\('player-share\.copy'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'native copy skips hanging clipboard api',
    /isNative\(\)\) \{\s*var okNative = fallbackCopyText/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'native enter has no plugin side door',
    /function enterNativeSurfaceViaPlugin/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'native enter only calls NativePlayer attach',
    /function enterNativeSurface\(\)[\s\S]*bindNativePlayer\(\)[\s\S]*api\.enterNativeSurface[\s\S]*reason: 'no-api'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'setNativeGlBg always returns a promise',
    /function setNativeGlBg\(\) \{[\s\S]*Promise\.resolve\(false\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'native overlay gate uses flag plus cloud/minimal',
    /function canOpenNativePlayerUi\(\) \{[\s\S]*?isNativePlayerUiFlagOn[\s\S]*?currentModeWantsNativeUi/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'profile apk tap only downloads when remote is newer',
    /function downloadApkIfNewer[\s\S]*latest > local/
  );

  checkNot(
    'content/js/tenonrailApkGate.js',
    'apk download must not fall back to copying the url',
    /function openExternalUrl[\s\S]*copyText\(/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'profile apk tap accept probe',
    /accept\('profile\.apk-tap'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'ota hot update forwards download progress',
    /ensureUpdated\(\{[\s\S]*hotUpdate:\s*true[\s\S]*onProgress:\s*updateOtaDownloadProgress/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'boot behind only refreshes badge not auto OTA',
    /scheduleBootOtaBehindCheck\(\)[\s\S]*refreshBuildInfoUi\(\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'ota check start accept probe',
    /accept\('ota\.check\.start'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'no-api handoff includes NativePlayer script tag diag',
    /reason: 'no-api'[\s\S]*npTag[\s\S]*jsNames[\s\S]*headHasNp[\s\S]*htmlHasNp/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'native player script diag counts npTag over all script tags',
    /for \(i = 0; i < scripts\.length; i\+\+\)[\s\S]*tenonrailNativePlayer/
  );

  check(
    'content/js/tenonrailShellSplash.js',
    'splash stays until home chrome is painted',
    /function scheduleHideSplashWhenHomeReady\([\s\S]*isHomeChromeReady/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'revealHomeAfterPaint must not hide onto an empty grid',
    /function revealHomeAfterPaint\(\)[\s\S]*isHomeChromeReady\(\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'revealHomeAfterPaint hides after grid is ready, without re-show',
    /function revealHomeAfterPaint\(\)[\s\S]*isHomeChromeReady\(\)[\s\S]*hideNativeSplash/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'reveal kicks insets without stalling splash hide',
    /function revealHomeAfterPaint\(\)[\s\S]*whenInsetsReady[\s\S]*hideNativeSplash/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'home chrome ready requires a painted work card',
    /function homeGridLaidOut\(\)[\s\S]*home-work-item[\s\S]*function isHomeChromeReady/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'empty home grid is not treated as painted',
    /return grid\.children\.length === 0/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash hide accept if green or no home',
    /accept\('native-ui\.splash'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash settle reports bottom-nav box',
    /function settleSplashAccept[\s\S]*botH[\s\S]*bot-missing[\s\S]*botVis/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash settle records pageshow and hide counts',
    /hideN: splashHideN[\s\S]*pageShowN: splashPageShowN/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash settle records which function hid',
    /hideFrom: splashHideFrom/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash settle records living-room entry and bootFrom',
    /entry: ''[\s\S]*bootFrom: ''[\s\S]*TenonRailBoot/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'same document does not call SplashScreen.show twice',
    /function showNativeSplash\(\)[\s\S]*__tenonrailSplashHeld[\s\S]*splashSkipN/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'initNativeRuntime must not hide splash before home',
    /function initNativeRuntime\(\) \{\s*if \(!isNative\(\)\) return;\s*hideNativeSplash\(\);/
  );

  check(
    'mobile/capacitor.config.ts',
    'Capacitor splash must not auto-hide onto WebView green',
    /launchAutoHide:\s*false/
  );

  checkNot(
    'mobile/capacitor.config.ts',
    'Capacitor must not use #BAD66F WebView green',
    /#BAD66F/
  );

  check(
    'mobile/capacitor.config.ts',
    'Capacitor splash plate matches mint launch color',
    /SplashScreen:[\s\S]*backgroundColor:\s*'#8EE0CF'/
  );

  check(
    'mobile/capacitor.config.ts',
    'WebView under splash is home color not mint',
    /android:\s*\{[\s\S]*backgroundColor:\s*'#EEF2F7'/
  );

  check(
    'content/js/tenonrailShellSplash.js',
    'schedule starts splash gif even when first-paint already held',
    /function scheduleHideSplashWhenHomeReady[\s\S]*__tenonrailSplashClosed[\s\S]*showNativeSplash\(\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'held splash skip still plays OTA gif and does not plugin-show',
    /function playNativeSplashGif\(\)[\s\S]*playSplashGif[\s\S]*function showNativeSplash\(\)[\s\S]*splashSkipN[\s\S]*playNativeSplashGif\(\)[\s\S]*splash\.show/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'cold start uncovers plugin splash after gif dialog is on',
    /function uncoverPluginSplashForGif\(\)[\s\S]*splashUn\.hide\([\s\S]*playSplashGif\(\)[\s\S]*splashGifOn/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'native splash hide also dismisses splash gif',
    /function hideNativeSplash\(\)[\s\S]*splash\.hide\([\s\S]*hideSplashGif/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdySplashGif.java',
    'splash gif reads OTA splash folder and plays one',
    /REL_DIR = "chazuo-assets\/images\/splash"[\s\S]*SKIP_FILE = "skip\.txt"[\s\S]*CAL_FILE = "calendar\.txt"[\s\S]*readHoldToday/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdySplashGif.java',
    'splash list merges OTA with drawn disk cache',
    /DISK_DIR = "tenonrail-splash"[\s\S]*addGifs\(ota[\s\S]*addGifs\(disk/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash hide prefetches one missing gif after plugin hide',
    /function hideNativeSplash\(\)[\s\S]*hideSplashGif[\s\S]*scheduleSplashDiskPrefetch\(\)/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash gif play accepts plugin state keys',
    /function playNativeSplashGif\(\)[\s\S]*accept\('splash\.gif'[\s\S]*splashGifAssetHead/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash disk prefetch extra records DATA uri and sizes',
    /function prefetchSplashDisk\(\)[\s\S]*diskUri:[\s\S]*v5Ota:[\s\S]*downloadFile\([\s\S]*tenonrail-splash\//
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdySplashGif.java',
    'splash state always has openErr and asset list head',
    /splashGifOpenErr[\s\S]*splashGifAssetN[\s\S]*splashGifAssetHead/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdySplashGif.java',
    'splash gif dialog draws behind status bar and cutout',
    /setDecorFitsSystemWindows\(win, false\)[\s\S]*setStatusBarColor\(Color.TRANSPARENT\)[\s\S]*LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash accept records gif hostY and cutout',
    /splashGifHostY: splashGifState\.splashGifHostY[\s\S]*splashGifCutout: splashGifState\.splashGifCutout/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash disk stat requires size not uri',
    /function splashDiskStat[\s\S]*Number\(st\.size\)[\s\S]*return sz > 0/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'splash accept records bundled open extra',
    /splashGifBundledN: splashGifState\.splashGifBundledN[\s\S]*splashGifOpenErr: splashGifState\.splashGifOpenErr/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdySplashGif.java',
    'splash copies bundled gif onto files dir before list',
    /copyBundledGifs\(ctx, skip, hold\)[\s\S]*addGifs\(ota[\s\S]*addGifs\(disk/
  );

  checkNot(
    'content/js/tenonrailNativeApp.js',
    'showNativeSplash must not paint page mint',
    /html\.style\.background = '#8EE0CF'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'device accounts persist session for switch',
    /ACCOUNTS_KEY[\s\S]*function rememberDeviceAccount[\s\S]*function switchDeviceAccount/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk dialog immediately install green',
    /立即安装[\s\S]*#10b981/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'hideNativeSplash fades 400ms',
    /function hideNativeSplash[\s\S]*fadeOutDuration: 400/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdySplashGif.java',
    'splash gif hide fades 400ms',
    /HIDE_FADE_MS = 400[\s\S]*alpha\(0f\)/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'apk href allows example.invalid, OSS CNAME, and aliyuncs',
    /host === 'songdu\.yun'[\s\S]*\.songdu\.yun[\s\S]*aliyuncs\.com/
  );

  check(
    'content/js/tenonrailApkGate.js',
    'invalid apk href falls back to site ftp',
    /reason: 'invalid'[\s\S]*invalid-to-ftp/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'web and native send stored session on fetchJson',
    /if \(!opts\.skipSessionCookie\) \{\s*var sid = readNativeSession\(\);/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'session cookie path is / on example.invalid',
    /host === 'songdu\.yun'[\s\S]*return '\/'/
  );

  check(
    'content/js/tenonrailNativeApp.js',
    'remember device account writes sidLen',
    /accept\('account\.switch'[\s\S]*remember/
  );

  check(
    'mobile/www/bootstrap.js',
    'gate opens living room through TenonRailBoot, not replace',
    /function openLivingRoomFromGate\([\s\S]*TenonRailBoot[\s\S]*openLivingRoom/
  );

  check(
    'mobile/android/app/src/main/res/values/styles.xml',
    'theme view default stays null so player hosts do not inherit home gray over fog',
    /<item name="android:background">@null<\/item>/
  );

  check(
    'mobile/android/app/src/main/res/values/colors.xml',
    'splash background is the mint launch color',
    /<color name="splash_background">#8EE0CF<\/color>/
  );

  check(
    'mobile/android/app/src/main/res/values/colors.xml',
    'window under splash is home color',
    /<color name="home_background">#EEF2F7<\/color>/
  );

  check(
    'mobile/android/app/src/main/res/values/styles.xml',
    'system splash icon is the committed launcher mipmap',
    /android:windowSplashScreenAnimatedIcon">@mipmap\/ic_launcher</
  );

  check(
    'content/chazuo-assets/images/splash/catalog.json',
    'splash catalog ota is apk fallback only',
    /"ota"\s*:\s*\[\s*"video5\.gif"\s*\][\s\S]*"gifs"[\s\S]*video1\.gif[\s\S]*video6\.gif/
  );

  check(
    'scripts/splash-clips.cjs',
    'splash clip add writes catalog and site splash',
    /cmdAdd\([\s\S]*writeCatalog\(cat\)[\s\S]*线上抽取/
  );

  check(
    'scripts/splash-clips.cjs',
    'splash clip add/remove writes skip.txt',
    /cmdAdd\([\s\S]*cmdRemove\([\s\S]*writeSkip/
  );

  check(
    'scripts/splash-clips.cjs',
    'splash hold writes calendar without deleting other gifs',
    /cmdHold\([\s\S]*writeCalendar[\s\S]*其它片不删/
  );

  check(
    'content/chazuo-assets/images/splash/skip.txt',
    'splash skip list drops video7',
    /video7\.gif/
  );

  check(
    'mobile/www/bootstrap.js',
    'bootstrap accepted path opens living room without enterExistingApp',
    /function boot\([\s\S]*openLivingRoomFromGate/
  );

  check(
    'mobile/android/app/src/main/res/values/strings.xml',
    'playback channel name lock and shade',
    /sdy_playback_channel">锁屏与通知栏</
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/splash-boot-debt', run };
