'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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

  const pack = read('scripts/splash-pack.cjs');
  const ota = read('mobile/www/tenonrailNativeOta.js');
  const java = read('mobile/android/app/src/main/java/com/your-project/app/SdySplashGif.java');
  const cat = read('content/chazuo-assets/images/splash/catalog.json');

  pass(
    'empty catalog.ota does not fall back to all gifs',
    /hasOwnProperty\.call\(row, 'ota'\)/.test(pack) && /return uniqueGifNames\(readCatalog\(\)\.ota\)/.test(pack)
  );
  pass(
    'OTA engine does not download splash gifs',
    ota.indexOf('chazuo-assets/images/splash') >= 0 || ota.indexOf('chazuo-assets\\/images\\/splash') >= 0
  );
  pass(
    'splash pick downloads missing gif from site splash',
    /SITE_SPLASH = "https:\/\/example.com\/tenonrail\/splash\/"/.test(java) &&
      /pickCatalogName/.test(java) &&
      /downloadSplashGif/.test(java)
  );
  pass(
    'first install plays bundled video5 without download',
    /sdy_splash_daily_v1/.test(java) &&
      /dailySplashEnabled/.test(java) &&
      /fallbackName/.test(java) &&
      /first-miss/.test(java)
  );
  pass(
    'catalog ota is video5 fallback only',
    /"ota"\s*:\s*\[\s*"video5\.gif"\s*\]/.test(cat) && /video1\.gif/.test(cat) && /video6\.gif/.test(cat)
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/splash-pick', run };
