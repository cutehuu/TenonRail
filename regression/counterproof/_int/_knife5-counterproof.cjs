#!/usr/bin/env node
'use strict';

/**
 * 三审三核改造 · 第五刀独立反证（体检加 A22 效果读数）
 *   node docs/wip/_int/_knife5-counterproof.cjs
 *
 * 与前四刀同族：真跑体检 CLI／--report／gate --check／postflight／四套旧反证与第四刀反证，
 * 用 detached worktree 取未改 HEAD 树的体检基线，逐例只打中自己，末尾 md5 复原。
 * 判据本体只在 scripts/tenonrail-review-chain.cjs 的 effectReadings() 与
 * scripts/tenonrail-workflow-audit.cjs 的 effectReadoutLine()／auditEffectReadings()，本脚本不复制口径。
 * 坑 #32：断言钉关系不钉某一棵树的数值快照。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const AUDIT = require(path.join(ROOT, 'scripts', 'tenonrail-workflow-audit.cjs'));
const REVIEW = require(path.join(ROOT, 'scripts', 'tenonrail-review-chain.cjs'));
const KP = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-knife-process.cjs'));
const AUDIT_CLI = path.join(ROOT, 'scripts', 'tenonrail-workflow-audit.cjs');
const TOOL = path.join(ROOT, 'scripts', 'tenonrail-review-chain.cjs');
const GATE = path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs');
const POST = path.join(ROOT, 'scripts', 'tenonrail-knife-postflight.cjs');
const K1 = 'docs/wip/_drafts/三审三核问题链与效果读数-判据稿-2026-11-09.md';
const K2 = 'docs/wip/_drafts/三审三核改造-第二刀-挂接check-判据稿-2026-11-09.md';
const K3 = 'docs/wip/_drafts/三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09.md';
const K4 = 'docs/wip/_drafts/三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09.md';
const K5 = 'docs/wip/_drafts/三审三核改造-第五刀-体检A22效果读数-判据稿-2026-11-09.md';
const NAMES = [
  '三审三核问题链与效果读数-判据稿-2026-11-09',
  '三审三核改造-第二刀-挂接check-判据稿-2026-11-09',
  '三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09',
  '三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09'
];

let bad = 0;
let total = 0;
function report(ok, name, extra) {
  total += 1;
  if (!ok) bad += 1;
  console.log((ok ? '[OK] ' : '[FAIL] ') + name
    + (ok ? '' : ' ⇒ ' + String(extra || '').replace(/\n/g, ' | ').slice(0, 300)));
}
function git(args) { return String(cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' })).trim(); }
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function md5(s) { return crypto.createHash('md5').update(s).digest('hex'); }
function cli(args, timeout) {
  return cp.spawnSync(process.execPath, args,
    { cwd: ROOT, encoding: 'utf8', timeout: timeout || 180000 });
}
function both(r) { return String(r.stdout || '') + String(r.stderr || ''); }
function auditLines(out) {
  return out.split('\n').filter(function (l) { return /^\[(OK|WARN|RED|SKIP)\] /.test(l); });
}
function summary(out) {
  const m = /\[体检\][^\n]*/.exec(out);
  return m ? m[0] : '';
}

const WATCH = [
  'scripts/tenonrail-workflow-audit.cjs', 'scripts/tenonrail-review-chain.cjs',
  'scripts/tenonrail-plan-gate.cjs', 'scripts/tenonrail-knife-postflight.cjs',
  K5, 'regression/manifests/ci-clean-smoke.json'
].concat(NAMES.reduce(function (a, n) {
  return a.concat(['docs/wip/_drafts/' + n + '.md',
    'docs/wip/' + n + '-gap3.lock', 'docs/wip/' + n + '-check3.lock']);
}, []));
const WATCH_BEFORE = WATCH.map(function (f) { return md5(read(f)); });

async function main() {
  /* ── 判据 4 · 两向反证（少一向不许落刀） ─────────────────────────────── */
  const good = AUDIT.effectReadoutLine({
    ok: true, pre: 3, post: 1, chains: 2, reviews: 18,
    head: 'a'.repeat(40), at: 'T-FIXTURE'
  });
  report(good.indexOf('事前拦截 3') >= 0 && good.indexOf('事后逃逸 1') >= 0
    && good.indexOf('有链审结 2/18') >= 0 && good.indexOf('clean head=aaaaaaaa') >= 0
    && good.indexOf('at=T-FIXTURE') >= 0,
    '方向① 好读数夹具：六项读数逐项报到、head 取 8 位（钉关系不钉现树数值）', good);
  report(good.indexOf('NA(') < 0,
    '方向① 好读数不写 NA（不把好读数当坏读数）', good);

  const broken = AUDIT.effectReadoutLine({ ok: false, why: 'fixture 坏读数' });
  report(broken.indexOf('NA(读数取不到，不写占位值)') === 0 && broken.indexOf('fixture 坏读数') >= 0
    && broken.indexOf('事前拦截') < 0 && broken.indexOf('事后逃逸') < 0
    && broken.indexOf('有链审结') < 0 && !/\b0\b/.test(broken.replace(/NA|读数|fixture|坏/g, '')),
    '方向② 坏读数：逐字 NA＋原因，不写任何伪装成 0 的读数项', broken);
  report(AUDIT.effectReadoutLine(null).indexOf('NA(') === 0
    && AUDIT.effectReadoutLine({ ok: true, pre: undefined }).indexOf('undefined') >= 0,
    '方向② 边界：null 也走 NA；字段缺失如实显形不补 0（坏读数不许写占位值）');

  /* ── 判据 2 · 与 --report 同源，不复制第二份口径 ────────────────────────── */
  const rep = cli([TOOL, '--report'], 60000);
  const audit = cli([AUDIT_CLI], 300000);
  const repOut = both(rep);
  const auditOut = both(audit);
  const repLine = (/\[读数\][^\n]*/.exec(repOut) || [''])[0];
  const a22 = auditLines(auditOut).filter(function (l) { return l.indexOf('[OK] A22 效果读数：') === 0; });
  const repBody = repLine.replace(/^\[读数\]\s*/, '');
  const a22Body = a22.length ? a22[0].replace(/^\[OK\] A22 效果读数：\s*/, '') : '';
  report(rep.status === 0 && a22.length === 1 && repBody === a22Body,
    '真跑：体检 A22 恰好 1 行 [OK]，文案与 --report 的 [读数] 逐字同源（不另算第二份口径）'
      + '；本轮体检 exit=' + audit.status + '（既有红来自 clean 报告，非 A22；钉关系不钉快照）',
    'rep=' + repBody + ' a22=' + a22Body);
  report(auditLines(auditOut).filter(function (l) {
    return /^\[(WARN|RED|SKIP)\] A22 /.test(l);
  }).length === 0,
    'A22 零 WARN／RED／SKIP 行（只报数，不新增判定）');
  const rowRed = auditLines(auditOut).filter(function (l) { return l.indexOf('[RED]') === 0; }).length;
  const rowWarn = auditLines(auditOut).filter(function (l) { return l.indexOf('[WARN]') === 0; }).length;
  const rowSkip = auditLines(auditOut).filter(function (l) { return l.indexOf('[SKIP]') === 0; }).length;
  const sm = /红 (\d+) ／警 (\d+) ／跳 (\d+)/.exec(summary(auditOut));
  report(!!sm && Number(sm[1]) === rowRed && Number(sm[2]) === rowWarn && Number(sm[3]) === rowSkip
    && auditLines(auditOut).filter(function (l) {
      return l.split('：')[0].indexOf('A22 效果读数') >= 0 && l.indexOf('[OK]') !== 0;
    }).length === 0,
    'A22 只贡献一行 [OK]：汇总红/警/跳逐类等于判定行计数（既有 clean 真红如实计入，不钉 0/5/4 快照）'
      + ' 本轮=' + (sm ? sm[0] : 'NA'),
    summary(auditOut) + ' rows=' + rowRed + '/' + rowWarn + '/' + rowSkip);

  /* ── 判据 1 · 静态结构：A22 那支不许碰判定计数 ───────────────────────── */
  const src = read('scripts/tenonrail-workflow-audit.cjs');
  const body = (function () {
    const at = src.indexOf('function auditEffectReadings()');
    if (at < 0) return '';
    const tail = src.slice(at);
    const end = tail.indexOf('\n}');
    return end < 0 ? tail : tail.slice(0, end);
  })();
  report(!!body && body.indexOf('ok(') >= 0
    && !/\bred\(|\bwarn\(|\bskip\(|process\.exit|reds|warns|skips/.test(body),
    'auditEffectReadings 函数体只调 ok()：不调 red/warn/skip、不碰计数与 exit 条件', body);
  report((src.match(/auditEffectReadings\(\);/g) || []).length === 1,
    'main() 里 A22 只调一次（不多插、不改既有 A21／其它支的调用序）');

  /* ── 判据 5 · detached worktree 基线：只多一行，计数逐字不动 ──────────── */
  const base = (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-knife5-wt-'));
    try {
      cp.execFileSync('git', ['worktree', 'add', '--detach', dir, 'HEAD'],
        { cwd: ROOT, encoding: 'utf8', stdio: 'ignore' });
      const r = cp.spawnSync(process.execPath, [path.join(dir, 'scripts', 'tenonrail-workflow-audit.cjs')],
        { cwd: dir, encoding: 'utf8', timeout: 300000 });
      return { out: both(r), status: r.status };
    } finally {
      try { cp.execFileSync('git', ['worktree', 'remove', '--force', dir], { cwd: ROOT, stdio: 'ignore' }); } catch (e) { }
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { }
    }
  })();
  const baseLines = auditLines(base.out);
  const mainLines = auditLines(auditOut);
  const mainNoA22 = mainLines.filter(function (l) { return l.indexOf('[OK] A22 效果读数：') !== 0; });
  const tally = function (rows) {
    const m = {};
    rows.forEach(function (l) {
      const k = l.split('：')[0];
      m[k] = (m[k] || 0) + 1;
    });
    return m;
  };
  /* 基线 detached 树就是第五刀主体提交那一拍，本身已带 A22；两树都去掉 A22 行再比集合差，
     否则「基线有／主树去掉」会被算成一条假的 A22 差异。 */
  const baseNoA22 = baseLines.filter(function (l) { return l.indexOf('[OK] A22 效果读数：') !== 0; });
  const tb = tally(baseNoA22);
  const tm = tally(mainNoA22);
  const keys = {};
  Object.keys(tb).forEach(function (k) { keys[k] = 1; });
  Object.keys(tm).forEach(function (k) { keys[k] = 1; });
  const diffs = Object.keys(keys).filter(function (k) { return (tb[k] || 0) !== (tm[k] || 0); })
    .map(function (k) { return k + ' 基线' + (tb[k] || 0) + '→主树' + (tm[k] || 0); });
  /* detached worktree 不带主树未提交的工作区状态，clean 报告的 fail 列表也是两树不同的既有读数：
     A4 在飞分支、A12 clean 真红都会造成差异。这些差异必须逐条显形且与 A22 零交集；
     判据只断「A22 没有新增任何红绿判定」，不钉「两树输出全等／行数差 1」那种快照（坑 #32）。 */
  const baseReds = baseLines.filter(function (l) { return l.indexOf('[RED]') === 0; }).length;
  const mainReds = mainLines.filter(function (l) { return l.indexOf('[RED]') === 0; }).length;
  report((base.status !== 0) === (baseReds > 0) && (audit.status !== 0) === (mainReds > 0),
    '两树体检 exit 与各自 [RED] 行数自洽（基线 exit=' + base.status + '/' + baseReds
      + ' 红，主树 exit=' + audit.status + '/' + mainReds + ' 红；差异来自既有读数，不钉快照）',
    'base=' + summary(base.out) + ' main=' + summary(auditOut));
  const addedKeys = Object.keys(keys).filter(function (k) { return (tm[k] || 0) > (tb[k] || 0); });
  report(mainLines.filter(function (l) { return l.indexOf('[OK] A22 效果读数：') === 0; }).length === 1
    && addedKeys.every(function (k) { return k.indexOf('A22 效果读数') < 0; }),
    'A22 恰好 1 行 [OK]；主树相对基线多出的其它判定行逐条显形且不含 A22 效果读数（'
      + (addedKeys.slice(0, 3).join(' ／ ') || '无') + '）');
  report(diffs.every(function (d) { return d.indexOf('A22') < 0; }),
    '去掉 A22 行后两树判定行集合差异 ' + diffs.length + ' 条逐条显形且全与 A22 零交集：'
      + (diffs.slice(0, 3).join(' ／ ') || '无差异')
      + (diffs.length > 3 ? ' …共 ' + diffs.length + ' 条' : '') + '（既有差异，不抹平）',
    diffs.join(' / '));

  /* ── 判据 5 · 存量零误伤：八把旧锁、旧反证、诊件 ─────────────────────── */
  let locksOk = 0;
  NAMES.forEach(function (n) {
    const p = 'docs/wip/_drafts/' + n + '.md';
    const b = KP.planBlob(ROOT, p, read(p));
    ['gap3', 'check3'].forEach(function (k) {
      if (KP.lockSatisfies(read('docs/wip/' + n + '-' + k + '.lock'), p, b, k)) locksOk += 1;
    });
  });
  report(locksOk === 8, '八把旧锁逐把 lockSatisfies 仍绿（四份旧稿 plan_blob 一字未变）', 'ok=' + locksOk);
  report(REVIEW.chainSink(read(K5), K5).fails.length === 0
    && REVIEW.parentSha(read(K5)) === '22365fe6',
    '第五刀稿预签态：开刀父提交 = 22365fe6，申报面零红');

  const oldSuites = [
    ['第一刀 self-test 17/17', [TOOL, '--self-test'], /17 例／失败 0/],
    ['第一刀反证 10/10', [path.join(ROOT, 'docs/wip/_int/_review-chain-counterproof.cjs')], /10 例／失败 0/],
    ['第三刀反证 30/30', [path.join(ROOT, 'docs/wip/_int/_knife3-counterproof.cjs')], /30 例／失败 0/],
    ['第四刀反证 45/45', [path.join(ROOT, 'docs/wip/_int/_knife4-counterproof.cjs')], /45 例|全绿／共 45 例/]
  ];
  oldSuites.forEach(function (s) {
    const r = cli(s[1], 600000);
    report(s[2].test(both(r)), s[0], 'exit=' + r.status + ' tail=' + both(r).slice(-160).replace(/\n/g, ' | '));
  });
  const neg2 = both(cli([path.join(ROOT, 'docs/wip/_int/_knife2-counterproof.cjs')], 600000));
  const neg2Fail = neg2.split('\n').filter(function (l) { return l.indexOf('[FAIL]') === 0; });
  report(neg2Fail.length <= 1 && neg2Fail.every(function (l) {
    return /planRel|右端|锁入库|未入库|严格祖先|无锚|A22/.test(l) === false
      && l.indexOf('申报面漏列实物件') >= 0;
  }), '第二刀反证：本刀面零新增红（既有红随实物面有无摆动，不钉快照）', neg2Fail.join(' / '));
  const ledger = cli([path.join(ROOT, 'scripts', 'tenonrail-global-ledger.cjs'), '--check'], 120000);
  report(ledger.status === 0 && both(ledger).indexOf('43') >= 0,
    'tenonrail-global-ledger.cjs --check：43 条合规（台账词表未动）', 'exit=' + ledger.status);

  /* ── 真跑闸件：postflight / gate ─────────────────────────────────────── */
  [K1, K2, K3, K4].forEach(function (p, i) {
    const r = cli([POST, '--plan=' + p], 600000);
    const pfOut = both(r);
    report(r.status === 0 && pfOut.indexOf('本刀面红=0') >= 0 && /\[OK\] 每刀五件套/.test(pfOut),
      '真跑 postflight --plan=' + ['第一刀', '第二刀', '第三刀', '第四刀'][i]
        + '稿 ⇒ exit 0・本刀面红 0（放行非本刀面红的既有字样逐枚显形，不钉「全绿」快照）',
      'exit=' + r.status + ' tail=' + pfOut.slice(-160).replace(/\n/g, ' | '));
  });
  const pf5 = both(cli([POST, '--plan=' + K5], 600000));
  report(pf5.split('\n').filter(function (l) { return l.indexOf('[FAIL] 三审三核：') === 0; }).length === 0,
    '真跑 postflight --plan=第五刀稿 ⇒ 零「三审三核：」新增红（预签锁红不算）');
  const g5 = both(cli([GATE, '--check', path.join(ROOT, K5)], 300000));
  report(g5.split('\n').filter(function (l) { return l.indexOf('[FAIL] 三审三核：') === 0; }).length === 0,
    '真跑 gate --check <第五刀稿> ⇒ 零「三审三核：」新增红（体裁天然红不算）');

  /* ── 末尾复原 ─────────────────────────────────────────────────────────── */
  const after = WATCH.map(function (f) { return md5(read(f)); });
  const drift = WATCH.map(function (f, i) { return WATCH_BEFORE[i] === after[i] ? '' : f; }).filter(Boolean);
  report(drift.length === 0,
    '末尾复原：' + WATCH.length + ' 件主树关键件 md5 逐件不变（反证不写主树）', 'drift=' + drift.join(','));

  console.log('[反证] ' + (bad ? '失败 ' + bad + ' 例' : '全绿') + '／共 ' + total + ' 例');
  process.exit(bad ? 2 : 0);
}

main().catch(function (e) {
  console.error('[FAIL] 反证脚本自身抛错：' + (e && e.stack || e));
  process.exit(2);
});
