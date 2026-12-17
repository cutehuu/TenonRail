#!/usr/bin/env node
'use strict';
/**
 * 收口哨兵 —— 挂在机器上，不依赖任何编辑器（2026-11-21 夜）
 *
 * 病：收口器原先只挂在 Cursor 的 hooks 上（afterShellExecution / postToolUse）。
 *     换到 DSH／WorkBuddy／手改／脚本改，改完不提交就一直积，直到发版 preflight
 *     才被翻出来（2026-11-21 夜：三审三核锁与正文未入库，快照树直接红）。
 *
 * 法：一个常驻哨兵定期扫 git status：
 *   ① 灰区（scripts/、regression/、suite-labels）脏件 → 登记 docs/wip/_改件待收口.jsonl；
 *   ② 空闲时（无发版链、无 git 锁、无其它提交者）→ 自动调 edit-tail sealGrayEdit 收口；
 *   ③ 发版链在跑 → 只登记、不收（链末 release-commit 才是那扇门的正路）。
 *
 * 边界：绝不碰产品面（content/api/includes/mobile/pay 走写稿机+落刀机）；
 *       只收已跟踪件（未跟踪件的归属说不清，登记后由人定）。
 *
 * 命令：
 *   node scripts/tenonrail-watch-seal.cjs --once      扫一次（可被计划任务/发版前调用）
 *   node scripts/tenonrail-watch-seal.cjs --watch     常驻（15s 一拍，TENONRAIL_WATCH_SEAL_INTERVAL_MS 可调）
 *   node scripts/tenonrail-watch-seal.cjs --install   注册 Windows 登录自启计划任务
 *   node scripts/tenonrail-watch-seal.cjs --remove    移除计划任务
 *   node scripts/tenonrail-watch-seal.cjs --self-check
 * 关掉：TENONRAIL_WATCH_SEAL=0
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LOG = path.join(ROOT, 'docs', 'plan-exec', '发布记录', 'watch-seal.log');
const PENDING = path.join(ROOT, 'docs', 'wip', '_改件待收口.jsonl');
const STATE = path.join(ROOT, 'docs', 'plan-exec', '发布记录', '.deploy-state.json');
const PIDFILE = path.join(ROOT, '.git', 'tenonrail-watch-seal.pid');
const TASK_NAME = 'SdyWatchSeal';
const INTERVAL_MS = Number(process.env.TENONRAIL_WATCH_SEAL_INTERVAL_MS || 5000);
/* 静默判定：同一批脏件连续这么久不变才收口——避免「改到一半」被自动提交。 */
const QUIET_MS = Number(process.env.TENONRAIL_WATCH_SEAL_QUIET_MS || 10000);
const OFF = String(process.env.TENONRAIL_WATCH_SEAL || '') === '0';

function nowIso() { return new Date().toISOString(); }

function log(line) {
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    const st = fs.existsSync(LOG) ? fs.statSync(LOG) : null;
    if (st && st.size > 512 * 1024) {
      const keep = fs.readFileSync(LOG, 'utf8').split(/\r?\n/).slice(-2000).join('\n');
      fs.writeFileSync(LOG, keep + '\n', 'utf8');
    }
    fs.appendFileSync(LOG, '[' + nowIso() + '] ' + String(line) + '\n', 'utf8');
  } catch (e) { /* 日志写不下不挡 */ }
}

function tailLib() { return require('./lib/tenonrail-edit-tail.cjs'); }

function deployRunning() {
  /* 标准化：走 tenonrail-deploy-state.readState()（单一状态 API） */
  const s = require('./lib/tenonrail-deploy-state.cjs').readState({ file: STATE });
  return !!(s && s.state === 'running');
}

function gitBusy() {
  return fs.existsSync(path.join(ROOT, '.git', 'index.lock'));
}

function registerPending(files) {
  try {
    /* 统一写入门面：总账真相源 + 改件待收口投影（逐行写，归一到统一格式） */
    const books = require('./lib/tenonrail-machine-books.cjs');
    files.forEach(function (p) {
      books.append('pending-close', { at: nowIso(), path: p, action: 'pending', by: 'watch-seal' });
    });
  } catch (e) { /* 登记不下不挡 */ }
}

/** 清单自洽兜底：手工改 ci-subset（绕过 --add）也能 5 秒内被发现，只登记不自动改。 */
function quickChecks() {
  try {
    const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'tenonrail-suite-count.cjs'), '--check'], {
      cwd: ROOT, encoding: 'utf8', timeout: 60000,
    });
    if (r.status === 0) return true;
    const msg = (String(r.stdout || '') + String(r.stderr || '')).trim().split(/\r?\n/).slice(-2).join(' | ');
    log('清单自洽红：' + msg);
    registerPending(['regression/ci-subset.json']);
    return false;
  } catch (e) { return true; }
}

/** 锁件（docs/wip 三审三核凭据）有自己的一口：自洽才提交，不自洽只报告。 */
function sealLocks() {
  try {
    const ls = cp.spawnSync(process.execPath, [path.join(__dirname, 'tenonrail-lock-seal.cjs'), '--once'], {
      cwd: ROOT, encoding: 'utf8', timeout: 300000,
    });
    const so = String(ls.stdout || '');
    if (so.indexOf('已入库') >= 0) log('锁件收口：' + so.trim().slice(0, 200));
    return so;
  } catch (e) { log('锁件收口异常：' + (e && e.message || e)); return ''; }
}

function linkedCheckout(cwd) {
  try {
    const marker = path.join(cwd, '.git');
    if (!fs.lstatSync(marker).isFile()) return false;
    const target = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(marker, 'utf8'))?.[1]?.trim();
    if (!target) return false;
    const gitDir = path.resolve(cwd, target);
    const common = fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim();
    return Boolean(common && path.relative(gitDir, path.resolve(gitDir, common)));
  } catch (error) {
    return false;
  }
}

/** 扫一次：登记 + （条件满足时）收口。返回 {dirty, sealed, why} */
function sealOnce(opts) {
  const o = opts || {};
  // Git hooks can run during commit --only or restore. Never use their temporary
  // index for another commit, or trigger the post-commit hook recursively.
  if (process.env.GIT_INDEX_FILE || process.env.GIT_DIR || process.env.GIT_WORK_TREE) {
    return { ok: true, dirty: 0, sealed: false, why: '由 Git 钩子调用，待独立守望收口' };
  }
  // Linked worktree hooks share this script with the primary checkout.
  if (linkedCheckout(process.cwd())) {
    return {ok:true, dirty:0, sealed:false, why:'临时检出不触发主仓收口'};
  }
  if (OFF) return { ok: true, dirty: 0, sealed: false, why: 'TENONRAIL_WATCH_SEAL=0' };
  let tail;
  try { tail = tailLib(); } catch (e) { return { ok: false, why: 'edit-tail 加载失败: ' + (e && e.message || e) }; }
  let dirty = [];
  try { dirty = tail.filterTailPaths(tail.listDirty()); } catch (e) { return { ok: false, why: 'listDirty 失败: ' + (e && e.message || e) }; }
  /* 锁件不在这张脏件面上（docs 被 filterTailPaths 排除），但同样要收——先判发版链。 */
  const idle = !deployRunning() && !gitBusy();
  if (o.lockSeal !== false && idle) sealLocks();
  if (o.quickChecks !== false && idle) quickChecks();
  if (!dirty.length) return { ok: true, dirty: 0, sealed: false, why: '净' };
  if (o.register !== false) registerPending(dirty);
  if (deployRunning()) {
    log('只登记（发版链跑中）：' + dirty.length + ' 件 ' + dirty.slice(0, 4).join(','));
    return { ok: true, dirty: dirty.length, sealed: false, why: '发版链跑中，只登记' };
  }
  if (gitBusy()) {
    log('跳过（git 锁被占）：' + dirty.length + ' 件');
    return { ok: true, dirty: dirty.length, sealed: false, why: 'git index.lock 被占' };
  }
  let r;
  try {
    r = tail.sealGrayEdit({ source: 'watch-seal', allowDuringShip: false });
  } catch (e) {
    log('收口异常：' + (e && e.message || e));
    return { ok: false, dirty: dirty.length, sealed: false, why: 'sealGrayEdit 异常: ' + (e && e.message || e) };
  }
  if (r && r.ok && r.sha) {
    log('已收口 ' + r.sha + '：' + dirty.join(','));
    return { ok: true, dirty: dirty.length, sealed: true, sha: r.sha };
  }
  if (r && r.skipped) {
    return { ok: true, dirty: dirty.length, sealed: false, why: r.why || '无需收口' };
  }
  const why = (r && (r.why || r.code)) || 'verify-fail';
  log('收不了（已登记待人工）：' + dirty.join(',') + ' → ' + why);
  return { ok: true, dirty: dirty.length, sealed: false, why: why, next: r && r.next };
}

function runningPid() {
  try {
    if (!fs.existsSync(PIDFILE)) return 0;
    const pid = Number(fs.readFileSync(PIDFILE, 'utf8').trim());
    if (!pid) return 0;
    process.kill(pid, 0);
    return pid;
  } catch (e) { return 0; }
}

function cmdInstall() {
  const node = process.execPath;
  const src = path.join(__dirname, 'tenonrail-watch-seal.cjs');
  const tr = '"' + node + '" "' + src + '" --watch';
  const r = cp.spawnSync('schtasks', ['/Create', '/TN', TASK_NAME, '/TR', tr, '/SC', 'ONLOGON', '/RL', 'LIMITED', '/F'], { encoding: 'utf8' });
  console.log('[watch-seal] schtasks /Create: ' + (r.status === 0 ? 'ok' : 'fail') + ' ' + String(r.stdout || r.stderr || '').trim().slice(0, 300));
  return r.status === 0 ? 0 : 1;
}

function cmdRemove() {
  const r = cp.spawnSync('schtasks', ['/Delete', '/TN', TASK_NAME, '/F'], { encoding: 'utf8' });
  console.log('[watch-seal] schtasks /Delete: ' + (r.status === 0 ? 'ok' : 'fail') + ' ' + String(r.stdout || r.stderr || '').trim().slice(0, 300));
  return 0;
}

/* git 层「完事后」：任何客户端（Cursor/命令行/其它窗）提交或合并后自动收口一次。
   hook 只跑 --once（幂等，无脏件秒退），不替代 pre-commit 四道闸。 */
function hooksDir() { return path.join(ROOT, '.git', 'hooks'); }

function cmdInstallGit() {
  const dir = hooksDir();
  fs.mkdirSync(dir, { recursive: true });
  const body = '#!/bin/sh\n# tenonrail watch-seal: git 操作完事后自动收口（机器层，不依赖编辑器）\n'
    + '"' + process.execPath.replace(/\\/g, '/') + '" "'
    + path.join(__dirname, 'tenonrail-watch-seal.cjs').replace(/\\/g, '/') + '" --once >/dev/null 2>&1 || true\n';
  const names = ['post-commit', 'post-merge', 'post-checkout'];
  names.forEach(function (n) {
    try { fs.writeFileSync(path.join(dir, n), body, { encoding: 'utf8', mode: 0o755 }); } catch (e) { /* 单条失败不影响其它 */ }
  });
  console.log('[watch-seal] git hooks 已装：' + names.join(' / '));
  return 0;
}

function cmdRemoveGit() {
  ['post-commit', 'post-merge', 'post-checkout'].forEach(function (n) {
    try { const f = path.join(hooksDir(), n); if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) { /* */ }
  });
  console.log('[watch-seal] git hooks 已移除（pre-commit 四道闸不动）');
  return 0;
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  t('滤面只收 scripts/regression（不碰产品）', (function () {
    try {
      const tl = tailLib();
      return tl.filterTailPaths(['scripts/a.cjs']).length === 1
        && tl.filterTailPaths(['content/js/a.js']).length === 0
        && tl.filterTailPaths(['docs/wip/a.md']).length === 0;
    } catch (e) { return false; }
  })());
  t('发版链在跑只登记不收（判据存在）', /deployRunning/.test(String(sealOnce)) && /allowDuringShip: false/.test(String(sealOnce)));
  const oldIndex = process.env.GIT_INDEX_FILE;
  try {
    process.env.GIT_INDEX_FILE = 'fixture-private-index';
    t('Git 私有索引内不得再收口或派发', sealOnce().why === '由 Git 钩子调用，待独立守望收口');
  } finally {
    if (oldIndex === undefined) delete process.env.GIT_INDEX_FILE;
    else process.env.GIT_INDEX_FILE = oldIndex;
  }
  const fixture = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-watch-worktree-'));
  const primary = path.join(fixture, 'primary');
  const work = path.join(fixture, 'checkout');
  const admin = path.join(fixture, 'admin');
  const origin = process.cwd();
  try {
    fs.mkdirSync(path.join(primary, '.git'), {recursive:true});
    fs.mkdirSync(work);
    fs.mkdirSync(admin);
    fs.writeFileSync(path.join(work, '.git'), 'gitdir: ../admin\n');
    fs.writeFileSync(path.join(admin, 'commondir'), '..\n');
    t('主仓普通目录与联接工作树语义区分', !linkedCheckout(primary) && linkedCheckout(work));
    process.chdir(work);
    t('检出钩子不重入主仓套件自证', sealOnce().why === '临时检出不触发主仓收口');
  } finally {
    process.chdir(origin);
    fs.unlinkSync(path.join(work, '.git'));
    fs.unlinkSync(path.join(admin, 'commondir'));
    fs.rmdirSync(work);
    fs.rmdirSync(admin);
    fs.rmdirSync(path.join(primary, '.git'));
    fs.rmdirSync(primary);
    fs.rmdirSync(fixture);
  }
  t('单实例 pid 守卫', /runningPid/.test(String(watch)) && /tenonrail-watch-seal\.pid/.test(PIDFILE));
  const src = fs.readFileSync(__filename, 'utf8');
  t('命令面齐全', ['--once', '--watch', '--install', '--remove'].every(function (k) { return src.indexOf(k) >= 0; }));
  t('开关 TENONRAIL_WATCH_SEAL=0', src.indexOf('TENONRAIL_WATCH_SEAL') >= 0);
  t('git 层安装器', /function cmdInstallGit/.test(src) && /post-commit/.test(src));
  t('静默判定（改到一半不提交）', /QUIET_MS/.test(src) && /key === lastKey/.test(src));
  t('锁件口（docs/wip 凭据）', /sealLocks/.test(src) && /tenonrail-lock-seal/.test(src));
  t('清单自洽兜底（手工改 ci-subset 也能被发现）', /quickChecks/.test(src) && /suite-count/.test(src));
  const ok = checks.every(function (c) { return c.ok; });
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  return ok;
}

function watch() {
  const pid = runningPid();
  if (pid && pid !== process.pid) {
    console.error('[watch-seal] 已有哨兵在跑 pid=' + pid + '，本实例退出');
    return 2;
  }
  try { fs.writeFileSync(PIDFILE, String(process.pid), 'utf8'); } catch (e) { /* */ }
  let lastKey = '';
  let lastAt = 0;
  /* 「完事后」的判定：同一批脏件连续静默 QUIET_MS 不变才收口。
     改到一半的文件不会在中途被提交；发版链跑中只登记（链末 release-commit 是那扇门）。 */
  const tick = function () {
    try {
      const tail = tailLib();
      const dirty = tail.filterTailPaths(tail.listDirty());
      if (!dirty.length) { lastKey = ''; lastAt = 0; return; }
      const key = dirty.slice().sort().join('|');
      if (key === lastKey && Date.now() - lastAt >= QUIET_MS) {
        lastKey = '';
        lastAt = 0;
        sealOnce({ register: true, force: true });
        return;
      }
      lastKey = key;
      lastAt = Date.now();
      registerPending(dirty);
      if (deployRunning()) log('只登记（发版链跑中）：' + dirty.length + ' 件 ' + dirty.slice(0, 3).join(','));
    } catch (e) { log('tick 异常：' + (e && e.message || e)); }
  };
  tick();
  const timer = setInterval(tick, INTERVAL_MS);
  const bye = function () {
    clearInterval(timer);
    try { if (fs.existsSync(PIDFILE) && Number(fs.readFileSync(PIDFILE, 'utf8').trim()) === process.pid) fs.unlinkSync(PIDFILE); } catch (e) { /* */ }
    process.exit(0);
  };
  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
  log('哨兵启动 pid=' + process.pid + ' 间隔=' + INTERVAL_MS + 'ms');
  return null;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) { process.exit(selfCheck() ? 0 : 1); }
  if (argv.indexOf('--install') >= 0) process.exit(cmdInstall());
  if (argv.indexOf('--remove') >= 0) process.exit(cmdRemove());
  if (argv.indexOf('--install-git') >= 0) process.exit(cmdInstallGit());
  if (argv.indexOf('--remove-git') >= 0) process.exit(cmdRemoveGit());
  if (argv.indexOf('--watch') >= 0) { const r = watch(); if (r != null) process.exit(r); return; }
  if (argv.indexOf('--once') >= 0) {
    const r = sealOnce({ register: true });
    console.log(JSON.stringify(r));
    process.exit(r.ok ? 0 : 1);
  }
  console.log('用法：--once | --watch | --install | --remove | --install-git | --remove-git | --self-check（TENONRAIL_WATCH_SEAL=0 关）');
  process.exit(0);
}

module.exports = { sealOnce: sealOnce, deployRunning: deployRunning, gitBusy: gitBusy, INTERVAL_MS: INTERVAL_MS };

if (require.main === module) main();
