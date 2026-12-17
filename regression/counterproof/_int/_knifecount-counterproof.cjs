#!/usr/bin/env node
'use strict';
/**
 * KNIFE-COUNT-READING 独立反证：「刀数」机器读数的三条口径 + 两条既有面。
 *
 * 原则：钉关系，不钉快照。
 *   - 起算点、目标值都从第一刀稿解析，代码里不许有 sha 或 10；
 *   - 「区间真的起作用」用两态对拍证明（前移变大／原位恰 7）；
 *   - 「只数首次入库」用「改已有锁」证明（不新增文件 ⇒ n 不变）；
 *   - 坏读数三态各自造出来，文案必须是 NA 且不含「0 把」。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CHAIN = 'scripts/tenonrail-review-chain.cjs';
const AUDIT = 'scripts/tenonrail-workflow-audit.cjs';
const PLAN = 'docs/wip/_drafts/三审三核问题链与效果读数-判据稿-2026-11-09.md';
const KPLAN = 'docs/wip/_drafts/KNIFE-COUNT-READING-刀数读数-判据稿-2026-11-09.md';

let total = 0, bad = 0;
function report(cond, name, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' ⇒ ' + String(detail).slice(0, 300) : '')); }
}
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };
const C = require(path.join(ROOT, CHAIN));
const A = require(path.join(ROOT, AUDIT));

/* ── 0. 稿面 ─────────────────────────────────────────────── */
const planMd = read(KPLAN);
report(/开刀父提交\s*=\s*HEAD[：:]\s*[0-9a-fA-F]{7,40}/.test(planMd), '甲刀稿带开刀父提交锚');
report(planMd.indexOf('NA(读数取不到，不写占位值)') >= 0, '稿写明坏读数写 NA 不写占位值');

/* ── 1. 三条口径：代码里不许有快照 ─────────────────────────── */
const chainSrc = read(CHAIN);
report(!/911fe90c/.test(chainSrc), 'chain.cjs 里没有硬编码起算点 sha（起算点必须从稿解析）',
  chainSrc.match(/.{0,20}911fe90c.{0,20}/));
report(!/target\s*=\s*10\b/.test(chainSrc), 'chain.cjs 里没有把目标写成常量 10');
report(/core\.quotepath=false/.test(chainSrc), 'chain.cjs 关掉了 core.quotepath（中文锁名不被引号包裹，实测踩过）');
report(/--diff-filter=A/.test(chainSrc), 'chain.cjs 用 --diff-filter=A 只数首次入库');

/* ── 2. 正读：7 把、目标 10、差 3 ───────────────────────── */
const kn = C.knifeCount();
report(kn.ok === true, 'knifeCount 现读 ok', JSON.stringify(kn));
/* 不钉具体条数：甲刀自己的 gap3 锁入库后，区间会把它算进去（7→8），钉死 7 必然红。
   改钉两条关系：① 至少含本支线七把；② 与同口径独立复算逐步一致。 */
report(kn.n >= 7, '刀数至少含本支线七把（第一刀、二～六刀、K37-a-1，甲刀自身入库后 +1）', 'got=' + kn.n);
report(kn.n === countFrom(kn.start).n, '刀数与同口径独立复算一致', 'kn=' + kn.n);
report(kn.target === 10, '目标从 §六 解析 = 10（不是硬编码）', 'got=' + kn.target);
report(String(kn.start).slice(0, 8) === '911fe90c', '起算点从稿解析 = 911fe90c', 'got=' + kn.start);

/* ── 3. 反证①：区间真的在起作用（两态对拍） ─────────────── */
function countIn(cwd, start) {
  const r = cp.spawnSync('git', ['-c', 'core.quotepath=false', 'log', '--diff-filter=A', '--name-only', '--format=',
    start + '..HEAD', '--', 'docs/wip/*-gap3.lock'], { cwd: cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) return { ok: false, n: -1 };
  const seen = Object.create(null);
  let n = 0;
  String(r.stdout || '').split('\n').forEach(function (l) {
    const f = l.trim().replace(/^"/, '').replace(/"$/, '');
    if (!f || f.indexOf('docs/wip/') !== 0 || seen[f]) return;
    seen[f] = 1; n += 1;
  });
  return { ok: true, n: n };
}
function countFrom(start) { return countIn(ROOT, start); }
const atStart = countFrom(kn.start);
report(atStart.n === kn.n, '反证①-a：起算点上独立复算与 knifeCount 一致', 'recomputed=' + atStart.n + ' kn=' + kn.n);
const first = cp.execFileSync('git', ['rev-list', '--max-parents=0', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')[0];
const atRoot = countFrom(first);
report(atRoot.ok && atRoot.n > atStart.n,
  '反证①-b：起算点前移到仓库首笔 ⇒ 刀数显著变大（区间真在过滤历史锁）',
  'root=' + atRoot.n + ' vs start=' + atStart.n);

/* ── 4. 反证②：--diff-filter=A 只数首次入库（改已有锁不加数） ── */
const WT = path.join(os.tmpdir(), 'kcr-wt-' + process.pid);
let wtOk = false;
try {
  cp.execFileSync('git', ['worktree', 'add', '--detach', WT, 'HEAD'], { cwd: ROOT, stdio: 'ignore' });
  wtOk = true;
} catch (e) { wtOk = false; }
if (wtOk) {
  try {
    const baseN = countIn(WT, kn.start).n;
    /* 夹具锁必须用**新名字**：若复用甲刀自己的锁名，writeFileSync 只是覆盖已有文件，
       --diff-filter=A 判成「修改」不是「新增」，n 不变（首跑就是这么红的）。 */
    const lockRel = 'docs/wip/FIXTURE-NEW-KNIFE-2026-11-09-gap3.lock';
    const lockAbs = path.join(WT, lockRel);
    fs.mkdirSync(path.dirname(lockAbs), { recursive: true });
    fs.writeFileSync(lockAbs, '3/3\nplan=x\n', 'utf8');
    cp.execFileSync('git', ['add', '--', lockRel], { cwd: WT, stdio: 'ignore' });
    cp.execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'fixture: new knife lock', '--', lockRel], { cwd: WT, stdio: 'ignore' });
    const afterAdd = countIn(WT, kn.start).n;
    /* 再改同一把锁（追加一行），不新增文件 */
    fs.appendFileSync(lockAbs, '# touched\n', 'utf8');
    cp.execFileSync('git', ['add', '--', lockRel], { cwd: WT, stdio: 'ignore' });
    cp.execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'fixture: touch same lock', '--', lockRel], { cwd: WT, stdio: 'ignore' });
    const afterTouch = countIn(WT, kn.start).n;
    report(afterAdd === baseN + 1, '反证②-a：新增一把锁 ⇒ 刀数 = 基线 + 1', 'base=' + baseN + ' after=' + afterAdd);
    report(afterTouch === afterAdd, '反证②-b：改同一把已有锁 ⇒ 刀数不变（--diff-filter=A 只认首次入库）',
      'touch=' + afterTouch + ' vs add=' + afterAdd);
  } finally {
    try { cp.execFileSync('git', ['worktree', 'remove', '--force', WT], { cwd: ROOT, stdio: 'ignore' }); } catch (e) { /* ignore */ }
  }
} else {
  report(false, '反证②：worktree 建立失败（环境问题，本条无法验证）');
}

/* ── 5. 反证③：坏读数三态写 NA，绝不写「0 把」 ──────────── */
const naLine = A.knifeCountLine({ ok: false, why: '第一刀判据稿取不到' });
report(/^NA\(读数取不到，不写占位值\)/.test(naLine) && naLine.indexOf('0 把') < 0,
  '反证③-a：knifeCountLine 坏态写 NA、不含「0 把」', naLine);
report(/^NA\(读数取不到，不写占位值\)/.test(A.knifeCountLine(null)), '反证③-b：null 也写 NA', A.knifeCountLine(null));

/* 真造「起算点不存在」：载入一份把 KNIFE_START_PLAN 指到临时稿的 chain.cjs */
const tmpPlan = path.join(os.tmpdir(), 'kcr-plan-' + process.pid + '.md');
fs.writeFileSync(tmpPlan, '开刀父提交 = HEAD：deadbeef\n\n## 六、验收\n\n下 10 把刀，缺陷降到 0。\n', 'utf8');
const patched = chainSrc.replace(/const KNIFE_START_PLAN = '[^']*';/, "const KNIFE_START_PLAN = " + JSON.stringify(tmpPlan) + ';');
const oldName = 'kcr-chain-' + process.pid;
const m = new Module(oldName, null);
m.filename = path.join(ROOT, CHAIN);
m.paths = Module._nodeModulePaths(path.dirname(m.filename));
m._compile(patched, m.filename);
const badCount = m.exports.knifeCount();
report(badCount.ok === false && String(badCount.why).indexOf('git log') >= 0,
  '反证③-c：起算点不存在 ⇒ ok=false 且 why 点名 git log（不返回 n=0 冒充）', JSON.stringify(badCount));
report(A.knifeCountLine(badCount).indexOf('0 把') < 0, '反证③-d：该坏态文案不含「0 把」', A.knifeCountLine(badCount));
try { fs.rmSync(tmpPlan, { force: true }); } catch (e) { /* ignore */ }

/* ── 6. 既有面：十四把锁 + 体检三数关系 ──────────────────── */
const KP = require(path.join(ROOT, 'scripts/lib/tenonrail-knife-process.cjs'));
const NAMES = [
  '三审三核问题链与效果读数-判据稿-2026-11-09',
  '三审三核改造-第二刀-挂接check-判据稿-2026-11-09',
  '三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09',
  '三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09',
  '三审三核改造-第五刀-体检A22效果读数-判据稿-2026-11-09',
  '三审三核改造-第六刀-主窗直做快稿对账改判-判据稿-2026-11-09',
  'K37-a-1-枢纽回边倒置-判据稿-2026-11-09'
];
let lockOk = 0, lockBad = [];
NAMES.forEach(function (n) {
  const p = 'docs/wip/_drafts/' + n + '.md';
  const md = read(p);
  const b = KP.planBlob(ROOT, p, md);
  ['gap3', 'check3'].forEach(function (k) {
    let ok = false;
    try { ok = KP.lockSatisfies(read('docs/wip/' + n + '-' + k + '.lock'), p, b, k); } catch (e) { ok = false; }
    if (ok) lockOk++; else lockBad.push(n.slice(0, 12) + '-' + k);
  });
});
report(lockOk === 14 && lockBad.length === 0, '十四把锁 lockSatisfies 14/14（本刀不动任何稿与锁）', JSON.stringify(lockBad));

const rep = cp.spawnSync(process.execPath, ['scripts/tenonrail-workflow-audit.cjs', '--report'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
const out = String(rep.stdout || '') + String(rep.stderr || '');
const cntRed = (out.match(/^\[RED\]/gm) || []).length;
const cntWarn = (out.match(/^\[WARN\]/gm) || []).length;
const cntSkip = (out.match(/^\[SKIP\]/gm) || []).length;
const sum = /\[体检\][^红]*红 (\d+) ／警 (\d+) ／跳 (\d+)/.exec(out);
report(!!sum && Number(sum[1]) === cntRed && Number(sum[2]) === cntWarn && Number(sum[3]) === cntSkip,
  '体检汇总三数与判定行逐类计数自洽（刀数行不入红绿）',
  'sum=' + (sum ? sum.slice(1).join('/') : 'NA') + ' lines=' + cntRed + '/' + cntWarn + '/' + cntSkip);
report((out.match(/^\[OK\] A22 刀数：/gm) || []).length === 1, 'A22 刀数恰好 1 行 [OK]');
report(!/^\[(WARN|RED|SKIP)\] A22 刀数/m.test(out), 'A22 刀数不产生 WARN/RED/SKIP（只报数）');
/* 三态都要认：未达标「差 N」／刚好「已达标」／超出「已达标（超 N 把）」。
   首版只认「差 N」，达标后必红——那是把「读数文案」钉死在某个阶段形态上。 */
report(/A22 刀数：\d+ 把（起算 911fe90c 之后首次入库的 gap3\.lock；§六 目标 \d+，(?:差 \d+|已达标(?:（超 \d+ 把）)?)）/.test(out),
  '刀数行文案三态齐全（差 N／已达标／已达标超 N 把，均含起算点与目标）', out.match(/A22 刀数：[^\n]*/));

console.log('[反证] ' + (bad ? '失败 ' + bad + ' 例' : '全绿') + '／共 ' + total + ' 例');
process.exit(bad ? 2 : 0);
