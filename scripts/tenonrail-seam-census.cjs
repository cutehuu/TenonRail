#!/usr/bin/env node
'use strict';
/**
 * 接缝普查（E4 收口，2026-11-23）
 *
 * 病：今天 7 个接缝（读哪棵树／快照不是 git 仓／账不进快照／快照 head 老了／resume 复用旧快照／
 * `reuse-clean` 判错树／判据面被负载掐成假红）**没有一条是被闸抓到的**，全是被发版打出来的。
 * 现有的 `seam-tree-declaration` 只是**手写 6 件**的普查表 —— 新写的"读账/读 git"脚本根本不在表里。
 *
 * 本件把普查从"手写表"变成"自动发现"：
 *   ① 从发版链入口（编排器／ship-native-app／preflight）抓它调到的脚本（一层，够用且可核查）；
 *   ② 对每个链上脚本，看它是不是"接缝件"——出现 `regression/manifests`／`spawnSync('git'`／
 *      `TENONRAIL_SHIP_READ*`／`ACCOUNT_ROOT` 之一；
 *   ③ 是接缝件就必须在**同一文件里**声明读哪棵树（注释里出现 主仓/快照/GIT_ROOT/ACCOUNT_ROOT/
 *      liveRoot/repoRoot() 之一）；
 *   ④ 不是接缝件就不用管；不在链上的也不用管（它红了也到不了发版）。
 *
 * 用法：
 *   node scripts/tenonrail-seam-census.cjs --check     # 有违规 → exit 3（红，要人/机器补声明）
 *   node scripts/tenonrail-seam-census.cjs --list      # 只打印普查结果
 *   node scripts/tenonrail-seam-census.cjs --json
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EXIT = require('./lib/tenonrail-exit-codes.cjs');

/* 发版链入口：这三个文件里出现的 scripts/xxx.cjs 字面量就是"链上脚本" */
const ENTRY = ['scripts/deploy-orchestrator.cjs', 'scripts/ship-native-app.cjs', 'scripts/tenonrail-deploy-preflight.cjs'];
/* 接缝标记：出现任一即视为"会踩缝"。
   2026-11-23 加 `npx`／`npm exec`：快照是 git worktree，`node_modules` 是 gitignore 的主树产物，
   在快照里 `npx cap …` 直接报 `could not determine executable to run`（apk_build 真红）。 */
const SEAM = [/regression\/manifests/, /spawnSync\(\s*'git'/, /execFileSync\(\s*'git'/, /spawnSync\('git'/, /TENONRAIL_SHIP_READ/, /ACCOUNT_ROOT/, /\bnpx\b/, /npm['"\s,]+\[?['"]exec/];
/* 声明标记：同一文件里出现任一即视为"已声明读哪棵树" */
const DECL = [/主仓/, /快照/, /GIT_ROOT/, /ACCOUNT_ROOT/, /liveRoot/, /liveRepoRoot/, /repoRoot\(\)/, /workRoot/];

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

function chainScripts() {
  const set = new Set();
  ENTRY.forEach(function (rel) {
    let src = '';
    try { src = read(rel); } catch (e) { return; }
    const re = /'(scripts\/[A-Za-z0-9._\-/]+\.cjs)'/g;
    let m;
    while ((m = re.exec(src))) set.add(m[1]);
  });
  /* 编排器与 ship 脚本自己也算链上件 */
  ENTRY.forEach(function (e) { set.add(e); });
  return Array.from(set).filter(function (rel) { return fs.existsSync(path.join(ROOT, rel)); }).sort();
}

function census() {
  const rows = [];
  chainScripts().forEach(function (rel) {
    let src = '';
    try { src = read(rel); } catch (e) { return; }
    const seams = SEAM.filter(function (re) { return re.test(src); }).map(function (re) { return String(re).replace(/[\\/^()?*+[\]|]/g, '').slice(0, 18); });
    if (!seams.length) return;
    const declared = DECL.some(function (re) { return re.test(src); });
    rows.push({ rel: rel, seams: seams, declared: declared });
  });
  return rows;
}

function main() {
  const argv = process.argv.slice(2);
  const rows = census();
  const bad = rows.filter(function (r) { return !r.declared; });
  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ chain: chainScripts().length, seamFiles: rows.length, violations: bad }, null, 2));
    return bad.length ? 3 : 0;
  }
  if (argv.indexOf('--check') < 0) {
    console.log('[seam-census] 链上脚本 ' + chainScripts().length + '，其中会踩缝 ' + rows.length + '，已声明 ' + (rows.length - bad.length));
    rows.forEach(function (r) {
      console.log('  ' + (r.declared ? '[OK]  ' : '[RED] ') + r.rel + '　标记：' + r.seams.join('/'));
    });
    if (!bad.length) return 0;
    console.log('[seam-census] 违规 ' + bad.length + ' 件：读账/读 git 却没在文件里声明"读哪棵树"');
    bad.forEach(function (r) { console.log('  - ' + r.rel); });
    console.log('[seam-census] 正路：在该文件注释里写清读主仓还是快照（或用 ACCOUNT_ROOT/liveRoot/repoRoot() 表达），别裸读 ROOT');
    return 3;
  }
  if (!bad.length) {
    console.log('[seam-census] 通过：链上 ' + chainScripts().length + ' 件，接缝件 ' + rows.length + ' 件均已声明读哪棵树');
    return 0;
  }
  console.log('[seam-census] 违规 ' + bad.length + ' 件：');
  bad.forEach(function (r) { console.log('  - ' + r.rel + '（标记：' + r.seams.join('/') + '）'); });
  return 3;
}

if (require.main === module) {
  const rc = main();
  if (rc === 0) process.exit(EXIT.emit(EXIT.CODES.OK));
  process.exit(EXIT.emit(rc === 2 ? EXIT.CODES.USAGE : EXIT.CODES.RED_NEEDS_SESSION));
}
module.exports = { census: census, chainScripts: chainScripts };
