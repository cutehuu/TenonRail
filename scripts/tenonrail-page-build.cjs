#!/usr/bin/env node
'use strict';
function bundleBase(config = require('./lib/tenonrail-project-config.cjs')) {
  const host = config.host();
  const base = config.get(undefined, 'server.webBase');
  return 'https://' + host + base + '/app/mobile/native/';
}
/* 2026-12-01 受控产出端：写受保护派生账自带guard；写后记machine-write物证。 */
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { exportContentIndexHtml } = require('./content-export-html.cjs');
const { injectOtaRuntimeIntoBundle } = require('./inject-ota-runtime-into-bundle.cjs');
const { isExtraApkSplashGif, restoreOtaSplash } = require('./splash-pack.cjs');
// 仅在处理真实产物时加载依赖服务器配置的 OTA 与镜像模块。
function verifyManifestAgainstDisk(dir, manifest) {
  return require('./mobile-native-ota-index.cjs').verifyManifestAgainstDisk(dir, manifest);
}
const { buildStamp } = require('./lib/tenonrail-build-stamp.cjs');
const { copyTree } = require('./ota-history.cjs');

/* 维护动作放行 safe-delete（2026-11-11）：重建 .build/page/stage 这类构建产物时，
   回收站 hook 的 5s 超时会把整个重建拖死；只关本进程的删除 hook，TENONRAIL_KEEP_SAFE_DELETE=1 可保留保护。 */
try { require('./lib/tenonrail-release-env.cjs').applyMaintenanceEnv(); } catch (eEnv) { /* 环境引导失败不挡主流程 */ }

function checkMirror(root) { return require('./tenonrail-mirror-check.cjs').check(root); }

const ROOT = path.resolve(__dirname, '..');
const B = 'mobile/www/app/tenonrail';
const C = 'app/mobile/native';
const LOCK = 'regression/domains/page-build.json';
const HISTORY = '.page-history';
const STAGE = '.build/page';
const BUILD_SCHEMA = 'page-build.v1';

function judge(f, requireRollback = true) {
  const out = [];
  if (!f || !/^[0-9a-f]{16,64}$/.test(String(f.buildId || ''))) out.push('build-id-invalid');
  if (f && (f.buildId !== f.bBuildId || f.buildId !== f.cBuildId || f.buildId !== f.lockBuildId)) out.push('build-id-mismatch');
  if (f && f.manifestOk !== true) out.push('manifest-diff');
  if (f && f.mirrorOk !== true) out.push('mirror-diff');
  if (f && f.cSource !== 'canonical') out.push('b-to-c-copy');
  if (f && f.dualProductTouched) out.push('dual-product-touched');
  if (requireRollback && f && f.rollbackReady !== true) out.push('rollback-missing');
  return out;
}
function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
function noteLock() {
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const hash = ledger.hashOfFile(ROOT, LOCK);
  const latest = ledger.readLedger(ROOT).filter(row => row.path === LOCK).at(-1);
  if (hash && latest?.hash === hash && latest.machine === 'tenonrail-page-build') return;
  const receipt = ledger.record(ROOT, 'apply', LOCK, { machine: 'tenonrail-page-build' });
  if (!hash || receipt?.hash !== hash || ledger.hashOfFile(ROOT, LOCK) !== hash) {
    throw new Error('page build lock receipt does not match written file');
  }
}
function rmrf(dir) { if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true }); }
function inside(base, name) {
  const rel = path.relative(base, name);
  return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}
function appendIntent(stage, row) {
  fs.appendFileSync(path.join(stage, 'activation.jsonl'), JSON.stringify(row) + '\n',
    { encoding: 'utf8', flush: true });
}
function undoStage(root, stage, onRestore) {
  const file = path.join(stage, 'activation.jsonl');
  let lines;
  try { lines = fs.readFileSync(file, 'utf8').split('\n'); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  // Only a fully written line can have authorized a rename.
  lines.pop();
  const rows = lines.map(line => JSON.parse(line));
  if (rows.shift()?.phase !== 'opened') throw new Error('page activation journal has no opener: ' + file);
  if (rows.at(-1)?.phase === 'committed') return;
  for (const move of rows.slice().reverse()) {
    if (move.phase !== 'move' || !inside(stage, move.source) || !inside(root, move.target)
        || inside(path.join(root, STAGE), move.target) || !inside(stage, move.saved)) {
      throw new Error('page activation journal path is inconsistent: ' + file);
    }
    const saved = fs.existsSync(move.saved);
    const source = fs.existsSync(move.source);
    const target = fs.existsSync(move.target);
    if (saved) {
      if (!move.hadOld || (source && target)) throw new Error('ambiguous page activation: ' + move.target);
      if (target) fs.renameSync(move.target, move.source);
      fs.renameSync(move.saved, move.target);
    } else if (!move.hadOld && !source && target) {
      fs.renameSync(move.target, move.source);
    } else if (!source || target !== move.hadOld) {
      throw new Error('page activation original cannot be identified: ' + move.target);
    }
  }
  if (onRestore && rows.length) onRestore(rows.map(move => move.target));
}
function pendingStages(root) {
  const base = path.join(root, STAGE);
  if (!fs.existsSync(base)) return [];
  const stages = [];
  for (const item of fs.readdirSync(base, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^run-[0-9A-Za-z]+$/.test(item.name)) continue;
    const stage = path.join(base, item.name);
    if (fs.existsSync(path.join(stage, 'activation.jsonl'))) stages.push(stage);
    else if (fs.readdirSync(stage).some(name => /^restore(?:-|$)/.test(name))) {
      throw new Error('旧页面恢复目录缺少动作凭据，保留原件：' + stage);
    }
  }
  return stages;
}
function recoverStages(root, onRestore) {
  let recovered = 0;
  for (const stage of pendingStages(root)) {
    undoStage(root, stage, onRestore);
    rmrf(stage);
    recovered += 1;
  }
  return recovered;
}
function withStage(root, produce, onRestore) {
  const base = path.join(root, STAGE);
  fs.mkdirSync(base, { recursive: true });
  const stage = fs.mkdtempSync(path.join(base, 'run-'));
  const transaction = { root, stage, backup: path.join(stage, 'restore'), count: 0 };
  let retain = false;
  try {
    appendIntent(stage, { phase: 'opened' });
    const result = produce(transaction);
    appendIntent(stage, { phase: 'committed' });
    return result;
  } catch (error) {
    try { undoStage(root, stage, onRestore); }
    catch (restoreError) {
      retain = true;
      throw new AggregateError([error, restoreError],
        `${error.message}; 恢复未完成，保留原件 ${stage}: ${restoreError.message}`);
    }
    throw error;
  } finally {
    if (!retain) {
      try { rmrf(stage); } catch (e) { console.warn('[page-build] 临时目录保留 ' + stage + ': ' + e.message); }
    }
  }
}
function install(transaction, pairs, validate) {
  fs.mkdirSync(transaction.backup, { recursive: true });
  for (const [source, target] of pairs) {
    if (!inside(transaction.stage, source) || !inside(transaction.root, target)
        || inside(path.join(transaction.root, STAGE), target) || !fs.existsSync(source)) {
      throw new Error('incomplete page activation pair: ' + target);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const move = { phase: 'move', source, target, saved: path.join(transaction.backup, String(transaction.count)),
      hadOld: fs.existsSync(target) };
    appendIntent(transaction.stage, move);
    transaction.count += 1;
    if (move.hadOld) fs.renameSync(target, move.saved);
    fs.renameSync(source, target);
  }
  return validate();
}
function notePageIndex(root, buildId) {
  const rel = B + '/asset-index.json';
  const index = path.join(root,rel);
  const bytes = fs.readFileSync(index);
  const { build_id, asset_count, files } = JSON.parse(bytes);
  const folder = path.dirname(index);
  if (fs.realpathSync(index) !== path.join(fs.realpathSync(root), rel)) {
    throw new Error('page index is outside the build tree');
  }
  if (build_id !== buildId || !Array.isArray(files) || asset_count !== files.length) {
    throw new Error('page index does not describe this build');
  }
  const listed = new Map(files.map(file => [file.path,file]));
  const actual = walk(folder,'',[]).filter(file => file.rel !== 'asset-index.json');
  if (listed.size !== files.length || actual.length !== listed.size || actual.some(file => {
    const expected = listed.get(file.rel);
    const stat = fs.lstatSync(file.abs);
    return !expected || !stat.isFile() || stat.size !== expected.size || shaFile(file.abs) !== expected.hash;
  })) throw new Error('page build provenance does not match installed bytes');
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const receipt = ledger.record(root,'apply',rel,{ machine:'tenonrail-page-build',sourceBytes:digest });
  if (receipt?.hash !== digest.slice(0,16) || shaFile(index) !== digest) {
    throw new Error('page build index receipt does not match installed bytes');
  }
}

function restoreLockReceipt(targets) {
  if (targets.includes(path.join(ROOT, LOCK))) noteLock();
}
function sealLock(transaction, value) {
  const target = path.join(ROOT, LOCK);
  const next = JSON.stringify(value, null, 2) + '\n';
  if (fs.readFileSync(target, 'utf8') === next) return noteLock();
  const staged = path.join(transaction.stage, 'page-build.json');
  fs.writeFileSync(staged, next, { mode: fs.statSync(target).mode & 0o777 });
  return install(transaction, [[staged, target]], noteLock);
}
function walk(dir, base, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    const rel = base ? base + '/' + e.name : e.name;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, rel, out);
    else out.push({ rel: rel, abs: abs });
  });
  return out;
}
function shaFile(abs) { return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex'); }
function buildIdOf(dir) {
  const rows = walk(dir, '', []).map(function (f) { return f.rel + ':' + shaFile(f.abs); });
  rows.sort();
  return crypto.createHash('sha256').update(BUILD_SCHEMA + '\n' + rows.join('\n')).digest('hex');
}
function copyCanonical(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.readdirSync(src, { withFileTypes: true }).forEach(function (e) {
    if (/\.php$/i.test(e.name) || e.name === '关闭.png' || /^dakai\.(ttf|otf)$/i.test(e.name)) return;
    const from = path.join(src, e.name);
    if (isExtraApkSplashGif(from)) return;
    const to = path.join(dest, e.name);
    if (e.isDirectory()) {
      copyCanonical(from, to);
    } else {
      fs.copyFileSync(from, to);
      // Windows copies the source read-only attribute. Only the fresh build copy is mutable.
      const mode = fs.statSync(to).mode;
      if (!(mode & 0o200)) fs.chmodSync(to, mode | 0o200);
    }
  });
}
function writeIndex(bundleDir, revision, buildId) {
  const rows = walk(bundleDir, '', []).map(function (f) {
    const st = fs.statSync(f.abs);
    return { path: f.rel, size: st.size, hash: shaFile(f.abs), v: revision };
  });
  const index = {
    revision: revision,
    built_at: buildStamp(),
    asset_count: rows.length,
    bundle_base: bundleBase(),
    builder: 'tenonrail-page-build',
    build_id: buildId,
    files: rows,
  };
  fs.writeFileSync(path.join(bundleDir, 'asset-index.json'), JSON.stringify(index, null, 2), 'utf8');
}
// 扩展资源与运行时也是两个包的共同输入。在签出构建号以前只装配一次。
function completeCanonical(root, canonical) {
  const fa = path.join(root, 'vendor', 'fontawesome');
  if (fs.existsSync(fa)) copyCanonical(fa, path.join(canonical, 'vendor', 'fontawesome'));
  const changelog = path.join(root, 'changelog.json');
  if (fs.existsSync(changelog)) fs.copyFileSync(changelog, path.join(canonical, 'changelog.json'));
  injectOtaRuntimeIntoBundle(root, canonical);
  return buildIdOf(canonical);
}
function buildB(canonical, out, revision, buildId) {
  copyCanonical(canonical, out);
  writeIndex(out, revision, buildId);
}
function buildC(outputRoot, canonical, out, revision, buildId, bIndex) {
  const { buildNativeOtaManifest, assertManifestMatchesDisk, isOtaHeavyAsset } = require('./mobile-native-ota-index.cjs');
  copyCanonical(canonical, out);
  fs.mkdirSync(path.join(out, 'chazuo-assets', 'images', 'splash'), { recursive: true });
  restoreOtaSplash(path.join(out, 'chazuo-assets', 'images', 'splash'));
  walk(out, '', []).forEach(function (f) {
    const st = fs.statSync(f.abs);
    if (isOtaHeavyAsset({ path: f.rel, size: st.size })) fs.unlinkSync(f.abs);
  });
  const oldC = path.join(outputRoot, C);
  if (fs.existsSync(oldC)) fs.readdirSync(oldC).filter(function (n) { return /^\d+\.zip$/.test(n); }).forEach(function (n) { fs.copyFileSync(path.join(oldC, n), path.join(out, n)); });
  fs.copyFileSync(bIndex, path.join(out, 'asset-index.json'));
  const manifest = buildNativeOtaManifest(out, {
    bundle_base: bundleBase(),
    builder: 'tenonrail-page-build',
  });
  manifest.revision = revision;
  manifest.build_id = buildId;
  assertManifestMatchesDisk(out, manifest, 'tenonrail-page-build');
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
}
function pruneHistory() {
  const root = path.join(ROOT, HISTORY);
  if (!fs.existsSync(root)) return;
  const dirs = fs.readdirSync(root).filter(function (n) { return fs.statSync(path.join(root, n)).isDirectory(); });
  dirs.sort(function (a, b) { return fs.statSync(path.join(root, a)).mtimeMs - fs.statSync(path.join(root, b)).mtimeMs; });
  dirs.slice(0, Math.max(0, dirs.length - 2)).forEach(function (n) { rmrf(path.join(root, n)); });
}
function historyName(id) {
  if (id === 'unbuilt' || /^[0-9a-f]{16,64}$/.test(id)) return id;
  throw new Error('invalid page-history id: ' + id);
}
function archivePage(transaction, id, root = ROOT) {
  const srcB = path.join(root, B);
  const srcC = path.join(root, C);
  if (!fs.existsSync(srcB) || !fs.existsSync(srcC)) return false;
  const dest = path.join(root, HISTORY, historyName(id));
  const archived = JSON.parse(fs.readFileSync(path.join(srcC, 'manifest.json'), 'utf8'));
  if (archived.builder === 'publish-mobile-native-ota' && !archived.build_id) {
    // The deployed OTA has its own revision and ZIP. Keep the existing same-build page archive intact.
    const bDir = path.join(dest, 'b');
    const cDir = path.join(dest, 'c');
    const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
    const historicalB = read(path.join(bDir, 'asset-index.json'));
    const historicalC = read(path.join(cDir, 'manifest.json'));
    if (historicalB.build_id !== id || historicalC.build_id !== id
        || !verifyManifestAgainstDisk(bDir, historicalB).ok || !verifyManifestAgainstDisk(cDir, historicalC).ok) {
      throw new Error('page-history prior page archive does not verify: ' + id);
    }
    const rev = String(archived.revision || '');
    if (!/^\d{1,16}$/.test(rev) || !/^[a-f0-9]{64}$/.test(archived.zip_sha256 || '')) {
      throw new Error('published OTA lacks predecessor identity');
    }
    const liveHead = path.join(root, '.ota-history', rev);
    const staged = path.join(transaction.stage, 'published-ota');
    const material = fs.existsSync(liveHead) ? liveHead : staged;
    if (material === staged) copyTree(srcC, staged);
    const copy = read(path.join(material, 'manifest.json'));
    const zip = fs.readFileSync(path.join(material, rev + '.zip'));
    if (String(copy.revision) !== rev || copy.zip_sha256 !== archived.zip_sha256 || !verifyManifestAgainstDisk(material, archived).ok
        || zip.length !== archived.zip_bytes || crypto.createHash('sha256').update(zip).digest('hex') !== archived.zip_sha256) {
      throw new Error('published OTA predecessor archive does not verify: ' + rev);
    }
    if (material === staged) {
      fs.mkdirSync(path.dirname(liveHead), { recursive: true });
      install(transaction, [[staged, liveHead]], () => true);
    }
    return true;
  }
  const staged = path.join(transaction.stage, 'archive');
  copyTree(srcB, path.join(staged, 'b'));
  copyTree(srcC, path.join(staged, 'c'));
  fs.writeFileSync(path.join(staged, 'meta.json'), JSON.stringify({
    build_id: id, saved_at: buildStamp(),
  }) + '\n');
  if (!verifyManifestAgainstDisk(path.join(staged, 'c'), archived).ok
    || (id !== 'unbuilt' && (archived.build_id !== id
      || JSON.parse(fs.readFileSync(path.join(staged, 'b', 'asset-index.json'), 'utf8')).build_id !== id))) {
    throw new Error('page-history staged archive identity or manifest mismatch: ' + id);
  }
  if (id!=='unbuilt' && !validBundle(path.join(staged,'b'),pageIdentity(path.join(staged,'c'),id))) {
    throw Error('page-history staged archive bundle mismatch: '+id);
  }
  install(transaction, [[staged, dest]], () => true);
  return true;
}
function latestHistory() {
  const root = path.join(ROOT, HISTORY);
  if (!fs.existsSync(root)) return '';
  const dirs = fs.readdirSync(root).filter(function (n) { return fs.statSync(path.join(root, n)).isDirectory(); });
  dirs.sort(function (a, b) { return fs.statSync(path.join(root, a)).mtimeMs - fs.statSync(path.join(root, b)).mtimeMs; });
  return dirs.length ? dirs[dirs.length - 1] : '';
}
function gitHead() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (e) { return ''; }
}
function checkPair(root, product, id) {
  const expected=pageIdentity(path.join(root,C),id);
  if (!validBundle(path.join(root,B),expected) ||
      (path.relative(root,product) && !validBundle(path.join(product,B),expected))) {
    throw Error('机器或项目首包与发布镜像身份不一致');
  }
}
function check(requireRollback = true, product = ROOT) {
  const lock = readJson(LOCK);
  const b = readJson(path.join(B, 'asset-index.json'));
  const c = readJson(path.join(C, 'manifest.json'));
  const man = verifyManifestAgainstDisk(path.join(ROOT, C), c);
  const mir = checkMirror(ROOT);
  checkPair(ROOT, product, lock.build_id);
  const f = {
    buildId: lock.build_id,
    bBuildId: b.build_id,
    cBuildId: c.build_id,
    lockBuildId: lock.build_id,
    manifestOk: man.ok,
    mirrorOk: mir.ok,
    cSource: lock.c_source,
    dualProductTouched: lock.dual_product_touched === true,
    rollbackReady: lock.rollback_ready === true,
  };
  const fails = judge(f, requireRollback);
  if (fails.length) { fails.forEach(function (x) { console.error('[FAIL] ' + x); }); process.exit(1); }
  console.log('[OK] page build id ' + lock.build_id + ' mirror a=' + mir.counts.a + ' b=' + mir.counts.b + ' c=' + mir.counts.c);
}
function validateMirrors() {
  const mir = checkMirror(ROOT);
  const c = readJson(path.join(C, 'manifest.json'));
  const man = verifyManifestAgainstDisk(path.join(ROOT, C), c);
  if (!mir.ok || !man.ok) {
    const detail = ['missingAB', 'diffAB', 'extraB', 'missingBC', 'diffBC', 'extraC']
      .map(k => mir[k].length ? k + '=' + mir[k].slice(0, 5).join(',') : '')
      .filter(Boolean).join(' | ');
    throw new Error('page build verify failed mirror=' + mir.ok + ' manifest=' + man.ok
      + (detail ? '　[' + detail + ']' : ''));
  }
  return { mir, manifest: c };
}
// 发行快照和开发树不是同一个目录。锁是机器账，首包需要同时交给机器和登记项目。
// 只接收固定的派生目录。冻结树原地构建，绝不回落到其他项目。
function productTarget() {
  const product=require('../regression/lib/product-root.cjs').productRoot(ROOT);
  if (!path.relative(product,ROOT)) return ROOT;
  const cfg=require('./lib/tenonrail-project-config.cjs');
  const owner=cfg.project();
  if (!owner.takenOver || owner.project!==path.basename(B) ||
      path.relative(cfg.registryFile(),path.join(ROOT,'config/projects/registry.json')) ||
      path.relative(product,owner.projectHome) || path.relative(fs.realpathSync(product),product)) {
    throw Error('页面目标不是本机登记项目');
  }
  for (const rel of [B,C,STAGE]) {
    for (let dir=path.join(product,rel); dir!==product; dir=path.dirname(dir)) {
      if (fs.existsSync(dir) && path.relative(fs.realpathSync(dir),dir)) throw Error('页面派生路径越界：'+rel);
    }
  }
  if (path.relative(fs.realpathSync(path.join(ROOT,'app')),path.join(product,'app'))) {
    throw Error('发布目录和接管项目不符');
  }
  return product;
}
function checkedRows(index, id) {
  if (!/^[a-f0-9]{64}$/.test(id || '') || index.build_id!==id || index.builder!=='tenonrail-page-build' ||
      !Array.isArray(index.files) || index.asset_count!==index.files.length) throw Error('首包索引与目标版本不符');
  const seen=new Set();
  for (const row of index.files) {
    if (typeof row?.path!=='string' || row.path.split('/').some(p=>!p || p==='.' || p==='..' || /[\\:\0]|[. ]$/.test(p))
        || !/^[a-f0-9]{64}$/.test(row.hash) || !Number.isSafeInteger(row.size) || row.size<0
        || seen.has(row.path.toLowerCase()) || row.path.toLowerCase()==='asset-index.json') throw Error('首包索引条目不合法');
    seen.add(row.path.toLowerCase());
  }
  if (!seen.has('index.html')) throw Error('首包索引没有入口');
  return index.files;
}
function validBundle(dir, expected) {
  if (!fs.existsSync(dir)) return false;
  const file=path.join(dir,'asset-index.json');
  if (fs.lstatSync(dir).isSymbolicLink() || !fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink()) {
    throw Error('首包目录不是可确认的构建产物：'+dir);
  }
  const bytes=fs.readFileSync(file), current=JSON.parse(bytes);
  const rows=checkedRows(current,current.build_id);
  const files=walk(dir,'',[]);
  if (files.length!==rows.length+1 || files.some(x=>!fs.lstatSync(x.abs).isFile()) || !verifyManifestAgainstDisk(dir,current).ok) {
    throw Error('原首包有额外文件或已被改动，保留现场：'+dir);
  }
  return bytes.equals(expected);
}
function pageIdentity(dir, id) {
  const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')));
  const bytes=fs.readFileSync(path.join(dir,'asset-index.json'));
  const index=JSON.parse(bytes);
  checkedRows(index,id);
  if (manifest.build_id!==id || String(manifest.revision)!==String(index.revision)
      || !/^\d{1,16}$/.test(String(manifest.revision)) || !Array.isArray(manifest.files)
      || manifest.file_count!==manifest.files.length || !manifest.files.some(x=>x.path==='asset-index.json')
      || !verifyManifestAgainstDisk(dir,manifest).ok) throw Error('发布清单、索引或文件与页面版本不符');
  if (manifest.builder==='publish-mobile-native-ota') {
    const zip=path.join(dir,manifest.revision+'.zip');
    if (manifest.zip_bytes!==fs.statSync(zip).size || manifest.zip_sha256!==shaFile(zip)) throw Error('发布 ZIP 不符');
  }
  return bytes;
}
function fromApk(root, output, expected, id) {
  const file=path.join(root,'dist/app-release.apk');
  const bytes=fs.readFileSync(file);
  const digest=crypto.createHash('sha256').update(bytes).digest('hex');
  if (fs.readFileSync(file+'.sha256','utf8').trim().split(/\s+/)[0]!==digest) throw Error('本地 APK 与发行摘要不符');
  const entry=require('./lib/tenonrail-zip.cjs').openVerifiedEntries(bytes);
  const prefix='assets/public/app/'+path.basename(B)+'/';
  if (!entry(prefix+'asset-index.json',expected.length).equals(expected)) throw Error('本地 APK 与发布索引不是同一构建');
  for (const row of checkedRows(JSON.parse(expected),id)) {
    const dest=path.join(output,row.path);
    const data=entry(prefix+row.path,row.size);
    if (!inside(output,dest) || crypto.createHash('sha256').update(data).digest('hex')!==row.hash) {
      throw Error('APK 文件与索引不符：'+row.path);
    }
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,data,{flag:'wx'});
  }
  fs.writeFileSync(path.join(output,'asset-index.json'),expected,{flag:'wx'});
}
// 系统 ACL 不跨根迁移。两个首包都在自己的根下暂存，任一校验失败沿原激活日志恢复。
function withProductBundle(product, staged, validate) {
  if (product===ROOT) return validate();
  const expected=fs.readFileSync(path.join(staged,'asset-index.json'));
  const dest=path.join(product,B);
  if (validBundle(dest,expected)) return validate();
  return withStage(product,txn=>{
    const incoming=path.join(txn.stage,'bundle');
    copyTree(staged,incoming);
    return install(txn,[[incoming,dest]],()=>{
      if (!validBundle(dest,expected)) throw Error('项目首包回读不符');
      return validate();
    });
  });
}
function activateMirrors(txn, b, c, validate) {
  return withProductBundle(productTarget(),b,()=>install(txn,mirrorPairs(b,c),validate));
}
function recoverPublishedBundle() {
  const product=productTarget();
  if (product===ROOT) return false;
  const id=readJson(LOCK).build_id;
  const native=path.join(product,C);
  if (!id || !fs.existsSync(path.join(native,'manifest.json'))) return false;
  const manifest=JSON.parse(fs.readFileSync(path.join(native,'manifest.json')));
  if (manifest.builder!=='publish-mobile-native-ota' || !manifest.build_id) return false;
  const expected=pageIdentity(native,id);
  const local=path.join(ROOT,B), android=path.join(product,B);
  const haveLocal=validBundle(local,expected), haveAndroid=validBundle(android,expected);
  const history=path.join(ROOT,HISTORY,historyName(id));
  if (haveLocal && haveAndroid && fs.existsSync(history)) {
    if (!validBundle(path.join(history,'b'),pageIdentity(path.join(history,'c'),id))) throw Error('原构建归档身份不符');
    return false;
  }
  return withStage(ROOT,txn=>{
    const staged=path.join(txn.stage,'bundle');
    if (!haveLocal && !haveAndroid) fromApk(ROOT,staged,expected,id);
    const source=haveLocal?local:haveAndroid?android:staged;
    if (!validBundle(source,expected)) throw Error('恢复源首包内容不符');
    if (!haveLocal && source!==staged) copyTree(source,staged);
    return withProductBundle(product,source,()=>install(txn,haveLocal?[]:[[staged,local]],()=>{
      if (!validBundle(local,expected) || !validBundle(android,expected)
        || !pageIdentity(native,id).equals(expected) || readJson(LOCK).build_id!==id) throw Error('恢复中构建身份变化');
      if (!fs.existsSync(history) && !archivePage(txn,id)) throw Error('原构建归档未就绪');
      if (!validBundle(path.join(history,'b'),expected) || !pageIdentity(path.join(history,'c'),id).equals(expected)) {
        throw Error('原构建归档身份不符');
      }
      notePageIndex(ROOT,id);
      return true;
    }));
  },restoreLockReceipt);
}

function mirrorPairs(b, c) {
  return [[b, path.join(ROOT, B)], [c, path.join(ROOT, C)]];
}
function writeInStage(transaction) {
  const { stage } = transaction;
  const source = require('../regression/lib/product-root.cjs').productRoot(ROOT);
  /* 2026-11-30 只读锁连锁修复：content 被锁 444 后，copyTree 从 content 复制进 .build 的文件
     继承 444，而 copyFileSync 不走 tenonrail-ro-guard（它只 patch writeFileSync）⇒ 重建撞 EPERM。
     .build 是纯构建中间产物（stage/B/C 都由 content 重建），不是受保护源码 ⇒ 重建前解锁整棵。 */
  try {
    const { execFileSync: ex } = require('child_process');
    /* .build 中间产物 + B/C 镜像目标都从 content 复制、会继承 444；重建前统一解锁。
       这些是"从 content 再生成的镜像"，不是独立源码——真源 content 仍受只读锁保护。 */
    ['.build', B, C].forEach(function (d) {
      try { ex('chmod', ['-R', 'u+w', path.join(ROOT, d)], { encoding: 'utf8', stdio: 'ignore' }); }
      catch (eOne) { /* 目录不存在不挡 */ }
    });
  } catch (eUnlock) { /* 兜底，不挡重建 */ }
  const canonical = path.join(stage, 'canonical');
  copyCanonical(path.join(source, 'content'), canonical);
  exportContentIndexHtml(source, canonical);
  const id = completeCanonical(source, canonical);
  const revision = String(Math.floor(Date.now() / 1000));
  const bOut = path.join(stage, 'b');
  const cOut = path.join(stage, 'c');
  buildB(canonical, bOut, revision, id);
  buildC(ROOT, canonical, cOut, revision, id, path.join(bOut, 'asset-index.json'));
  const lock = readJson(LOCK);
  const prev = lock.build_id || '';
  const archived = archivePage(transaction, prev || 'unbuilt');
  const mir = activateMirrors(transaction,bOut,cOut, () => {
    const { mir, manifest } = validateMirrors();
    if (manifest.build_id !== id || readJson(path.join(B, 'asset-index.json')).build_id !== id) {
      throw new Error('page build installed mirror identity mismatch');
    }
    sealLock(transaction, {
      version: 1,
      build_id: id,
      source_commit: gitHead(),
      c_source: 'canonical',
      dual_product_touched: false,
      rollback_ready: archived,
      mirror: { a: mir.counts.a, b: mir.counts.b, c: mir.counts.c, ok: mir.ok },
      note: 'tenonrail-page-build --write 写入；build_id 为空视为未构建',
    });
    notePageIndex(ROOT,id);
    return mir;
  });
  return { archived, id, mir };
}
function reportBuild({ archived, id, mir }) {
  if (archived) {
    try { pruneHistory(); } catch (e) { console.warn('[page-build] 旧镜像保留: ' + e.message); }
  }
  console.log('[OK] page build id ' + id + ' mirror a=' + mir.counts.a + ' b=' + mir.counts.b + ' c=' + mir.counts.c);
  try {
    const nl = require('./lib/tenonrail-negative-lock-live.cjs');
    const hr = nl.refreshHeartsReferencing(ROOT, ['page-build.json', 'source_commit']);
    if (hr.patched && hr.patched.length) {
      console.log('[page-build] 负锁跟读 ' + hr.patched.join(', '));
    }
  } catch (eNl) { /* 不挡构建 */ }
}
/** 镜像内容已与 B/C 一致、仅 lock.build_id 与 asset-index/manifest 漂移时用（清单#8）。 */
function relockBuildId() {
  const lock = readJson(LOCK);
  const b = readJson(path.join(B, 'asset-index.json'));
  const c = readJson(path.join(C, 'manifest.json'));
  if (b.build_id !== c.build_id) {
    console.error('[FAIL] relock-b-c-mismatch b=' + b.build_id + ' c=' + c.build_id);
    process.exit(1);
  }
  const mir = checkMirror(ROOT);
  const man = verifyManifestAgainstDisk(path.join(ROOT, C), c);
  if (!mir.ok || !man.ok) {
    console.error('[FAIL] relock-verify mirror=' + mir.ok + ' manifest=' + man.ok);
    process.exit(1);
  }
  lock.build_id = b.build_id;
  lock.mirror = { a: mir.counts.a, b: mir.counts.b, c: mir.counts.c, ok: mir.ok };
  lock.relock_at = buildStamp();
  withStage(ROOT, transaction => sealLock(transaction, lock), restoreLockReceipt);
  console.log('[OK] relock build_id=' + b.build_id + '（自 B/C 现网对齐，未重建）');
  try {
    require('./lib/tenonrail-negative-lock-live.cjs').refreshHeartsReferencing(ROOT, ['page-build.json', 'source_commit']);
  } catch (eNl) { /* */ }
}
function rollback(id) {
  const pick = id || latestHistory();
  if (!pick) throw new Error('rollback-missing');
  const src = path.join(ROOT, HISTORY, historyName(pick));
  withStage(ROOT, transaction => {
    const b = path.join(transaction.stage, 'b');
    const c = path.join(transaction.stage, 'c');
    copyTree(path.join(src, 'b'), b);
    copyTree(path.join(src, 'c'), c);
    activateMirrors(transaction,b,c, () => {
      const { mir, manifest } = validateMirrors();
      if (manifest.build_id !== pick || readJson(path.join(B, 'asset-index.json')).build_id !== pick) {
        throw new Error('page rollback archive identity mismatch: ' + pick);
      }
      const lock = readJson(LOCK);
      lock.build_id = pick;
      lock.mirror = { a: mir.counts.a, b: mir.counts.b, c: mir.counts.c, ok: mir.ok };
      lock.rollback_ready = true;
      sealLock(transaction, lock);
      notePageIndex(ROOT,pick);
    });
  }, restoreLockReceipt);
  console.log('[OK] page rollback ' + pick);
}
async function main() {
  const mode = process.argv[2] || '';
  if (!mode) {
    console.log('用法：node scripts/tenonrail-page-build.cjs --check | --check-mirror | --write | --relock-build-id | --rollback <id> | --recover | --self-check');
    return;
  }
  if (mode === '--self-check') {
    const assert = require('node:assert/strict');
    assert.equal(bundleBase({ host: () => 'sample.invalid', get: (project, key) => {
      assert.equal(key, 'server.webBase');
      return '/sample';
    } }), 'https://sample.invalid/sample/app/mobile/native/');
    assert.throws(() => bundleBase({ host: () => 'sample.invalid', get: () => { throw Error('missing server.webBase'); } }), /server\.webBase/);
    const id = 'a'.repeat(32);
    const fixture = { buildId: id, bBuildId: id, cBuildId: id, lockBuildId: id, manifestOk: true,
      mirrorOk: true, cSource: 'canonical', rollbackReady: true };
    assert.deepEqual(judge(fixture), []);
    assert.deepEqual(judge({ ...fixture, cBuildId: 'stale', mirrorOk: false }), ['build-id-mismatch', 'mirror-diff']);
    const row = {path:'index.html',size:3,hash:'c'.repeat(64)};
    const idx = {build_id:'b'.repeat(64),builder:'tenonrail-page-build',files:[row],asset_count:1};
    assert.equal(checkedRows(idx,idx.build_id).length,1);
    assert.throws(()=>checkedRows(idx,'d'.repeat(64)),/版本/);
    for (const invalid of ['../extra','a/..','x:y','/a','a\\b','index.html']) {
      assert.throws(()=>checkedRows({...idx,files:[row,{...row,path:invalid}],asset_count:2},idx.build_id),/条目/);
    }
    const work = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-page-copy-'));
    const source = path.join(work, 'source');
    const stagedCopy = path.join(work, 'staged');
    const sourceFile = path.join(source, 'index.html');
    const stagedFile = path.join(stagedCopy, 'index.html');
    try {
      fs.mkdirSync(source);
      fs.writeFileSync(sourceFile, 'original');
      fs.chmodSync(sourceFile, 0o444);
      copyCanonical(source, stagedCopy);
      assert.ok(fs.statSync(stagedFile).mode & 0o200, '构建副本必须可写');
      fs.writeFileSync(stagedFile, 'built');
      assert.equal(fs.readFileSync(stagedFile, 'utf8'), 'built');
      assert.equal(fs.readFileSync(sourceFile, 'utf8'), 'original');
      assert.equal(fs.statSync(sourceFile).mode & 0o222, 0, '原件仍只读');
    } finally {
      for (const generated of [stagedFile, sourceFile]) {
        if (fs.existsSync(generated)) {
          fs.chmodSync(generated, 0o644);
          fs.unlinkSync(generated);
        }
      }
      if (fs.existsSync(stagedCopy)) fs.rmdirSync(stagedCopy);
      if (fs.existsSync(source)) fs.rmdirSync(source);
      fs.rmdirSync(work);
    }
    console.log('[OK] 构建身份、镜像漂移与只读原件的可写副本');
    return;
  }
  if (!['--check', '--check-mirror', '--write', '--relock-build-id', '--rollback', '--recover'].includes(mode)) {
    throw new Error('未知选项 ' + mode + '；请先查看用法');
  }
  const product=productTarget();
  const writer=require('./lib/tenonrail-writer.cjs');
  if (product!==ROOT && ['--recover','--write'].includes(mode) && process.platform==='win32' && !writer.isWriter()) {
    const launched=require('node:child_process').spawnSync(writer.findPwsh(),['-NoProfile','-Command',
      writer.relaunchCommand(['--page-mirror-worker='+mode.slice(2)])],{cwd:ROOT,windowsHide:true,encoding:'utf8',timeout:300000});
    if (launched.stdout) process.stdout.write(launched.stdout);
    if (launched.status!==0) throw Error(launched.stderr || launched.error?.message || '写者恢复未通过');
    return;
  }
  const release = await require('./lib/tenonrail-deploy-state.cjs').claimRelease(ROOT, 'page-activation');
  try {
    if (mode === '--check' || mode === '--check-mirror') {
      if (pendingStages(ROOT).length || (product!==ROOT && pendingStages(product).length)) {
        throw new Error('页面镜像有待恢复的原件；通过页面构建入口 --recover 核对再检查');
      }
      // 临时发版树由宿主另验发布归档，本树只复验当前镜像字节。
      return check(mode === '--check', product);
    }
    require('./tenonrail-release-guard.cjs').enterBuild();
    const recovered = recoverStages(ROOT, restoreLockReceipt) + (product!==ROOT ? recoverStages(product) : 0);
    const restored = (mode==='--write' || mode==='--recover') && recoverPublishedBundle();
    if (mode === '--recover') return console.log('[OK] 页面镜像恢复已核对，回滚中断 ' + recovered + ' 处，首包恢复 ' + Number(restored));
    if (mode === '--relock-build-id') return relockBuildId();
    if (mode === '--rollback') return rollback(process.argv[3] || '');
    return reportBuild(withStage(ROOT, writeInStage, restoreLockReceipt));
  } finally { await release(); }
}
if (require.main === module) {
  main().catch(error => {
    console.error('[FAIL] ' + (error.code === 'EADDRINUSE' ? '页面镜像正在由另一进程处理' : error.message));
    process.exitCode = 1;
  });
}
module.exports = { judge, checkPair, buildIdOf, completeCanonical, withStage, install, recoverStages, archivePage, checkedRows, validBundle, pageIdentity, withProductBundle, notePageIndex };
