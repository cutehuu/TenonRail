#!/usr/bin/env node
/**
 * 将 dist/tenonrail-native-deploy/ 打成单个 zip（供极速 FTP 上传）
 * 默认只打内容 hash 变了的文件（服务端解压是覆盖写入）。无上次记录、变更文件数超过四成、或 TENONRAIL_FULL_ZIP=1 时打整包。
 * 不按变更字节数升级整包：每次热更的 OTA zip 本身就超过 8MB，按字节升级会把 16MB 变更打成 73MB 整包。
 *
 * 2026-11-12：打包链从「借外部进程」改成**纯 Node**（scripts/lib/tenonrail-zip.cjs）。
 *   原来走 PowerShell 的 [IO.Compression.ZipFile]，某天起被系统直接终止
 *   （status=4294967295，stderr 一个字都没有，重试三次一模一样）；临时换 tar 能产出 zip，
 *   但服务端解压报「无法打开」——两套实现、两套编码假设，出问题说不清是谁的错。
 *   现在：自己写 zip（条目名强制 UTF-8、正斜杠、禁绝对路径与 ..），
 *   写完**当场三重自检**：结构 + 逐条 CRC 重算（自家）、独立实现复核（python zipfile），
 *   以及「包里的 native 清单 revision 必须等于目录里的」。任一不过就不产出包。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./deploy-local-env.cjs');
const { getDeployRoot, getDeployZipPath } = require('./deploy-paths.cjs');
const { buildStamp } = require('./lib/tenonrail-build-stamp.cjs');
const { fileSha256 } = require('./mobile-native-ota-index.cjs');
const zip = require('./lib/tenonrail-zip.cjs');

const HASH_STORE = path.join(repoRoot, 'dist', 'tenonrail-last-deploy-hashes.json');
const HASH_PENDING = path.join(repoRoot, 'dist', 'tenonrail-pending-deploy-hashes.json');
const DELTA_LIST = path.join(repoRoot, 'dist', 'tenonrail-delta-files.txt');
const FULL_RATIO = 0.4;
const EXCLUDE_RELS = new Set(['includes/tenonrail_deploy_unpack_config.php']);

function sourceDir() {
  return getDeployRoot();
}

function zipPath() {
  return getDeployZipPath();
}

function walkFiles(dir) {
  const out = [];
  function walk(relDir) {
    const abs = relDir ? path.join(dir, relDir) : dir;
    fs.readdirSync(abs).forEach(function (name) {
      const rel = relDir ? relDir + '/' + name : name;
      const full = path.join(dir, rel);
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        walk(rel);
        return;
      }
      const relN = rel.replace(/\\/g, '/');
      if (EXCLUDE_RELS.has(relN)) return;
      out.push({ rel: relN, full: full, size: st.size });
    });
  }
  walk('');
  return out;
}

function hashDeployTree(dir) {
  const hashes = {};
  walkFiles(dir).forEach(function (row) {
    hashes[row.rel] = { hash: fileSha256(row.full), size: row.size };
  });
  return hashes;
}

function loadPrevHashes() {
  if (!fs.existsSync(HASH_STORE)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(HASH_STORE, 'utf8'));
    return j && j.files && typeof j.files === 'object' ? j.files : null;
  } catch (e) {
    return null;
  }
}

function writePendingHashes(hashes) {
  fs.mkdirSync(path.dirname(HASH_PENDING), { recursive: true });
  fs.writeFileSync(
    HASH_PENDING,
    JSON.stringify({ saved_at: buildStamp(), files: hashes }, null, 2),
    'utf8'
  );
}

function commitPendingDeployHashes() {
  if (!fs.existsSync(HASH_PENDING)) return;
  fs.mkdirSync(path.dirname(HASH_STORE), { recursive: true });
  fs.copyFileSync(HASH_PENDING, HASH_STORE);
  fs.unlinkSync(HASH_PENDING);
}

function planZipFiles() {
  const root = sourceDir();
  const hashes = hashDeployTree(root);
  const prev = process.env.TENONRAIL_FULL_ZIP === '1' ? null : loadPrevHashes();
  const rows = walkFiles(root);
  const changed = [];
  let changedBytes = 0;
  rows.forEach(function (row) {
    const next = hashes[row.rel];
    const old = prev && prev[row.rel];
    if (!old || !next || old.hash !== next.hash) {
      changed.push(row.rel);
      changedBytes += row.size;
    }
  });
  const total = rows.length;
  let reason = 'delta';
  if (process.env.TENONRAIL_FULL_ZIP === '1') reason = 'TENONRAIL_FULL_ZIP';
  else if (!prev) reason = 'no previous hashes';
  else if (total > 0 && changed.length / total > FULL_RATIO) reason = 'too many files';
  return {
    hashes: hashes,
    changed: changed,
    changedBytes: changedBytes,
    total: total,
    forceFull: reason !== 'delta',
    reason: reason,
  };
}

function readFolderNativeRevision() {
  const p = path.join(sourceDir(), 'app', 'mobile', 'native', 'manifest.json');
  if (!fs.existsSync(p)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    return j && j.revision != null ? String(j.revision) : null;
  } catch (e) {
    return null;
  }
}

function readZipNativeRevision(localZip) {
  if (!localZip || !fs.existsSync(localZip)) return null;
  try {
    const buf = zip.readZipEntry(localZip, 'app/mobile/native/manifest.json');
    if (!buf) return null;
    const j = JSON.parse(buf.toString('utf8'));
    return j && j.revision != null ? String(j.revision) : null;
  } catch (eRead) {
    return null;
  }
}

/**
 * 部署树里会一直躺着历史 OTA zip（publish_ota 每版往 app/mobile/native/ 放一个，
 * deploy-native-app-server 又把整个目录复制过来）。它们**不能进 deploy 包**：
 *   1. 它们是整包大小的 1/8，delta 里带上一个就等于每次多发 16MB；
 *   2. 只有当前修订号那一个会被 zip_url 引用，旧的纯属搭车。
 * 所以只保留「名字 == 当前清单 revision」的那一个，其余在打包时剔除并报数。
 * 注意：不删盘上的文件 —— 它们是回滚资产，删由 prune 那类工具负责。
 */
function filterStaleOtaZips(relFiles) {
  const keep = readFolderNativeRevision();
  const dropped = [];
  const kept = relFiles.filter(function (rel) {
    const m = /^app\/mobile\/native\/(\d+)\.zip$/i.exec(rel);
    if (!m) return true;
    if (keep && m[1] === String(keep)) return true;
    dropped.push(rel);
    return false;
  });
  return { kept: kept, dropped: dropped };
}

function assertZipMatchesFolder(delta) {
  const folderRev = readFolderNativeRevision();
  const z = zipPath();
  const zipRev = readZipNativeRevision(z);
  if (folderRev && zipRev && String(folderRev) !== String(zipRev)) {
    console.error(
      '[tenonrail] 打包后 zip revision 不一致：目录 ' + folderRev + '，zip 内 ' + zipRev
    );
    process.exit(1);
  }
  if (folderRev && !zipRev) {
    /* 网页增量包只含 content/*.js 时本来就没有原生清单；整包缺清单才是错 */
    if (delta) {
      console.log('[tenonrail] delta zip without native manifest (web-only change), skip native revision assert');
      return;
    }
    console.error('[tenonrail] 打包后读不到 zip 内 app/mobile/native/manifest.json revision');
    process.exit(1);
  }
  if (zipRev) {
    console.log('[tenonrail] zip native revision=' + zipRev);
  }
}

/**
 * 打包后的三重自检。上一轮的真实教训：包能打、能上传，服务端却说「无法打开」——
 * 只验「文件存在且不为空」等于没验。
 */
function selfCheck(relFiles) {
  const want = relFiles.length;

  const v = zip.verifyZip(zipPath());
  if (!v.ok) {
    console.error('[tenonrail] zip 自检未过（结构/CRC）：');
    v.problems.slice(0, 12).forEach(function (p) { console.error('  - ' + p); });
    process.exit(1);
  }
  if (v.count !== want) {
    console.error('[tenonrail] zip 条目数不符：期望 ' + want + '，实得 ' + v.count);
    process.exit(1);
  }

  const py = zip.verifyZipIndependent(zipPath());
  if (py.skipped) {
    console.warn('[tenonrail] 独立复核跳过：' + py.reason + '（结构+CRC 已过，但没有第二实现背书）');
  } else if (!py.ok) {
    console.error('[tenonrail] 独立实现 ' + py.runtime + ' 打不开这个包：' + py.detail);
    console.error('[tenonrail] 这正是「能上传、服务端解压失败」的形状，拒绝上传。');
    process.exit(1);
  } else if (py.count != null && py.count !== want) {
    console.error('[tenonrail] 独立实现读到的条目数不符：期望 ' + want + '，实得 ' + py.count);
    process.exit(1);
  } else {
    console.log('[tenonrail] 自检通过：' + v.count + ' 条 / CRC 全对 / 独立实现可读');
  }
  return v;
}

function main() {
  const root = sourceDir();
  const destZip = zipPath();
  if (!fs.existsSync(root)) {
    console.error('[tenonrail] missing deploy package — run deploy-native-app-server.cjs first');
    process.exit(1);
  }
  if (fs.existsSync(destZip)) {
    /* 同一个瞬时锁问题：上一版 zip 可能正被杀毒/预览占着 */
    require('./lib/tenonrail-fs-retry.cjs').unlinkRetry(destZip, { rel: 'dist/tenonrail-native-deploy.zip' });
  }

  const plan = planZipFiles();
  writePendingHashes(plan.hashes);

  if (!plan.forceFull && plan.changed.length === 0) {
    console.log('[tenonrail] delta zip: 0 files (content unchanged), skip zip/ftp');
    return { skipped: true, zipPath: destZip };
  }

  const delta = !plan.forceFull;
  let relFiles = delta ? plan.changed : walkFiles(root).map(function (row) { return row.rel; });
  const filtered = filterStaleOtaZips(relFiles);
  relFiles = filtered.kept;
  if (filtered.dropped.length) {
    console.log('[tenonrail] 剔除历史 OTA 包 ' + filtered.dropped.length + ' 件（只有当前修订号那一个会被引用）：'
      + filtered.dropped.map(function (x) { return x.split('/').pop(); }).join('-'));
  }
  if (!relFiles.length) {
    console.log('[tenonrail] delta zip: 0 files after filter, skip zip/ftp');
    return { skipped: true, zipPath: destZip };
  }

  if (delta) {
    console.log(
      '[tenonrail] pack delta zip: ' +
        relFiles.length +
        '/' +
        plan.total +
        ' files, ' +
        (plan.changedBytes / 1024 / 1024).toFixed(2) +
        ' MB uncompressed'
    );
  } else {
    console.log('[tenonrail] pack full zip (' + plan.reason + ')');
  }
  fs.writeFileSync(DELTA_LIST, '\uFEFF' + relFiles.join('\n') + '\n', 'utf8');

  const entries = relFiles.map(function (rel) {
    return { name: rel, source: path.join(root, rel) };
  });

  const started = Date.now();
  console.log('[tenonrail] pack zip (pure node, UTF-8 entry names)');
  let info = null;
  try {
    info = zip.writeZip(entries, destZip, {
      level: 6,
      onProgress: function (done, total) {
        if (done === total || done % 500 === 0) {
          console.log('[tenonrail]   ' + done + '/' + total + ' 件…');
        }
      },
    });
  } catch (eWrite) {
    console.error('[tenonrail] 打包失败：' + ((eWrite && eWrite.message) || eWrite));
    process.exit(1);
  }
  console.log('[tenonrail] 打包完成：' + info.entries + ' 件，deflate ' + info.deflated
    + ' / store ' + info.stored + '，' + ((Date.now() - started) / 1000).toFixed(1) + 's');

  if (!fs.existsSync(destZip)) {
    console.error('[tenonrail] zip missing after pack: ' + destZip);
    process.exit(1);
  }
  selfCheck(relFiles);
  assertZipMatchesFolder(delta);
  const stat = fs.statSync(destZip);
  console.log('[tenonrail] zip ready: ' + destZip);
  console.log('[tenonrail] zip size: ' + (stat.size / 1024 / 1024).toFixed(2) + ' MB');
  return { skipped: false, zipPath: destZip, delta: delta };
}

if (require.main === module) {
  if (process.argv.includes('--seed-hashes')) {
    const root = sourceDir();
    if (!fs.existsSync(root)) {
      console.error('[tenonrail] missing deploy package — cannot seed hashes');
      process.exit(1);
    }
    const hashes = hashDeployTree(root);
    fs.mkdirSync(path.dirname(HASH_STORE), { recursive: true });
    fs.writeFileSync(
      HASH_STORE,
      JSON.stringify({ saved_at: buildStamp(), files: hashes }, null, 2),
      'utf8'
    );
    console.log('[tenonrail] seeded last-deploy hashes: ' + Object.keys(hashes).length + ' files');
    process.exit(0);
  }
  main();
}

module.exports = { sourceDir, zipPath, main, commitPendingDeployHashes, readZipNativeRevision, filterStaleOtaZips };
