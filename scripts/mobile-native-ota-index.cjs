#!/usr/bin/env node
/* 2026-11-30 只读哨兵：OTA asset-index 写构建产物，写前解锁写后恢复（欠账22） */
function defaultBundleBase() {
  const host = require('./lib/tenonrail-project-config.cjs').host();
  const base = require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase');
  return 'https://' + host + base + '/app/mobile/native/';
}
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 鲁班锁 · Native OTA manifest（与 APK 内 asset-index.json、服务端 manifest.json 同构）
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { buildStamp } = require('./lib/tenonrail-build-stamp.cjs');

function fileMtime(repoRoot, rel) {
  const p = path.join(repoRoot, rel.replace(/\//g, path.sep));
  try {
    return Math.floor(fs.statSync(p).mtimeMs / 1000);
  } catch (e) {
    return 0;
  }
}

function isOtaHeavyAsset(rowOrPath) {
  const pathStr = typeof rowOrPath === 'string'
    ? rowOrPath
    : String((rowOrPath && rowOrPath.path) || '');
  const size = typeof rowOrPath === 'object' && rowOrPath ? Number(rowOrPath.size) || 0 : 0;
  const p = pathStr.replace(/\\/g, '/');
  if (/^fonts\/.+\.(ttf|otf|woff2?)$/i.test(p)) return true;
  if (/^chazuo-assets\/images\/splash\/.+\.gif$/i.test(p)) {
    const keep = require('./splash-pack.cjs').otaNames().map(function (n) {
      return String(n || '').toLowerCase();
    });
    const base = p.split('/').pop().toLowerCase();
    return keep.indexOf(base) < 0;
  }
  // 沉浸背景就是这些图（荷塘 GIF 约 3MB）；进 OTA 才能热更出原效果
  if (/^chazuo-assets\/images\//i.test(p)) return false;
  return size > 2 * 1024 * 1024;
}

function isOtaExcludedName(name, relPath, size) {
  if (/\.php$/i.test(name)) return true;
  if (/\.zip$/i.test(name)) return true;
  if (/\.(md|markdown)$/i.test(name)) return true;
  if (name === '.gitkeep') return true;
  // manifest.json 是本清单自己：写它之前扫到的字节数与哈希必然不等于写完后的它 ⇒ 自项永远红。
  // 交付物里它由 collectZipEntries 单独追加（zip 那侧本就不看 rows），所以清单不许含它。
  if (relPath === 'manifest.json') return true;
  return isOtaHeavyAsset({ path: relPath, size: size });
}

function currentShellCode() {
  const root=path.resolve(__dirname,'..');
  const rel='mobile/android/app/build.gradle';
  const owner=require('../regression/lib/product-root.cjs').baseFor(root,rel);
  const text=fs.readFileSync(path.join(owner,rel),'utf8');
  const match=text.match(/^\s*versionCode\s*(?:=\s*)?(\d+)\b/m);
  const code=Number(match?.[1]);
  if (!Number.isSafeInteger(code) || code<=0) throw Error('产品 build.gradle 缺有效 versionCode，拒绝生成 OTA 清单');
  return code;
}

function fileSha256(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function revisionFromFiles(fileRows) {
  let max = 0;
  fileRows.forEach((row) => {
    const v = parseInt(String(row.v || row.mtime || '0'), 10) || 0;
    if (v > max) {
      max = v;
    }
  });
  return max > 0 ? String(max) : '0';
}

/**
 * @param {string} bundleRoot exported app/sample-project directory
 * @param {object} [meta]
 */
function buildNativeOtaManifest(bundleRoot, meta) {
  const rows = [];
  function walk(relDir) {
    const abs = path.join(bundleRoot, relDir);
    if (!fs.existsSync(abs)) {
      return;
    }
    fs.readdirSync(abs).forEach((name) => {
      const rel = relDir ? relDir.replace(/\\/g, '/') + '/' + name : name;
      const full = path.join(bundleRoot, rel);
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        walk(rel);
        return;
      }
      if (isOtaExcludedName(name, rel, st.size)) {
        return;
      }
      const v = String(Math.floor(st.mtimeMs / 1000));
      rows.push({
        path: rel.replace(/\\/g, '/'),
        size: st.size,
        hash: fileSha256(full),
        v: v,
      });
    });
  }
  walk('');

  rows.sort((a, b) => a.path.localeCompare(b.path));

  return {
    success: true,
    revision: revisionFromFiles(rows),
    built_at: buildStamp(),
    bundle_base: (meta && meta.bundle_base) || defaultBundleBase(),
    min_shell_code: (meta && meta.min_shell_code) || currentShellCode(),
    file_count: rows.length,
    builder: (meta && meta.builder) || 'mobile-native-ota-index',
    files: rows,
  };
}

/**
 * 校验 manifest 与 bundle 磁盘内容一致（防止只 FTP 部分文件或 manifest 未重建）
 * @returns {{ ok: boolean, mismatches: Array<{path:string,expectedHash:string,actualHash:string,expectedSize:number,actualSize:number}> }}
 */
function verifyManifestAgainstDisk(bundleRoot, manifest) {
  const mismatches = [];
  const files = (manifest && manifest.files) || [];
  files.forEach(function (row) {
    if (!row || !row.path) {
      return;
    }
    const full = path.join(bundleRoot, row.path.replace(/\//g, path.sep));
    if (!fs.existsSync(full)) {
      mismatches.push({
        path: row.path,
        expectedHash: row.hash || '',
        actualHash: '',
        expectedSize: row.size || 0,
        actualSize: 0,
        reason: 'missing',
      });
      return;
    }
    const buf = fs.readFileSync(full);
    const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
    if (actualHash !== row.hash || buf.length !== row.size) {
      mismatches.push({
        path: row.path,
        expectedHash: row.hash || '',
        actualHash: actualHash,
        expectedSize: row.size || 0,
        actualSize: buf.length,
        reason: 'hash_or_size',
      });
    }
  });
  return { ok: mismatches.length === 0, mismatches: mismatches };
}

function assertManifestMatchesDisk(bundleRoot, manifest, label) {
  const v = verifyManifestAgainstDisk(bundleRoot, manifest);
  if (v.ok) {
    return;
  }
  const sample = v.mismatches
    .slice(0, 5)
    .map(function (m) {
      return (
        m.path +
        ' (manifest ' +
        m.expectedSize +
        '/' +
        String(m.expectedHash || '').slice(0, 12) +
        '… vs disk ' +
        m.actualSize +
        '/' +
        String(m.actualHash || '').slice(0, 12) +
        '…)'
      );
    })
    .join('; ');
  throw new Error(
    '[sample-project] OTA manifest 与磁盘不一致' +
      (label ? ' (' + label + ')' : '') +
      ': ' +
      v.mismatches.length +
      ' 个文件。示例: ' +
      sample +
      '。请重新 publish:ota，勿只 FTP 单个文件。'
  );
}

/**
 * Write asset-index.json (APK 内嵌，字段兼容旧版 + OTA hash)
 */
function writeAssetIndex(bundleRoot, manifest, extra) {
  const index = {
    revision: manifest.revision,
    built_at: manifest.built_at,
    asset_count: manifest.file_count,
    bundle_base: manifest.bundle_base,
    builder: manifest.builder,
    files: manifest.files,
    file_paths: manifest.files.map((f) => f.path),
  };
  if (extra && extra.html_exports) {
    index.html_exports = extra.html_exports;
  }
  fs.writeFileSync(path.join(bundleRoot, 'asset-index.json'), JSON.stringify(index, null, 2), 'utf8');
  return index;
}

module.exports = {
  buildNativeOtaManifest,
  writeAssetIndex,
  fileSha256,
  revisionFromFiles,
  verifyManifestAgainstDisk,
  assertManifestMatchesDisk,
  isOtaHeavyAsset,
};
