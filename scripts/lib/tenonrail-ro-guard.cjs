/**
 * 鲁班锁 · 只读哨兵（2026-11-30 主人令：产品件/机器件全程只读，禁手写）
 *
 * 背景：手写是本仓万恶之源——手写件无账 → 出身闸/时钟/幽灵 suite 一道接一道红 →
 * 只能 --no-verify 绕过 → 更多无账件。事后闸拦不住手写，只有"文件系统不让写"才禁死。
 *
 * 机制：受保护目录（content/api/includes/mobile/scripts/regression）的文件设 444、目录设 555。
 * 任何 fs.writeFileSync 撞到 EPERM/EACCES 时，只有**受控产出端**（require 了本模块的机器）
 * 会自动临时解锁→写→恢复只读；没 require 本模块的手写路径（agent 的 Edit/Write 工具、
 * 裸 node 脚本）直接吃 EPERM 失败。
 *
 * 用法（机器入口文件顶部一行）：
 *   require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
 * install 打幂等标，重复调用无副作用；只包装当前 Node 进程的 fs.writeFileSync。
 *
 * 边界：只解锁"受保护路径下已存在的只读文件"；新建文件（目录 555 挡住）不由本模块解，
 * 产出端要新建走 tenonrail-machine-edit 的 create 流程（它会 chmod 目录）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
/* 2026-11-30 构建产物补：.build/ 与 app/ 下的 B/C 镜像从 content 复制时继承 444，
   但 .build/app 不在源码保护目录里——guard 的 isProtected 判不到就拒绝解锁 ⇒
   page-build 写 .build/index.html 反复 EPERM。它们是受保护目录的派生镜像，
   真源 content 仍锁着，派生镜像必须可写 ⇒ 纳入 PROTECTED。 */
/* 2026-11-30 施工稿锁定配套：格位表点名的施工稿(.md)已纳入物理锁，
   写稿机/落刀机等受控工具写它时需 guard 自动解锁 ⇒ docs 纳入 PROTECTED。
   注意：docs 下其他文档不受物理锁，guard 只对实际 EPERM 的文件解锁，不影响它们。 */
const PROTECTED = ['content', 'api', 'includes', 'mobile', 'scripts', 'regression', 'tools', '.build', 'app', 'docs'];
const INSTALLED = Symbol.for('sdy.roGuard.installed');

/* append-only 流水账（中控回执/写账/工单/报告）：机器每步都要追加，锁 444 会让回执 EPERM；
   由账本模块自己管一致性，不进物理锁的写后锁444。12-03 实证。 */
const APPEND_ONLY = ['docs/_机器账本/', 'docs/wip/_delivered/', 'docs/wip/_repair/'];

function isProtected(abs) {
  const rel = path.relative(ROOT, path.resolve(abs)).replace(/\\/g, '/');
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  if (APPEND_ONLY.some(function (p) { return rel.indexOf(p) === 0; })) return false;
  return PROTECTED.some(function (p) { return rel === p || rel.indexOf(p + '/') === 0; });
}

function install(mod, who) {
  /* 2026-12-18 主人令根治：任意 .tmp/*.cjs require 本件 install() 即得 444 解锁通行证，
     写完自动锁回不留痕——闸在提交侧永远追不到。根治：install 校验调用者须 scripts/ 在册，
     临时脚本/系统临时目录直接拒，写 444 仍 EPERM。产生端堵口，不靠事后追。 */
  const caller = String(who || '').replace(/\\/g, '/');
  if (!caller) throw new Error('[ro-guard] 拒：install 必须点名调用者 who');
  const relCaller = path.relative(ROOT, path.resolve(caller)).replace(/\\/g, '/');
  if (path.isAbsolute(relCaller) || relCaller.indexOf('..') === 0 || relCaller.indexOf('scripts/') !== 0) {
    throw new Error('[ro-guard] 拒：调用者不在册（须 scripts/ 下受控产出端）：' + relCaller);
  }
  if (mod && mod[INSTALLED]) return false;
  if (mod) mod[INSTALLED] = true;
  const orig = fs.writeFileSync;
  if (orig[INSTALLED]) return false;
  function guarded(file, data, opts) {
    /* 2026-12-03 主人令：破窗自愈——受保护文件若已被解锁成可写(666)，
       正常写入不会触发 EPERM，旧逻辑就不恢复，锁永久丢失（我今晚把6个核心件写成666）。
       正解：受控产出端写受保护文件时，写后无条件锁回 444，不依赖触发过 EPERM。 */
    let wasUnlocked = false;
    try {
      if (isProtected(file)) wasUnlocked = !!(fs.statSync(file).mode & 0o222);
    } catch (eStat0) { /* 新建文件不在此管 */ }
    try {
      const r = orig.call(fs, file, data, opts);
      if (wasUnlocked) { try { fs.chmodSync(file, 0o444); } catch (eHeal) {} }
      return r;
    } catch (e) {
      if ((e && (e.code === 'EPERM' || e.code === 'EACCES')) && isProtected(file)) {
        /* 只解锁已存在的只读文件；新建/其他错误照原样抛，不掩盖真问题 */
        let mode = null;
        try { mode = fs.statSync(file).mode; } catch (eStat) { throw e; }
        try {
          fs.chmodSync(file, 0o644);
          const r = orig.call(fs, file, data, opts);
          fs.chmodSync(file, mode & 0o777);   /* 恢复原权限（一般 444） */
          return r;
        } catch (e2) {
          try { fs.chmodSync(file, mode & 0o777); } catch (eRestore) { /* 尽力恢复 */ }
          throw e2;
        }
      }
      throw e;
    }
  }
  guarded[INSTALLED] = true;
  fs.writeFileSync = guarded;

  /* 2026-11-30 补：copyFileSync 也要解锁。构建镜像用 copyTree→copyFileSync 从 content 复制，
     目标若继承 444（或源本身 444）会撞 EPERM，而旧 guard 只 patch writeFileSync ⇒
     派生笔闸重生成 page-build.json 时反复失败。同一套 EPERM→解锁→写→恢复逻辑。 */
  const origCopy = fs.copyFileSync;
  function guardedCopy(src, dest, flags) {
    try {
      return origCopy.call(fs, src, dest, flags);
    } catch (e) {
      if ((e && (e.code === 'EPERM' || e.code === 'EACCES')) && isProtected(dest)) {
        try {
          fs.chmodSync(dest, 0o644);
          const r = origCopy.call(fs, src, dest, flags);
          /* copy 的目标权限应跟源走，不强行恢复 444（目标是派生镜像，可写） */
          return r;
        } catch (e2) { throw e2; }
      }
      throw e;
    }
  }
  guardedCopy[INSTALLED] = true;
  fs.copyFileSync = guardedCopy;
  return true;
}

/** 给外部工具主动解锁一个路径（新建文件/目录操作时用），返回还原函数 */
function unlockSync(file) {
  const had = fs.existsSync(file);
  let old = null;
  if (had) old = fs.statSync(file).mode & 0o777;
  try { fs.chmodSync(file, 0o644); } catch (e) { /* 不存在就跳过 */ }
  return function relock() {
    try { if (had && old != null) fs.chmodSync(file, old); } catch (e) { /* 尽力 */ }
  };
}

module.exports = { install: install, unlockSync: unlockSync, isProtected: isProtected, ROOT: ROOT, PROTECTED: PROTECTED };

/* 2026-11-30 preload 模式：经 NODE_OPTIONS=--require 本文件预加载时自动装哨兵。
   这是"受控进程"标记——只有中控台派发时才设这个 NODE_OPTIONS；agent 的 Edit/裸 node 没有，
   所以它们写受保护文件吃 EPERM。受控进程内任何 fs.writeFileSync 自动解锁写后恢复。 */
if (process.env.TENONRAIL_RO_GUARD_PRELOAD === '1') install(null, __filename);

/* probe */

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   断言用本件真实语义（含反向自证）；边界诚实：只覆盖下面这些纯函数，不覆盖实际落盘/锁定副作用。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  ck('isProtected：content 受保护', isProtected(path.join(ROOT, 'content', 'a.js')) === true);
  ck('isProtected：scripts 受保护', isProtected(path.join(ROOT, 'scripts', 'lib', 'x.cjs')) === true);
  ck('isProtected：append-only 流水账不受保护', isProtected(path.join(ROOT, 'docs', 'wip', '_delivered', 'x.md')) === false);
  ck('isProtected：仓内非保护目录判假', isProtected(path.join(ROOT, 'tmp', 'x.txt')) === false);
  ck('isProtected：仓外路径判假（不越界）', isProtected(path.resolve(ROOT, '..', 'outside.txt')) === false);
  ck('反向自证：受保护与不受保护结果不同', isProtected(path.join(ROOT, 'content', 'a.js')) !== isProtected(path.join(ROOT, 'tmp', 'a.js')));
  ck('PROTECTED 常量至少含 scripts 与 regression', PROTECTED.indexOf('scripts') >= 0 && PROTECTED.indexOf('regression') >= 0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
