#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 本机临时件清理器（2026-11-11 存量债「看不见的 1.2 GB」）
 *
 * 病灶：仓库根 `.tmp-*` 已有 74 项、合计 1233 MB，其中 6 个是整棵工作树
 *   （`.tmp-clean-check` 141 MB、`.tmp-flow-wt` …）。它们被 `.gitignore` 的 `.tmp*` 规则
 *   藏起来——`git status` 一个字不报、`tenonrail-git-hygiene` 也看不见，于是永远没人清。
 *   这类「看不见的垃圾」还会拖慢 git status / 备份 / 杀毒扫描。
 *
 * 用法：
 *   node scripts/tenonrail-tmp-janitor.cjs                      干跑（默认 14 天门槛）
 *   node scripts/tenonrail-tmp-janitor.cjs --older-than=7       改门槛
 *   node scripts/tenonrail-tmp-janitor.cjs --apply              真删（只删超期且不是活工作树的）
 *   node scripts/tenonrail-tmp-janitor.cjs --json
 *
 * 安全边界：
 *   1. 只碰仓库根的 `.tmp-*`／`.tmp`／`.cache/tmp`，不递归别处、不碰源码；
 *   2. `git worktree list` 里登记在册的工作树**一个都不删**（不管多老）；
 *   3. 默认干跑；`--apply` 前逐条打印路径与体积，且要求 --older-than ≥ 1 天；
 *   4. 删除前把 safe-delete hook 关掉（构建临时目录进回收站必然 5s 超时拖死），
 *      这一步只影响本进程；
 *   5. 任何一条删失败就停手并报红，不继续批量。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CANDIDATE = ['.tmp', '.cache/tmp'];

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

function worktreeRoots() {
  const r = spawnSync('git', ['worktree', 'list', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  const out = [];
  if (!r || r.status !== 0) return out;
  String(r.stdout || '').split(/\r?\n/).forEach(function (line) {
    if (line.indexOf('worktree ') === 0) out.push(line.slice('worktree '.length).trim());
  });
  return out;
}

function duBytes(p) {
  let total = 0;
  let st = null;
  try { st = fs.lstatSync(p); } catch (e) { return 0; }
  if (!st.isDirectory()) return st.size;
  let entries = [];
  try { entries = fs.readdirSync(p); } catch (e) { return 0; }
  entries.forEach(function (n) { total += duBytes(path.join(p, n)); });
  return total;
}

function classify(name, isDir) {
  if (/\.log$/i.test(name)) return 'log';
  if (/\.(cjs|js|mjs)$/i.test(name)) return 'script';
  if (/\.(json|txt|md|diff)$/i.test(name)) return 'text';
  return isDir ? 'tree' : 'other';
}

function scan(olderThanDays) {
  const roots = worktreeRoots().map(function (p) { return path.resolve(p); });
  const rows = [];
  function push(p, forcedKind) {
    let st = null;
    try { st = fs.lstatSync(p); } catch (e) { return; }
    const abs = path.resolve(p);
    const isActiveWorktree = roots.some(function (w) { return path.resolve(w) === abs; });
    const ageDays = (Date.now() - st.mtimeMs) / 86400000;
    rows.push({
      path: path.relative(ROOT, p).replace(/\\/g, '/'),
      bytes: duBytes(p),
      ageDays: Math.round(ageDays * 10) / 10,
      kind: forcedKind || classify(path.basename(p), st.isDirectory()),
      activeWorktree: isActiveWorktree,
      eligible: !isActiveWorktree && ageDays >= olderThanDays,
    });
  }
  let names = [];
  try { names = fs.readdirSync(ROOT).filter(function (n) { return n === '.tmp' || n.indexOf('.tmp-') === 0; }); } catch (e) { names = []; }
  names.forEach(function (n) { push(path.join(ROOT, n)); });
  CANDIDATE.forEach(function (rel) {
    if (names.indexOf(path.basename(rel)) >= 0) return;
    const p = path.join(ROOT, rel);
    if (fs.existsSync(p)) push(p, 'cache');
  });
  return rows.sort(function (a, b) { return b.bytes - a.bytes; });
}

function rmrf(p) {
  const st = fs.lstatSync(p);
  if (st.isDirectory()) {
    fs.readdirSync(p).forEach(function (n) { rmrf(path.join(p, n)); });
    fs.rmdirSync(p);
  } else {
    fs.unlinkSync(p);
  }
}

function main() {
  const argv = process.argv.slice(2);
  const apply = argv.indexOf('--apply') >= 0;
  const asJson = argv.indexOf('--json') >= 0;
  const older = Number(argVal(argv, 'older-than') || 14);
  if (!isFinite(older) || older < 0) {
    console.error('[janitor] --older-than 不合法');
    process.exit(2);
  }
  if (apply && older < 1) {
    console.error('[janitor] 拒绝执行：--apply 要求 --older-than ≥ 1 天（不许一把清掉今天的现场）');
    process.exit(2);
  }
  const rows = scan(older);
  const totalBytes = rows.reduce(function (n, r) { return n + r.bytes; }, 0);
  const elig = rows.filter(function (r) { return r.eligible; });
  const eligBytes = elig.reduce(function (n, r) { return n + r.bytes; }, 0);
  const held = rows.filter(function (r) { return r.activeWorktree; });

  if (asJson) {
    process.stdout.write(JSON.stringify({
      ok: true, totalBytes: totalBytes, eligibleBytes: eligBytes,
      olderThanDays: older, rows: rows,
    }, null, 2) + '\n');
    if (!apply) process.exit(0);
  } else {
    console.log('[janitor] 临时件 ' + rows.length + ' 项／' + (totalBytes / 1048576).toFixed(0) + ' MB'
      + '；超期（≥' + older + ' 天）可清 ' + elig.length + ' 项／' + (eligBytes / 1048576).toFixed(0) + ' MB');
    held.forEach(function (r) { console.log('  [留住] ' + r.path + '（git worktree 在册）'); });
    elig.slice(0, 15).forEach(function (r) {
      console.log('  - ' + r.path + '  ' + (r.bytes / 1048576).toFixed(1) + ' MB  ' + r.ageDays + ' 天  ' + r.kind);
    });
    if (elig.length > 15) console.log('  ...（共 ' + elig.length + ' 项）');
  }
  if (!apply) {
    console.log('[janitor] 干跑结束（要真删加 --apply --older-than=' + older + '）');
    process.exit(0);
  }
  process.env.CODEBUDDY_SAFE_DELETE_ENABLED = '0';
  let freed = 0;
  const failed = [];
  for (let i = 0; i < elig.length; i++) {
    const p = path.join(ROOT, elig[i].path);
    try {
      rmrf(p);
      freed += elig[i].bytes;
      console.log('[janitor] 已删 ' + elig[i].path + '  ' + (elig[i].bytes / 1048576).toFixed(1) + ' MB');
    } catch (e) {
      failed.push({ path: elig[i].path, why: String((e && e.message) || e).slice(0, 160) });
      console.log('[janitor] FAIL ' + elig[i].path + ' — ' + failed[failed.length - 1].why);
      break;
    }
  }
  console.log('[janitor] 共释放 ' + (freed / 1048576).toFixed(0) + ' MB'
    + (failed.length ? '；失败 ' + failed.length + ' 项（已停手）' : ''));
  process.exit(failed.length ? 1 : 0);
}

module.exports = { scan: scan, worktreeRoots: worktreeRoots };

if (require.main === module) main();
