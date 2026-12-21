#!/usr/bin/env node
/**
 * 鲁班锁 · Android 离线首包构建（内容壳，不跑六爻 PHP export）
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const mobileDir = path.join(repoRoot, 'mobile');
/* 2026-11-23（接缝普查／apk_build 真红）：隔离发版的快照是 git worktree，`node_modules` 是
   gitignore 的**主树产物**、快照里没有 ⇒ `npx cap sync android` 报
   `npm error could not determine executable to run`（cap 二进制根本不存在）。
   口径：**依赖目录打主仓**——找 cap 的 CLI 时按 `liveRoot()` 找，不按快照根。 */
const liveRootLib = require('./lib/tenonrail-live-root.cjs');

function capacitorCli() {
  /* 2026-11-23 二次修：上一版只问 `liveRootFor(repoRoot)` 一处，发版里它有时解析成快照
     （`TENONRAIL_MAIN_ROOT` 由编排器按 cwd 注入，cwd 可能是快照），于是"主仓找不到 @capacitor/cli"。
     现在按**多个候选根**依次找，并把用了哪个根打出来——不再靠单点猜测。 */
  const roots = [];
  const push = function (p) { if (p && roots.indexOf(p) < 0) roots.push(p); };
  push(liveRootLib.liveRootFor(repoRoot));
  try { push(liveRootLib.liveRoot()); } catch (e0) { /* ignore */ }
  push(repoRoot);
  /* 从快照里的 mobile/node_modules（可能是指向主仓的 junction）反查真实位置 */
  try {
    const real = fs.realpathSync(path.join(mobileDir, 'node_modules'));
    push(path.dirname(real));   /* real = <root>/mobile/node_modules → <root>/mobile */
    push(path.dirname(path.dirname(real)));
  } catch (e1) { /* 没有 junction 就算了 */ }
  const rels = [
    path.join('node_modules', '@capacitor', 'cli', 'bin', 'capacitor'),
    path.join('node_modules', '.bin', 'cap.cmd'),
    path.join('node_modules', '.bin', 'cap'),
  ];
  for (let i = 0; i < roots.length; i += 1) {
    const base = /mobile[\\/]?$/.test(roots[i]) ? roots[i] : path.join(roots[i], 'mobile');
    for (let j = 0; j < rels.length; j += 1) {
      const cand = path.join(base, rels[j]);
      if (fs.existsSync(cand)) {
        console.log('[tenonrail] cap CLI = ' + cand);
        return cand;
      }
    }
  }
  return '';
}

function spawnTool(cmd,args,opts) {
  if (cmd==='node') cmd=process.execPath;
  if (process.platform==='win32' && (cmd==='npm' || cmd==='npx')) {
    const cli=path.join(path.dirname(process.execPath),'node_modules','npm','bin',cmd+'-cli.js');
    return spawnSync(process.execPath,[cli,...args],{...opts,shell:false});
  }
  return spawnSync(cmd,args,{...opts,shell:false});
}

function run(cmd, args, opts) {
  const r = spawnTool(cmd, args, {
    stdio: 'inherit',
    cwd: (opts && opts.cwd) || repoRoot,
    shell: false,
  });
  if (r.status !== 0) {
    const error = new Error(r.error ? r.error.message : cmd + ' exited with code ' + r.status);
    error.exitCode = r.status == null ? 1 : r.status;
    throw error;
  }
}

/**
 * 快照里没有 `mobile/node_modules`（gitignore 的主树产物），而 `cap sync` 要从**当前目录**读插件清单。
 *
 * 2026-11-23 **事故与改正**：上一版在快照里建了一个指向主仓的 junction 就**留着不管**，
 * 结果快照被删时把主仓 `mobile/node_modules` 的内容一起带走（主仓那份被清空，`npm ci` 才恢复）。
 * Windows 下"目录联接 + 递归删除"就是这个后果。
 * 现在的口径：**联接只在 cap sync 期间存在，窗口用完立刻 `rmdirSync` 摘掉**（非递归，只删链接）；
 * 无论成功失败都在 finally 里摘，绝不留一个指回主仓的联接在快照里。
 */
/** 候选根：liveRootFor（快照上下文注入的主仓）→ liveRoot（git 共同目录）→ 自身 → junction 真实位置 */
function candidateRoots() {
  const roots = [];
  const push = function (p) { if (p && roots.indexOf(p) < 0) roots.push(p); };
  push(liveRootLib.liveRootFor(repoRoot));
  try { push(liveRootLib.liveRoot()); } catch (e0) { /* ignore */ }
  push(repoRoot);
  try {
    const real = fs.realpathSync(path.join(mobileDir, 'node_modules'));
    push(path.dirname(real));
    push(path.dirname(path.dirname(real)));
  } catch (e1) { /* 没有联接就算了 */ }
  return roots;
}

function withMobileDeps(fn) {
  const local = path.join(mobileDir, 'node_modules');
  let has = false;
  try { has = fs.existsSync(local); } catch (e0) { has = false; }
  if (has) return fn();
  /* 依赖源也按多根找：哪个根真的有 mobile/node_modules 就用哪个（原来只看 liveRootFor 一处，
     而它可能解析成快照本身 ⇒ 借不到依赖）。 */
  const roots = candidateRoots();
  let live = '';
  for (let i = 0; i < roots.length && !live; i += 1) {
    const cand = path.join(roots[i], 'mobile', 'node_modules');
    if (fs.existsSync(cand)) live = cand;
  }
  if (!live) {
    console.warn('[tenonrail] 主仓也没有 mobile/node_modules（cap sync 很可能失败）；先 `cd mobile && npm ci`');
    return fn();
  }
  let linked = false;
  try {
    fs.symlinkSync(live, local, 'junction');
    linked = true;
    console.log('[tenonrail] mobile/node_modules → ' + live + '（临时联接，cap sync 后立刻摘除）');
  } catch (e1) {
    console.warn('[tenonrail] 依赖联接建不出来：' + String((e1 && e1.message) || e1));
    return fn();
  }
  try {
    return fn();
  } finally {
    if (linked) {
      try { fs.rmdirSync(local); console.log('[tenonrail] 临时联接已摘除（没留指回主仓的链接）'); }
      catch (e2) { console.warn('[tenonrail] 临时联接摘除失败（请人工确认）：' + String((e2 && e2.message) || e2)); }
    }
  }
}

/**
 * 依赖缺失时机器自修（2026-11-23 事故：主仓 `mobile/node_modules` 被清空过一次）。
 * 口径：只在**主仓**（有 `.git` 且有 `mobile/package-lock.json`）里跑 `npm ci`，
 * 不在快照里装（装一份进快照等于白装，快照用完就删）。装完重新解析，还不行才回落 npx。
 */
function ensureDepsInstalled() {
  const roots = candidateRoots();
  for (let i = 0; i < roots.length; i += 1) {
    const root = roots[i];
    const lock = path.join(root, 'mobile', 'package-lock.json');
    const gitDir = path.join(root, '.git');
    if (!fs.existsSync(lock) || !fs.existsSync(gitDir)) continue;
    if (fs.existsSync(path.join(root, 'mobile', 'node_modules', '@capacitor', 'cli', 'package.json'))) return true;
    console.warn('[tenonrail] 依赖缺失 ⇒ 在 ' + root + ' 跑 npm ci（机器自修，约 1–2 分钟）');
    const r = spawnTool('npm', ['ci', '--no-audit', '--no-fund'], {
      cwd: path.join(root, 'mobile'), shell: false, stdio: 'inherit',
      timeout: 15 * 60 * 1000,
    });
    if (r && r.status === 0) {
      console.log('[tenonrail] npm ci 完成');
      return true;
    }
    console.warn('[tenonrail] npm ci 失败（exit=' + (r && r.status) + '）');
    return false;
  }
  return false;
}

/* Capacitor uses asynchronous writes. Open only its generated files during sync. */
function withWritableCapOutputs(dir, fn) {
  const generated = [
    'android/app/src/main/assets/capacitor.config.json',
    'android/app/src/main/assets/capacitor.plugins.json',
    'android/capacitor.settings.gradle',
    'android/app/capacitor.build.gradle',
  ];
  const restore = [];
  try {
    for (const rel of generated) {
      const file = path.join(dir, rel);
      let st;
      try { st = fs.lstatSync(file); }
      catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      if (!st.isFile()) throw new Error('Capacitor 生成路径不是普通文件：' + rel);
      const mode = st.mode & 0o777;
      if (mode & 0o200) continue;
      fs.chmodSync(file, mode | 0o200);
      restore.push({ file: file, mode: mode });
    }
    return fn();
  } finally {
    for (const item of restore) {
      if (fs.existsSync(item.file)) fs.chmodSync(item.file, item.mode);
    }
  }
}

function main() {
  console.log('[tenonrail] build-mobile-app');
  run('node', ['scripts/sync-content-bundle.cjs']);
  console.log('[tenonrail] cap sync android');
  let capBin = capacitorCli();
  if (!capBin && process.env.TENONRAIL_APK_VERIFY_INPUTS === '1') {
    throw new Error('APK 输入复验缺本地 Capacitor CLI');
  }
  if (!capBin) {
    /* 依赖被清空过 ⇒ 机器自己装回来，不再人等 */
    if (ensureDepsInstalled()) capBin = capacitorCli();
  }
  withWritableCapOutputs(mobileDir, function () {
    if (capBin) {
      /* 依赖只在 cap sync 期间借（临时联接），跑完立刻摘掉——见 withMobileDeps 里的事故说明 */
      withMobileDeps(function () {
        run(process.execPath, [capBin, 'sync', 'android'], { cwd: mobileDir });
      });
    } else {
      /* 兜底：主树也没有 node_modules 时仍走原路（至少把错原样暴露出来，不静默跳过） */
      console.warn('[tenonrail] 主仓找不到 @capacitor/cli，回落 npx（快照里通常会失败）');
      run('npx', ['cap', 'sync', 'android'], { cwd: mobileDir });
    }
  });
  run('node', ['scripts/patch-android-gradle-mirrors.cjs']);
  console.log('[tenonrail] build-mobile-app done');
}

module.exports={spawnTool};
if (require.main === module) {
  try { main(); }
  catch (e) {
    console.error('[tenonrail] build-mobile-app failed: ' + e.message);
    process.exitCode = e.exitCode || 1;
  }
}
