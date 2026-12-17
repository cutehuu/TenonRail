'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(root, rel) {
  return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
}

function evalEarlyInit(host) {
  const src = read(repoRoot(), 'content/js/divineModeEarlyInit.js');
  const snippet = src.slice(0, src.indexOf('// ========== 自动加载子模块'));
  const sandbox = {
    window: {},
    document: {
      body: host && host !== 'body'
        ? { classList: { contains: function () { return false; } } }
        : { classList: { contains: function () { return false; } } },
    },
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.innerWidth = 1080;
  sandbox.window.innerHeight = 1920;
  sandbox.window.SdyPlayerWebDoor = {
    part: function (name) {
      if (name === 'web.mountParent') return sandbox.window.__divineMountParent || null;
      return null;
    },
    register: function () {},
  };
  if (host && host !== 'body') {
    sandbox.window.__divineMountParent = {
      nodeType: 1,
      clientWidth: host.width,
      clientHeight: host.height,
    };
  }
  vm.createContext(sandbox);
  vm.runInContext(snippet, sandbox);
  return sandbox.window.getDivineStageSize();
}

function evalScreenWidth(stage) {
  const vol = read(repoRoot(), 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js');
  const match = vol.match(/static getScreenWidth\(\) \{[\s\S]*?return window\.innerWidth \|\| 1920;\r?\n    \}/);
  if (!match) return null;
  const sandbox = {
    window: {
      innerWidth: 1080,
      visualViewport: { width: 1080 },
      getDivineStageSize: function () { return stage; },
    },
  };
  vm.createContext(sandbox);
  sandbox.window.getScreenWidth = vm.runInContext(
    '(function () { const exports = {}; ' + match[0].replace('static getScreenWidth', 'function getScreenWidth') + '; return getScreenWidth; })()',
    sandbox
  );
  return sandbox.window.getScreenWidth();
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }
  function pass(msg) { lines.push('[OK] ' + msg); }

  const vol = read(root, 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js');
  const star = require('../lib/starfield-src.cjs').bundle(root);
  const runner = read(root, 'content/player-shell/mode/chazuoPluginRunner.js');
  const modes = read(root, 'content/player-shell/mode/immersivePlayerModes.js');
  const sheet = read(root, 'content/player-shell/mode/playerModeSheet.js');
  const registry = read(root, 'content/player-shell/mode/playerModeRegistry.js');
  const loader = read(root, 'content/player-shell/mode/chazuoDivineLoader.js');

  const stage = evalEarlyInit({ width: 360, height: 640 });
  if (!stage || stage.width !== 360 || stage.height !== 640) {
    fail('getDivineStageSize must use the immersive host box, got ' + JSON.stringify(stage));
  } else {
    pass('getDivineStageSize uses the immersive host box (360×640)');
  }

  const bodyStage = evalEarlyInit(null);
  if (!bodyStage || !(bodyStage.width > 0)) {
    fail('getDivineStageSize must still return a viewport fallback without a host');
  } else {
    pass('getDivineStageSize falls back to viewport without a host');
  }

  const drawn = evalScreenWidth({ width: 360, height: 640 });
  if (drawn !== 360) {
    fail('神光 ScreenSizeHelper must prefer getDivineStageSize, got ' + drawn);
  } else {
    pass('神光 canvas width follows the host (360), not innerWidth 1080');
  }

  if (!/getScreenWidth\(\) \{[\s\S]{0,280}getDivineStageSize/.test(vol)
      || !/hosted[\s\S]{0,220}background-color/.test(vol)) {
    fail('volumetric plugin must size to the host and not paint document.body when hosted');
  } else {
    pass('volumetric plugin sizes to the host and skips body black when hosted');
  }

  if (!/getDivineStageSize/.test(star) || !/updateBackgroundImageStyle/.test(star)) {
    fail('starfield background must size with getDivineStageSize');
  } else {
    pass('starfield background sizes with getDivineStageSize');
  }

  if (/host\.style\.backgroundColor = '#000'/.test(runner)
      || /__divineMountParent = dump/.test(runner)) {
    fail('runner must not paint the host black or dump/null the mount parent during stop');
  } else {
    pass('runner does not paint the host black or dump the mount parent on stop');
  }

  if (!/switchPluginByType\('background'/.test(runner)
      || /function parkOthers/.test(runner)
      || /new PluginClass\(/.test(runner)) {
    fail('runner must switch via PluginManager.switchPluginByType, not park or new PluginClass');
  } else {
    pass('runner switches via PluginManager.switchPluginByType on a serial chain');
  }

  if (!/SdyImmersiveChrome\.start/.test(runner)
      || /waitPluginLayer\(host, 6000\)/.test(runner)) {
    fail('runner must wire chrome without waiting 6s for the plugin layer');
  } else {
    pass('runner wires chrome without a 6s layer wait');
  }

  if (/__divineMountParent = null/.test(modes)
      || !/try \{ global\.__divineMountParent = null/.test(registry)) {
    fail('closing the player must clear the divine mount parent; switching must not');
  } else {
    pass('only closing the player clears the divine mount parent');
  }

  if (/el\.style\.display = hidden/.test(runner) || /startAfterPaint/.test(runner) || /function parkOthers/.test(runner)) {
    fail('runner must not park layers with display/opacity hacks');
  } else {
    pass('runner does not park layers with display/opacity hacks');
  }

  if (!/openPreview\(mode\.id\)/.test(sheet)
      || !/registry\.setMode\(id, false, true\)/.test(sheet)
      || !/PREVIEW_KEY = 'player-mode-preview'/.test(sheet)
      || /push\(['"]player-mode-sheet['"]/.test(sheet)) {
    fail('mode cards must open preview; apply still uses setMode force on player-mode stack');
  } else {
    pass('mode cards open preview; apply uses setMode force on player-mode stack');
  }

  if (!/function switchImmersivePlugin/.test(registry)
      || !/function leaveOwner[\s\S]{0,400}deactivateCurrent\(\)/.test(registry)
      || !/function ensureReady/.test(loader)
      || !/DivineModeAutoInitDisabled/.test(loader)
      || /loadPromise = Promise\.all\(/.test(loader)) {
    fail('registry must keep immersive instances when switching; loader must wait for modules, not Three.js');
  } else {
    pass('immersive→immersive keeps instances; loader waits for plugin modules, not Three.js');
  }

  return { ok, lines };
}

module.exports = { name: 'local/immersive-mode-switch', run };
