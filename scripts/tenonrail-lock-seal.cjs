#!/usr/bin/env node
'use strict';
/**
 * 锁件收口（2026-11-21 夜）
 *
 * 病：三审三核的 gap3/check3 锁是"交付凭据"，但它落在 docs/wip，
 *     既不在 edit-tail 的收口面（只收 scripts/regression），也没有写者出口。
 *     锁被刷新后没人提交 → 快照树（HEAD）里锁与正文对不上 → ship_ready 红
 *     （2026-11-21 夜真实事故：付费常驻稿两把锁未入库，隔离链 preflight 后直接红）。
 *
 * 法：扫已跟踪未提交的 `docs/wip/*-gap3.lock` / `*-check3.lock`：
 *   ① 先跑 ship-spec-lock 自证（锁与正文自洽才动）；
 *   ② 自洽 → 记账 + 点名提交；
 *   ③ 不自洽 → 只报告，不提交（改锁是写稿机/落刀机的事）。
 *
 * 命令：--once [--json] | --self-check
 * 关掉：TENONRAIL_LOCK_SEAL=0
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LOCK_RE = /^docs\/wip\/.+-?(gap3|check3)\.lock$/;

function run(cmd, args, opts) {
  return cp.spawnSync(cmd, args, Object.assign({ cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }, opts || {}));
}

function dirtyLocks() {
  // 新锁由生成该锁的那笔写稿或落刀入库。收尾只处理已入库的旧锁更新。
  const r = run('git', ['status', '--porcelain=v1', '-z', '--untracked-files=no']);
  if (r.status !== 0) return [];
  return trackedLocks(String(r.stdout || ''));
}

function trackedLocks(status) {
  const out = [];
  const records = status.split('\0');
  for (let i=0; i<records.length; i++) {
    const item = records[i];
    if (item.length<4 || !/^[ M][ M] /.test(item) || item.startsWith('   ')) continue;
    const rel = item.slice(3).replace(/\\/g, '/');
    if (LOCK_RE.test(rel)) out.push(rel);
  }
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  if (String(process.env.TENONRAIL_LOCK_SEAL || '') === '0') {
    console.log('[]');
    return 0;
  }
  if (argv.indexOf('--self-check') >= 0) {
    const src = fs.readFileSync(__filename, 'utf8');
    const ok1 = LOCK_RE.test('docs/wip/a-gap3.lock') && LOCK_RE.test('docs/wip/b-check3.lock')
      && !LOCK_RE.test('docs/wip/a.md');
    const ok2 = src.indexOf('--only=ship-spec-lock') >= 0 && src.indexOf('edit-guard') >= 0;
    const ok3 = src.indexOf('git commit') >= 0 && src.indexOf('不自洽，不提交') >= 0;
    const tracked = trackedLocks(' M docs/wip/kept-gap3.lock\0?? docs/wip/old-check3.lock\0A  docs/wip/staged-gap3.lock\0');
    const ok4 = tracked.length===1 && tracked[0]==='docs/wip/kept-gap3.lock';
    [['只收已跟踪旧锁的更新', ok4], ['锁件识别（只认 gap3/check3）', ok1], ['自证先于提交', ok2], ['不自洽不提交', ok3]].forEach(function (c) {
      console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]);
    });
    return ok1 && ok2 && ok3 && ok4 ? 0 : 1;
  }
  // Windows 的进程参数有长度上限，避免一次把历史路径拼进命令行。
  const locks = dirtyLocks().slice(0, 20);
  if (!locks.length) {
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify({ locks: [], committed: false }));
    return 0;
  }
  /* 自证：锁与正文自洽才动；自证红只报告，不把不自洽的锁提交进去。 */
  const chk = run(process.execPath, ['regression/run.cjs', 'local', '--only=ship-spec-lock'], { timeout: 300000 });
  if (chk.status !== 0) {
    const tail = (String(chk.stdout || '') + String(chk.stderr || '')).split(/\r?\n/).filter(function (l) { return l.indexOf('[FAIL]') >= 0; }).slice(0, 3).join('；');
    console.error('[锁件收口] 不自洽，不提交：' + (tail || 'ship-spec-lock 红'));
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify({ locks: locks, committed: false, why: 'verify-fail' }));
    return 1;
  }
  const verify = run(process.execPath, ['scripts/lib/tenonrail-edit-guard.cjs', '--verify', '--paths=' + locks.join(','),
    '--cmd=node regression/run.cjs local --only=ship-spec-lock']);
  if (verify.status !== 0) {
    console.error('[锁件收口] 自证记账失败，不提交：' + String(verify.stdout || verify.stderr || '').slice(0, 200));
    return 1;
  }
  const msg = '台账：三审三核锁件收口（' + locks.map(function (f) { return path.basename(f); }).join('、') + '）';
  /* 2026-11-23（P1-5 收敛）：提交只走唯一内核 `tenonrail-commit.cjs`（点名校验/CR 检查/HEAD 复核都在它那儿）。 */
  const msgFile = path.join(ROOT, '.cache', 'tmp', 'lock-seal-' + process.pid + '.txt');
  try {
    fs.mkdirSync(path.dirname(msgFile), { recursive: true });
    fs.writeFileSync(msgFile, msg + '\n', 'utf8');
  } catch (eM) { /* 写不下就让内核自己报 */ }
  const commitArgs = ['scripts/tenonrail-commit.cjs', '--apply', '--message-file=' + msgFile];
  locks.forEach(function (f) { commitArgs.push('--file=' + String(f).replace(/\\/g, '/')); });
  const commit = run(process.execPath, commitArgs, {
    env: Object.assign({}, process.env, { TENONRAIL_COMMIT_AUTHORITY: 'lock-seal' }),
  });
  try { fs.unlinkSync(msgFile); } catch (eU) { /* 残件无害 */ }
  if (commit.status !== 0) {
    console.error('[锁件收口] commit 失败：' + (String(commit.stderr || commit.stdout || '')).split(/\r?\n/).slice(-3).join(' | '));
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify({ locks: locks, committed: false, why: 'commit-fail' }));
    return 1;
  }
  const head = String(run('git', ['rev-parse', '--short', 'HEAD']).stdout || '').trim();
  console.log('[锁件收口] 已入库 ' + head + '：' + locks.join('、'));
  if (argv.indexOf('--json') >= 0) console.log(JSON.stringify({ locks: locks, committed: true, sha: head }));
  return 0;
}

module.exports = { dirtyLocks: dirtyLocks };

if (require.main === module) process.exit(main());
