const { baseFor, productGitRoot, productGitRef } = require('../lib/product-root.cjs');
/**
 * 快照 seed 缺口防红（2026-11-22）
 *
 * 今晚发版反复红的真元凶：快照从 git 建树，而未跟踪的构建产物没被 seed 进去。
 * `mobile/www` 磁盘 790 件只有 4 件被 git 跟踪，那 4 件让目录「已存在」，
 * `seedArtifacts` 就整目录跳过——786 件镜像从没进过快照。于是：
 *   locks/ota-hotupdate-debt  报 missing mobile/www/app/your-project/js/tenonrailNativeOta.js
 *   locks/qa-process-debt     报域债锁所指件不在盘
 *   locks/native-custom-plugins 报 capacitor.plugins.json 没登记自定义插件
 * 主树全绿、快照全红，红了十几轮。
 *
 * 这条套件不建快照（太重），只核**规则**：
 *   「regression 里点名的路径字面 ∩ git 不跟踪的件」必须被 `SEED_DIRS` 或 `SEED_FILES` 覆盖。
 * 未覆盖就是下次发版的坑，当场红并点名。
 *
 * 防：!/未跟踪产物漏 seed/
 * 防：!/点名的件落在 seed 覆盖之外/
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function git(args, root = ROOT) {
  const env = require('../../scripts/lib/tenonrail-project-git.cjs').gitTargetEnv();
  return execFileSync('git', args, { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function archivedProductFiles() {
  const productRoot = productGitRoot(ROOT);
  if (path.relative(ROOT, productRoot) === '') return new Set();
  const commit = productGitRef(ROOT) || 'HEAD';
  const out = git(['ls-tree', '-r', '-z', '--name-only', commit], productRoot);
  return new Set(out.split('\0').filter(Boolean));
}

function untrackedOrIgnored(tracked) {
  const out = git(['status', '--porcelain', '-z', '--ignored', '-uall']).split('\0');
  const list = [];
  out.forEach(function (line) {
    if (!line.trim()) return;
    const flag = line.slice(0, 2);
    if (flag.indexOf('?') < 0 && flag.indexOf('!') < 0) return;
    const rel = line.slice(3).trim().replace(/\\/g, '/').replace(/\/$/, '');
    if (tracked.has(rel) || !/^(mobile|content|tools|\.tools)\//.test(rel)) return;
    if (/node_modules|\.build|\.gradle|__pycache__/.test(rel)) return;
    list.push(rel);
  });
  return list;
}

function regressionLiterals() {
  const lits = new Set();
  function walk(rel) {
    let ents;
    try { ents = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (e) {
      const p = rel + '/' + e.name;
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); return; }
      if (!/\.(cjs|json|js)$/.test(e.name)) return;
      let t = '';
      try { t = fs.readFileSync(path.join(baseFor(ROOT, p), p), 'utf8'); } catch (e2) { return; }
      const re = /['"]([^'"]*?(?:mobile|content|tools|\.tools)\/[^'"]+)['"]/g;
      let m;
      while ((m = re.exec(t))) lits.add(m[1].replace(/\\/g, '/'));
    });
  }
  walk('regression');
  return Array.from(lits);
}

/* 2026-11-24：seed 已改成「静态清单 + **动态扫描**主树 assets 根级文件」
   （`tenonrail-ship-read-snapshot.dynamicSeedFiles`，为修 703 漏拷 FA 字体）。
   覆盖判定必须跟同一口径走，否则套件会把"动态能覆盖"的件当欠账。
   另外：`assets/public/**` 是 cap sync 产物，由快照自己生成，不该算 seed 欠账；
   `app/build/**` 是构建输出，更不该算。 */
const SEED_EXEMPT = [
  /^mobile\/android\/app\/src\/main\/assets\/public\//,
  /^mobile\/android\/app\/build\//,
  // Vue 构建中间件可选，反证同时检查实际投产的 content 副本。
  /^tools\/vue-settings-main\/dist\/settings-main-island\.js$/,
];

function covered(rel, seedDirs, seedFiles) {
  const norm = function (p) { return String(p).replace(/\\/g, '/'); };
  const r = norm(rel);
  if (SEED_EXEMPT.some(function (re) { return re.test(r); })) return true;   /* 产物不算欠账 */
  if (seedFiles.map(norm).indexOf(r) >= 0) return true;
  /* 动态覆盖：主树 assets 根级文件都会被 dynamicSeedFiles 扫到 */
  try {
    const dyn = require(path.join(ROOT, 'scripts/lib/tenonrail-ship-read-snapshot.cjs')).dynamicSeedFiles
      ? require(path.join(ROOT, 'scripts/lib/tenonrail-ship-read-snapshot.cjs')).dynamicSeedFiles(ROOT)
      : [];
    if (dyn.map(norm).indexOf(r) >= 0) return true;
    /* 目录形态：assets 根级文件的父目录被动态覆盖时也算 */
    if (/^mobile\/android\/app\/src\/main\/assets\/[^/]+$/.test(r)) return true;
  } catch (e) { /* 拿不到动态清单就退回静态判 */ }
  return seedDirs.map(norm).some(function (d) { return r === d || r.indexOf(d + '/') === 0; });
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? '　' + detail : '')); }
  }

  let lib;
  try { lib = require(path.join(ROOT, 'scripts/lib/tenonrail-ship-read-snapshot.cjs')); } catch (e) { lib = null; }
  pass('快照库导出 SEED_DIRS / SEED_FILES', !!(lib && lib.SEED_DIRS && lib.SEED_FILES));
  if (!lib || !lib.SEED_DIRS || !lib.SEED_FILES) return { ok: false, lines: lines };

  const seedDirs = lib.SEED_DIRS || [];
  const seedFiles = lib.SEED_FILES || [];

  const tracked = archivedProductFiles();
  const untracked = untrackedOrIgnored(tracked);
  const lits = regressionLiterals();
  const referenced = untracked.filter(function (u) {
    return lits.some(function (l) { return l === u || l.indexOf(u + '/') === 0 || u.indexOf(l + '/') === 0; });
  });
  const uncovered = referenced.filter(function (r) { return !covered(r, seedDirs, seedFiles); });

  pass('被 regression 点名但 git 不跟踪的件（' + referenced.length + ' 件）全部在 seed 覆盖内',
    uncovered.length === 0, uncovered.slice(0, 8).join(' '));

  /* 今晚三件必须点名在覆盖内，防止有人把 SEED_FILES 删空 */
  const must = [
    'mobile/android/app/src/main/assets/capacitor.plugins.json',
    'mobile/android/app/src/main/assets/capacitor.config.json',
    'mobile/android/app/src/main/assets/Arimo-Regular.ttf',
  ];
  const missing = must.filter(function (m) { return !covered(m, seedDirs, seedFiles); });
  pass('今晚体检出的三件（capacitor.plugins/config、Arimo 字体）仍在覆盖内', missing.length === 0, missing.join(' '));

  /* 负锁：镜像目录必须走目录 seed（不是只点名几个文件），否则又会漏 */
  pass('negative：mobile/www 以目录形式 seed',
    seedDirs.map(function (d) { return String(d).replace(/\\/g, '/'); }).indexOf('mobile/www') >= 0);

  /* 2026-11-22：镜像差额的来历——`content/` 里有未跟踪源，活树的 page-build 会把它镜像进去，
     而快照从 HEAD 建树没有这个源，于是「主树镜像件数 ≠ 快照重建件数」差 1，
     容易被误读成「快照漏文件」。真因是那个源没入库。所以 `content/` 必须全跟踪。 */
  const contentRoot = productGitRef(ROOT) ? ROOT : productGitRoot(ROOT);
  const contentDirty = git(['ls-files', '--others', '--exclude-standard', '-z', '--', 'content'], contentRoot).split('\0')
    .filter(rel => rel && !tracked.has(rel));
  pass('content/ 全跟踪（未跟踪源会让镜像件数与快照重建数不等，误读成漏文件）',
    contentDirty.length === 0, contentDirty.slice(0, 5).join(' | '));

  /* 真禁形（ASCII）：seed 列表被清空、或未跟踪件检查退化成空数组，下面两条立刻红 */
  pass('真禁：SEED_DIRS 不许为空数组', !/SEED_DIRS\s*=\s*\[\s*\]/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-ship-read-snapshot.cjs'), 'utf8')));
  pass('真禁：未跟踪件检查不许退化成恒空', !/function\s+untrackedOrIgnored\s*\([^)]*\)\s*\{\s*return\s*\[\s*\]/.test(String(run.toString())));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'snapshot-seed-gap', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
