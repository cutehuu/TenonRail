#!/usr/bin/env node
/** 鲁班锁 · scripts/ 目录第三轮品牌/路径替换 */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const HOST_RE = require('./lib/tenonrail-project-config.cjs').hostRe();
const fs = require('fs');
const path = require('path');

const SCRIPTS = path.resolve(__dirname);
const ROOT = path.resolve(SCRIPTS, '..');

const REPLACEMENTS = [
  [/ximu_native_ota_core/g, 'tenonrail_native_ota_core'],
  [/ximu_native_deploy_unpack_core/g, 'tenonrail_native_deploy_unpack_core'],
  [/ximu_native_deploy_unpack/g, 'tenonrail_native_deploy_unpack'],
  [/ximu_native_ota_read_manifest/g, 'tenonrail_native_ota_read_manifest'],
  [/ximu_native_ota/g, 'tenonrail_native_ota'],
  [/ximu_deploy_unpack/g, 'tenonrail_deploy_unpack'],
  [/ximu_deploy/g, 'tenonrail_deploy'],
  [/ximu_release_version/g, 'tenonrail_release_version'],
  [/ximu_get_release_version/g, 'tenonrail_get_release_version'],
  [/version_ximu\.php/g, 'version_tenonrail.php'],
  [/XimuNativeVerify/g, 'TenonRailNativeVerify'],
  [/XimuDeployFast/g, 'TenonRailDeployFast'],
  [/X-other-project-Deploy-Token/g, 'X-TenonRail-Deploy-Token'],
  [/upload-tenonrail-apk-ftp/g, 'upload-tenonrail-apk-ftp'],
  [/other-project-deploy-staging\.zip/g, 'tenonrail-deploy-staging.zip'],
  [/other-project-native-deploy/g, 'tenonrail-native-deploy'],
  [/\/other-project\//g, '/your-project/'],
  [new RegExp(HOST_RE + '/other-project', 'g'), TENONRAIL_HOST + '/tenonrail'],
  [/other-project\.apk/g, 'tenonrail.apk'],
  [/'other-project\.apk'/g, "'tenonrail.apk'"],
  [/APK_REMOTE_NAME = 'other-project\.apk'/g, "APK_REMOTE_NAME = 'tenonrail.apk'"],
  [/app\/other-project/g, 'app/tenonrail'],
  [/E:\\\\other-project\\\\/gi, 'G:\\\\tenonrail\\\\'],
  [/E:\/other-project\//gi, '<PROJECT_HOME>/'],
  [/\bximu\b/g, 'your-project'],
  [/other-project/g, 'your-project'],
  [/ximua\.com/g, TENONRAIL_HOST],
  [/\[other-project\]/g, '[tenonrail]'],
];

function walk(dir, fn) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, fn);
    else if (/\.(cjs|js|json|md|php|ps1|env)$/i.test(name)) fn(p);
  }
}

let n = 0;
walk(SCRIPTS, (file) => {
  if (file.includes('fix-scripts-branding.cjs')) return;
  let t = fs.readFileSync(file, 'utf8');
  let orig = t;
  for (const [re, rep] of REPLACEMENTS) t = t.replace(re, rep);
  if (t !== orig) {
    fs.writeFileSync(file, t, 'utf8');
    n++;
  }
});

// Rename upload script if still old name
const oldApk = path.join(SCRIPTS, 'upload-tenonrail-apk-ftp.cjs');
const newApk = path.join(SCRIPTS, 'upload-tenonrail-apk-ftp.cjs');
if (fs.existsSync(oldApk) && !fs.existsSync(newApk)) {
  fs.renameSync(oldApk, newApk);
  console.log('[tenonrail] renamed upload-tenonrail-apk-ftp.cjs -> upload-tenonrail-apk-ftp.cjs');
}

console.log('[tenonrail] scripts branding pass3 updated', n, 'files');
