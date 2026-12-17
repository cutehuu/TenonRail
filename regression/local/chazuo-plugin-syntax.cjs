'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const FILES = [
  'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js',
  'content/js/divineModeEarlyInit/plugins/background/fireplaceBackgroundPlugin.js',
  'content/js/divineModeEarlyInit/plugins/background/pondBackgroundPlugin.js',
  'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
  'content/js/divineModeEarlyInit/plugins/background/waveformBackgroundPlugin.js',
];

function stripEsm(src) {
  return src
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s+default\s+\w+\s*;?\s*$/gm, '')
    .replace(/^export\s+\{[^}]+\}\s*;?\s*$/gm, '')
    .replace(/^export\s+class\s+/gm, 'class ');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const brokenCall = /resolveChazuoAsset\('(?:\\.|[^'\\])*'\s*;/;
  FILES.forEach(function (rel) {
    const abs = path.join(baseFor(root, rel), rel);
    if (!fs.existsSync(abs)) {
      ok = false;
      lines.push('[FAIL] missing ' + rel);
      return;
    }
    const src = fs.readFileSync(abs, 'utf8');
    if (brokenCall.test(src)) {
      ok = false;
      lines.push('[FAIL] ' + rel + ' has resolveChazuoAsset(...) missing closing paren');
    }
    try {
      // eslint-disable-next-line no-new-func
      new Function(stripEsm(src));
      lines.push('[OK] parses ' + rel);
    } catch (e) {
      ok = false;
      lines.push('[FAIL] ' + rel + ' ' + (e && e.message ? e.message.split('\n')[0] : e));
    }
  });
  const bridge = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/chazuoDivineBridge.js'), 'content/player-shell/mode/chazuoDivineBridge.js'), 'utf8');
  const runnerEarly = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/chazuoPluginRunner.js'), 'content/player-shell/mode/chazuoPluginRunner.js'), 'utf8');
  if (!/SdyChazuoPluginRunner/.test(bridge)
      || !/PLUGIN_ID_BY_MODE/.test(runnerEarly)
      || !/function registerOne/.test(runnerEarly)
      || !/switchPluginByType\('background'/.test(runnerEarly)) {
    ok = false;
    lines.push('[FAIL] bridge must wait until the mode background plugin is registered');
  } else {
    lines.push('[OK] bridge requires the mode background plugin before treating activate as success');
  }

  const css = fs.readFileSync(path.join(baseFor(root, 'content/css/player-modes.css'), 'content/css/player-modes.css'), 'utf8');
  const immersive='body.tenonrail-full-player-open.tenonrail-immersive-active';
  if (!cssRules(css).has(immersive+' .full-vinyl-stage',{display:'none'},'')
      || !cssRules(css).has(immersive+' .full-tonearm',{display:'none'},'')) {
    ok = false;
    lines.push('[FAIL] immersive modes must hide vinyl and tonearm');
  } else {
    lines.push('[OK] immersive modes hide vinyl and tonearm');
  }
  const modeCss = fs.readFileSync(path.join(baseFor(root, 'content/css/player-modes.css'), 'content/css/player-modes.css'), 'utf8');
  const portrait=immersive+'.portrait-long-mode ';
  if (!cssRules(modeCss).has(portrait+'#divine-orientation-toggle-btn:not([hidden])',{left:'10px'},'')
      || !cssRules(modeCss).has(portrait+'#divine-lock-btn:not([hidden])',{left:'60px'},'')) {
    ok = false;
    lines.push('[FAIL] immersive long lyrics must pin lock/orientation buttons like tea house');
  } else {
    lines.push('[OK] immersive long lyrics pin lock/orientation buttons like tea house');
  }
  if (!cssRules(modeCss).has(immersive+'.tenonrail-full-player-lyrics .full-player-header',{display:'none'},'')
      && !cssRules(modeCss).has(immersive+' .full-player.is-long-lyrics .full-player-header',{display:'none'},'')) {
    ok = false;
    lines.push('[FAIL] immersive long lyrics must hide close and search header');
  } else {
    lines.push('[OK] immersive long lyrics hide close and search header');
  }
  const rotMgr = fs.readFileSync(path.join(baseFor(root, 'content/js/divineModeEarlyInit/screenRotationManager.js'), 'content/js/divineModeEarlyInit/screenRotationManager.js'), 'utf8');
  if (!/blockClickListeners/.test(rotMgr)
      || !/handleCoverOrLyricsClick/.test(rotMgr)
      || !/full-lyrics-panel/.test(rotMgr)
      || !/full-lyrics-scroll/.test(rotMgr)
      || !/full-cover-art-stage/.test(rotMgr)) {
    ok = false;
    lines.push('[FAIL] lock screen must intercept tenonrail lyrics/cover clicks, not wait for tea-house handleCoverOrLyricsClick');
  } else {
    lines.push('[OK] lock screen intercepts tenonrail lyrics and cover clicks');
  }
  if (!/_syncRotationLayout/.test(rotMgr)
      || !/width: 100vh/.test(rotMgr)
      || !/margin-left: -50vh/.test(rotMgr)
      || !/html\.divine-screen-rotated/.test(rotMgr)
      || !/body\.divine-screen-rotated \.panel-player/.test(rotMgr)
      || !/full-player-shell[\s\S]{0,180}transparent/.test(rotMgr)
      || !/full-lyrics-scroll/.test(rotMgr)
      || !/getDivineStageSize/.test(rotMgr)) {
    ok = false;
    lines.push('[FAIL] fake landscape must use tea-house 100vh×100vw 90deg box');
  } else {
    lines.push('[OK] fake landscape rotation uses tea-house 100vh×100vw 90deg box');
  }

  const appCss = fs.readFileSync(path.join(baseFor(root, 'content/css/content-app.css'), 'content/css/content-app.css'), 'utf8');
  if (!cssRules(appCss).has('body.tenonrail-immersive-active .full-player-shell',{'max-width':'none'})) {
    ok = false;
    lines.push('[FAIL] immersive landscape must not keep the 80vw website column');
  } else {
    lines.push('[OK] immersive landscape is full-bleed');
  }
  if (!cssRules(appCss).has('.full-lyrics-scroll',{'pointer-events':'auto'},'')
      || !cssRules(appCss).has('.full-lyrics-stage',{'pointer-events':'none'},'')) {
    ok = false;
    lines.push('[FAIL] lyrics toggle hit area must be the scroll pane, not only the current line');
  } else {
    lines.push('[OK] lyrics toggle hit area is the whole lyrics pane');
  }
  const fpv = require('../lib/full-player-src.cjs').bundle();
  if (!/lyricsPanel\.addEventListener\('click'[\s\S]{0,400}isLandscapeViewport\(\)/.test(fpv)
      || !/lyricsPanel\.addEventListener\('click'[\s\S]{0,400}isFakeLandscape\(\)/.test(fpv)
      || !/lyricsPanel\.addEventListener\('click'[\s\S]{0,200}closest\('button/.test(fpv)) {
    ok = false;
    lines.push('[FAIL] lyrics pane click must skip real/fake landscape and buttons');
  } else {
    lines.push('[OK] lyrics pane click skips real/fake landscape and buttons');
  }
  if (!cssRules(appCss).has('.full-player.is-long-lyrics .full-vinyl-stage',{display:'none'},'',true)) {
    ok = false;
    lines.push('[FAIL] non-immersive long lyrics must still hide vinyl');
  } else {
    lines.push('[OK] non-immersive long lyrics still hide vinyl');
  }
  if (!cssRules(appCss).has('#full-btn-download',{display:'none'},'',true)) {
    ok = false;
    lines.push('[FAIL] full player download button must be hidden');
  } else {
    lines.push('[OK] full player download button is hidden');
  }
  const lyricCss = fs.readFileSync(path.join(baseFor(root, 'content/css/player-lyrics-chazuo.css'), 'content/css/player-lyrics-chazuo.css'), 'utf8');
  const lyricRules=cssRules(lyricCss);
  if (lyricRules.any(cssRules.scope('.full-lyric-text'),'font-size',/^0(?:px)?$/)) {
    ok = false;
    lines.push('[FAIL] immersive lyric text must not use font-size:0 tracking');
  } else if (!['body.tenonrail-immersive-active','.panel-player.is-bg-divine','.panel-player.is-bg-immersive'].every(prefix=>{
    const row=prefix+' .full-lyrics-body .lyric-line.pinyin-mode ';
    return lyricRules.has(row+'.py-top',{position:'absolute'},'',true)
      && lyricRules.has(row+'.py-pair',{width:'auto'},'',true);
  })) {
    ok = false;
    lines.push('[FAIL] immersive pinyin must overlay and not widen each character cell');
  } else {
    lines.push('[OK] immersive lyric tracking matches tea house');
  }

  const modes = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/immersivePlayerModes.js'), 'content/player-shell/mode/immersivePlayerModes.js'), 'utf8');
  if (/SdyChazuoDivineBridge\.activate/.test(modes)) {
    ok = false;
    lines.push('[FAIL] immersive modes must not activate the tea-house DivineModeManager bridge');
  } else {
    lines.push('[OK] immersive modes do not call tea-house applyDivineMode');
  }
  if (/SdyChazuoCloudEngine|SdyStarfieldModeEngine|SdyChazuoFireplaceEngine|SdyChazuoPondEngine|SdyBgFireplace/.test(modes)) {
    ok = false;
    lines.push('[FAIL] immersive modes must not use simplified local engines');
  } else {
    lines.push('[OK] immersive modes do not use simplified local engines');
  }
  if (/SdyImmersiveChrome\.start/.test(modes)) {
    ok = false;
    lines.push('[FAIL] immersive modes must not use the simplified chrome buttons');
  } else {
    lines.push('[OK] immersive modes do not start simplified chrome buttons');
  }

  const syncUiPart = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/tenonrailPlayerSyncUi.js'), 'content/player-shell/tenonrailPlayerSyncUi.js'), 'utf8');
  const vinylVis = /setVisible\(!longLyrics && !isImmersiveMode\(\) && !nativeSurface\)/.test(fpv)
    || /setVisible\(!longLyrics && !immersive && !nativeSurface\)/.test(syncUiPart);
  if (!vinylVis) {
    ok = false;
    lines.push('[FAIL] vinyl visibility must exclude immersive modes');
  } else if (/isImmersiveMode\(\) && hasLyricsTrack\)\s*\{\s*lyricMode = 'long'/.test(fpv)
      || /isImmersiveMode\(\) && hasLyricsTrack\)\s*\{\s*lyricMode = 'long'/.test(syncUiPart)) {
    ok = false;
    lines.push('[FAIL] immersive mode must not force long lyrics');
  } else if ((!/syncDivineLyricBodyClasses/.test(fpv) && !/syncDivineLyricBodyClasses/.test(syncUiPart))
      || (!/portrait-long-mode/.test(fpv) && !/portrait-long-mode/.test(syncUiPart))
      || (!/handlePlaybackStateChange/.test(fpv)
        && !/handlePlaybackStateChange/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/tenonrailPlayerBind.js'), 'content/player-shell/tenonrailPlayerBind.js'), 'utf8')))) {
    ok = false;
    lines.push('[FAIL] full player must sync tea-house lyric body classes and playback lock handlers');
  } else {
    lines.push('[OK] immersive lyric length and lock/rotate handlers are wired');
  }
  const modeRegStart = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/playerModeRegistry.js'), 'content/player-shell/mode/playerModeRegistry.js'), 'utf8');
  if (!/function switchImmersivePlugin/.test(modeRegStart)
      || !/r\.switchBackground/.test(modeRegStart)
      || !/id:\s*'starfield'/.test(modes)
      || !/pond-background/.test(runnerEarly)
      || !/id:\s*'wave'/.test(modes)) {
    ok = false;
    lines.push('[FAIL] all four immersive modes must start copied tea-house plugins');
  } else {
    lines.push('[OK] all four immersive modes start copied tea-house plugins');
  }

  const bannedEngines = [
    'content/player-shell/mode/chazuoBgEngines.js',
    'content/player-shell/mode/bgFireplace.js',
    'content/player-shell/mode/starfieldModeEngine.js',
    'content/player-shell/mode/divineModeEngine.js',
    'content/player-shell/mode/divineFloatingLights.js',
    'content/player-shell/mode/divineColorUtils.js',
    'content/player-shell/mode/divineEarlyFade.js',
    'content/player-shell/mode/threeLoader.js',
  ];
  bannedEngines.forEach(function (rel) {
    if (fs.existsSync(path.join(baseFor(root, rel), rel))) {
      ok = false;
      lines.push('[FAIL] simplified engine file must be deleted: ' + rel);
    }
  });
  if (ok || bannedEngines.every(function (rel) { return !fs.existsSync(path.join(baseFor(root, rel), rel)); })) {
    lines.push('[OK] simplified engine files are deleted');
  }

  const versionPhp = fs.readFileSync(path.join(baseFor(root, 'content/version.php'), 'content/version.php'), 'utf8');
  if (/chazuoBgEngines|bgFireplace|starfieldModeEngine|divineModeEngine|divineFloatingLights|divineColorUtils|divineEarlyFade|threeLoader/.test(versionPhp)) {
    ok = false;
    lines.push('[FAIL] version.php still loads simplified engine scripts');
  } else {
    lines.push('[OK] version.php no longer loads simplified engines');
  }

  const assetBase = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailChazuoAssetBase.js'), 'content/js/tenonrailChazuoAssetBase.js'), 'utf8');
  if (!/\/background\//.test(assetBase) || !/chazuo-assets\/images\/996\.jpg/.test(assetBase)) {
    ok = false;
    lines.push('[FAIL] /background/996.jpg must map to bundled 996.jpg');
  } else {
    lines.push('[OK] starfield background maps into chazuo-assets');
  }
  if (!/documentDirectoryUrl/.test(assetBase) || !/replace\(\/\\\/\[\^\/\]\+\$/.test(assetBase)) {
    ok = false;
    lines.push('[FAIL] native bundle root must resolve against the page directory, not index.html');
  } else {
    lines.push('[OK] native bundle root strips the html filename before resolving js/');
  }

  const vm = require('vm');
  const configSrc = fs.readFileSync(path.join(baseFor(root, 'content/js/config.js'), 'content/js/config.js'), 'utf8');
  function evalBundleRoot(href, pathname) {
    const origin = new URL(href).origin;
    const sandbox = { location: { href: href, pathname: pathname, origin: origin }, URL: URL };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(configSrc + '\n' + assetBase, sandbox);
    return String(sandbox.SdyChazuoAssetBase.root());
  }
  try {
    const webRoot = evalBundleRoot(
      'https://example.com/your-project/content/index.php',
      '/your-project/content/index.php'
    );
    const appRoot = evalBundleRoot(
      'https://localhost/app/your-project/index.html',
      '/app/your-project/index.html'
    );
    const otaRoot = evalBundleRoot(
      'https://localhost/_capacitor_file_/data/user/0/com.tenonrail.app/files/ota/current/index.html',
      '/_capacitor_file_/data/user/0/com.tenonrail.app/files/ota/current/index.html'
    );
    if (webRoot !== 'https://example.com/your-project/content/') {
      ok = false;
      lines.push('[FAIL] web bundle root expected .../content/ got ' + webRoot);
    } else if (/index\.html/i.test(appRoot) || appRoot !== 'https://localhost/app/your-project/') {
      ok = false;
      lines.push('[FAIL] app bundle root must be .../app/your-project/ got ' + appRoot);
    } else if (/index\.html/i.test(otaRoot) || !/\/ota\/current\/$/.test(otaRoot)) {
      ok = false;
      lines.push('[FAIL] OTA bundle root must be the current directory got ' + otaRoot);
    } else {
      lines.push('[OK] web/app/OTA chazuo bundle roots do not include index.html');
    }
  } catch (eRoot) {
    ok = false;
    lines.push('[FAIL] bundle root eval ' + (eRoot && eRoot.message ? eRoot.message : eRoot));
  }

  const hostCss = fs.readFileSync(path.join(baseFor(root, 'content/css/player-modes.css'), 'content/css/player-modes.css'), 'utf8');
  if (/\.full-immersive-host\s*\{[^}]*background:\s*transparent/.test(hostCss)) {
    ok = false;
    lines.push('[FAIL] immersive host must not be transparent');
  } else {
    lines.push('[OK] immersive host is opaque');
  }

  const runner = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/chazuoPluginRunner.js'), 'content/player-shell/mode/chazuoPluginRunner.js'), 'utf8');
  if (/switchPluginByType\('background'/.test(runner) && /__divineMountParent/.test(runner) && !/DivineModeManager\.activate\(/.test(runner)) {
    lines.push('[OK] plugin runner switches bundled plugins via PluginManager without applyDivineMode');
  } else {
    ok = false;
    lines.push('[FAIL] plugin runner missing or still calls DivineModeManager.activate');
  }
  if (!/function registerOne/.test(runner) || !/CLASS_BY_PLUGIN/.test(runner) || !/pm\.register\(PluginClass\)/.test(runner)) {
    ok = false;
    lines.push('[FAIL] plugin runner must register tea-house plugins on the PluginManager before activate');
  } else {
    lines.push('[OK] plugin runner registers plugins on PluginManager before activate');
  }
  if (!/wave: 'waveform-background'/.test(runner) || !/WaveformBackgroundPlugin/.test(runner)) {
    ok = false;
    lines.push('[FAIL] waveform mode must map to waveform-background plugin');
  } else {
    lines.push('[OK] waveform mode maps to waveform-background');
  }

  const playerCore = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return fs.readFileSync(path.join(root, 'content/player-shell/' + n + '.js'), 'utf8'); }).join('\n');
  if (!/getAnalyser/.test(playerCore) || !/stream=1/.test(playerCore) || !/isWaveVisualMode/.test(playerCore)) {
    ok = false;
    lines.push('[FAIL] PlayerCore must tap analyser and use stream=1 proxy at load in wave mode');
  } else {
    lines.push('[OK] PlayerCore taps analyser and prefers stream proxy in wave mode');
  }
  const wavePlugin = fs.readFileSync(path.join(baseFor(root, 'content/js/divineModeEarlyInit/plugins/background/waveformBackgroundPlugin.js'), 'content/js/divineModeEarlyInit/plugins/background/waveformBackgroundPlugin.js'), 'utf8');
  if (!/outputSilent/.test(wavePlugin) || !/audio\.muted/.test(wavePlugin) || /0\.22 \+ 0\.08 \* Math\.sin/.test(wavePlugin)) {
    ok = false;
    lines.push('[FAIL] waveform must go flat when muted, not keep a fake breathing wave');
  } else {
    lines.push('[OK] waveform flattens when muted or silent');
  }
  if (!/paintBlob/.test(wavePlugin) || !/createRadialGradient/.test(wavePlugin) || !/lighter/.test(wavePlugin)) {
    ok = false;
    lines.push('[FAIL] waveform should paint ink-bloom blobs, not ribbon strokes');
  } else {
    lines.push('[OK] waveform paints ink-bloom blobs');
  }

  const audioProxy = fs.readFileSync(path.join(baseFor(root, 'api/audio_proxy.php'), 'api/audio_proxy.php'), 'utf8');
  if (!/sdy_audio_proxy_stream/.test(audioProxy) || !/stream/.test(audioProxy)) {
    ok = false;
    lines.push('[FAIL] audio_proxy.php must stream bytes when stream=1');
  } else {
    lines.push('[OK] audio_proxy.php streams bytes for waveform analyser');
  }
  const audioAccess = fs.readFileSync(path.join(baseFor(root, 'includes/audio-access.php'), 'includes/audio-access.php'), 'utf8');
  if (!/function audioAccessTokenSecret[\s\S]*ossLoadLocalConfigFile/.test(audioAccess)) {
    ok = false;
    lines.push('[FAIL] proxy token secret must load oss-config.local.php before getenv (else stream=1 403)');
  } else {
    lines.push('[OK] proxy token secret loads OSS local config before verify');
  }

  const waveModes = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/immersivePlayerModes.js'), 'content/player-shell/mode/immersivePlayerModes.js'), 'utf8');
  if (!/id:\s*'wave'/.test(waveModes) || !/水墨丹青/.test(waveModes)) {
    ok = false;
    lines.push('[FAIL] immersive modes must include 水墨丹青');
  } else {
    lines.push('[OK] immersive modes include 水墨丹青');
  }
  const modeReg = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/playerModeRegistry.js'), 'content/player-shell/mode/playerModeRegistry.js'), 'utf8');
  if (!/IMMERSIVE_MODE_IDS\.indexOf\(id\)/.test(modeReg) || !/'wave'/.test(modeReg)) {
    ok = false;
    lines.push('[FAIL] migrateModeId must keep wave as an immersive mode, not remap to color');
  } else {
    lines.push('[OK] migrateModeId keeps wave in the immersive list');
  }

  if (!/floating-light-points/.test(runner) || !/volumetric-cloud-webgl/.test(runner)) {
    ok = false;
    lines.push('[FAIL] cloud mode must use volumetric WebGL + tea-house floating lights');
  } else {
    lines.push('[OK] cloud mode uses volumetric WebGL + floating lights');
  }
  if (!/SdyImmersiveChrome\.start/.test(runner) || !/injectStylesFallback/.test(runner)) {
    ok = false;
    lines.push('[FAIL] plugin runner must wire tea-house screen-rotation chrome');
  } else {
    lines.push('[OK] plugin runner wires tea-house special-effect and screen-rotation chrome');
  }
  if (!/deactivateBackgroundPlugins/.test(runner) || !/pm\.deactivate\(id\)/.test(runner)) {
    ok = false;
    lines.push('[FAIL] plugin runner must deactivate PluginManager background plugins on stop');
  } else {
    lines.push('[OK] plugin runner deactivates PluginManager background plugins on stop');
  }
  if (/host\.innerHTML = ''/.test(runner)) {
    ok = false;
    lines.push('[FAIL] plugin runner must not wipe the host with innerHTML before plugin activate');
  } else {
    lines.push('[OK] plugin runner does not wipe the host with innerHTML');
  }
  if (!/switchPluginByType\('background'/.test(runner)
      || /function parkOthers/.test(runner)
      || /new PluginClass\(/.test(runner)) {
    ok = false;
    lines.push('[FAIL] immersive switch must await PluginManager.switchPluginByType, not park or new PluginClass');
  } else {
    lines.push('[OK] immersive switch uses PluginManager.switchPluginByType on a serial chain');
  }

  const divineLoader = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/chazuoDivineLoader.js'), 'content/player-shell/mode/chazuoDivineLoader.js'), 'utf8');
  if (/loadPromise = Promise\.all\(/.test(divineLoader)) {
    ok = false;
    lines.push('[FAIL] divine loader must not wait for Three.js preload before the player can start');
  } else if (!/preloadThree\(\);/.test(divineLoader) || !/function ensureReady/.test(divineLoader)) {
    ok = false;
    lines.push('[FAIL] divine loader must still kick off Three.js preload without awaiting it');
  } else {
    lines.push('[OK] divine loader does not block on Three.js preload');
  }

  const modeBase = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/immersiveModeBase.js'), 'content/player-shell/mode/immersiveModeBase.js'), 'utf8');
  if (/else if \(engineRunning\) \{\s*stopEngine\(\);\s*startEngine\(ctx\);/.test(modeBase)) {
    ok = false;
    lines.push('[FAIL] immersive onTrack must not restart the background plugin');
  } else {
    lines.push('[OK] immersive onTrack does not restart the background plugin');
  }

  const registry = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/playerModeRegistry.js'), 'content/player-shell/mode/playerModeRegistry.js'), 'utf8');
  if (!/lastTrack && !next\.immersive/.test(registry)) {
    ok = false;
    lines.push('[FAIL] opening an immersive mode must not fire a second onTrack start');
  } else {
    lines.push('[OK] opening immersive mode does not double-start via onTrack');
  }

  const audioBtn = fs.readFileSync(path.join(baseFor(root, 'content/js/divineModeEarlyInit/plugins/background/audioToggleButtonManager.js'), 'content/js/divineModeEarlyInit/plugins/background/audioToggleButtonManager.js'), 'utf8');
  if (!/removeDuplicateButtons/.test(audioBtn) || !/data-tenonrail-audio-discarded/.test(audioBtn) || !/full-player-jiaohu/.test(audioBtn)) {
    ok = false;
    lines.push('[FAIL] audio toggle must keep one button and not re-attach discarded duplicates');
  } else {
    lines.push('[OK] audio toggle keeps one button and works without tea-house plugin-selector');
  }

  const pluginMgr = fs.readFileSync(path.join(baseFor(root, 'content/js/divineModeEarlyInit/pluginManager.js'), 'content/js/divineModeEarlyInit/pluginManager.js'), 'utf8');
  if (/full-btn-player-mode/.test(pluginMgr)
      || !/不要拿互动条/.test(pluginMgr)
      || !/if \(pluginInstance\.audioToggleManager\) \{\s*return;/.test(pluginMgr)
      || /_tenonrailAudioToggleBusy/.test(pluginMgr)
      || /document\.body\.contains\(created\)/.test(pluginMgr)) {
    ok = false;
    lines.push('[FAIL] audio toggle must occupy a fixed slot and not use the player-mode button as reference');
  } else {
    lines.push('[OK] audio toggle occupies a fixed slot and skips once a manager exists');
  }

  const wrap = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/divineCharWrap.js'), 'content/player-shell/mode/divineCharWrap.js'), 'utf8');
  if (!/wrapCharactersForWave/.test(wrap) || /function createCharSpan/.test(wrap)) {
    ok = false;
    lines.push('[FAIL] lyric wrap must delegate to tea-house wrapCharactersForWave, not a simplified copy');
  } else {
    lines.push('[OK] lyric wrap delegates to tea-house wrapCharactersForWave');
  }

  const extractor = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/mode/coverColorExtractor.js'), 'content/player-shell/mode/coverColorExtractor.js'), 'utf8');
  if (!/colorTolerance/.test(extractor) || !/圆形区域/.test(extractor) || !/CoverColorExtractor/.test(extractor)) {
    ok = false;
    lines.push('[FAIL] cover color extractor must be the tea-house CoverColorExtractor');
  } else {
    lines.push('[OK] cover color extractor is tea-house original');
  }

  const mgr = fs.readFileSync(path.join(baseFor(root, 'content/js/divineModeEarlyInit/mixins/lyric-selector.js'), 'content/js/divineModeEarlyInit/mixins/lyric-selector.js'), 'utf8');
  if (!/#full-lyrics-body \.lyric-line\.active/.test(mgr)) {
    ok = false;
    lines.push('[FAIL] tea-house lyric wrap must include #full-lyrics-body');
  } else {
    lines.push('[OK] tea-house lyric wrap includes tenonrail #full-lyrics-body');
  }

  const volCloud = fs.readFileSync(path.join(baseFor(root, 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js'), 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js'), 'utf8');
  if (!/FOG_FRAG/.test(volCloud) || !/folds = 3\.10/.test(volCloud)
      || !/warp = 0\.26/.test(volCloud)
      || !/n0 \* 0\.34 \+ n1 \* 0\.40 \+ n2 \* 0\.26/.test(volCloud)
      || !/noise\(p \* 4\.20\) \* 0\.22/.test(volCloud)
      || !/envelope = pow\(clamp\(topMask \* botMask/.test(volCloud)
      || !/\(mid - 0\.5\) \* 0\.40 \+ \(fine - 0\.5\) \* 0\.42 \+ \(finer - 0\.5\) \* 0\.22/.test(volCloud)
      || !/uniform float uPreset;/.test(volCloud)
      || !/FOG_COMBO/.test(volCloud)
      || !/mix\(lo, hi, wisp\)/.test(volCloud)
      || !/fogCol = mix\(sh, hi, nFull\)/.test(volCloud)
      || !/renderScaleForPreset/.test(volCloud)
      || !/RENDER_SCALE_LO = 0\.4/.test(volCloud)
      || !/1\.0 - exp\(-2\.40 \* dens \* densEnv\)/.test(volCloud)
      || !/PAGE_K = 0\.86/.test(volCloud)
      || !/mix\(pageColor, mistColor, 0\.20\)/.test(volCloud)
      || !/mix\(edgeDark, fogDark, loBlend\)/.test(volCloud)
      || !/densEnv = max\(envelope, botLift/.test(volCloud)
      || !/SdyGlCloudRenderer/.test(volCloud) || /THREE\.WebGLRenderer/.test(volCloud)
      || /createCloudMesh/.test(volCloud) || /folds = mix\(3\.40, 4\.90/.test(volCloud)
      || /n0 \* 0\.44/.test(volCloud) || /noise\(p \* 6\.40\)/.test(volCloud)) {
    ok = false;
    lines.push('[FAIL] web 神光 must use APK 2D fog shader, not Three.js volume clouds');
  } else {
    lines.push('[OK] web 神光 uses APK 2D fog shader');
  }
  if (!/tenonrail-native-gl-bg/.test(volCloud) || !/now - self\.lastDrawMs < MIN_FRAME_MS/.test(volCloud)
      || !/RENDER_SCALE_LO = 0\.4/.test(volCloud) || !/MIN_FRAME_MS = 16/.test(volCloud)
      || /domElement\.style\.width = '100%'/.test(volCloud)) {
    ok = false;
    lines.push('[FAIL] web fog must skip native GL, 60fps cap, 0.4 buffer, pixel CSS');
  } else {
    lines.push('[OK] web fog matches APK timing and skips native overlay');
  }
  if (!/canvas\.style\.width = '100%'/.test(volCloud) || !/bufferScale/.test(volCloud)) {
    ok = false;
    lines.push('[FAIL] 神光 canvas must use stage pixel CSS with a scaled drawing buffer');
  } else {
    lines.push('[OK] 神光 canvas uses stage pixel CSS over a scaled buffer');
  }

  const threeDir = path.join(baseFor(root, 'content/js/three'), 'content/js/three');
  const moduleMin = path.join(threeDir, 'three.module.min.js');
  const coreMin = path.join(threeDir, 'three.core.min.js');
  if (!fs.existsSync(moduleMin)) {
    ok = false;
    lines.push('[FAIL] missing content/js/three/three.module.min.js');
  } else {
    const threeSrc = fs.readFileSync(moduleMin, 'utf8');
    if (/from\s*['"]\.\/three\.core\.min\.js['"]/.test(threeSrc) && !fs.existsSync(coreMin)) {
      ok = false;
      lines.push('[FAIL] three.module.min.js imports three.core.min.js but that file is missing');
    } else {
      lines.push('[OK] Three.js module + core files are both present');
    }
  }

  return { ok, lines };
}

module.exports = { name: 'local/chazuo-plugin-syntax', run };
