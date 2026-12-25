'use strict';
const cssRules = require('../lib/css-rules.cjs');
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function fail(msg) {
    ok = false;
    lines.push('[FAIL] ' + msg);
  }
  function pass(msg) {
    lines.push('[OK] ' + msg);
  }

  const engine = read(root, 'content/js/tenonrailThemeEngine.js');
  if (!engine) {
    fail('missing content/js/tenonrailThemeEngine.js');
  } else {
    if (!/ENGINE_VERSION = 1/.test(engine)) fail('engineVersion must be 1');
    else pass('engineVersion is 1');
    if (!/reason: 'reject-kind'/.test(engine)) fail('apply must reject unknown kind');
    else pass('apply rejects unknown kind');
    if (!/theme\.json/.test(engine)) fail('apply must read theme.json');
    else pass('apply reads theme.json');
    if (/tenonrail-ota\/current/.test(engine)) fail('engine must not write OTA current');
    else pass('engine does not write OTA current');
    if (!/player-skin\.catalog/.test(engine) || !/player-skin\.pack/.test(engine) || !/player-skin\.apply/.test(engine)) {
      fail('engine missing accept probes');
    } else {
      pass('engine has catalog/pack/apply probes');
    }
    if (/function thumbUrl[\s\S]*\?v=/.test(engine)) {
      fail('thumbUrl must not append catalog version or sha');
    } else {
      pass('thumbUrl is a bare store thumb URL');
    }
    if (!/function previewUrl/.test(engine) || !/item\.preview \|\| item\.thumb/.test(engine)) {
      fail('previewUrl must prefer item.preview');
    } else {
      pass('previewUrl prefers the preview field');
    }
    if (!/opts\.onProgress/.test(engine) || !/packKnownBytes/.test(engine)
        || !/SdyThemePackFetch\.fetchPackBuffer/.test(engine)) {
      fail('ensurePack progress must use xhr total or catalog size, not only the 600000 fake curve');
    } else {
      pass('ensurePack reports download progress from bytes');
    }
    if (!/SdyThemePackFetch\.timedEnsure/.test(engine)) {
      fail('ensurePackFetch must call timedEnsure');
    } else {
      pass('ensurePackFetch delegates timedEnsure');
    }
    if (!/function ensureFont/.test(engine) || !/_fonts/.test(engine) || !/player-font\.get/.test(engine)) {
      fail('engine must download theme fonts onto _fonts disk');
    } else {
      pass('engine downloads xuandong/dakai onto _fonts');
    }
    if (!/function hydrateFontFromDurable/.test(engine) || !/durable-hit/.test(engine)) {
      fail('engine must read xuandong/dakai from SdyDurableCache on web');
    } else {
      pass('engine hydrates theme fonts from durable cache');
    }
    if (!/function canWebRemote/.test(engine) || !/function ensureWebTheme/.test(engine)
        || !/function webAssetUrl/.test(engine) || !/player-skin\.web-gif/.test(engine)
        || !/web-remote/.test(engine)) {
      fail('engine must paint store gifs from skins/work URLs on web');
    } else {
      pass('engine has web-remote gif path');
    }
    if (!/function sameSiteSkinUrl/.test(engine) || !/songduke\\.com/.test(engine)) {
      fail('engine must rewrite songduke skin URLs to siteBase');
    } else {
      pass('engine rewrites songduke skin URLs to siteBase');
    }
    const packUrl = read(root, 'content/js/tenonrailThemePackUrl.js');
    if (!packUrl || !/function packUrlOk/.test(packUrl) || !/songdu\\.yun/.test(packUrl)
        || !engine || !/SdyThemePackUrl\.packUrlOk/.test(engine)) {
      fail('engine must allow example.invalid skin pack URLs on App apiBase');
    } else {
      pass('engine allows example.invalid pack URLs');
    }
    if (!/function hydrateFontFromDisk/.test(engine) || !/write-fail/.test(engine) || !/isFontId/.test(engine)) {
      fail('engine must hydrate disk fonts, fail writes, and keep font ids off the store');
    } else {
      pass('engine hydrates disk fonts and does not treat font ids as store packs');
    }
    if (!/function readNativeTheme/.test(engine) || !/hydrate-disk/.test(engine) || !/onDisk: !!pack.onDisk/.test(engine)) {
      fail('engine must hydrate packs from tenonrail-skins after OTA');
    } else {
      pass('engine hydrates packs from native disk');
    }
    if (/map\[id\] = packs\[id\]/.test(engine)) {
      fail('persistPacks must not store zip blobs in IDB');
    } else {
      pass('persistPacks stores theme metadata only');
    }
    if (!/function dropGonePacks/.test(engine) || !/function dropPack/.test(engine)) {
      fail('engine missing catalog drop cleanup');
    } else {
      pass('engine drops packs gone from catalog');
    }
  }

  const asset = read(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyChazuoAsset.java');
  if (!asset) {
    fail('missing SdyChazuoAsset.java');
  } else {
    if (!/tenonrail-skins/.test(asset) && !/SdySkinStore\.packDir/.test(asset)) {
      fail('SdyChazuoAsset must look skins dir first');
    } else {
      pass('SdyChazuoAsset looks skins dir before OTA');
    }
    const skinsIdx = asset.indexOf('SdySkinStore.packDir');
    const otaIdx = asset.indexOf('OTA_CURRENT_REL');
    if (skinsIdx < 0 || otaIdx < 0 || skinsIdx > otaIdx) {
      fail('skins lookup must sit before OTA current');
    } else {
      pass('skins lookup is before OTA current');
    }
  }

  const store = read(root, 'mobile/android/app/src/main/java/com/your-project/app/SdySkinStore.java');
  if (!store) {
    fail('missing SdySkinStore.java');
  } else if (/tenonrail-ota/.test(store) && /OTA_CURRENT/.test(store)) {
    fail('SdySkinStore must not write OTA current');
  } else {
    pass('SdySkinStore stays under tenonrail-skins');
    if (/jiangnan/.test(store) || /hehua/.test(store)) {
      fail('SdySkinStore builtin must not include scenic store ids');
    } else {
      pass('SdySkinStore builtin matches JS builtins');
    }
    if (!/FONT_IDS/.test(store) || !/xuandong/.test(store) || !/dakai/.test(store)) {
      fail('SdySkinStore must reserve xuandong/dakai as font ids');
    } else {
      pass('SdySkinStore reserves font ids');
    }
  }

  const registry = read(root, 'content/player-shell/mode/playerModeRegistry.js');
  if (registry) {
    if (/jiangnan: \{ nativeUi:/.test(registry)) fail('jiangnan must not stay in NATIVE_MODE_SPEC');
    else pass('jiangnan left builtin spec');
    if (/yanshou: \{ nativeUi:/.test(registry)) fail('yanshou must not enter NATIVE_MODE_SPEC');
    else pass('NATIVE_MODE_SPEC has no yanshou');
    if (!/SdyThemeEngine\.isStoreId/.test(registry)) fail('migrateModeId must pass store ids');
    else pass('migrateModeId passes store ids');
  }

  const sheet = read(root, 'content/player-shell/mode/playerModeSheet.js');
  if (sheet) {
    if (!/ids: \['cloud', 'wave'\]/.test(sheet) || /jiangnan/.test(sheet)) {
      fail('built-in CATS immersive must be cloud+wave; scenic ids are store');
    } else {
      pass('built-in CATS immersive is cloud+wave');
    }
    if (!/latestStoreItems/.test(sheet) || !/slice\(items.length - 3\)/.test(sheet)) {
      fail('sheet must show only the latest 3 store items');
    } else {
      pass('sheet shows latest 3 store items');
    }
    if (!/data-store-block', 'latest'/.test(sheet) || !/full-player-mode-latest/.test(sheet)
        || !/storeItemsInImmersive/.test(sheet) || !/function pageThemes[\s\S]*storeItemsInImmersive/.test(sheet)
        || !/listEl\.insertBefore\(host, listEl\.firstChild\)/.test(sheet)) {
      fail('recommend row must scroll inside the list, not sit above it');
    } else {
      pass('recommend row scrolls with the sheet list');
    }
    if (!/kind === 'progress'\) label = '下载中'/.test(sheet)
        || !/kind === 'done'\) label = '使用中，去看看'/.test(sheet)
        || !/previewReadySee\[id\][\s\S]*applyThemeAndEnter\(id\)/.test(sheet)) {
      fail('preview use button must show 下载中 then 使用中，去看看 and enter on tap');
    } else {
      pass('preview use button follows download then enter');
    }
    const dlStart = sheet.indexOf('function startPreviewDownload');
    const onUse = sheet.indexOf('function onPreviewUse');
    const dlFn = dlStart >= 0 && onUse > dlStart ? sheet.slice(dlStart, onUse) : '';
    if (!dlFn || /registry\.setMode/.test(dlFn) || !/ready-stay/.test(dlFn) || !/setPreviewUseUi\(id, 'done'/.test(dlFn)) {
      fail('preview download must stay on 使用中，去看看 and not setMode');
    } else {
      pass('preview download stays on the preview button');
    }
    if (/full-player-mode-search/.test(sheet) && /placeholder/.test(sheet)) {
      fail('search field must be gone');
    } else {
      pass('search field removed');
    }
    if (/paintBanners/.test(sheet) || /full-player-mode-banner'/.test(sheet)) {
      fail('store banners must be gone');
    } else {
      pass('store banners removed');
    }
    if (!/openPreview\(mode\.id\)/.test(sheet) || !/openPreview\(item\.id\)/.test(sheet)) {
      fail('cards must open the preview overlay');
    } else {
      pass('cards open the preview overlay');
    }
    const hit = read(root, 'content/player-shell/mode/playerModePreviewHit.js');
    if (!hit || !/need-update/.test(hit) || !/ui-miss/.test(hit) || !/player-skin\.preview/.test(hit)) {
      fail('store pick/preview must accept need-update and preview ui-miss');
    } else {
      pass('store pick/preview accept need-update and ui-miss');
    }
    if (!/currentCat = 'classic'/.test(sheet) || !/scrollTop\(listEl, 0\)/.test(sheet)
        || /scrollToCat\(currentCat/.test(sheet)) {
      fail('style sheet must open on classic at the top');
    } else {
      pass('style sheet opens on classic at the top');
    }
    if (!/thumb:builtin:/.test(sheet) || !/changed\) paintStoreBlocks/.test(sheet)) {
      fail('builtin thumbs must not remount on catalog refresh');
    } else {
      pass('catalog refresh does not remount builtin thumbs');
    }
    if (!/function sizePreviewSlides/.test(sheet) || !/function syncPreviewMeta/.test(sheet)
        || !/touchmove/.test(sheet) || /function previewSlideHtml[\s\S]{0,500}立即使用/.test(sheet)) {
      fail('preview swipe must move images only and update the fixed meta');
    } else {
      pass('preview swipe moves images only');
    }
    if (!/PREVIEW_KEY = 'player-mode-preview'/.test(sheet) || !/closeUntil\(MODE_KEY\)/.test(sheet)) {
      fail('preview must stack above player-mode and close both layers');
    } else {
      pass('preview stacks and can close both layers');
    }
    if (!/使用中，去看看/.test(sheet) || !/themeNeedsDownload/.test(sheet)) {
      fail('preview use button must handle download vs apply');
    } else {
      pass('preview use button has download and apply paths');
    }
    if (!/canWebRemote/.test(sheet) || !/isNativeApp/.test(sheet)) {
      fail('preview must skip store zip download on web remote skins');
    } else {
      pass('preview skips zip download for web remote skins');
    }
    const fog = read(root, 'content/js/nativePlayerEnterFog.js');
    const gifHold = read(root, 'content/js/nativePlayerEnterGifHold.js');
    const packFetch = read(root, 'content/js/tenonrailThemePackFetch.js');
    if (!gifHold || !/overlayLive/.test(gifHold) || !/holdGif/.test(gifHold)
        || !/nativeGifPinned = false/.test(gifHold)
        || !fog || !/GifHold\.beforeVisual/.test(fog) || !/GifHold\.afterVisual/.test(fog)
        || !packFetch || !/function fetchPackBuffer/.test(packFetch)
        || !/Number\(item\.size\)/.test(engine || '')) {
      fail('gif store skins must applyNativeVisual when native overlay is already open');
    } else {
      pass('gif re-enter applies visual while overlay is live');
    }
  }

  const add = read(root, 'scripts/add-player-skin.cjs');
  if (add) {
    if (!/writeStorePacks/.test(add) || !/--store/.test(add)) fail('add-player-skin missing --store');
    else pass('add-player-skin has --store');
    if (!/opts\.store && !opts\.legacy/.test(add)) fail('store path must skip registry patch');
    else pass('store path does not patch builtin tables');
    if (!/function removeStorePacks/.test(add) || !/--remove/.test(add)) fail('add-player-skin missing --remove');
    else pass('add-player-skin has --store --remove');
    if (!/makeStoreThumbs/.test(add)) fail('store packs must call make-skin-preview');
    else pass('store packs call make-skin-preview');
    if (!/表上要写符合主题的诗句 poem1\/poem2/.test(add)
        || /skin\.label \|\| skin\.id/.test(add)) {
      fail('store thumbs must require theme poems, not labels');
    } else {
      pass('store thumbs require poem1/poem2');
    }
  }

  const scenicTable = read(root, 'scripts/player-skins.scenic.json');
  if (scenicTable) {
    let scenicOk = true;
    try {
      const rows = JSON.parse(scenicTable).skins || [];
      scenicOk = rows.length > 0 && rows.every(function (s) {
        return s && s.poem1 && s.poem2;
      });
    } catch (eTab) {
      scenicOk = false;
    }
    if (!scenicOk) fail('scenic table missing poem1/poem2');
    else pass('scenic table has theme poems');
  }

  const previewTool = read(root, 'scripts/make-skin-preview.cjs');
  if (previewTool && /THUMB_W = 320/.test(previewTool) && /PREVIEW_W = 540/.test(previewTool)
      && /function pairFromMaster/.test(previewTool) && /THUMB_MAX = 40 \* 1024/.test(previewTool)) {
    pass('skin preview script writes a small thumb and a capped preview');
  } else {
    fail('make-skin-preview must emit two sized jpegs with byte caps');
  }

  const index = require('../lib/index-src.cjs').bundle();
  if (index && /id="full-player-mode-preview"/.test(index) && /id="full-player-mode-preview-rail"/.test(index)
      && /id="full-player-mode-preview-name"/.test(index) && /id="full-player-mode-preview-use"/.test(index)) {
    pass('preview overlay is in index.php');
  } else {
    fail('preview overlay missing in index.php');
  }

  const appCss = read(root, 'content/css/content-app.css');
  if (appCss && /tenonrail-native-sheet-open #full-player-mode-preview:not\(\[hidden\]\)/.test(appCss)
      && /tenonrail-player-sheet-settled\.tenonrail-full-player-open #full-player-mode-preview:not\(\[hidden\]\)/.test(appCss)) {
    pass('native sheet CSS keeps preview hittable');
  } else {
    fail('content-app.css must keep mode preview visible and hittable on native sheet');
  }
  const css = read(root, 'content/css/player-modes.css');
  if (css && cssRules(css).has('.full-player-mode-preview__art',{'border-radius':'20px',height:'64vh'})
    && cssRules(css).has('.full-player-mode-preview__use',{'border-radius':'24px'})) {
    pass('preview art is rounded, 64vh tall, and use button is a capsule');
  } else {
    fail('preview CSS missing rounded art, 64vh height, or capsule button');
  }

  const verList = versionJsList(root);
  if (verList.indexOf('js/tenonrailThemeEngine.js') >= 0
      && verList.indexOf('js/tenonrailThemeEngine.js') < verList.indexOf('player-shell/mode/playerModeRegistry.js')) {
    pass('theme engine script loads before registry');
  } else {
    fail('version.php must list tenonrailThemeEngine.js before registry');
  }

  const catalog = read(root, 'skins/catalog.json');
  if (!catalog) {
    fail('missing skins/catalog.json');
  } else {
    let json;
    try { json = JSON.parse(catalog); } catch (eJ) { json = null; }
    if (!json || !Array.isArray(json.items)) fail('catalog.json invalid');
    else if (json.items.some(function (it) { return it && it.id === 'yanshou'; })) fail('catalog still has yanshou');
    else pass('catalog dropped yanshou');
    if (!json.items.some(function (it) { return it && it.id === 'yuetan'; })) fail('catalog missing yuetan');
    else pass('catalog has yuetan');
    const scenic = ['jiangnan', 'hehua', 'zhuying', 'yangliu', 'shuzhai', 'fenglin', 'shuiche', 'jiudian', 'yezhu', 'yedu', 'bajiao'];
    const scenicMiss = scenic.filter(function (id) {
      return !json.items.some(function (it) { return it && it.id === id && it.pack; });
    });
    if (scenicMiss.length) fail('catalog missing store scenic ' + scenicMiss.join(','));
    else pass('catalog has scenic store packs');
    const hearth = [
      { id: 'fireplace', bg: 'gl' },
      { id: 'pond', bg: 'gif' },
    ];
    const hearthMiss = hearth.filter(function (row) {
      return !json.items.some(function (it) {
        return it && it.id === row.id && it.pack && it.spec && it.spec.bg === row.bg;
      });
    });
    if (hearthMiss.length) fail('catalog missing store hearth ' + hearthMiss.map(function (r) { return r.id; }).join(','));
    else pass('catalog has fireplace and pond store packs');
    const hearthThumbs = read(root, 'scripts/make-hearth-thumbs.cjs');
    if (!hearthThumbs || !/force_original_aspect_ratio=increase/.test(hearthThumbs)) {
      fail('hearth thumbs must cover-crop not stretch');
    } else pass('hearth thumbs cover-crop source art');
    const engine = read(root, 'content/js/tenonrailThemeEngine.js');
    if (!engine || !/hearthAssetUrl\('\/images\/skin-thumbs\/'/.test(engine)) {
      fail('fireplace pond thumbs must use cover assets not stretched catalog jpg');
    } else pass('fireplace pond thumbs resolve cover assets');
    const sheet = read(root, 'content/player-shell/mode/playerModeSheet.js');
    if (!sheet || !/file \+ ':cover'/.test(sheet)) fail('store thumbs must bust cache after cover remake');
    else pass('store thumb cache key includes cover');
    if (/apk_version_code/.test(catalog)) fail('catalog must not bind apk_version_code');
    else pass('catalog has no apk_version_code');
  }

  if (fs.existsSync(path.join(root, 'skins', 'packs', 'yanshou.zip'))) fail('yanshou.zip still on disk');
  else pass('yanshou.zip removed');
  const zip = path.join(baseFor(root, 'skins', 'packs', 'yuetan.zip'), 'skins', 'packs', 'yuetan.zip');
  if (!fs.existsSync(zip)) fail('missing skins/packs/yuetan.zip');
  else pass('yuetan.zip is on disk');

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-skin-store', run };
