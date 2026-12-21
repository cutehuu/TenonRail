'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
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
    'includes/tenonrail_app_version.php',
    'apk_url stays on example.invalid for old in-app download',
    /\$ver\['apk_url'\] = \$ftp/
  );

  check(
    'includes/tenonrail_app_version.php',
    'apk_url_oss is a signed GET of the per-code OSS object',
    /\$ver\['apk_url_oss'\] = \$oss/
  );

  check(
    'includes/oss-signed-url.php',
    'PHP APK OSS URL skips default aliyuncs host',
    /function sdy_oss_apk_query_url_allowed/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'auto-behind actually starts ota check',
    /native\.checkOtaHotUpdate\(\{\s*from: 'auto-behind'\s*\}\)/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'ver-line accept key includes the painted line',
    /key: 'vl-' \+ String\(text/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'profile version area shows reload after silent ota',
    /已更新，点击刷新后生效[\s\S]{0,200}data-tenonrail-ota-reload/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'settings ota reload paint accept',
    /accept\('settings\.ota-reload'/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'version line reads applied rev from localStorage backup',
    /function readAppliedRevisionBackup\(/
  );

  /* 2026-11-20 跟现网对齐：原来断言写死 var pageRev = Math.max(bundledRev, metaRev)，
     而现网 2026-11-19 已故意改成 var pageRev = bundledRev（注释：壳内跑号只认本页 bundled，
     meta 是「盘上应用过的号」，不是正在跑的树——修的是「设置页显示 1795058628 而实际跑壳内旧树」）。
     断言的语义还在（bundled 取不到时回落 appliedRev），只是字面要走现网这一支。 */
  check(
    'content/js/tenonrailAppBuildInfo.js',
    'apk page version reads bundled only, falls back to applied rev when bundled is 0',
    /var pageRev = bundledRev;[\s\S]{0,200}return String\(appliedRev \|\| 0\)/
  );

  check(
    'includes/tenonrail_app_version.php',
    'store APK has no second required_code',
    /'version_code'\s*=>\s*\d+/
  );

  checkNot(
    'includes/tenonrail_native_ota_core.php',
    'ota manifest must not gate on apk_version_code',
    /apk_version_code/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'profile construction switch is stripped leftover-only',
    /function stripPlayerUiFlagNodes[\s\S]*leftover-btn/
  );

  checkNot(
    'content/js/tenonrailAppBuildInfo.js',
    'profile must not create construction switch',
    /原生播放页：开（施工）/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'profile badge shows installed shell label',
    /info\.shellLabel/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'profile badge tap downloads apk instead of copy',
    /downloadApkIfNewer/
  );

  checkNot(
    'content/js/tenonrailAppBuildInfo.js',
    'profile badge must not copy version payload',
    /lastCopyPayload|clipboard\.writeText|buildCopyPayload/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'profile badge shows ota downloading capsule bar',
    /有更新，正在下载[\s\S]*tenonrail-app-build-info__ota-bar-fill/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'check-update row is shell / ota only',
    /lastDisplayText = formatShellOtaLine\(info\.shellLabel, active\)/
  );

  checkNot(
    'content/js/tenonrailAppBuildInfo.js',
    'profile badge must not show stale OTA失败 label',
    /parts\.push\('OTA失败'\)/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'profile badge tap retries OTA when behind remote',
    /checkOtaHotUpdate\(\{ force: true, from: 'profile-tap' \}\)/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'auto OTA check when badge sees behind remote',
    /maybeAutoCheckOtaBehind\(badgeInfo\)/
  );

  checkNot(
    'content/js/tenonrailAppBuildInfo.js',
    'ensureBadgeElements must not recurse into renderOtaDownloading',
    /function ensureBadgeElements\(\) \{[\s\S]*?renderOtaDownloading\([\s\S]*?return nodes;/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'renderOtaDownloading paints settings progress under logout',
    /function renderOtaDownloading\(progress\) \{[\s\S]*settingsProgressEl\(\)/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'ota download progress skips mid-check loadBuildInfo',
    /isOtaHotChecking\(\)\) \{\s*return;/
  );

  check(
    'content/js/tenonrailAppBuildInfo.js',
    'ota download progress accept probe',
    /accept\('ota-download\.profile-progress'/
  );

  check(
    'includes/sdy_app_state.php',
    'bootstrap returns native_session when logged in',
    /\$payload\['native_session'\] = session_id\(\)/
  );

  check(
    'scripts/deploy-native-app-server.cjs',
    'device name map is in the server deploy file list',
    /'includes\/tenonrail_device_names\.php'/
  );

  checkNot(
    'version_tenonrail.php',
    'version API must not expose required_code',
    /'required_code'\s*=>/
  );

  checkNot(
    'mobile/www/tenonrailNativeOta.js',
    'ota engine must not skip when apk required',
    /skip-apk-required/
  );

  checkNot(
    'mobile/www/tenonrailNativeOta.js',
    'OTA engine must not force-eat a stale page',
    /function eatStalePageOnce/
  );

  check(
    'scripts/upload-tenonrail-apk-ftp.cjs',
    'APK FTP primary path is brand example.invalid',
    /https:\/\/songdu\.yun\/' \+ APK_REMOTE_NAME/
  );

  check(
    'scripts/verify-native-app-server.cjs',
    'APK verify HEADs the OSS object',
    /headOssApk/
  );

  check(
    'mobile/www/app/your-project/js/tenonrailNativeOta.js',
    'ota failure writes accept probe',
    /accept\('ota\.check\.fail'/
  );

  check(
    'mobile/www/tenonrailNativeOta.js',
    'OTA heals stale index.html missing NativePlayer tag',
    /function ensureOtaIndexHasNativePlayer[\s\S]*tenonrailNativePlayer[\s\S]*ota-index\.heal/
  );

  check(
    'scripts/tenonrail-page-build.cjs',
    'APK sync skips extra splash gifs',
    /isExtraApkSplashGif\(from\)\) return/
  );

  check(
    'scripts/publish-mobile-native-ota.cjs',
    'OTA publish restores splash catalog and ota-listed gifs',
    /restoreOtaSplash\(path\.join\(publishRoot/
  );

  check(
    'mobile/android/app/build.gradle',
    'apk does not compress splash gifs in assets',
    /androidResources[\s\S]*noCompress \+= 'gif'/
  );

  check(
    'scripts/deploy-native-app-server.cjs',
    'vip-shelf.php is copied in server deploy pack',
    /'api\/vip-shelf\.php'/
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/ota-hotupdate-debt', run };
