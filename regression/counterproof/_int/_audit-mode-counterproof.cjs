#!/usr/bin/env node
'use strict';

/* 运行模式（A0）的反证：`node docs/wip/_int/_audit-mode-counterproof.cjs`
 *
 * 要证的不是「主窗直做时这四条绿了」，而是**绿的来源只有那一份声明**：
 *   ① 删件 ⇒ 四条红原样回来（SKIP 不是「判据被删」）；
 *   ② 模式值拼错 ⇒ 落回严判（拼错不能变成放行）；
 *   ③ 声明件多带一个 skip 键 ⇒ 整件失效、落回严判（跳过名单不能从件里来）；
 *   ④ 少一个必需键 ⇒ 落回严判（口径要件缺一件就不认）；
 *   ⑤ 显式写 managed ⇒ 四条红（托管模式没被改坏）；
 *   ⑥ 声明过久 ⇒ 只出 WARN 不静默（永久化的入口必须每轮露头）。
 *
 * 每条用例只改声明件一个维度，判据本体全程不动。
 * 声明件是被 git 跟踪的真件：脚本先备份、finally 复原、末了按 md5 核一遍，
 * 中途崩了也只会停在「严判」那一边（红），不会留下假绿。 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const REL = path.join('docs', 'wip', '_运行模式.json');
const ABS = path.join(ROOT, REL);
const AUDIT = path.join(ROOT, 'scripts', 'tenonrail-workflow-audit.cjs');

const has = fs.existsSync(ABS);
const ORIG = has ? fs.readFileSync(ABS) : null;
const md5 = function (b) { return crypto.createHash('md5').update(b).digest('hex'); };

function runAudit() {
  const r = cp.spawnSync(process.execPath, [AUDIT], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const red = [];
  const skip = [];
  let warnMode = false;
  out.split('\n').forEach(function (l) {
    const m = l.match(/^\[(RED|SKIP)\] (\S+)/);
    if (m) { (m[1] === 'RED' ? red : skip).push(m[2]); return; }
    if (/^\[WARN\] A0 /.test(l)) warnMode = true;
  });
  const uniq = function (a) { return Array.from(new Set(a)).sort(); };
  return { red: uniq(red), skip: uniq(skip), warnMode: warnMode, code: r.status };
}

/** 把声明件写成给定内容（null = 删件）；复原由下面的 restore() 统一负责 */
function writeMode(obj) {
  if (obj === null) { try { fs.unlinkSync(ABS); } catch (e) { /* 本就不在 */ } return; }
  fs.writeFileSync(ABS, JSON.stringify(obj, null, 2) + '\n');
}

/* 复原必须是幂等的，而且**被信号打断时也要跑**：
   09:4x 那次真被打断过——Bash 默认 120s 超时把这脚本 SIGTERM 掉，留下第 5 例的残缺声明件
   （少 reason ⇒ 落回严判 ⇒ 四条红）。那次是**向红失败**（不是假绿），但不复原就得人工收拾。
   所以 exit/SIGINT/SIGTERM 三处都挂，靠 restored 标志防重入。 */
let restored = false;
function restore() {
  if (restored) return;
  restored = true;
  try {
    writeMode(null);
    if (ORIG) fs.writeFileSync(ABS, ORIG);
    else if (fs.existsSync(ABS)) fs.unlinkSync(ABS);
  } catch (e) {
    process.stderr.write('[复原失败] ' + (e && e.message) + '\n');
  }
}
process.on('exit', restore);
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(function (sig) {
  process.on(sig, function () {
    restore();
    process.stdout.write('\n[中断] 收到 ' + sig + '，声明件已复原\n');
    process.exit(2);
  });
});
function mode(m, extra) {
  const base = {
    mode: m,
    since: '2026-11-08T22:25',
    reason: '反证用例（临时写入，跑完复原）'
  };
  Object.keys(extra || {}).forEach(function (k) { base[k] = extra[k]; });
  return base;
}

const CASES = [
  {
    name: '现网声明 main-window-direct',
    file: mode('main-window-direct'),
    want: { red: [], skip: ['A1', 'A16'], code: 0, warnMode: false },
    note: '基线：四条改判不适用，红面归零，退出码 0'
  },
  {
    name: '删掉声明件（落回默认）',
    file: null,
    want: { red: ['A1', 'A16'], skip: [], code: 2, warnMode: false },
    note: '**这一例是整件事的底线**：文件不在 ⇒ 四条红原样回来，说明 SKIP 来自声明、不是判据被摘'
  },
  {
    name: '模式值拼错（main-window-directt）',
    file: mode('main-window-directt'),
    want: { red: ['A1', 'A16'], skip: [], code: 2, warnMode: false },
    note: '拼错落回严判，不许因为「差一点就对上」而放过'
  },
  {
    name: '声明件多带 skip 键（想把 A13/A14 也跳掉）',
    file: mode('main-window-direct', { skip: ['A13', 'A14', 'A10'] }),
    want: { red: ['A1', 'A16'], skip: [], code: 2, warnMode: false },
    note: '键集必须恰好三键：多一个键整件失效 ⇒ 跳过名单不能从件里来'
  },
  {
    name: '声明件少一个必需键（去掉 reason）',
    file: { mode: 'main-window-direct', since: '2026-11-08T22:25' },
    want: { red: ['A1', 'A16'], skip: [], code: 2, warnMode: false },
    note: '没写理由的模式不认——模式必须带日期与理由才成立'
  },
  {
    name: '显式声明 managed',
    file: mode('managed'),
    want: { red: ['A1', 'A16'], skip: [], code: 2, warnMode: false },
    note: '托管模式下四条照红：模式层没把原判据改坏'
  },
  {
    name: '声明已过 30 天（since 很旧）',
    file: mode('main-window-direct', { since: '2026-10-09T09:00' }),
    want: { red: [], skip: ['A1', 'A16'], code: 0, warnMode: true },
    note: '过久只出 WARN 不静默：永久化入口每轮露头，但不抢红位'
  }
];

function show(a) { return a.length ? a.join(',') : '—'; }

let passN = 0;
let badN = 0;
console.log('=== 运行模式（A0）反证：' + CASES.length + ' 例（每例跑一遍完整体检，约 30s／例） ===\n');

try {
  CASES.forEach(function (c, i) {
    /* 先打「开始」，中途被打断也能看出停在哪一例（早前死在第一例，输出全空，白等一轮） */
    process.stdout.write('[' + (i + 1) + '/' + CASES.length + '] 跑：' + c.name + ' … ');
    writeMode(c.file);
    const got = runAudit();
    const okRed = show(got.red) === show(c.want.red);
    const okSkip = show(got.skip) === show(c.want.skip);
    const okCode = got.code === c.want.code;
    const okWarn = got.warnMode === c.want.warnMode;
    const ok = okRed && okSkip && okCode && okWarn;
    if (ok) passN += 1; else badN += 1;
    process.stdout.write(ok ? 'OK\n' : 'FAIL\n');
    console.log('      实得 红=' + show(got.red) + ' 跳=' + show(got.skip) + ' exit=' + got.code + ' 模式告警=' + got.warnMode);
    console.log('      期望 红=' + show(c.want.red) + ' 跳=' + show(c.want.skip) + ' exit=' + c.want.code + ' 模式告警=' + c.want.warnMode);
    if (!ok) {
      if (!okRed) console.log('      ← 红面不符');
      if (!okSkip) console.log('      ← 跳过面不符');
      if (!okCode) console.log('      ← 退出码不符');
      if (!okWarn) console.log('      ← 模式告警不符');
    }
    console.log('      说明：' + c.note + '\n');
  });
} finally {
  restore();
  const now = fs.existsSync(ABS) ? fs.readFileSync(ABS) : null;
  const same = (ORIG === null && now === null) || (ORIG !== null && now !== null && md5(ORIG) === md5(now));
  console.log('声明件复原：' + (same ? '字节级一致（md5 ' + (ORIG ? md5(ORIG).slice(0, 8) : '无原件') + '）' : '**不一致，请人工核对**'));
  if (!same) badN += 1;
}

console.log('\n[汇总] ' + passN + '/' + CASES.length + ' 通过' + (badN ? '，' + badN + ' 例异常' : ''));
process.exit(badN ? 1 : 0);
