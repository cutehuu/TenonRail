'use strict';
/**
 * <LOCAL_E>/G: 盘根上的 tenonrail / tenonrail-* 散落目录归位。
 *
 * 2026-11-28 主人令：鲁班锁搬去 G 盘，E 盘相关全归拢；
 * 以后鲁班锁临时件只许落在仓内 `.tmp/`，盘根不许再生成 tenonrail/tenonrail-* 散落件。
 * 正式 worktree 家在 `<PROJECT_HOME>\.worktrees`。
 *
 *   node scripts/tenonrail-drive-root.cjs --check
 *   node scripts/tenonrail-drive-root.cjs --apply
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DRIVES = ['E:\\', 'G:\\'];
const HOME = path.join(ROOT, '.worktrees');

function isOffender(name) {
  if (name === 'your-project' || name === 'tenonrail-worktrees') return false;
  return /^(tenonrail-|tenonrail-)/.test(name);
}

/* 机器落在盘根上的短输出。中文名、图片、合同、音频不进这条。 */
function isScratchName(name) {
  if (!/\.(txt|md|cjs|js|diff|bak|raw)$/i.test(name)) return false;
  if (/[^\x00-\x7F]/.test(name)) return false;
  if (/^(av1|cz|gt|hd|ltk|pf|rce2?|tmp|v1a?2?|fn|g2|hsr|sc)-/.test(name)) return true;
  if (/^(f-g\d+|f\d+|cl\d+|ct\d+|p\d+|q\d+|r\d+|s\d+|w\d+|y\d+|z\d+)\./.test(name)) return true;
  return false;
}

function entriesOn(drive) {
  try { return fs.readdirSync(drive); } catch (e) { return []; }
}

function worktrees() {
  const r = spawnSync('git', ['worktree', 'list', '--porcelain'], {
    cwd: ROOT, encoding: 'utf8'
  });
  if (!r || r.status !== 0) throw new Error('git worktree list 失败');
  const out = [];
  String(r.stdout || '').split(/\r?\n/).forEach(function (line) {
    if (line.indexOf('worktree ') === 0) out.push(line.slice('worktree '.length).trim());
  });
  return out;
}

function offenders() {
  const registered = {};
  worktrees().forEach(function (p) {
    const norm = path.resolve(p);
    const parent = path.dirname(norm).toLowerCase();
    if (DRIVES.some(function (d) { return d.toLowerCase().replace(/\\$/, '') === parent; })) {
      registered[path.basename(norm).toLowerCase()] = p;
    }
  });
  const rows = [];
  DRIVES.forEach(function (drive) {
    entriesOn(drive).filter(isOffender).forEach(function (name) {
      rows.push({
        drive: drive,
        name: name,
        full: path.join(drive, name),
        registered: registered[name.toLowerCase()] || ''
      });
    });
  });
  return rows;
}

function scratchFiles() {
  const out = [];
  DRIVES.forEach(function (drive) {
    entriesOn(drive).filter(function (n) {
      if (!isScratchName(n)) return false;
      try { return fs.statSync(path.join(drive, n)).isFile(); }
      catch (e) { return false; }
    }).forEach(function (n) {
      out.push({ drive: drive, name: n, full: path.join(drive, n) });
    });
  });
  return out;
}

function registeredMap() {
  const map = {};
  worktrees().forEach(function (p) {
    map[path.resolve(p).toLowerCase()] = p;
  });
  return map;
}

/* 未登记的目录里如果还套着已登记的工作树，必须逐个 git worktree move。
   整夹 rename 会把 gitdir 指针留在旧路径上。 */
function moveLoose(row, dest, failed) {
  let isDir = false;
  try { isDir = fs.statSync(row.full).isDirectory(); } catch (e) { isDir = false; }
  if (!isDir) {
    try { fs.renameSync(row.full, dest); return true; }
    catch (e) { failed.push(row.name + ' ' + e.message); return false; }
  }
  const map = registeredMap();
  let kids = [];
  try { kids = fs.readdirSync(row.full); } catch (e) { kids = []; }
  const linked = kids.filter(function (k) {
    return map[path.resolve(row.full, k).toLowerCase()];
  });
  if (!linked.length) {
    try { fs.renameSync(row.full, dest); return true; }
    catch (e) { failed.push(row.name + ' ' + e.message); return false; }
  }
  const homeDir = path.join(HOME, row.name);
  fs.mkdirSync(homeDir, { recursive: true });
  linked.forEach(function (k) {
    const from = map[path.resolve(row.full, k).toLowerCase()];
    const to = path.join(homeDir, k);
    const r = spawnSync('git', ['worktree', 'move', from, to], {
      cwd: ROOT, encoding: 'utf8'
    });
    if (!r || r.status !== 0) {
      failed.push(row.name + '/' + k + ' ' + String((r && (r.stderr || r.stdout)) || 'move 失败').trim());
    }
  });
  try { fs.renameSync(row.full, dest); }
  catch (e) { failed.push(row.name + ' 余下未登记内容 ' + e.message); return false; }
  return true;
}

function apply() {
  fs.mkdirSync(HOME, { recursive: true });
  fs.mkdirSync(path.join(HOME, '_loose'), { recursive: true });
  const rows = offenders();
  const done = [];
  const failed = [];
  rows.forEach(function (row) {
    const dest = row.registered
      ? path.join(HOME, row.name)
      : path.join(HOME, '_loose', row.name);
    if (fs.existsSync(dest)) {
      failed.push(row.name + ' 目标已存在');
      return;
    }
    if (row.registered) {
      const r = spawnSync('git', ['worktree', 'move', row.registered, dest], {
        cwd: ROOT, encoding: 'utf8'
      });
      if (!r || r.status !== 0) {
        failed.push(row.name + ' ' + String((r && (r.stderr || r.stdout)) || 'move 失败').trim());
        return;
      }
    } else if (!moveLoose(row, dest, failed)) {
      return;
    }
    done.push((row.registered ? '' : '_loose/') + row.name);
    process.stdout.write('ok ' + done.length + ' ' + row.name + '\n');
  });
  const scratchDir = path.join(HOME, '_loose', 'drive-root-scratch');
  fs.mkdirSync(scratchDir, { recursive: true });
  scratchFiles().forEach(function (row) {
    const dest = path.join(scratchDir, row.name);
    if (fs.existsSync(dest)) {
      failed.push(row.name + ' 目标已存在');
      return;
    }
    try { fs.renameSync(row.full, dest); }
    catch (e) {
      failed.push(row.name + ' ' + e.message);
      return;
    }
    done.push('_loose/drive-root-scratch/' + row.name);
    process.stdout.write('ok ' + done.length + ' ' + row.name + '\n');
  });
  return { done: done, failed: failed };
}

function main() {
  if (process.argv.indexOf('--apply') >= 0) {
    const r = apply();
    process.stdout.write('moved ' + r.done.length + '\n');
    r.done.forEach(function (n) { process.stdout.write('  ' + n + '\n'); });
    if (r.failed.length) {
      process.stdout.write('failed ' + r.failed.length + '\n');
      r.failed.forEach(function (n) { process.stdout.write('  ' + n + '\n'); });
      process.exit(1);
    }
  }
  const left = offenders();
  const scratch = scratchFiles();
  if (left.length || scratch.length) {
    if (left.length) {
      process.stdout.write('盘根还剩 ' + left.length + ' 个 tenonrail/tenonrail-* 目录\n');
      left.slice(0, 30).forEach(function (r) {
        process.stdout.write('  ' + r.drive + r.name + (r.registered ? ' 工作树' : ' 未登记') + '\n');
      });
    }
    if (scratch.length) {
      process.stdout.write('盘根还剩 ' + scratch.length + ' 个落刀短输出\n');
      scratch.slice(0, 30).forEach(function (r) { process.stdout.write('  ' + r.full + '\n'); });
    }
    process.exit(1);
  }
  process.stdout.write('<LOCAL_E>/G: 盘根落位：通过\n');
}

if (require.main === module) main();
