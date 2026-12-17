'use strict';

const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..');
const chazuoRoot = path.join(repo, '..', 'songduke');
const contentJs = path.join(repo, 'content', 'js');
const divineDir = path.join(contentJs, 'divineModeEarlyInit');
const assetsDir = path.join(repo, 'content', 'chazuo-assets');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) {
    console.warn('[skip] missing', src);
    return;
  }
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dest, name);
    if (fs.statSync(s).isDirectory()) copyRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function patchDivineSources() {
  if (!fs.existsSync(divineDir)) return;
  const files = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const abs = path.join(dir, name);
      if (fs.statSync(abs).isDirectory()) walk(abs);
      else if (/\.js$/i.test(name)) files.push(abs);
    }
  })(divineDir);
  const entry = path.join(contentJs, 'divineModeEarlyInit.js');
  if (fs.existsSync(entry)) files.push(entry);

  files.forEach(function (file) {
    let s = fs.readFileSync(file, 'utf8');
    const orig = s;
    s = s.replace(/script\.src = '\/js\/three\//g, "script.src = window.resolveChazuoAsset('/js/three/");
    s = s.replace(/script\.src = "\/js\/three\//g, 'script.src = window.resolveChazuoAsset("/js/three/');
    s = s.replace(/`url\(\/images\//g, '`url(${window.resolveChazuoAsset(\'/images/');
    s = s.replace(/url\(\/images\//g, "url(${window.resolveChazuoAsset('/images/");
    s = s.replace(/const configPath = '\/js\/divineModeEarlyInit\//g,
      "const configPath = window.resolveChazuoAsset('/js/divineModeEarlyInit/");
    s = s.replace(/const basePath = '\/images\//g, "const basePath = window.resolveChazuoAsset('/images/");
    s = s.replace(/this\.getImageVersion\('\/images\//g, "this.getImageVersion(window.resolveChazuoAsset('/images/");
    if (s !== orig) fs.writeFileSync(file, s, 'utf8');
  });
}

function main() {
  const srcJs = path.join(chazuoRoot, 'js');
  if (!fs.existsSync(srcJs)) {
    console.error('songduke js not found at', srcJs);
    process.exit(1);
  }
  fs.mkdirSync(divineDir, { recursive: true });
  fs.copyFileSync(path.join(srcJs, 'divineModeEarlyInit.js'), path.join(contentJs, 'divineModeEarlyInit.js'));
  copyRecursive(path.join(srcJs, 'divineModeEarlyInit'), divineDir);
  copyRecursive(
    path.join(divineDir, 'plugins', 'background', 'images'),
    path.join(assetsDir, 'images')
  );
  const threeSrc = path.join(srcJs, 'three');
  const threeDest = path.join(contentJs, 'three');
  fs.mkdirSync(threeDest, { recursive: true });
  [
    'three-core-wrapper.js',
    'three.module.min.js',
    'three.core.min.js',
    'three.min.js',
  ].forEach(function (name) {
    const from = path.join(threeSrc, name);
    if (!fs.existsSync(from)) {
      console.warn('[skip] missing', from);
      return;
    }
    fs.copyFileSync(from, path.join(threeDest, name));
  });
  patchDivineSources();
  console.log('[ok] synced chazuo divine bundle into content/js');
}

main();
