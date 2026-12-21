'use strict';

/**
 * 原生播放页皮肤表：JS / Java 四字段必须同值；荷塘齐套才能 nativeUi；
 * 未齐套的沉浸式不许 nativeUi；危险组合必须同时改进出与背景宿主。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const IDS = ['color', 'minimal', 'image', 'cloud', 'starfield', 'wave', 'random'];
const WEB_IMMERSIVE_UNTIL_KIT = [];
const EXTRAS_KEYS = ['hasAudio', 'hasEffect', 'audioAsset', 'effectId', 'bgAsset', 'vinylDisc', 'vinylArm', 'seekFill', 'seekTrack', 'seekText'];
const LYRIC_BY_ID = {
  color: 'classic',
  minimal: 'cream',
  image: 'zhuokai',
  cloud: 'immersive',
  starfield: 'immersive',
  wave: 'immersive',
  random: 'none',
};

function read(root, rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function readStoreTheme(root, id) {
  const abs = path.join(baseFor(root, 'skins/work', id, 'theme.json'), 'skins/work', id, 'theme.json');
  if (!fs.existsSync(abs)) return null;
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (eTheme) {
    return null;
  }
}

function parseJsSpec(registry) {
  const match = registry.match(/var NATIVE_MODE_SPEC = (\{[\s\S]*?\n    \});/);
  if (!match) {
    return null;
  }
  return vm.runInNewContext('(' + match[1] + ')');
}

function mapChrome(token) {
  if (token === 'CHROME_CREAM') return 'cream';
  if (token === 'CHROME_IMMERSIVE') return 'immersive';
  if (token === 'CHROME_SHELL') return 'shell';
  if (token === 'CHROME_RANDOM') return 'random';
  if (token === '""') return '';
  return token.replace(/^"|"$/g, '');
}

function mapBg(token) {
  if (token === 'BG_NONE') return 'none';
  if (token === 'BG_FOG') return 'fog';
  if (token === 'BG_GIF') return 'gif';
  if (token === 'BG_GL') return 'gl';
  if (token === 'BG_STARS') return 'stars';
  if (token === 'BG_PCM') return 'pcm';
  if (token === 'BG_COLOR') return 'color';
  if (token === 'BG_IMAGE') return 'image';
  return token.replace(/^"|"$/g, '');
}

function parseJavaSpecs(javaSrc) {
  const block = javaSrc.match(/static Spec of\(String id\) \{[\s\S]*?\n    \}/);
  if (!block) {
    return null;
  }
  const specs = {};
  const flat = block[0].replace(/\s+/g, ' ');
  const re = /case "([^"]+)":(?:\s*case "[^"]+":)*\s*return new Spec\(\s*"?([^,"\s]+)"?\s*,\s*(true|false),\s*([^,]+),\s*([^,\)]+)/g;
  let m;
  while ((m = re.exec(flat))) {
    const nativeUi = m[3] === 'true';
    const chrome = mapChrome(m[4].trim());
    const bg = mapBg(m[5].trim());
    const idExpr = m[2].trim().replace(/^"|"$/g, '');
    const keys = [];
    const head = m[0];
    const caseRe = /case "([^"]+)":/g;
    let c;
    while ((c = caseRe.exec(head))) {
      keys.push(c[1]);
    }
    keys.forEach(function (id) {
      specs[id] = { nativeUi: nativeUi, chrome: chrome, bg: bg };
    });
    if (idExpr !== 'key' && !specs[idExpr]) {
      specs[idExpr] = { nativeUi: nativeUi, chrome: chrome, bg: bg };
    }
  }
  const def = flat.match(/default:\s*return new Spec\(\s*"?([^,"\s]+)"?\s*,\s*(true|false),\s*([^,]+),\s*([^,\)]+)/);
  if (def) {
    specs.color = {
      nativeUi: def[2] === 'true',
      chrome: mapChrome(def[3].trim()),
      bg: mapBg(def[4].trim()),
    };
  }
  return specs;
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

  const registry = read(root, 'content/player-shell/mode/playerModeRegistry.js');
  const javaSrc = read(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java');
  const nativePlayer = read(root, 'content/js/nativePlayerEnter.js')
    + '\n' + read(root, 'content/js/nativePlayerEnterFog.js')
    + '\n' + read(root, 'content/js/nativePlayerEnterColor.js')
    + '\n' + read(root, 'content/js/tenonrailNativeEnterColor.js')
    + '\n' + read(root, 'content/js/nativePlayerOpen.js');
  const nativeMode = read(root, 'content/js/nativePlayerMode.js');
  const nativeFx = read(root, 'content/js/nativePlayerFx.js');
  const playerBg = read(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerBg.java');
  const ambient = read(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAmbientAudio.java');
  const starsBg = read(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyStarsBg.java');
  const pond = read(root, 'content/js/divineModeEarlyInit/plugins/background/pondBackgroundPlugin.js');
  const fireplace = read(root, 'content/js/divineModeEarlyInit/plugins/background/fireplaceBackgroundPlugin.js');
  const starfield = require('../lib/starfield-src.cjs').bundle(root);
  const sleep = read(root, 'content/player-shell/sleepTimer.js');

  const jsSpec = parseJsSpec(registry);
  const javaSpec = parseJavaSpecs(javaSrc);
  if (!jsSpec) {
    fail('cannot parse NATIVE_MODE_SPEC');
    return { ok: ok, lines: lines };
  }
  if (!javaSpec) {
    fail('cannot parse SdyPlayerMode.of');
    return { ok: ok, lines: lines };
  }
  pass('parsed JS NATIVE_MODE_SPEC and Java SdyPlayerMode.of');

  IDS.forEach(function (id) {
    if (!jsSpec[id]) {
      fail('JS missing id ' + id);
      return;
    }
    if (javaSpec[id]) {
      const js = jsSpec[id];
      const jv = javaSpec[id];
      if (!!js.nativeUi !== !!jv.nativeUi || (js.chrome || '') !== (jv.chrome || '') || (js.bg || 'none') !== (jv.bg || 'none')) {
        fail(id + ' JS/Java mismatch nativeUi/chrome/bg'
          + ' js=' + js.nativeUi + '/' + js.chrome + '/' + js.bg
          + ' java=' + jv.nativeUi + '/' + jv.chrome + '/' + jv.bg);
      }
    } else if (!/LIVE\.get/.test(javaSrc) || !/putJson/.test(javaSrc)) {
      fail('Java missing id ' + id);
      return;
    }
    const js = jsSpec[id];
    const extras = js.extras || {};
    EXTRAS_KEYS.forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(extras, key)) {
        fail(id + ' extras missing ' + key);
      }
    });
    if (js.lyric !== LYRIC_BY_ID[id]) {
      fail(id + ' lyric must be ' + LYRIC_BY_ID[id] + ' got ' + js.lyric);
    }
    if (!!js.vinyl !== (id === 'color' || id === 'image' || id === 'random')) {
      fail(id + ' vinyl must be ' + (id === 'color' || id === 'image' || id === 'random'));
    }
  });
  if (ok) {
    pass('JS and Java nativeUi/chrome/bg match for all listed ids; JS extras has seek colors');
  }

  ['jiangnan', 'hehua', 'zhuying', 'yangliu', 'shuzhai', 'fenglin'].forEach(function (id) {
    const gif = path.join(baseFor(root, 'content', 'chazuo-assets', 'images', id + '.gif'), 'content', 'chazuo-assets', 'images', id + '.gif');
    const zip = path.join(baseFor(root, 'skins', 'packs', id + '.zip'), 'skins', 'packs', id + '.zip');
    const thumb = path.join(baseFor(root, 'skins', 'thumbs', id + '.jpg'), 'skins', 'thumbs', id + '.jpg');
    const preview = path.join(baseFor(root, 'skins', 'previews', id + '.jpg'), 'skins', 'previews', id + '.jpg');
    if (fs.existsSync(gif)) {
      fail(id + ' gif must leave chazuo-assets and live in skins/packs');
    } else if (!fs.existsSync(zip) || fs.statSync(zip).size < 1000 || !fs.existsSync(thumb) || !fs.existsSync(preview)) {
      fail(id + ' must be a store pack with thumbs/' + id + '.jpg and previews/' + id + '.jpg');
    }
  });

  WEB_IMMERSIVE_UNTIL_KIT.forEach(function (id) {
    if (jsSpec[id] && jsSpec[id].nativeUi) {
      fail(id + ' nativeUi must stay false until that skin bg host ships');
    }
  });

  if (/LIVE\.get/.test(javaSrc)
      && /putJson/.test(javaSrc)
      && /packNativeSpec/.test(nativeMode)
      && /spec: env\.packNativeSpec\(id\)/.test(nativeFx)
      && /specJson: JSON\.stringify\(env\.packNativeSpec\(id\)\)/.test(nativeFx)
      && /spec: packNativeSpec\(m\.id\)/.test(nativeMode)) {
    pass('OTA skins push spec into Java LIVE');
  } else {
    fail('setVisual/setModes must push packNativeSpec and Java of() must read LIVE');
  }

  if (/boolean paperInk\(\) \{[\s\S]{0,40}return paperInk;/.test(javaSrc)) {
    pass('paperInk reads extras field');
  } else {
    fail('paperInk must read the spec field, not id==wave');
  }

  const pondTheme = readStoreTheme(root, 'pond');
  if (pondTheme && pondTheme.nativeUi && pondTheme.bg === 'gif'
      && pondTheme.extras && pondTheme.extras.hasAudio
      && pondTheme.extras.audioAsset === '/sound/chanming.mp3'
      && pondTheme.extras.bgAsset === '/images/hetang.gif') {
    pass('pond kit is nativeUi+gif+chanming together');
  } else {
    fail('pond must ship nativeUi+gif+hasAudio+/sound/chanming.mp3+/images/hetang.gif together');
  }

  const fireplaceTheme = readStoreTheme(root, 'fireplace');
  if (fireplaceTheme && fireplaceTheme.nativeUi && fireplaceTheme.bg === 'gl'
      && fireplaceTheme.extras && fireplaceTheme.extras.hasAudio
      && fireplaceTheme.extras.audioAsset === '/sound/fireplace-loop-original-noise.mp3'
      && fireplaceTheme.extras.bgAsset === '/images/bilu.jpg') {
    pass('fireplace kit is nativeUi+gl+bilu+loop together');
  } else {
    fail('fireplace must ship nativeUi+gl+hasAudio+fireplace-loop+/images/bilu.jpg together');
  }

  if (jsSpec.starfield && jsSpec.starfield.nativeUi && jsSpec.starfield.bg === 'stars'
      && jsSpec.starfield.extras && jsSpec.starfield.extras.hasAudio
      && jsSpec.starfield.extras.hasEffect
      && jsSpec.starfield.extras.audioAsset === '/sound/xiaye.mp3'
      && jsSpec.starfield.extras.effectId === 'meteor-shower'
      && jsSpec.starfield.extras.bgAsset === '/images/996.jpg') {
    pass('starfield kit is nativeUi+stars+996+xiaye+meteor together');
  } else {
    fail('starfield must ship nativeUi+stars+hasAudio+hasEffect+/sound/xiaye.mp3+meteor-shower+/images/996.jpg together');
  }

  if (jsSpec.wave && jsSpec.wave.nativeUi && jsSpec.wave.bg === 'gif'
      && jsSpec.wave.extras && jsSpec.wave.extras.bgAsset === '/images/shuimo.png'
      && jsSpec.wave.extras.paperInk === true
      && jsSpec.wave.extras.seekFill === '111111') {
    pass('wave kit is nativeUi+gif+shuimo+paperInk together');
  } else {
    fail('wave must ship nativeUi+gif+/images/shuimo.png+paperInk together');
  }

  if (/SHEET_ORDER = \[[^\]]*wave/.test(registry)
      && !/if \(id === 'wave'\) return true/.test(registry)) {
    pass('wave is on the mode sheet');
  } else {
    fail('wave must be in SHEET_ORDER and not isSheetHidden');
  }

  if (/return 'native-' \+ \(spec\.bg \|\| 'none'\)/.test(registry)) {
    pass('surfaceOwner is native- + bg');
  } else {
    fail('surfaceOwner must be native- + spec.bg (pond must not be native-cream)');
  }

  if (/function isNativeOwner\(owner\)/.test(registry)
      && /isNativeOwner\(fromOwner\) && !isNativeOwner\(toOwner\)/.test(registry)) {
    pass('leaveOwner leaves overlay only when leaving native-*');
  } else {
    fail('leaveOwner must use isNativeOwner so fog→gif does not leaveNativeOwner');
  }

  if (/if \(divineShellOn\) \{[\s\S]{0,80}leaveDivineShell\(\)/.test(registry)) {
    pass('native enter leaves the web plugin shell');
  } else {
    fail('enterOwner native path must leaveDivineShell when the web stack is still on');
  }

  if (/return enterNativeIfOpen\(id, owner\)\.then\(function \(ok\) \{[\s\S]{0,160}if \(ok\) \{[\s\S]{0,80}parkWebUnderNative\(\)/.test(registry)
      && !/parkWebUnderNative\(\);\s*onViewChange\(\);/.test(registry)) {
    pass('native enter parks web only after overlay open succeeds');
  } else {
    fail('enterOwner must not parkWebUnderNative before enterNativeIfOpen ok');
  }

  if (/spec\.chrome === 'immersive'[\s\S]{0,80}prepareNativeBgHost/.test(nativePlayer)
      && /spec\.bg === 'color'/.test(nativePlayer)
      && /spec\.bg === 'image'/.test(nativePlayer)
      && /spec\.bg === 'gif' \|\| spec\.bg === 'gl' \|\| spec\.bg === 'stars' \|\| spec\.bg === 'pcm'/.test(nativePlayer)) {
    pass('enterNativeSurface prepares immersive host and has gif|gl|stars|pcm|color|image branches');
  } else {
    fail('enterNativeSurface must prepare immersive host and handle bg=gif|gl|stars|pcm|color|image');
  }

  var ofAt = playerBg.indexOf('static SdyNativeBg of');
  var hexAt = playerBg.indexOf('static String attachHex');
  var ofBody = playerBg.slice(ofAt, hexAt > ofAt ? hexAt : ofAt + 900);
  if (/SdyNoneBg\.I/.test(playerBg)
      && /SdyFogBg\.I/.test(playerBg)
      && /SdyGifBg\.I/.test(playerBg)
      && /SdyFireBg\.I/.test(playerBg)
      && /SdyStarsBg\.I/.test(playerBg)
      && /SdyWaveBg\.I/.test(playerBg)
      && /SdyColorBg\.I/.test(playerBg)
      && /SdyImageBg\.I/.test(playerBg)
      && /want\.equals\(ALL\[i\]\.bgId\(\)\)/.test(ofBody)
      && /bg-miss/.test(ofBody)
      && !/usesFog\(\)/.test(ofBody)
      && /static void setLand\(boolean on\)/.test(playerBg)
      && /paintCreamPage\(\)/.test(playerBg)) {
    pass('SdyPlayerBg.of looks up ALL by bgId; cream only on none; setLand is the land exit');
  } else {
    fail('SdyPlayerBg.of must look up fog|gif|gl|stars|pcm|color|image|none by bgId and expose setLand');
  }

  if (/setAudioAttributes\(attrs, false\)/.test(ambient)
      && !/setAudioAttributes\([^)]*,\s*true\)/.test(ambient)) {
    pass('ambient handleAudioFocus is false');
  } else {
    fail('SdyAmbientAudio must setAudioAttributes(..., false)');
  }

  if (/stopNativeAmbient/.test(nativePlayer)
      && /stopAmbient\(\)/.test(sleep)) {
    pass('leaveNativeSurface and sleep expire stop ambient');
  } else {
    fail('close/sleep must call ambient stop');
  }

  if (/hasAudio: !!extras\.hasAudio/.test(nativeFx)
      && !/hasAudio: !!\(p\.audioToggleManager \|\| p\.backgroundAudio\)/.test(nativeFx)) {
    pass('nativeFxState reads extras, not HTML Audio');
  } else {
    fail('nativeFxState must read spec.extras.hasAudio');
  }

  if (/effectOn: !!extras\.hasEffect && !!env\.nativeEffectOn/.test(nativeFx)
      && !/effectOn: false,\s*audioOn: !!extras/.test(nativeFx)) {
    pass('nativeFxState effectOn reads nativeEffectOn');
  } else {
    fail('nativeFxState effectOn must read extras.hasEffect && nativeEffectOn');
  }

  if (/startBackgroundAudio\(\) \{\s*if \(window\.SdyPlayerCore[\s\S]*usesNativeEngine\(\)\) \{\s*return;/.test(pond)) {
    pass('pond HTML Audio still skipped on the native engine');
  } else {
    fail('pond startBackgroundAudio must keep skipping HTML Audio on the native engine');
  }

  if (/startBackgroundAudio\(\) \{\s*if \(window\.SdyPlayerCore[\s\S]*usesNativeEngine\(\)\) \{\s*return;/.test(fireplace)) {
    pass('fireplace HTML Audio still skipped on the native engine');
  } else {
    fail('fireplace startBackgroundAudio must keep skipping HTML Audio on the native engine');
  }

  if (/startBackgroundAudio\(\) \{\s*if \(window\.SdyPlayerCore[\s\S]*usesNativeEngine\(\)\) \{\s*return;/.test(starfield)) {
    pass('starfield HTML Audio still skipped on the native engine');
  } else {
    fail('starfield startBackgroundAudio must keep skipping HTML Audio on the native engine');
  }

  if (fs.existsSync(path.join(root, 'content/chazuo-assets/images/996.jpg'))) {
    pass('starfield 996.jpg is in chazuo-assets for OTA');
  } else {
    fail('starfield must keep content/chazuo-assets/images/996.jpg for OTA');
  }

  if (fs.existsSync(path.join(root, 'content/chazuo-assets/images/shuimo.png'))) {
    pass('wave shuimo.png is in chazuo-assets for OTA');
  } else {
    fail('wave must keep content/chazuo-assets/images/shuimo.png for OTA');
  }

  const arimoApk = path.join(baseFor(root, 'mobile/android/app/src/main/assets/Arimo-Regular.ttf'), 'mobile/android/app/src/main/assets/Arimo-Regular.ttf');
  const arimoOta = path.join(baseFor(root, 'content/fonts/Arimo-Regular.ttf'), 'content/fonts/Arimo-Regular.ttf');
  if (fs.existsSync(arimoApk) && !fs.existsSync(arimoOta)) {
    pass('Arimo Regular is APK-only, not in OTA fonts');
  } else {
    fail('Arimo-Regular.ttf must live in APK assets root and stay out of content/fonts');
  }

  if (jsSpec.color && jsSpec.color.nativeUi && jsSpec.color.chrome === 'shell'
      && jsSpec.color.bg === 'color' && jsSpec.color.lyric === 'classic' && jsSpec.color.vinyl) {
    pass('color kit is nativeUi+shell+color+classic+vinyl together');
  } else {
    fail('color must ship nativeUi+shell+bg:color+lyric:classic+vinyl');
  }

  if (jsSpec.image && jsSpec.image.nativeUi && jsSpec.image.chrome === 'shell'
      && jsSpec.image.bg === 'image' && jsSpec.image.lyric === 'zhuokai' && jsSpec.image.vinyl) {
    pass('image kit is nativeUi+shell+image+zhuokai+vinyl together');
  } else {
    fail('image must ship nativeUi+shell+bg:image+lyric:zhuokai+vinyl');
  }

  if (fs.existsSync(path.join(root, 'content/chazuo-assets/images/changpian.png'))
      && fs.existsSync(path.join(root, 'content/chazuo-assets/images/changzhen3.png'))) {
    pass('vinyl disc and arm are in chazuo-assets for OTA');
  } else {
    fail('vinyl must keep changpian.png and changzhen3.png in chazuo-assets');
  }

  const scenicIds = ['jiangnan', 'hehua', 'zhuying', 'yangliu', 'shuzhai', 'fenglin'];
  const sheetSrc = read(root, 'content/player-shell/mode/playerModeSheet.js');
  const catalog = JSON.parse(read(root, 'skins/catalog.json'));
  const catalogIds = (catalog.items || []).map(function (it) { return it && it.id; });
  const thumbsOk = scenicIds.every(function (id) {
    return catalogIds.indexOf(id) >= 0
      && fs.existsSync(path.join(root, 'skins/thumbs', id + '.jpg'))
      && fs.existsSync(path.join(root, 'skins/previews', id + '.jpg'))
      && sheetSrc.indexOf(id + ": '/images/") < 0;
  });
  if (thumbsOk) {
    pass('scenic skins are store catalog rows with site thumbs');
  } else {
    fail('scenic ids must be skins/catalog.json items, not sheet THUMBS');
  }

  if (sheetSrc.indexOf("color: '/images/skin-thumbs/color.png'") >= 0
      && sheetSrc.indexOf("image: '/images/skin-thumbs/image.png'") >= 0
      && sheetSrc.indexOf("minimal: '/images/skin-thumbs/minimal.png'") >= 0
      && fs.existsSync(path.join(root, 'content/chazuo-assets/images/skin-thumbs/color.png'))
      && fs.existsSync(path.join(root, 'content/chazuo-assets/images/skin-thumbs/image.png'))
      && fs.existsSync(path.join(root, 'content/chazuo-assets/images/skin-thumbs/minimal.png'))) {
    pass('color, image and minimal thumbs are skin-thumbs png');
  } else {
    fail('color/image/minimal thumbs must be skin-thumbs png');
  }

  if (/id: 'image'[\s\S]*label: '古风背景'/.test(registry)) {
    pass('image mode label is 古风背景');
  } else {
    fail('image mode label must be 古风背景');
  }

  const labeledThumbIds = ['cloud', 'starfield'];
  const labeledThumbsOk = labeledThumbIds.every(function (id) {
    return sheetSrc.indexOf(id + ": '/images/skin-thumbs/" + id + ".png'") >= 0
      && fs.existsSync(path.join(root, 'content/chazuo-assets/images/skin-thumbs', id + '.png'));
  });
  const hearthStoreOk = ['fireplace', 'pond'].every(function (id) {
    return catalogIds.indexOf(id) >= 0
      && fs.existsSync(path.join(root, 'skins/thumbs', id + '.jpg'))
      && fs.existsSync(path.join(root, 'skins/previews', id + '.jpg'))
      && sheetSrc.indexOf(id + ": '/images/") < 0;
  });
  if (labeledThumbsOk
      && jsSpec.starfield && jsSpec.starfield.extras && jsSpec.starfield.extras.bgAsset === '/images/996.jpg'
      && hearthStoreOk
      && fireplaceTheme && fireplaceTheme.extras && fireplaceTheme.extras.bgAsset === '/images/bilu.jpg'
      && pondTheme && pondTheme.extras && pondTheme.extras.bgAsset === '/images/hetang.gif') {
    pass('sleep and cloud thumbs are skin-thumbs png, bg assets stay');
  } else {
    fail('cloud/starfield thumbs stay skin-thumbs; fireplace/pond are store packs');
  }

  if (sheetSrc.indexOf("wave: '/images/skin-thumbs/shuimo.png'") >= 0
      && jsSpec.wave && jsSpec.wave.extras && jsSpec.wave.extras.bgAsset === '/images/shuimo.png'
      && fs.existsSync(path.join(root, 'content/chazuo-assets/images/skin-thumbs/shuimo.png'))
      && fs.existsSync(path.join(root, 'content/chazuo-assets/images/shuimo.png'))) {
    pass('wave thumb is skin-thumbs/shuimo, bg stays /images/shuimo.png');
  } else {
    fail('wave thumb and background must be different files');
  }

  if (/0\.0006/.test(starsBg)
      && /createSingleMeteor/.test(starsBg)
      && /generateWavePattern/.test(starsBg)
      && /30, 58, 95/.test(starsBg)
      && /2\.5f \+ RND\.nextFloat\(\)/.test(starsBg)) {
    pass('SdyStarsBg matches generateStars / createSingleMeteor / generateWavePattern');
  } else {
    fail('SdyStarsBg must keep web star density, meteor angle and nebula color');
  }

  IDS.forEach(function (id) {
    const row = jsSpec[id];
    if (!row || !row.nativeUi || row.chrome !== 'immersive') {
      return;
    }
    if (row.bg !== 'fog' && row.bg !== 'none' && row.bg !== 'gif' && row.bg !== 'gl' && row.bg !== 'stars' && row.bg !== 'pcm') {
      fail(id + ' unknown immersive bg ' + row.bg);
    }
  });

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-skin-spec', run };
