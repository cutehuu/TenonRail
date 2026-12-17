#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 发版入口守卫（RELEASE-LOOP-GUARD）
 *
 * 2026-11-11 事故复盘后的机制修复。今晚的事故不是单点 bug，是五层叠加：
 *   ① 闸只挂在 deploy-orchestrator 编排上，三个底层脚本可并行裸调 ⇒ 全部绕开；
 *   ② 工作区有未提交产品件，virus-clock 红时只说「产品提交不得晚于病毒库」不点名；
 *   ③ 同一 HEAD 无限重试，规范里「第 3 次熔断」只写在 tenonrail-plan-gate.cjs 的提示文字里，
 *      发版链上零实现；main-window-direct 模式又让 A1/A16 心跳跑道全 SKIP；
 *   ④ 三个脚本并行各跑一次 tenonrail-page-build --write，互相 rmrf 产品树 ⇒ 半截归档；
 *   ⑤ clean 报告 head 与 HEAD 强相等，报告入库那一笔就推进 HEAD ⇒ 结构上永远过期。
 *
 * 本守卫挂在**发版实物入口**和**构建写入点**上，无论走正规编排 deploy:ota-only
 * 还是裸调，都必须经过，因此绕不过去。
 *
 * 三道硬闸（跨进程持久化，不是编排内存计数）：
 *   A. 脏工作区：未提交产品件逐件点名 + 可执行修法，硬拦
 *   B. 熔断：同一 HEAD 连续失败 >= 3 次停轮（规范 §4.2-362-367 / 2026-10-03c）
 *   C. 并发互斥：同一时刻只允许一条发版链；并行裸调构建脚本一律拦
 *
 * 用法：
 *   node scripts/tenonrail-release-guard.cjs --check     只读体检（不写状态）
 *   node scripts/tenonrail-release-guard.cjs --reset     人工解除熔断（须先修完根因）
 *   node scripts/tenonrail-release-guard.cjs --settle-ok  确认整条链发版成功，清零计数
 *   publish-mobile-native-ota.cjs  → require(...).enter()       完整三闸
 *   sync-content-bundle.cjs        → require(...).enterBuild()  仅并发互斥
 *   tenonrail-page-build.cjs --write     → require(...).enterBuild()  仅并发互斥
 *
 * 链式调用：父脚本 spawn 子脚本时注入 TENONRAIL_RELEASE_CHILD=1，子调用直接放行
 * （父已持锁、已查脏件），避免 publish→sync→page-build 自己锁自己。
 * 构建脚本单独跑（重建镜像/构建锁）不带此变量，只检查「有没有发版链在跑」，
 * 不检查脏件——否则正常工作中的未提交产品件会把纯构建误拦。
 *
 * 状态放系统临时目录，不写仓库内任何共享件（不碰队列/交接/控制/锁/计数链）。
 * 僵锁自愈：持锁进程已死或超过 30 分钟自动回收，避免守卫自己变成新的卡死点。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
/* 状态文件可配（2026-11-11）：反证要篡改守卫状态来证明判据会红，
   但发版期间守卫正在用同一个文件——反证动它就等于跟真人抢方向盘，
   实测表现是「发版跑 qa_local 时 counterproof-all 必红，单独跑却全绿」。
   给一个环境变量逃生口：反证指到临时文件，与生产状态彻底隔离。 */
/* 2026-11-25b：STATE 原可指向任意路径——反证指到自己的临时文件是设计意图，
   但外部指到仓库内状态件就能清零熔断。限定到 os.tmpdir() 下的 tenonrail-guard-* /
   tenonrail-release-guard-state* 前缀，既留反证逃生口又不能指进仓库。 */
const STATE = (function () {
  const p = process.env.TENONRAIL_RELEASE_GUARD_STATE;
  const dflt = path.join(os.tmpdir(), 'tenonrail-release-guard-state.json');
  if (!p) return dflt;
  const abs = path.resolve(p);
  const inTmp = path.dirname(abs) === path.resolve(os.tmpdir());
  const named = /^tenonrail-(?:guard-|release-guard-state)/.test(path.basename(abs));
  return (inTmp && named) ? abs : dflt;
})();
const FUSE_LIMIT = 3;
const LOCK_STALE_MIN = 30;
const CHILD_ENV = 'TENONRAIL_RELEASE_CHILD';

/* 与 tenonrail-virus-clock.cjs 的 PRODUCT_RELS 同口径：这些目录下的未提交件＝产品改动。
   mobile/www/ 是构建产物、regression/ 与 docs/ 是读数/文档，都不算产品件。 */
/* 产品面改由 scripts/lib/tenonrail-product-surface.cjs 单一提供（2026-11-11）。
   原先这份列表漏了 download/share/legal/pay —— 它们是 DEPLOY_TREES 里真正会上线的目录，
   改它们等于改线上内容，却判成「没动产品」，于是常年挂着不提交。 */
const surface = require('./lib/tenonrail-product-surface.cjs');
const PRODUCT_PREFIXES = surface.PRODUCT_PREFIXES;
const PRODUCT_EXACT = surface.PRODUCT_EXACT;
/* 0 字节占位件不算产品改动。今晚 content/.gitkeep 被删未提交，一个空文件把整条
   发版链卡死（virus-clock 的 dirtyProd 非空），这是判据粒度过细，不是真产品改动。 */
const IGNORE_BASENAME = surface.IGNORE_BASENAME;

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return r && r.status === 0 ? String(r.stdout || '') : '';
}

function headSha() { return git(['rev-parse', 'HEAD']).trim(); }

function dirtyProductFiles() {
  const raw = git(['-c', 'core.quotepath=false', 'diff', '--name-only', 'HEAD'])
    + '\n' + git(['-c', 'core.quotepath=false', 'diff', '--name-only', '--cached']);
  const seen = {};
  return raw.split(/\r?\n/).map(function (s) {
    return s.trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
  }).filter(function (rel) {
    if (!rel || seen[rel]) return false;
    seen[rel] = true;
    const base = rel.split('/').pop();
    if (IGNORE_BASENAME.indexOf(base) >= 0) return false;
    if (rel.indexOf('mobile/www/') === 0) return false;
    if (PRODUCT_EXACT.indexOf(rel) >= 0) return true;
    return PRODUCT_PREFIXES.some(function (p) { return rel.indexOf(p) === 0; });
  });
}

/* 2026-11-25b（第四轮自查）：原实现裸 TENONRAIL_RELEASE_CHILD=1 就跳过脏件/熔断/并发三闸，
   外部随手设一个 env 即可废掉整条发版防线。现在要求父 PID 双钥匙：
   patchChildEnv 在 spawn 时注入 TENONRAIL_RELEASE_PARENT_PID=父进程 pid，子校验 ppid 一致。 */
function isChild() {
  if (String(process.env[CHILD_ENV] || '') !== '1') return false;
  const declared = String(process.env.TENONRAIL_RELEASE_PARENT_PID || '');
  if (!declared || !Number.isFinite(Number(declared))) return false;
  return Number(declared) === process.ppid && pidAlive(declared);
}

function readState() {
  try {
    const j = JSON.parse(fs.readFileSync(STATE, 'utf8'));
    if (j && j.version === 1 && j.attempts && typeof j.attempts === 'object') return j;
  } catch (e) { /* 首次运行或状态损坏：重建，不静默沿用 */ }
  return { version: 1, attempts: {}, active: null, note: '' };
}

function writeState(j) {
  try { fs.writeFileSync(STATE, JSON.stringify(j, null, 2) + '\n', 'utf8'); } catch (e) {
    console.error('[发版守卫] 警告：状态写不进 ' + STATE + '（' + e.message + '）—熔断将失效，须查临时目录权限');
  }
}

function pidAlive(pid) {
  if (!pid || !Number.isFinite(Number(pid))) return false;
  try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function activeLock(j, nowMs) {
  const a = j && j.active;
  if (!a || !a.pid) return null;
  const ageMin = (nowMs - Date.parse(a.at)) / 60000;
  if (!Number.isFinite(ageMin) || ageMin > LOCK_STALE_MIN) return null;
  if (!pidAlive(a.pid)) return null;
  return a;
}

function printDirty(list) {
  console.error('[发版守卫] 工作区有 ' + list.length + ' 件**未提交的产品改动**，禁止发版（先入库再发）：');
  list.forEach(function (f) { console.error('    - ' + f); });
  console.error('  修法（只准点名提交，禁 git add -A / git add .）：');
  console.error('    git commit --only ' + list.join(' ') + ' -m "发版前收口产品改动"');
  console.error('  提交后如发版时钟红，再跑：node scripts/tenonrail-virus-clock.cjs --bump');
  console.error('    （--bump 会写 regression/local/virus-stamp.txt，须同笔或更晚一笔入库）');
  console.error('  若其中只是被误删的占位件：git checkout -- <路径> 恢复，不要带进发版包。');
}

function printLock(lock) {
  console.error('[发版守卫] 已有发版链在跑（pid=' + lock.pid + ' head=' + String(lock.head || '').slice(0, 8)
    + ' at=' + lock.at + '），**禁止并行裸调**。');
  console.error('  并行调 page-build / sync-content / publish 会各自 rmrf 同一棵产品树，');
  console.error('  产物半截（今晚 01:15 归档只有 664B 就是这么来的）。等它结束再发。');
}

/** 只读体检：返回 { ok, reasons[] }，不写状态。 */
function check() {
  const j = readState();
  const h = headSha();
  const reasons = [];
  const dirty = dirtyProductFiles();
  if (dirty.length) reasons.push('dirty-product:' + dirty.length);
  const fuse = j.attempts[h];
  if (fuse && fuse.fail >= FUSE_LIMIT) reasons.push('fuse:' + fuse.fail);
  const lock = activeLock(j, Date.now());
  if (lock) reasons.push('active-lock:pid=' + lock.pid);
  return { ok: reasons.length === 0, reasons: reasons, dirty: dirty, head: h, fuse: fuse || null, lock: lock };
}

function noteFailure(j, h, reason, nowMs) {
  const rec = j.attempts[h] || { fail: 0, lastAt: '', lastReason: '' };
  rec.fail += 1;
  rec.lastAt = new Date(nowMs).toISOString();
  rec.lastReason = reason;
  j.attempts[h] = rec;
  writeState(j);
}

/**
 * 发版实物入口（publish-mobile-native-ota.cjs）。失败直接 process.exit(2) 硬拦，
 * 不留「重试就能过」的幻觉。成功后注册 process.on('exit') 释放锁 + 按退出码记账。
 */
function enter(script) {
  if (script) require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact(script, path.resolve(__dirname, '..'));
  if (isChild()) return true;

  /* 第 0 道：环境能力（2026-11-20 事故修复）
     发版是「大量写盘 ＋ 联网上传」的重活，**只准在正常环境跑**。
     受限环境（沙箱）实测单文件写 20~188 秒，publish 复制 785 个文件要几小时，
     链看起来像卡死——连续两轮被误判成「子进程崩了」。
     这一步排在脏件/熔断/互斥之前：链一步都还没跑，不合格就不进链。
     也**不计熔断尝试**——环境不合格不是「发版失败」，不该把熔断打满。 */
  try {
    require('./lib/tenonrail-env-capability.cjs').assertCapable({ root: path.resolve(__dirname, '..') });
  } catch (eCap) {
    console.error('[发版守卫] 环境不合格，拒绝进入发版链：');
    console.error('  ' + String((eCap && eCap.message) || eCap).replace(/\n/g, '\n  '));
    process.exit(3);
  }

  const j = readState();
  const nowMs = Date.now();
  const h = headSha();
  let blocked = false;

  const dirty = dirtyProductFiles();
  if (dirty.length) { printDirty(dirty); blocked = true; }

  const fuse = j.attempts[h];
  if (fuse && fuse.fail >= FUSE_LIMIT) {
    console.error('[发版守卫] 同一 HEAD ' + h.slice(0, 8) + ' 已连续 ' + fuse.fail
      + ' 次发版失败 ⇒ **熔断停轮**（规范 §4.2-362-367 / 2026-10-03c「同一闸同轮第 3 次熔断」）。');
    console.error('  禁止无脑重试：重跑同一条链不会改变结果，先修根因。');
    console.error('  最近一次失败：' + (fuse.lastAt || 'NA') + ' / ' + (fuse.lastReason || 'NA'));
    console.error('  修完根因后人工解除：node scripts/tenonrail-release-guard.cjs --reset');
    blocked = true;
  }

  const lock = activeLock(j, nowMs);
  if (lock) { printLock(lock); blocked = true; }

  if (blocked) {
    /* 拦下也算一次尝试：连红 3 次即熔断，避免「被拦→重试→被拦」无限循环 */
    noteFailure(j, h, dirty.length ? 'dirty-product' : (fuse && fuse.fail >= FUSE_LIMIT ? 'fuse' : 'parallel'), nowMs);
    process.exit(2);
  }

  /* 进入即记一次尝试。**publish 单独 exit 0 不等于发版成功**——今晚主窗裸调
     publish 每次都成功写出归档（.ota-history 五个版本），但 upload/verify 根本没跑，
     若按「publish 成功就清零」，熔断永远不触发，循环可以无限持续。
     只有整条链跑完（含上传+校验）才由编排调 markSuccess 清零。 */
  noteFailure(j, h, 'attempt', nowMs);
  j.active = { pid: process.pid, head: h, at: new Date(nowMs).toISOString() };
  writeState(j);

  process.on('exit', function () {
    let cur;
    try { cur = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { return; }
    if (cur.active && cur.active.pid === process.pid) cur.active = null;
    writeState(cur);                    /* 只释放锁，不动尝试计数 */
  });
  return true;
}

/** 整条发版链成功（编排 runPipeline 全绿）才调用：清掉该 HEAD 的连续尝试计数。 */
function markSuccess(head) {
  const h = String(head || headSha());
  const j = readState();
  delete j.attempts[h];
  writeState(j);
}

/**
 * 构建写入点（sync-content-bundle.cjs / tenonrail-page-build.cjs --write）。
 * 只做并发互斥，不查脏件、不计熔断——单独重建镜像时工作区有未提交产品件是正常的。
 */
function enterBuild() {
  if (isChild()) return true;
  const j = readState();
  const lock = activeLock(j, Date.now());
  if (lock) {
    printLock(lock);
    process.exit(2);
  }
  return true;
}

function reset() {
  const j = readState();
  j.attempts = {};
  j.active = null;
  j.note = '人工解除熔断 ' + new Date().toISOString();
  writeState(j);
  console.log('[发版守卫] 熔断已解除。注意：解除不等于修好，先确认脏件已入库、clean 报告已对齐。');
}

function main() {
  const args = process.argv.slice(2);
  if (args.indexOf('--reset') >= 0) return reset();
  if (args.indexOf('--enter') >= 0) return enter();
  if (args.indexOf('--enter-build') >= 0) return enterBuild();
  if (args.indexOf('--settle-ok') >= 0) {
    markSuccess();
    console.log('[发版守卫] 已确认整版发出，熔断计数归零。');
    return;
  }
  const r = check();
  console.log('[发版守卫] HEAD=' + r.head.slice(0, 8)
    + ' 未提交产品件=' + r.dirty.length
    + ' 同HEAD连续失败=' + (r.fuse ? r.fuse.fail : 0) + '/' + FUSE_LIMIT
    + ' 并发锁=' + (r.lock ? '占用(pid=' + r.lock.pid + ')' : '空闲'));
  r.dirty.forEach(function (f) { console.log('    - ' + f); });
  if (!r.ok) {
    console.log('[发版守卫] 判定：拦下（' + r.reasons.join('、') + '）');
    process.exitCode = 1;
  } else {
    console.log('[发版守卫] 判定：放行');
  }
}

module.exports = {
  FUSE_LIMIT: FUSE_LIMIT,
  LOCK_STALE_MIN: LOCK_STALE_MIN,
  CHILD_ENV: CHILD_ENV,
  STATE: STATE,
  dirtyProductFiles: dirtyProductFiles,
  activeLock: activeLock,
  check: check,
  enter: enter,
  enterBuild: enterBuild,
  markSuccess: markSuccess,
  reset: reset
};

if (require.main === module) main();
