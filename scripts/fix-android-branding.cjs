#!/usr/bin/env node
/** 修正 Android 壳包名/字符串，并清理旧甲项目 assets */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ANDROID = path.join(ROOT, 'mobile', 'android');

const TEXT_REPLACEMENTS = [
  [/com\.ximua\.app/g, 'com.tenonrail.app'],
  [/namespace "com\.ximua\.app"/g, 'namespace "com.tenonrail.app"'],
  [/甲项目/g, '鲁班锁'],
  [/ximua\.com/g, TENONRAIL_HOST],
  [/keyAlias=other-project/g, 'keyAlias=tenonrail'],
  [/name="ximu_/g, 'name="sdy_'],
];

function walk(dir, fn) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (['build', '.gradle', 'node_modules'].includes(name)) continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, fn);
    else fn(p);
  }
}

walk(ANDROID, (file) => {
  if (!/\.(gradle|xml|properties|java|kt)$/i.test(file)) return;
  let t = fs.readFileSync(file, 'utf8');
  let orig = t;
  for (const [re, rep] of TEXT_REPLACEMENTS) t = t.replace(re, rep);
  if (t !== orig) fs.writeFileSync(file, t, 'utf8');
});

const staleAssets = path.join(ANDROID, 'app', 'src', 'main', 'assets', 'public', 'app', 'other-project');
if (fs.existsSync(staleAssets)) {
  fs.rmSync(staleAssets, { recursive: true, force: true });
  console.log('[tenonrail] removed stale android assets app/other-project');
}

console.log('[tenonrail] android branding fix done');
