#!/usr/bin/env node
/** 鲁班锁 · 第二轮品牌替换（含 OTA 常量、Cap 插件名等） */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', '.gradle', 'build', '.git', '.cache', 'dist']);

const REPLACEMENTS = [
  [/TenonRailNativeOta/g, 'TenonRailNativeOta'],
  [/TenonRailCapNativePrefs/g, 'TenonRailCapNativePrefs'],
  [/ximu_ota_revision_v1/g, 'tenonrail_ota_revision_v1'],
  [/ximu_ota_last_run_v1/g, 'tenonrail_ota_last_run_v1'],
  [/tenonrail-ota/g, 'tenonrail-ota'],
  [/ximu_privacy_accepted_v1/g, 'tenonrail_privacy_accepted_v1'],
  [/ximu_app_entry_meta_v1/g, 'tenonrail_app_entry_meta_v1'],
  [/app\/tenonrail\//g, 'app/your-project/'],
  [/tenonrail-release\.keystore/g, 'tenonrail-release.keystore'],
  [/alias\s*=\s*'your-project'/g, "alias = 'your-project'"],
  [/upload-tenonrail-apk-ftp/g, 'upload-tenonrail-apk-ftp'],
  [/__XIMU_OTA_REVISION__/g, '__TENONRAIL_OTA_REVISION__'],
  [/data-tenonrail-logged-in/g, 'data-tenonrail-logged-in'],
  [/tenonrail-profile-/g, 'tenonrail-profile-'],
  [/[a-z]:\\\\other-project\\\\/gi, '<PROJECT_HOME>/'],
  [/[a-z]:\/other-project\//gi, '<PROJECT_HOME>/'],
];

function walk(dir, fn) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, fn);
    else fn(p);
  }
}

function isTextFile(p) {
  return /\.(cjs|js|ts|json|php|html|css|md|gradle|properties|xml|ps1|example|env)$/i.test(p);
}

let n = 0;
walk(ROOT, (file) => {
  if (!isTextFile(file)) return;
  if (file.includes('fix-branding-pass2.cjs')) return;
  let t = fs.readFileSync(file, 'utf8');
  let orig = t;
  for (const [re, rep] of REPLACEMENTS) {
    t = t.replace(re, rep);
  }
  if (t !== orig) {
    fs.writeFileSync(file, t, 'utf8');
    n++;
  }
});

console.log('[tenonrail] branding pass2 updated', n, 'files');

// Remove obsolete www filenames if renamed copies exist
const www = path.join(ROOT, 'mobile', 'www');
const obsolete = ['tenonrail-app-config.js', 'ximuNativeOta.js', 'ximuNativeBootstrapEarly.js'];
obsolete.forEach((f) => {
  const p = path.join(www, f);
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

console.log('[tenonrail] removed obsolete tenonrail www filenames');
