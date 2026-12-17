'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return '';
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

  const fetchJs = read(root, 'content/js/tenonrailThemePackFetch.js');
  const nativeJs = read(root, 'content/js/tenonrailThemePackNative.js');
  const chunkJs = read(root, 'content/js/tenonrailThemePackChunk.js');
  const engine = read(root, 'content/js/tenonrailThemeEngine.js');
  const bar = read(root, 'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java');
  const main = read(root, 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java');
  const php = read(root, 'api/skin-pack.php');
  const deploy = read(root, 'scripts/deploy-native-app-server.cjs');
  const { collectJsFiles } = require('../../scripts/lib/tenonrail-version-js-files.cjs');
  const jsOrder = collectJsFiles(root);

  if (!/function timedEnsure/.test(fetchJs) || !/settle\(accept, 'timing'\)/.test(fetchJs)
      || !/lap\('fetchMs'\)/.test(fetchJs) || !/lap\('unzipMs'\)/.test(fetchJs)) {
    fail('timedEnsure must settle timing with fetchMs unzipMs');
  } else {
    pass('timedEnsure settles pack timing');
  }
  if (!/function fetchPackBuffer/.test(fetchJs) || !/SdyThemePackNative/.test(fetchJs)) {
    fail('fetchPackBuffer must delegate Native');
  } else {
    pass('fetchPackBuffer delegates Native');
  }
  if (!/function fetchPackBufferXhr/.test(nativeJs) || !/XMLHttpRequest/.test(nativeJs)
      || !/registerPlugin\('SdySkinZip'\)/.test(nativeJs)
      || !/fetchNative/.test(chunkJs) || !/readChunk/.test(chunkJs) || !/readVia/.test(chunkJs)) {
    fail('Native XHR + Chunk readChunk');
  } else {
    pass('Native has plugin then XHR and readChunk');
  }
  const packUrl = read(root, 'content/js/tenonrailThemePackUrl.js');
  if (!/function wantsSign/.test(packUrl) || !/forceOss/.test(packUrl)) {
    fail('resolveFetchUrl must sign when forceOss (native plugin)');
  } else {
    pass('native forceOss signs skin-pack.php');
  }
  if (!/SdyThemePackFetch\.timedEnsure/.test(engine) || !/onTheme/.test(engine)) {
    fail('ensurePackFetch must call timedEnsure');
  } else {
    pass('engine delegates timedEnsure');
  }
  if (/tenonrail-skin-/.test(bar) || /skins\/packs/.test(bar)) {
    fail('StatusBarPlugin must not grow skin zip');
  } else {
    pass('StatusBarPlugin has no skin zip');
  }
  if (!/startOssApkHttp/.test(bar) || !/HttpURLConnection/.test(bar)) {
    fail('apk HTTP path must remain for copy-reference');
  } else {
    pass('apk HttpURLConnection still in StatusBarPlugin');
  }
  const plug = read(root, 'mobile/android/app/src/main/java/com/your-project/app/SdySkinZipPlugin.java');
  if (plug) {
    if (!/HttpURLConnection/.test(plug) || /DownloadManager/.test(plug) || !/readChunk/.test(plug)) {
      fail('SdySkinZipPlugin must use HttpURLConnection, not DM, and readChunk');
    } else {
      pass('SdySkinZipPlugin HTTP not DM');
    }
    if (!/SdySkinZipPlugin/.test(main)) {
      fail('MainActivity must register SdySkinZipPlugin');
    } else {
      pass('MainActivity registers SdySkinZipPlugin');
    }
  } else {
    fail('SdySkinZipPlugin.java required');
  }
  if (!/ossBuildSignedUrl/.test(php) || !/skins\/packs\//.test(php)) {
    fail('skin-pack.php must keep signed url');
  } else {
    pass('skin-pack.php signs');
  }
  if (!/api\/skin-pack\.php/.test(deploy)) {
    fail('DEPLOY_FILES must list api/skin-pack.php');
  } else {
    pass('DEPLOY_FILES has skin-pack.php');
  }
  if (!/tenonrailThemePackChunk\.js/.test(jsOrder.join('\n')) || jsOrder.indexOf('js/tenonrailThemePackChunk.js') > jsOrder.indexOf('js/tenonrailThemePackNative.js')
      || jsOrder.indexOf('js/tenonrailThemePackNative.js') > jsOrder.indexOf('js/tenonrailThemePackFetch.js')
      || jsOrder.indexOf('js/tenonrailThemePackFetch.js') > jsOrder.indexOf('js/tenonrailThemeEngine.js')) {
    fail('version.php must load Chunk then Native then PackFetch then Engine');
  } else {
    pass('$jsFiles Chunk Native PackFetch Engine');
  }

  return { ok: ok, lines: lines };
}

module.exports = { run };
