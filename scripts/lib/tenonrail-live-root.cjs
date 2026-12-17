'use strict';
/**
 * 主仓根（2026-11-23，接缝普查的公共零件）
 *
 * 为什么需要它：隔离发版的**快照不是 git 仓库**（是目录拷贝），而链上有些步骤仍要读 git
 * （历史、diff、提交）。在快照里跑 `git` 要么报 `fatal: not a git repository`、要么更糟——
 * 静默返回空串，于是判据「没变化」而实际没执行（`assert-syntax-changed` 就吃过这个）。
 *
 * 口径：**凡是要读 git 的链上脚本，一律用本件的 `liveRoot()`，不用 `ROOT`。**
 * 取法优先级：`TENONRAIL_MAIN_ROOT`（编排器注入）→ 从当前文件位置向上找 `.git` → `repoRoot()`。
 */
const path = require('path');
const fs = require('fs');
const cp = require('child_process');

const SELF_ROOT = path.resolve(__dirname, '..', '..');

function hasGit(dir) { try { return fs.existsSync(path.join(dir, '.git')); } catch (e) { return false; } }

function liveRoot() {
  const fromEnv = String(process.env.TENONRAIL_MAIN_ROOT || '').trim();
  if (fromEnv && fs.existsSync(fromEnv)) return path.resolve(fromEnv);
  try {
    const common = String(cp.execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: SELF_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }) || '').trim();
    if (common) {
      const abs = path.resolve(SELF_ROOT, common);
      const root = path.basename(abs) === '.git' ? path.dirname(abs) : abs;
      if (hasGit(root)) return root;
    }
  } catch (e) { /* 落到下面 */ }
  let dir = SELF_ROOT;
  for (let i = 0; i < 6 && dir && dir !== path.dirname(dir); i += 1) {
    if (hasGit(dir)) return dir;
    dir = path.dirname(dir);
  }
  return SELF_ROOT;
}

/** 用主仓跑 git；`args` 同 git 参数。返回 spawnSync 结果。 */
function git(args, opts) {
  const o = Object.assign({ cwd: liveRoot(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }, opts || {});
  return cp.spawnSync('git', ['-c', 'core.quotepath=false'].concat(args), o);
}

/** 主仓跑 git 并取 stdout 文本（失败返回空串，调用方自己判）。 */
function gitOut(args, opts) {
  const r = git(args, opts);
  return r && r.status === 0 ? String(r.stdout || '') : '';
}

/**
 * 给"本来就用 `root` 干活"的脚本用：**只在快照上下文里**改打主仓，其它情况原样返回 `root`。
 *
 * 为什么不能无脑返回主仓：有的判据**故意**在不可用 git 的沙箱里跑（`GIT_DIR` 指向不存在的 gitdir），
 * 验的就是"看运行时＝没跑，不许当成 0 件"。无脑改打主仓会把这个负锁拆掉
 * （2026-11-23 实测：`local/syntax-changed` 的 PHPGATE 四条反跑因此变红）。
 *
 * 判定：`TENONRAIL_MAIN_ROOT`（编排器注入）→ `TENONRAIL_SHIP_READ_ROOT`（在快照里）→ 原样 `root`。
 */
function liveRootFor(fallback) {
  const envMain = String(process.env.TENONRAIL_MAIN_ROOT || '').trim();
  if (envMain && fs.existsSync(envMain)) return path.resolve(envMain);
  const snap = String(process.env.TENONRAIL_SHIP_READ_ROOT || '').trim();
  if (snap) {
    try {
      const common = String(cp.execFileSync('git', ['-C', snap, 'rev-parse', '--git-common-dir'], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      }) || '').trim();
      if (common) {
        const abs = path.resolve(snap, common);
        const root = path.basename(abs) === '.git' ? path.dirname(abs) : abs;
        if (hasGit(root)) return root;
      }
    } catch (e) { /* 快照不是仓库就落到 fallback */ }
  }
  return fallback || SELF_ROOT;
}

module.exports = { liveRoot: liveRoot, liveRootFor: liveRootFor, git: git, gitOut: gitOut, hasGit: hasGit };
