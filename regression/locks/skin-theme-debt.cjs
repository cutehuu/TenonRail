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
    'content/js/tenonrailThemeEngine.js',
    'player-skin.catalog accept fireplace and pond',
    /fireplace: nextIds.indexOf\('fireplace'\) >= 0 \? 1 : 0[\s\S]*pond: nextIds.indexOf\('pond'\) >= 0 \? 1 : 0/
  );

  check(
    'content/js/tenonrailThemeEngine.js',
    'skin pack accept when hydrating from native disk or persist fails',
    /reason: 'hydrate-disk'[\s\S]*reason: 'persist-fail'|reason: 'persist-fail'[\s\S]*reason: 'hydrate-disk'/
  );

  checkNot(
    'content/js/tenonrailThemeEngine.js',
    'store thumb URL must not append version query',
    /function thumbUrl\(item\) \{[\s\S]*\?v=/
  );

  check(
    'content/js/tenonrailThemeEngine.js',
    'store thumb/preview rewrite songduke skins to siteBase',
    /function sameSiteSkinUrl[\s\S]*songduke\\.com/
  );

  check(
    'content/js/tenonrailFonts.js',
    'App web 拙楷 uses convertFileSrc of APK asset',
    /function apkZhuokaiHref[\s\S]*file:\/\/\/android_asset\/public\/app\/tenonrail\/fonts\/zhuokai\.ttf[\s\S]*convertFileSrc/
  );

  check(
    'content/js/tenonrailFonts.js',
    '拙楷 unicode-range leaves rare planes to system CJK',
    /unicode-range: U\+0000-00FF/
  );

  check(
    'content/js/tenonrailFonts.js',
    'App web 拙楷 loads the APK asset, not the OTA path',
    /android_asset\/public\/app\/tenonrail\/fonts\/zhuokai\.ttf/
  );

  check(
    'content/js/tenonrailFonts.js',
    'web face accept after inject',
    /accept\('lyric-font\.face'/
  );

  check(
    'content/js/tenonrailThemeEngine.js',
    'theme catalog accept probe',
    /accept\('player-skin\.catalog'/
  );

  check(
    'content/js/tenonrailThemeEngine.js',
    'theme pack accept probe',
    /accept\('player-skin\.pack'/
  );

  check(
    'content/js/tenonrailThemeEngine.js',
    'theme apply accept probe',
    /accept\('player-skin\.apply'/
  );

  check(
    'content/js/tenonrailThemeEngine.js',
    'theme font accept probe writes _fonts',
    /writeNativeFile\('_fonts'[\s\S]*accept\('player-font\.get'/
  );

  check(
    'content/js/tenonrailThemeEngine.js',
    'theme font durable-hit before network fetch',
    /hydrateFontFromDurable[\s\S]*durable-hit/
  );

  check(
    'content/js/tenonrailThemeEngine.js',
    'web remote gif paint accept',
    /accept\('player-skin\.web-gif'/
  );

  check(
    'content/js/tenonrailChazuoAssetBase.js',
    'native dakai points at dakai.ttf not zhuokai',
    /\/fonts\/dakai[\s\S]*fonts\/dakai\.ttf/
  );

  check(
    'content/js/tenonrailChazuoAssetBase.js',
    'App 东方大楷 downloads from skins/fonts, not the APK asset',
    /songduke\.com\/tenonrail\/skins\/fonts\/dakai\.ttf/
  );

  check(
    'content/js/tenonrailChazuoAssetBase.js',
    'chazuo zhuokai on App uses the same APK asset as Java',
    /fonts\/zhuokai[\s\S]*android_asset\/public\/app\/tenonrail\/fonts\/zhuokai\.ttf/
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/skin-theme-debt', run };
