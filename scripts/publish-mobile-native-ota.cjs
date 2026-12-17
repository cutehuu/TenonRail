#!/usr/bin/env node
/**
 * 鲁班锁 · 发布 Native OTA 静态包到 app/mobile/native/（部署到站点后即可冷更新）
 *
 * 用法：node scripts/publish-mobile-native-ota.cjs
 * 可选：node scripts/publish-mobile-native-ota.cjs --skip-export
 */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildNativeOtaManifest, assertManifestMatchesDisk, isOtaHeavyAsset } = require('./mobile-native-ota-index.cjs');
const { injectOtaRuntimeIntoBundle } = require('./inject-ota-runtime-into-bundle.cjs');
const { restoreOtaSplash } = require('./splash-pack.cjs');
const { attachOssToManifest, uploadIntent } = require('./ota-oss-pack.cjs');
const { archiveCurrent } = require('./ota-history.cjs');

const repoRoot = path.resolve(__dirname, '..');
const bundleSrc = path.join(repoRoot, 'mobile', 'www', 'app', 'your-project');
const publishRoot = path.join(repoRoot, 'app', 'mobile', 'native');

function samePageFiles(builtRows, publishRows) {
  if (!Array.isArray(builtRows)) return false;
  const payload = rows => rows.filter(row => row.path !== 'asset-index.json');
  const built = new Map(payload(builtRows).map(row => [row.path, row]));
  const published = payload(publishRows);
  return built.size === published.length && published.every(row => {
    const before = built.get(row.path);
    return before && before.hash === row.hash && before.size === row.size;
  });
}

function main() {
  try {
    const relEnv = require('./lib/tenonrail-release-env.cjs');
    console.log('[tenonrail] ' + relEnv.describeReleaseEnv(relEnv.applyReleaseEnv()));
  } catch (eEnv) { /* 环境引导失败不挡主流程 */ }
  /* 发版入口守卫（2026-11-11 事故修复）：无论走 deploy:ota-only 编排还是裸调，
     先过脏件点名／同 HEAD 连续失败熔断／并行互斥三道闸。放在 main 第一行，绕不过去。 */
  require('./tenonrail-release-guard.cjs').enter('scripts/publish-mobile-native-ota.cjs');

  const skipExport = process.argv.includes('--skip-export');
  console.log('[tenonrail] publish-mobile-native-ota');

  if (!skipExport) {
    const r = spawnSync('node', ['scripts/sync-content-bundle.cjs'], {
      cwd: repoRoot,
      stdio: 'inherit',
      shell: process.platform === 'win32',
      /* 子脚本由本进程链式调起，守卫已在本进程检查过，注入 CHILD 避免自锁 */
      env: require('./lib/tenonrail-release-env.cjs').patchChildEnv({ TENONRAIL_RELEASE_CHILD: '1' }),
    });
    if (r.status !== 0) {
      process.exit(r.status == null ? 1 : r.status);
    }
  }

  if (!fs.existsSync(bundleSrc)) {
    console.error('[tenonrail] missing export bundle: ' + bundleSrc);
    process.exit(1);
  }
  if (!fs.existsSync(publishRoot)) {
    console.error('[tenonrail] missing OTA bundle: ' + publishRoot);
    process.exit(1);
  }

  injectOtaRuntimeIntoBundle(repoRoot, bundleSrc);

  const changelogSrc = path.join(repoRoot, 'changelog.json');
  if (fs.existsSync(changelogSrc)) {
    fs.copyFileSync(changelogSrc, path.join(bundleSrc, 'changelog.json'));
  }

  const historyRoot = path.join(repoRoot, '.ota-history');
  try {
    archiveCurrent(publishRoot, historyRoot);
  } catch (eArc) {
    console.error('[tenonrail] ota-history: ' + ((eArc && eArc.message) || eArc));
  }

  restoreOtaSplash(path.join(publishRoot, 'chazuo-assets', 'images', 'splash'));

  // 拙楷等大字体只留 APK 首包，不进 OTA（JS seed / hash 会打崩 WebView）
  function stripHeavyFromPublish(dir, relBase) {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (name) {
      const full = path.join(dir, name);
      const rel = relBase ? relBase + '/' + name : name;
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        stripHeavyFromPublish(full, rel);
        return;
      }
      if (isOtaHeavyAsset({ path: rel.replace(/\\/g, '/'), size: st.size })) {
        /* 2026-11-12：这里删的是**上一版的 OTA zip**（16MB，属 OTA 重件）。
           Windows 上杀毒/预览会短暂占住它，原来的裸 unlink 一撞 EPERM 就整条发版停住，
           而几秒后同一个文件删得掉 —— 瞬时锁不该被当成错误。 */
        require('./lib/tenonrail-fs-retry.cjs').unlinkRetry(full, { rel: rel.replace(/\\/g, '/') });
        console.log('[tenonrail] OTA skip heavy asset: ' + rel.replace(/\\/g, '/'));
      }
    });
  }
  stripHeavyFromPublish(publishRoot, '');

  const manifestPath = path.join(publishRoot, 'manifest.json');
  const built = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : null;
  const manifest = buildNativeOtaManifest(publishRoot, {
    bundle_base: 'https://' + TENONRAIL_HOST + '/your-project/app/mobile/native/',
    builder: 'publish-mobile-native-ota',
  });
  if (built && built.build_id && /^\d+$/.test(String(built.revision))
      && Number(built.revision) > 0 && samePageFiles(built.files, manifest.files)) {
    // The APK and OTA were built together. Copying metadata must not create a new page revision.
    manifest.revision = built.revision;
    manifest.build_id = built.build_id;
  }
  assertManifestMatchesDisk(publishRoot, manifest, 'publishRoot');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  const stateFile = process.env.TENONRAIL_RELEASE_OTA_STATE_FILE;
  const runId = process.env.TENONRAIL_RELEASE_OTA_RUN_ID;
  return attachOssToManifest(publishRoot, manifest, 'latest', { beforeUpload(prepared) {
    if (!stateFile || !runId) return;
    // Keep the exact ZIP hash and manifest before the first object is sent.
    const file = path.join(publishRoot, 'manifest.json');
    fs.writeFileSync(file, JSON.stringify(prepared, null, 2), { encoding: 'utf8', flush: true });
    require('./lib/tenonrail-deploy-state.cjs').recordOtaIdentity(uploadIntent(prepared), { file: stateFile, runId, strict: true });
  } })
    .then(function (withOss) {
      withOss.bundle_base = 'https://' + TENONRAIL_HOST + '/your-project/app/mobile/native/';
      fs.writeFileSync(path.join(publishRoot, 'manifest.json'), JSON.stringify(withOss, null, 2), 'utf8');
      console.log('[tenonrail] revision: ' + withOss.revision);
      console.log('[tenonrail] files: ' + withOss.file_count);
      console.log('[tenonrail] zip: ' + (withOss.zip_bytes || 0) + ' bytes');
      console.log('[tenonrail] bundle_base_oss: ' + (withOss.bundle_base_oss ? 'set' : 'empty'));
      console.log('[tenonrail] output: ' + publishRoot);
      console.log('[tenonrail] deploy app/mobile/native/ + api/native-ota-manifest.php to ' + TENONRAIL_HOST + '/your-project/');
    })
    .catch(function (err) {
      console.error('[tenonrail] ' + (err && err.message ? err.message : err));
      process.exit(1);
    });
}

main();
