'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 热更 OSS · 对着实施方案钉闸。
 * 刀 0：现网退路不许拆。
 * 产品码一旦出现 bundle_base_oss / zip_url / ZipInputStream，自动加严，防止只走 OSS、zip 失败不 seed、皮肤 unzip 解包。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)));
}

function jsFn(src, name) {
  const needle = 'function ' + name + '(';
  const start = src.indexOf(needle);
  if (start < 0) return '';
  const brace = src.indexOf('{', start);
  if (brace < 0) return '';
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return src.slice(start);
}

function phpFn(src, name) {
  const needle = 'function ' + name;
  const start = src.indexOf(needle);
  if (start < 0) return '';
  const next = src.indexOf('\nfunction ', start + needle.length);
  return next < 0 ? src.slice(start) : src.slice(start, next);
}

function listAppJava() {
  const dir = path.join(baseFor(repoRoot(), 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app'), 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'tenonrail', 'app');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(function (f) {
    return /\.java$/.test(f);
  }).map(function (f) {
    return {
      name: f,
      src: fs.readFileSync(path.join(dir, f), 'utf8'),
    };
  });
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

  const plan = read('docs/鲁班锁-热更OSS实施方案.md');
  const contractsRaw = read('regression/domains/ota-oss/contracts.json');
  let contracts = { empty: {} };
  try {
    contracts = JSON.parse(contractsRaw || '{}');
    pass(
      'contracts.json parses',
      true
    );
    pass(
      'contracts lists seed and install kind probes',
      (contracts.probes || []).indexOf('ota.oss.seed') >= 0 &&
        (contracts.probes || []).indexOf('ota.install.kind') >= 0
    );
  } catch (eParse) {
    pass('contracts.json parses', false);
  }

  const empty = (contracts && contracts.empty) || {};
  pass('plan exists', plan.length > 200);
  pass(
    'contracts empty has three copy keys',
    !!(empty.banner_check_fail && empty.zip_fail && empty.need_refresh)
  );
  Object.keys(empty).forEach(function (k) {
    const copy = String(empty[k] || '');
    if (copy) pass('plan mentions empty «' + copy + '»', plan.indexOf(copy) !== -1);
  });

  const core = read('includes/tenonrail_native_ota_core.php');
  const channel = read('includes/tenonrail_release_channel.php');
  const ota = read('mobile/www/tenonrailNativeOta.js');
  const app = read('content/js/native/native-ota.js') + read('content/js/native/native-splash.js');
  const stayPart = read('content/js/tenonrailShellOtaStay.js');
  const buildInfo = read('content/js/tenonrailAppBuildInfo.js');
  const ossApk = read('scripts/upload-tenonrail-apk-oss.cjs');
  const theme = read('content/js/tenonrailThemeEngine.js');
  const pub = read('scripts/publish-mobile-native-ota.cjs');
  const splashPack = read('scripts/splash-pack.cjs');
  const otaPack = read('scripts/ota-oss-pack.cjs');
  const otaIndex = read('scripts/mobile-native-ota-index.cjs');
  const promote = read('scripts/tenonrail-promote-stable.cjs');
  const stay = jsFn(stayPart, 'applyOtaDiskStay');
  const runDl = jsFn(ota, 'runOtaDownload');
  const dlOne = jsFn(ota, 'downloadOne');
  const heavy = jsFn(ota, 'isOtaHeavyAsset');
  const pubBase = phpFn(core, 'tenonrail_native_ota_public_base');

  const configuredHost = require('../../scripts/lib/tenonrail-project-config.cjs').host();
  const siteBase = 'https://' + configuredHost + '/tenonrail/app/mobile/native/';
  /* 2026-12-20 判据跟产线：站点子目录从 registry 的 webBase 读，不再写死 '/tenonrail' 字面量。 */
  const siteBaseExpr = "'https://' + TENONRAIL_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/app/mobile/native/'";
  const hostFromRegistry = pub.includes("const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host()");
  pass(
    'site bundle_base uses the configured site and expected path',
    pubBase.includes(siteBase) && hostFromRegistry && pub.includes('bundle_base: ' + siteBaseExpr)
  );
  pass(
    'public_base is not OSS',
    pubBase.indexOf('aliyuncs') < 0 && pubBase.indexOf('oss-cn') < 0
  );
  pass(
    'stable/latest reader stays',
    /function tenonrail_native_ota_read_manifest_for_request/.test(channel)
  );
  pass(
    'downloadOne still can use site bundle_base',
    /function downloadOne\(/.test(ota) && /function downloadBases\(/.test(ota) && /kind: 'ftp'/.test(ota)
  );
  pass('NativeOta does not use skin unzipEntries', ota.indexOf('unzipEntries') < 0);
  pass('skin unzipEntries stays in theme engine', /function unzipEntries\(/.test(theme));
  pass(
    'APK OSS key stays apk/ prefix',
    /apk\/tenonrail-'/.test(ossApk) || /apk\/tenonrail-/.test(ossApk)
  );
  pass(
    'APK uploader does not write ota/ as apk key',
    !/objectKey:\s*['"]ota\//.test(ossApk)
  );
  pass(
    'seedStagingFromBundled remains as fallback',
    /function seedStagingFromBundled\(/.test(ota) && /seedStagingFromBundled/.test(runDl)
  );
  pass('promoteStaging still exists', /function promoteStaging\(/.test(ota));
  pass(
    'hot update stay does not auto replace',
    /function applyOtaDiskStay\(/.test(app) && /replace:\s*0/.test(stay)
  );
  pass(
    'check-fail banner copy locked',
    app.indexOf(empty.banner_check_fail || '检查更新失败，下次启动会再试') >= 0
  );
  pass(
    'need-refresh copy locked',
    buildInfo.indexOf(empty.need_refresh || '已更新，点击刷新后生效') >= 0
  );
  pass(
    'directory hot-update timeout stays 20s',
    /OTA_HOT_UPDATE_TIMEOUT_MS\s*=\s*20000/.test(ota)
  );
  pass(
    'client treats splash gifs as heavy',
    /chazuo-assets\\\/images\\\/splash/.test(heavy) || /chazuo-assets\/images\/splash/.test(heavy)
  );
  pass(
    'empty catalog.ota does not restore all gifs',
    /hasOwnProperty\.call\(row, 'ota'\)/.test(splashPack) &&
      /return uniqueGifNames\(readCatalog\(\)\.ota\)/.test(splashPack)
  );
  pass(
    'publish still restores splash via ota-only helper',
    /restoreOtaSplash/.test(pub)
  );
  pass('publish attaches OSS after site tree', /attachOssToManifest/.test(pub));
  pass(
    'OTA zip forbids extra splash gifs and zhuokai',
    /zipEntryForbidden/.test(otaPack) && /video\[12346\]/.test(otaPack) && /zhuokai/.test(otaPack)
  );
  pass('OSS PUT catch leaves empty oss fields', /emptyOssFields/.test(otaPack) && /reason: 'fail'/.test(otaPack));
  pass('OSS pack does not process.exit on PUT fail', otaPack.indexOf('process.exit') < 0);
  pass('index excludes zip from OTA file list', /function isOtaExcludedName/.test(otaIndex) && /\\.zip\$/.test(otaIndex));
  pass(
    'index excludes markdown and gitkeep from OTA',
    /md\|markdown/.test(otaIndex) && /\.gitkeep/.test(otaIndex)
  );
  pass(
    'client skips markdown todo so OSS/site cannot die on README.md',
    /function isOtaSkipRel/.test(ota) && /function wantOtaRow/.test(ota)
  );
  pass(
    'PHP keeps site bundle_base over OSS',
    /function tenonrail_native_ota_normalize_oss_fields/.test(core) && /\$data\['bundle_base'\] = \$siteBase/.test(core)
  );
  pass(
    'PHP retargets stable OSS prefix',
    /function tenonrail_native_ota_retarget_oss_channel/.test(core) &&
      /tenonrail_native_ota_retarget_oss_channel\(\$data, 'stable'\)/.test(channel)
  );
  pass(
    'promote uploads ota/stable after site promote',
    /uploadOtaChannel/.test(promote) && /channel: 'stable'/.test(promote)
      && promote.lastIndexOf('await mirrorStableToOss(lr)') > promote.lastIndexOf('if (!ok) process.exit(1)')
  );
  pass('OTA engine file is App-only path', exists('mobile/www/tenonrailNativeOta.js'));
  pass('content/js has no second NativeOta engine', !exists('content/js/tenonrailNativeOta.js'));
  pass(
    'boot reveal probe is on hideNativeSplash',
    /ota\.boot\.reveal/.test(app) && /getBootClock/.test(app)
  );

  let catalog = { ota: [], gifs: [] };
  try {
    catalog = JSON.parse(read('content/chazuo-assets/images/splash/catalog.json') || '{}');
  } catch (eCat) {
    pass('splash catalog.json parses', false);
  }
  const otaGif = (catalog.ota || []).map(function (n) {
    return String(n).toLowerCase();
  });
  pass(
    'catalog.ota is only video5.gif',
    otaGif.length === 1 && otaGif[0] === 'video5.gif'
  );
  pass(
    'catalog.gifs still lists six clips',
    Array.isArray(catalog.gifs) && catalog.gifs.length === 6
  );

  const product = ota + pub + core + channel + otaPack;
  const hasOssDir = /bundle_base_oss/.test(ota);
  const hasZipField = /zip_url_oss/.test(ota);
  const javaFiles = listAppJava();
  const zipJava = javaFiles.filter(function (j) {
    return /ZipInputStream/.test(j.src) && /tenonrail-ota|ota\/staging|zip_url/i.test(j.src);
  });
  const hasZipClient = hasZipField || zipJava.length > 0;

  if (hasOssDir) {
    pass(
      'OSS dir still retries site bundle_base',
      /bundle_base_oss/.test(ota) && /function downloadBases\(/.test(ota) && /kind: 'ftp'/.test(ota)
    );
    pass(
      'OSS prefix is ota/ not apk/',
      /'ota\/' \+ channel/.test(otaPack) && /channel === 'stable' \? 'stable' : 'latest'/.test(otaPack)
    );
    pass(
      '剪枝不在上传里跑（改到校验之后，且只删不被引用的修订）',
      !/await pruneOldOtaObjects\(cfg, channel, rev\)/.test(otaPack) &&
        /async function pruneOtaChannel\(/.test(otaPack) &&
        /async function collectOtaKeepRevisions\(/.test(otaPack)
    );
    pass(
      'site bundle_base still exact when OSS fields exist',
      pubBase.includes(siteBase) && hostFromRegistry && pub.includes('withOss.bundle_base = ' + siteBaseExpr)
    );
    if (/ota\.oss\.dir/.test(ota)) {
      pass(
        'ota.oss.dir is CrashLog.accept',
        /TenonRailCrashLog\.accept\(\s*['"]ota\.oss\.dir['"]/.test(ota)
      );
    }
  } else {
    pass('pre-OSS: no bundle_base_oss yet (dir knife not landed)', true);
  }

  if (hasZipClient) {
    pass(
      'zip knife still seeds on the download path',
      /seedStagingFromBundled/.test(runDl)
    );
    pass(
      'zip API hangs on TenonRailBoot unzipOtaZip',
      /unzipOtaZip\(/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyBootPlugin.java'))
    );
    const tryZip = jsFn(ota, 'tryFreshZip');
    pass(
      'zip probes native API before downloadZipFile',
      /probeUnzipApi\(plug\)/.test(tryZip) && /if \(!hasApi\)/.test(tryZip)
    );
    pass(
      'zip promote fail still runs dir seed',
      /finishOk\(/.test(runDl) && /runDirBranch/.test(runDl) && /\.catch/.test(runDl)
    );
    pass(
      'unzip callback returns on UI thread',
      /finishUnzipCall/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyBootPlugin.java')) &&
        /runOnUiThread/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyBootPlugin.java'))
    );
    pass(
      'ota.oss.zip extra includes bytes',
      /extra\.bytes/.test(jsFn(ota, 'reportOtaOssZip'))
    );
    pass(
      'ota.oss.zip extra includes ms chain installKind',
      /extra\.ms/.test(jsFn(ota, 'reportOtaOssZip')) &&
        /extra\.chain/.test(jsFn(ota, 'reportOtaOssZip')) &&
        /extra\.installKind/.test(jsFn(ota, 'reportOtaOssZip'))
    );
    pass(
      'seed path has ota.oss.seed',
      /TenonRailCrashLog\.accept\(\s*['"]ota\.oss\.seed['"]/.test(ota)
    );
    pass(
      'install stamp is not under current/',
      /tenonrail-install-stamp\.json/.test(ota) &&
        /INSTALL_STAMP_FILE = 'tenonrail-install-stamp\.json'/.test(ota)
    );
    pass(
      'ota.install.kind is CrashLog.accept',
      /TenonRailCrashLog\.accept\(\s*['"]ota\.install\.kind['"]/.test(ota)
    );
    pass(
      'pack download probe names via and pack',
      /ota\.pack\.dl/.test(ota) && /pack: 'zip'/.test(ota)
    );
    pass(
      'pack unzip and promote probes exist',
      /ota\.pack\.unzip/.test(ota) && /ota\.pack\.promote/.test(ota)
    );
    pass(
      'apk seed copy probe exists',
      /ota\.pack\.seed/.test(ota) && /via: 'apk'/.test(ota)
    );
    pass(
      'zip knife does not call skin unzipEntries',
      ota.indexOf('unzipEntries') < 0
    );
    pass(
      'zip-fail copy is in the app when zip exists',
      app.indexOf(empty.zip_fail || '更新未完成，可稍后再试') >= 0
    );
    pass(
      'zip timeout is not only the 20s directory budget',
      /120000|120_000|OTA_ZIP_.*TIMEOUT|ZIP_TIMEOUT/.test(ota + zipJava.map(function (j) {
        return j.src;
      }).join('\n'))
    );
    zipJava.forEach(function (j) {
      pass(
        j.name + ' zip rejects parent path',
        /\.\./.test(j.src) && /ZipInputStream/.test(j.src)
      );
    });
    if (/ota\.oss\.zip/.test(ota)) {
      pass(
        'ota.oss.zip is CrashLog.accept',
        /TenonRailCrashLog\.accept\(\s*['"]ota\.oss\.zip['"]/.test(ota)
      );
    }
  } else {
    pass('pre-zip: seed is still the empty-dir path', /if \(freshInstall\)/.test(runDl));
  }

  if (/ota\/latest/.test(pub) || (/ota\/stable/.test(pub) && /\.zip/.test(pub))) {
    const zipBlock = pub;
    pass('publish zip still goes through restoreOtaSplash', /restoreOtaSplash/.test(zipBlock));
    pass(
      'publish still writes site tree before or besides OSS',
      /bundle_base:\s*'https:\/\/songdu\.yun\/app\/mobile\/native\/'/.test(pub)
    );
    if (/ota\.oss\.put/.test(pub)) {
      pass(
        'ota.oss.put is CrashLog.accept or logged fail',
        /ota\.oss\.put/.test(pub)
      );
    }
  }

  /* OTA-PUBLISH-SELFENTRY：清单自项＋剪枝引用保护（交付一／二／三） */
  pass('锚：本件自持判据面 regression/local/ota-oss.cjs 同时读得到 index 与 pack', otaIndex.indexOf('isOtaHeavyAsset') >= 0
    && read('regression/local/ota-oss.cjs').indexOf('regression/local/ota-oss.cjs') >= 0);
  const index = require('../../scripts/mobile-native-ota-index.cjs');
  const pack = require('../../scripts/ota-oss-pack.cjs');
  const idxSrc = read('scripts/mobile-native-ota-index.cjs');
  const exBody = jsFn(idxSrc, 'isOtaExcludedName');
  pass('清单排除自项（manifest.json 不进 files）', /manifest\.json/.test(exBody));
  pass('排除那条例子的字面钉死（改形必红）', idxSrc.indexOf("if (relPath === 'manifest.json') return true;") >= 0);
  pass('上传完改打延迟标记（剪枝不在这里）', /prune deferred to post-verify/.test(otaPack));
  pass('剪枝默认只报不删（apply !== true 那枝在）', /apply !== true/.test(otaPack));
  const os = require('os');
  const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-ota-self-'));
  try {
    fs.writeFileSync(path.join(fx, 'a.js'), 'console.log(1);\n', 'utf8');
    fs.mkdirSync(path.join(fx, 'css'), { recursive: true });
    fs.writeFileSync(path.join(fx, 'css', 'b.css'), 'body{}', 'utf8');
    fs.writeFileSync(path.join(fx, 'manifest.json'), JSON.stringify({ revision: '1', files: [{ path: 'manifest.json', size: 9, hash: 'x' }] }), 'utf8');
    const m = index.buildNativeOtaManifest(fx, {});
    const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-ota-recovery-'));
    try {
      const hash = value => require('node:crypto').createHash('sha256').update(value).digest('hex');
      fs.writeFileSync(path.join(remoteRoot, 'object.txt'), 'bytes');
      const manifest = index.buildNativeOtaManifest(remoteRoot, {});
      const rev = manifest.revision;
      const zipped = pack.writeOtaZip(remoteRoot, manifest, path.join(remoteRoot, rev + '.zip'));
      Object.assign(manifest, { zip_sha256: zipped.sha256, zip_bytes: zipped.bytes });
      const first = pack.uploadIntent(manifest);
      manifest.oss_object_prefix = 'ota/latest/' + rev + '/' + hash(first.filesSha256 + ':' + first.zip.sha256);
      fs.writeFileSync(path.join(remoteRoot, 'manifest.json'), JSON.stringify(manifest));
      const book = new Map();
      const identity = pack.uploadIntent(manifest);
      let writes = 0;
      const io = { cfg: { id: 'fixture', secret: 'fixture-only', endpoint: 'example.invalid', bucket: 'fixture' },
        probe: async (_url, item) => ({ phase: !book.has(item.key) ? 'absent' : book.get(item.key) === item.sha256 ? 'match' : 'different' }),
        put: async (_cfg, key, source, _type, item) => {
          if (hash(fs.readFileSync(source)) !== item.sha256) throw new Error('fixture bytes changed');
          writes += 1;
          book.set(key, item.sha256);
          throw new Error('fixture lost write receipt');
        },
        publicUrl: (_cfg, key) => 'https://example.invalid/' + key, anonymousHead: async () => true,
      };
      const key = identity.prefix + '/object.txt';
      book.set(key, 'different');
      pass('同轮读到同地址异字节时拒补', !(await pack.restoreOtaManifest(remoteRoot, identity, io)).ok && writes === 0);
      book.set(key, manifest.files[0].hash);
      const recovered = await pack.restoreOtaManifest(remoteRoot, identity, io);
      const ready = JSON.parse(fs.readFileSync(path.join(remoteRoot, 'manifest.json')));
      pass('同轮缺 ZIP 丢回执后经实物读回写出原地址，重复调用零写', recovered.ok && writes === 1
        && ready.zip_url_oss.endsWith(identity.prefix + '.zip') && (await pack.restoreOtaManifest(remoteRoot, identity, io)).ok && writes === 1);
    } finally { fs.rmSync(remoteRoot, { recursive: true, force: true }); }
    pass('预置旧 manifest 后现扫＝2 件、无自项', m.file_count === 2 && !m.files.some(function (r) { return r.path === 'manifest.json'; }));
    fs.writeFileSync(path.join(fx, 'manifest.json'), JSON.stringify(m, null, 2), 'utf8');
    const vAfter = index.verifyManifestAgainstDisk(fx, m);
    pass('写完自己再校验仍绿（改前这条必红＝事故形状）', vAfter.ok === true && vAfter.mismatches.length === 0);
    const entries = pack.collectZipEntries ? pack.collectZipEntries(fx, m) : [];
    pass('交付物 zip 仍带 manifest.json（排除自项不等于不发货）', entries.some(function (e) { return e.name === 'manifest.json'; }));
    pass('排除只管顶层清单自己（同名交付物不许一起干掉）', (function () {
      fs.mkdirSync(path.join(fx, 'sub'), { recursive: true });
      fs.writeFileSync(path.join(fx, 'sub', 'manifest.json'), '{"keep":1}', 'utf8');
      const m2 = index.buildNativeOtaManifest(fx, {});
      return m2.files.some(function (r) { return r.path === 'sub/manifest.json'; }) &&
        !m2.files.some(function (r) { return r.path === 'manifest.json'; });
    })());
    pass('反跑：清单里带自项（＝改前形状）时校验必红', (function () {
      const withSelf = JSON.parse(JSON.stringify(m));
      withSelf.files.push({ path: 'manifest.json', size: 1, hash: 'deadbeef' });
      const v = index.verifyManifestAgainstDisk(fx, withSelf);
      return v.ok === false && v.mismatches.some(function (x) { return x.path === 'manifest.json'; });
    })());
  } finally {
    fs.rmSync(fx, { recursive: true, force: true });
  }

  const pruneCtx = {
    pass: pass,
    read: read,
    jsFn: jsFn,
    phpFn: phpFn,
    pack: pack,
    otaPack: otaPack,
    channel: channel,
    core: core
  };
  return require('../lib/ota-oss-prune.cjs').runPruneFamily(pruneCtx).then(function () {
    return { ok: ok, lines: lines };
  });
}

module.exports = { name: 'local/ota-oss', run };
