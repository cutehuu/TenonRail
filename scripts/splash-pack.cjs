/* 2026-11-30 只读哨兵：开屏 catalog 写构建产物，写前解锁写后恢复（欠账22） */
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 鲁班锁 · 开屏打包：APK 只留最小兜底，OTA 只带 catalog.ota。
 * 新片进 catalog.gifs + splash/，不进 APK / 不进 OTA。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const SPLASH_DIR = path.join(repoRoot, 'content', 'chazuo-assets', 'images', 'splash');
const SITE_DIR = path.join(repoRoot, 'splash');
const CATALOG_NAME = 'catalog.json';

function asGif(raw) {
  let n = String(raw || '').trim().toLowerCase();
  n = n.replace(/^.*[\\/]/, '');
  if (!n) return '';
  if (!n.endsWith('.gif')) n += '.gif';
  return n;
}

function uniqueGifNames(names) {
  return Array.from(new Set((names || []).map(asGif).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function listDirGifs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((n) => /\.gif$/i.test(n))
    .map((n) => n.toLowerCase())
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function emptyCatalog() {
  return { version: 1, apkFallback: '', ota: [], gifs: [] };
}

function readCatalog() {
  const p = path.join(SPLASH_DIR, CATALOG_NAME);
  if (!fs.existsSync(p)) {
    const gifs = listDirGifs(SPLASH_DIR);
    return { version: 1, apkFallback: '', ota: gifs.slice(), gifs: gifs.slice() };
  }
  try {
    const row = JSON.parse(fs.readFileSync(p, 'utf8'));
    const gifs = uniqueGifNames(row.gifs && row.gifs.length ? row.gifs : listDirGifs(SPLASH_DIR));
    const ota = Object.prototype.hasOwnProperty.call(row, 'ota')
      ? uniqueGifNames(row.ota)
      : uniqueGifNames(gifs);
    return {
      version: Number(row.version) || 1,
      apkFallback: asGif(row.apkFallback),
      ota: ota,
      gifs: gifs,
    };
  } catch (e) {
    return emptyCatalog();
  }
}

function smallestExisting(names, dir) {
  let best = '';
  let bestSize = Infinity;
  uniqueGifNames(names).forEach((name) => {
    const full = path.join(dir, name);
    if (!fs.existsSync(full)) return;
    const sz = fs.statSync(full).size;
    if (sz > 0 && sz < bestSize) {
      best = name;
      bestSize = sz;
    }
  });
  return best;
}

function apkFallback() {
  const cat = readCatalog();
  return smallestExisting(cat.ota.length ? cat.ota : cat.gifs, SPLASH_DIR);
}

function otaNames() {
  return uniqueGifNames(readCatalog().ota);
}

function isExtraApkSplashGif(absPath) {
  const norm = String(absPath || '').replace(/\\/g, '/');
  if (!/chazuo-assets\/images\/splash\/[^/]+\.gif$/i.test(norm)) return false;
  const fallback = apkFallback();
  if (!fallback) return false;
  return path.basename(norm).toLowerCase() !== fallback;
}

function writeCatalog(cat) {
  const ota = uniqueGifNames(cat.ota);
  const gifs = uniqueGifNames(cat.gifs);
  const fallback = smallestExisting(ota.length ? ota : gifs, SPLASH_DIR);
  const body = JSON.stringify({
    version: Number(cat.version) || 1,
    apkFallback: fallback,
    ota: ota,
    gifs: gifs,
  }, null, 2) + '\n';
  fs.mkdirSync(SPLASH_DIR, { recursive: true });
  fs.writeFileSync(path.join(SPLASH_DIR, CATALOG_NAME), body);
  fs.mkdirSync(SITE_DIR, { recursive: true });
  fs.writeFileSync(path.join(SITE_DIR, CATALOG_NAME), body);
  return fallback;
}

function restoreOtaSplash(publishSplashDir) {
  fs.mkdirSync(publishSplashDir, { recursive: true });
  ['skip.txt', 'calendar.txt', CATALOG_NAME].forEach((name) => {
    const from = path.join(SPLASH_DIR, name);
    if (fs.existsSync(from)) {
      fs.copyFileSync(from, path.join(publishSplashDir, name));
    }
  });
  otaNames().forEach((name) => {
    const from = path.join(SPLASH_DIR, name);
    if (fs.existsSync(from)) {
      fs.copyFileSync(from, path.join(publishSplashDir, name));
    }
  });
}

module.exports = {
  SPLASH_DIR,
  SITE_DIR,
  apkFallback,
  otaNames,
  isExtraApkSplashGif,
  readCatalog,
  writeCatalog,
  restoreOtaSplash,
  uniqueGifNames,
  asGif,
};
