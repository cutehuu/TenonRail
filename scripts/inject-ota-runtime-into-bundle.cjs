#!/usr/bin/env node
/**
 * 将 OTA 引擎与 App 配置复制进 Native 业务包 js/（供运行中热更新检查）
 */
const fs = require('fs');
const path = require('path');

const PAIRS = [
  ['mobile/www/tenonrailNativeOta.js', 'js/tenonrailNativeOta.js'],
  ['mobile/www/tenonrail-app-config.js', 'js/tenonrail-app-config.js'],
  ['content/js/tenonrailNativeApp.js', 'js/tenonrailNativeApp.js'],
  ['content/js/nativePlayerColor.js', 'js/nativePlayerColor.js'],
  ['content/js/nativePlayerHost.js', 'js/nativePlayerHost.js'],
  ['content/js/nativePlayerOpen.js', 'js/nativePlayerOpen.js'],
  ['content/js/nativePlayerAccept.js', 'js/nativePlayerAccept.js'],
  ['content/js/nativePlayerAcceptUi.js', 'js/nativePlayerAcceptUi.js'],
  ['content/js/nativePlayerAcceptCloud.js', 'js/nativePlayerAcceptCloud.js'],
  ['content/js/nativePlayerAcceptOrient.js', 'js/nativePlayerAcceptOrient.js'],
  ['content/js/nativePlayerAcceptChrome.js', 'js/nativePlayerAcceptChrome.js'],
  ['content/js/nativePlayerAcceptFollow.js', 'js/nativePlayerAcceptFollow.js'],
  ['content/js/nativePlayerAcceptMode.js', 'js/nativePlayerAcceptMode.js'],
  ['content/js/nativePlayerAcceptSheet.js', 'js/nativePlayerAcceptSheet.js'],
  ['content/js/nativePlayerCues.js', 'js/nativePlayerCues.js'],
  ['content/js/nativePlayerWebSheet.js', 'js/nativePlayerWebSheet.js'],
  ['content/js/tenonrailNativePlayer.js', 'js/tenonrailNativePlayer.js'],
  ['content/js/tenonrailAppBuildInfo.js', 'js/tenonrailAppBuildInfo.js'],
];

function copyFileRetry(from, to) {
  var last = null;
  for (var i = 0; i < 5; i++) {
    try {
      try {
        fs.unlinkSync(to);
      } catch (eUnlink) {
        /* dest may not exist */
      }
      fs.copyFileSync(from, to);
      return;
    } catch (e) {
      last = e;
      var code = e && e.code;
      if (code !== 'UNKNOWN' && code !== 'EPERM' && code !== 'EBUSY') {
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120 * (i + 1));
    }
  }
  throw last;
}

function injectOtaRuntimeIntoBundle(repoRoot, bundleDir) {
  PAIRS.forEach(function (pair) {
    const from = path.join(repoRoot, pair[0]);
    const to = path.join(bundleDir, pair[1]);
    if (!fs.existsSync(from)) {
      throw new Error('[tenonrail] missing OTA runtime source: ' + from);
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    copyFileRetry(from, to);
  });
}

module.exports = { injectOtaRuntimeIntoBundle, PAIRS };
