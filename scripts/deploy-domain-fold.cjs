#!/usr/bin/env node
'use strict';

/**
 * 域名收口 · 服务端/网页文件部署（默认 dry-run）
 *
 * 只上传方案清单里的服务端 PHP/HTML 与网页 JS；不动 OTA bundle、不动 APK。
 * 用法：
 *   node scripts/deploy-domain-fold.cjs            # dry-run，打印本地/远端与哈希
 *   node scripts/deploy-domain-fold.cjs --apply    # 真上传（生产）
 *   node scripts/deploy-domain-fold.cjs --server-only
 *   node scripts/deploy-domain-fold.cjs --web-only
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sftp = require('./deploy-sftp.cjs');
const { loadDeployLocalEnv } = require('./deploy-local-env.cjs');

const ROOT = path.join(__dirname, '..');
const APPLY = process.argv.indexOf('--apply') >= 0;
const SERVER_ONLY = process.argv.indexOf('--server-only') >= 0;
const WEB_ONLY = process.argv.indexOf('--web-only') >= 0;

const SERVER = [
  'includes/sdy_app_state.php',
  'includes/tenonrail_native_ota_core.php',
  'includes/tenonrail_release_channel.php',
  'includes/tenonrail_app_version.php',
  'includes/tenonrail_share_meta.php',
  'share/index.php',
  'share/share.js',
  'download/index.html',
  'legal/terms.html',
  'legal/privacy.html',
  'legal/collect.html',
  'legal/paid/terms.html',
  'legal/paid/privacy.html',
  'legal/paid/collect.html',
  'content/partials/profile-overlays/works.php',
  'content/partials/profile-overlays/about-legal.php'
];

const WEB_JS = [
  'content/js/config.js',
  'content/js/native/native-config.js',
  'content/js/native/native-ota.js',
  'content/js/native/native-share.js',
  'content/js/native/native-apk.js',
  'content/js/nativePlayerTrack.js',
  'content/js/playerDocExport.js',
  'content/js/tenonrailApkGate.js',
  'content/js/tenonrailChazuoAssetBase.js',
  'content/js/tenonrailContentProfile.js',
  'content/js/tenonrailProfilePrivacy.js',
  'content/js/tenonrailThemeEngine.js',
  'content/js/tenonrailVipPay.js',
  'content/js/tenonrailLoginModal.js',
  'content/player-shell/tenonrailPlayerShareSheet.js'
];

function list() {
  if (SERVER_ONLY) return SERVER;
  if (WEB_ONLY) return WEB_JS;
  return SERVER.concat(WEB_JS);
}

function sha256(abs) {
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}

async function main() {
  const env = loadDeployLocalEnv();
  const files = list();
  const items = [];
  let missing = 0;
  files.forEach(function (rel) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) { console.log('[MISS] ' + rel); missing += 1; return; }
    const remote = sftp.remoteForFtpRel(env, rel);
    items.push({ local: abs, remote: remote, rel: rel });
    console.log((APPLY ? '[PUT] ' : '[DRY] ') + rel + ' -> ' + remote + '  sha256=' + sha256(abs).slice(0, 12));
  });
  console.log('文件数：' + items.length + (missing ? '，缺 ' + missing : ''));
  if (!APPLY) {
    console.log('DRY-RUN：没有上传。加 --apply 才会写生产。');
    return;
  }
  if (!items.length) throw new Error('没有可上传文件');
  await sftp.putFiles(env, items.map(function (x) { return { local: x.local, remote: x.remote }; }));
  console.log('[OK] 已上传 ' + items.length + ' 个文件并 chown www:www');
  console.log('下一步：');
  console.log('  node scripts/verify-native-app-server.cjs');
  console.log('  TENONRAIL_EVOLVE_RERUN=1 node regression/run.cjs remote --only=sync-auth-legal');
  console.log('  然后才谈 stable 晋升。');
}

main().catch(function (e) {
  console.error('[FAIL] ' + (e && e.message ? e.message : e));
  process.exit(1);
});
