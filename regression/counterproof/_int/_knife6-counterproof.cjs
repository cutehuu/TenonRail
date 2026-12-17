#!/usr/bin/env node
'use strict';

/* 三审三核改造 · 第六刀独立反证（主窗直做下的快稿对账改判）
 *   node docs/wip/_int/_knife6-counterproof.cjs
 *
 * 要证的不是「改判态下这稿绿了」，而是四件事：
 *   ① 只解红、不加红：queueProof 命中的存量稿，改前改后 fast/fails/proof 逐字相同；
 *   ② 只在「queueProof 不成立」那一条红上改判，登记行必须机器核（节内/行首/id 逐字一致）；
 *   ③ 四条边界照抄 A0：删件/加键/拼错/空值/非对象/切回 managed 一律落回严判，红原样回来；
 *   ④ 判据本体照跑、读数照打：proof 恒为 queueProof 结果，红文案点名队列读数。
 *
 * 改前实现从开刀父提交 1aa35a90 取源码，用 Module._compile 载入，不用 HEAD（HEAD 会前移）。
 * 声明件 docs/wip/_运行模式.json 是被 git 跟踪的真件：脚本先备份、finally 复原、挂三种信号，
 * 末尾按 md5 核一遍；中途崩了只会停在「严判」那一边（红），不会留下假绿。
 * 坑 #32：断言钉关系不钉某一棵树的数值快照（clean 既有红 ota-oss 会随报告变化）。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PARENT = '1aa35a90';
const LANE_REL = 'scripts/lib/tenonrail-plan-fast-lane.cjs';
const MODE_REL = 'docs/wip/_运行模式.json';
const K6 = 'docs/wip/_drafts/三审三核改造-第六刀-主窗直做快稿对账改判-判据稿-2026-11-09.md';
const N6 = '三审三核改造-第六刀-主窗直做快稿对账改判-判据稿-2026-11-09';
const K1 = 'docs/wip/_drafts/三审三核问题链与效果读数-判据稿-2026-11-09.md';
const K2 = 'docs/wip/_drafts/三审三核改造-第二刀-挂接check-判据稿-2026-11-09.md';
const K3 = 'docs/wip/_drafts/三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09.md';
const K4 = 'docs/wip/_drafts/三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09.md';
const K5 = 'docs/wip/_drafts/三审三核改造-第五刀-体检A22效果读数-判据稿-2026-11-09.md';
const NAMES = [
  '三审三核问题链与效果读数-判据稿-2026-11-09',
  '三审三核改造-第二刀-挂接check-判据稿-2026-11-09',
  '三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09',
  '三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09',
  '三审三核改造-第五刀-体检A22效果读数-判据稿-2026-11-09'
];
const STOCK = [
  'docs/wip/_drafts/五件套按刀面筛红-2026-11-04.md',
  'docs/wip/_drafts/零提交轮交接头出口-2026-11-02.md'
];
const AUDIT_CLI = path.join(ROOT, 'scripts', 'tenonrail-workflow-audit.cjs');
const TOOL = path.join(ROOT, 'scripts', 'tenonrail-review-chain.cjs');
const GATE = path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs');
const POST = path.join(ROOT, 'scripts', 'tenonrail-knife-postflight.cjs');
const LANE = path.join(ROOT, LANE_REL);
const NEW = require(LANE);
const REVIEW = require(TOOL);
const KP = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-knife-process.cjs'));

let bad = 0;
let total = 0;
function report(ok, name, extra) {
  total += 1;
  if (!ok) bad += 1;
  console.log((ok ? '[OK] ' : '[FAIL] ') + name
    + (ok ? '' : ' ⇒ ' + String(extra || '').replace(/\n/g, ' | ').slice(0, 320)));
}
function read(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
  catch (e) { return ''; }
}
function md5(s) { return crypto.createHash('md5').update(s).digest('hex'); }
function git(args) {
  return cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}
function cli(args, timeout) {
  return cp.spawnSync(process.execPath, args,
    { cwd: ROOT, encoding: 'utf8', timeout: timeout || 300000, maxBuffer: 64 * 1024 * 1024 });
}
function both(r) { return String(r.stdout || '') + String(r.stderr || ''); }
function j(o) { return JSON.stringify(o); }

/* ── 改前实现：钉开刀父提交，不用 HEAD ───────────────────────────────── */
const OLD_SRC = git(['show', PARENT + ':' + LANE_REL]);
const NEW_SRC = read(LANE_REL);
const oldMod = new Module('knife6-old-lane', null);
oldMod.filename = LANE;
oldMod.paths = Module._nodeModulePaths(path.dirname(LANE));
oldMod._compile(OLD_SRC, LANE);
const OLD = oldMod.exports;

/** 抽一段函数源码，核「判据本体一字未动」。 */
function bodyOf(src, name, endMark) {
  const a = src.indexOf('function ' + name);
  const b = src.indexOf(endMark, a);
  return a < 0 || b < 0 ? '' : src.slice(a, b);
}

/* ── 声明件夹具：备份 / 复原 / 信号钩子 ───────────────────────────────── */
const MODE_ABS = path.join(ROOT, MODE_REL);
const ORIG = fs.readFileSync(MODE_ABS);
let restored = false;
function restore() {
  if (restored) return;
  restored = true;
  try { fs.writeFileSync(MODE_ABS, ORIG); }
  catch (e) { process.stderr.write('[复原失败] ' + (e && e.message) + '\n'); }
}
process.on('exit', restore);
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(function (sig) {
  process.on(sig, function () {
    restore();
    process.stdout.write('\n[中断] 收到 ' + sig + '，声明件已复原\n');
    process.exit(2);
  });
});
function writeMode(v) {
  if (v === null) { try { fs.unlinkSync(MODE_ABS); } catch (e) { /* 本就不在 */ } return; }
  fs.writeFileSync(MODE_ABS, typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n');
}
function modeObj(m, extra) {
  const base = {
    mode: m, since: '2026-11-08T22:25',
    reason: '第六刀反证夹具（临时写入，跑完按 md5 复原）'
  };
  Object.keys(extra || {}).forEach(function (k) { base[k] = extra[k]; });
  return base;
}

/* ── 快稿夹具：文首标记 + 条目 id + 四档六节 + 已拍板节 + 登记行 ─────── */
function fastMd(o) {
  const x = o || {};
  const id = x.id || 'KNIFE6-NEW-ID';
  const lines = [
    '# 快稿夹具（第六刀反证专用）',
    x.mark === false ? '常规稿（无快稿标记）' : '快稿：发版阻断',
    '条目 id: ' + id,
    '## 现网缺口清单', 'x',
    '## 精确实现', 'x',
    '## 自测回归', 'x',
    '## 回归先扫', 'x',
    '## 验收表', 'x'
  ];
  if (x.missingHead !== true) lines.push('## 执行记录', 'x');
  if (x.after === true) {
    lines.push('## 已拍板', '| # | 决定 |', '|---|---|', '| 1 | 本节无登记行 |');
    lines.push('## 附录', '快稿登记：条目 id＝' + id);
  } else if (x.decide !== false) {
    lines.push('## 已拍板');
    if (x.register === 'table') {
      lines.push('| # | 决定 |', '|---|---|', '| 1 | 快稿登记：条目 id＝' + id + ' 只是表格引用 |');
    } else if (x.register === false) {
      lines.push('| # | 决定 |', '|---|---|', '| 1 | 本节无登记行 |');
    } else if (x.register === 'mismatch') {
      lines.push('快稿登记：条目 id＝KNIFE6-OTHER-ID');
    } else if (x.register === 'colon') {
      lines.push('快稿登记: 条目 id: ' + id);
    } else if (x.register === 'tick') {
      lines.push('快稿登记：条目 id＝`' + id + '`');
    } else if (x.register === 'indent') {
      lines.push('  ' + '快稿登记：条目 id＝' + id);
    } else {
      lines.push('快稿登记：条目 id＝' + id);
    }
  }
  return lines.join('\n');
}

/** 改前/改后同稿对读：严判态下 fails 必须逐字相同。 */
function pair(md) {
  return { a: OLD.checkFastLane(md, ROOT), b: NEW.checkFastLane(md, ROOT) };
}
function strictSame(md) {
  const p = pair(md);
  /* 只比判据可观察面 fast/fails：改前实现的失败分支不带 proof，
     新实现按「读数照打」补了 proof/modeProof/exempt/register —— 那是新增读数，不是判据差异。
     成功分支两边都有 proof，存量稿那两条用例仍连 proof 一起逐字比。 */
  return j([p.a.fast, p.a.fails]) === j([p.b.fast, p.b.fails]);
}
function redText(md) {
  const r = NEW.checkFastLane(md, ROOT);
  return r.fails.join(' / ');
}

/* ── 末尾复原核对的监视面 ────────────────────────────────────────────── */
const WATCH = [
  LANE_REL, 'scripts/tenonrail-workflow-audit.cjs', 'scripts/tenonrail-plan-gate.cjs',
  'scripts/tenonrail-plan-preflight.cjs', MODE_REL, 'docs/wip/_队列.json',
  K6, 'regression/manifests/ci-clean-smoke.json',
  'docs/wip/' + N6 + '-gap3.lock', 'docs/wip/' + N6 + '-check3.lock'
].concat(NAMES.reduce(function (a, n) {
  return a.concat(['docs/wip/_drafts/' + n + '.md',
    'docs/wip/' + n + '-gap3.lock', 'docs/wip/' + n + '-check3.lock']);
}, []));
const WATCH_BEFORE = WATCH.map(function (f) { return md5(read(f)); });

async function main() {
  /* ── 判据 1 · 判据本体一字未动、只解红不加红 ───────────────────────── */
  report(bodyOf(OLD_SRC, 'queueProof', '/** 返回') === bodyOf(NEW_SRC, 'queueProof', '/** 返回'),
    'queueProof() 函数源码改前改后逐字相同（判据本体未被动过）',
    'old=' + bodyOf(OLD_SRC, 'queueProof', '/** 返回').slice(0, 90));
  ['hasMark', 'laneId', 'hasHead'].forEach(function (fn) {
    const fix = fastMd({});
    report(j(OLD[fn](fix)) === j(NEW[fn](fix)), fn + '() 行为改前改后相同', fn);
  });
  const mk = Object.keys(NEW.MODE_QUEUE_EXEMPT).sort().join(',');
  report(mk === 'main-window-direct,managed'
    && NEW.MODE_QUEUE_EXEMPT.managed === false
    && NEW.MODE_QUEUE_EXEMPT['main-window-direct'] === true,
    'MODE_QUEUE_EXEMPT 写死在代码、只有 main-window-direct 为 true（跳过名单不从件里读）', mk);
  report(['MODE_QUEUE_EXEMPT', 'DECIDE_HEAD', 'decidedSection', 'registerProof']
    .every(function (k) { return NEW[k] !== undefined; }),
    '四枚新符号已导出供反证用');

  const fix = fastMd({});
  const pf = pair(fix);
  report(pf.a.fast === false && /队列没有条目 KNIFE6-NEW-ID/.test(pf.a.fails.join('')),
    '方向① 改前实现：队列里没有新刀条目 ⇒ 快稿通道开不了（§五 自举卡点复现）',
    j(pf.a.fails));
  report(pf.b.fast === true && pf.b.fails.length === 0 && pf.b.exempt === true
    && pf.b.proof.ok === false && pf.b.register.ok === true,
    '方向① 改后实现：登记行成立 ⇒ fast=true，且 proof.queue 读数仍在（读数照打）',
    'fast=' + pf.b.fast + ' fails=' + j(pf.b.fails) + ' proof=' + j(pf.b.proof));

  STOCK.forEach(function (f) {
    const md = read(f);
    const p = pair(md);
    report(p.a.fast === true && p.b.fast === true
      && j([p.a.fast, p.a.fails, p.a.proof]) === j([p.b.fast, p.b.fails, p.b.proof]),
      '存量零加红：' + path.basename(f) + ' 改前改后 fast/fails/proof 逐字相同',
      'old=' + j([p.a.fast, p.a.fails]) + ' new=' + j([p.b.fast, p.b.fails]));
  });
  const hit = NEW.checkFastLane(read(STOCK[0]), ROOT);
  report(hit.fast === true && hit.exempt === true
    && hit.register.why.indexOf('队列对账已命中') >= 0,
    '只解红不解绿：队列命中时 register 读数显形「未启用（队列对账已命中）」',
    'register=' + j(hit.register));

  /* ── 判据 4 · 四条边界：六态严判，红原样回来 ───────────────────────── */
  const CASES = [
    ['删声明件', null],
    ['加一个键（跳过名单不许从件里来）', modeObj('main-window-direct', { skip: 'A1,A16,FAST' })],
    ['模式值拼错', modeObj('main-window-direc')],
    ['since 为空', modeObj('main-window-direct', { since: '' })],
    ['reason 为空', modeObj('main-window-direct', { reason: '   ' })],
    ['非对象（数组）', '[1,2,3]'],
    ['少一个必需键', { mode: 'main-window-direct', since: '2026-11-08T22:25' }],
    ['声明件不是合法 JSON', '{ 坏件'],
    ['明示 managed', modeObj('managed')]
  ];
  CASES.forEach(function (c) {
    writeMode(c[1]);
    const same = strictSame(fix);
    const r = NEW.checkFastLane(fix, ROOT);
    report(same && r.fast === false && r.exempt === false,
      '方向② 严判回来：' + c[0] + ' ⇒ 与改前实现红文案逐字相同',
      'same=' + same + ' exempt=' + r.exempt + ' fails=' + j(r.fails));
  });
  /* managed 下即使登记行齐备也不许放行，且是同一条红 */
  writeMode(modeObj('managed'));
  const mg = pair(fix);
  report(mg.b.fast === false && mg.b.fails.join('') === mg.a.fails.join(''),
    '方向② 切回 managed：登记行齐备也逐字原样红（不是永远跳过）', j(mg.b.fails));
  restore();
  report(md5(read(MODE_REL)) === md5(ORIG.toString('utf8')),
    '声明件九态夹具跑完后已按原字节复原', 'md5=' + md5(read(MODE_REL)));

  /* ── 判据 2 · 登记行机器核：节内 / 行首 / id 逐字一致 ───────────────── */
  const REG = [
    ['无「## 已拍板」节', { decide: false }, '稿内没有'],
    ['只在表格里提同一句', { register: 'table' }, '节内没有行首登记行'],
    ['登记行 id 与文首不一致', { register: 'mismatch' }, '不一致'],
    ['登记行在「## 已拍板」之后的别的节', { after: true }, '节内没有行首登记行']
  ];
  REG.forEach(function (c) {
    const md = fastMd(c[1]);
    const r = NEW.checkFastLane(md, ROOT);
    report(r.fast === false && r.fails.join('').indexOf(c[2]) >= 0,
      '登记行不成立：' + c[0] + ' ⇒ 仍红且 why 点名「' + c[2] + '」', j(r.fails));
  });
  ['colon', 'tick', 'indent'].forEach(function (k) {
    const r = NEW.checkFastLane(fastMd({ register: k }), ROOT);
    report(r.fast === true && r.register.ok === true,
      '登记行合法变体（' + k + '）仍成立 ⇒ 不误伤', j(r.fails));
  });
  const miss = NEW.checkFastLane(fastMd({ missingHead: true }), ROOT);
  report(miss.register.ok === true && miss.fails.length === 1
    && /快稿四档下限缺节/.test(miss.fails[0]) && /执行记录/.test(miss.fails[0]),
    '登记行成立但缺四档一节 ⇒ 既有四档下限红一条不减', j(miss.fails));
  const noMark = NEW.checkFastLane(fastMd({ mark: false }), ROOT);
  report(noMark.fast === false && noMark.fails.length === 0 && noMark.exempt === undefined,
    '无快稿标记 ⇒ 早退、fails 空、不算本件红', j(noMark));

  /* ── 判据 3 · 读数照打、返回形状不变 ───────────────────────────────── */
  const badMd = fastMd({ register: false });
  const bt = redText(badMd);
  report(bt.indexOf('队列对账不适用（main-window-direct') >= 0
    && bt.indexOf('队列读数：队列没有条目 KNIFE6-NEW-ID') >= 0
    && bt.indexOf('## 已拍板') >= 0,
    '改判态失败红文案逐字点名模式／队列读数／登记行 why（不许静默）', bt);
  const shapeOk = [
    NEW.checkFastLane(fix, ROOT),
    NEW.checkFastLane(badMd, ROOT),
    NEW.checkFastLane(read(STOCK[0]), ROOT)
  ].every(function (r) {
    return r.proof && typeof r.proof.ok === 'boolean'
      && r.modeProof && typeof r.modeProof.mode === 'string'
      && typeof r.exempt === 'boolean' && r.register && typeof r.register.ok === 'boolean';
  });
  report(shapeOk, 'proof 恒为 queueProof 结果；modeProof/exempt/register 四态都在（形状不变＋读数不吞）');

  /* ── 真跑闸件：chainSink / gate / postflight ───────────────────────── */
  const sink = REVIEW.chainSink(read(K6), K6);
  report(sink.fails.length === 0 && REVIEW.parentSha(read(K6)) === PARENT,
    '本刀稿 chainSink 零红，开刀父提交 = ' + PARENT, j(sink.fails));
  const g6 = both(cli([GATE, '--check', path.join(ROOT, K6)], 300000));
  report(g6.split('\n').filter(function (l) {
    return l.indexOf('[FAIL] 三审三核：') === 0;
  }).length === 0, '真跑 gate --check <第六刀稿> ⇒ 零「三审三核：」新增红（体裁天然红不算）',
  g6.slice(-180).replace(/\n/g, ' | '));
  STOCK.forEach(function (f) {
    const out = both(cli([GATE, '--check', path.join(ROOT, f)], 300000));
    report(out.indexOf('队列对账不适用') < 0 && out.indexOf('快稿标记未成立') < 0,
      '真跑 gate --check <' + path.basename(f) + '> ⇒ 无快稿新增红（存量零误伤）',
      out.slice(-180).replace(/\n/g, ' | '));
  });
  [K1, K2, K3, K4, K5].forEach(function (p, i) {
    const r = cli([POST, '--plan=' + p], 600000);
    const out = both(r);
    report(r.status === 0 && out.indexOf('本刀面红=0') >= 0
      && /\[OK\] 每刀五件套/.test(out),
      '真跑 postflight --plan=' + ['第一刀', '第二刀', '第三刀', '第四刀', '第五刀'][i]
        + '稿 ⇒ exit 0・本刀面红 0（不钉「全绿」快照）',
      'exit=' + r.status + ' tail=' + out.slice(-160).replace(/\n/g, ' | '));
  });

  /* ── 判据 6 · 存量零误伤：十把旧锁、旧反证、台账、体检 ──────────────── */
  let locksOk = 0;
  NAMES.forEach(function (n) {
    const p = 'docs/wip/_drafts/' + n + '.md';
    const b = KP.planBlob(ROOT, p, read(p));
    ['gap3', 'check3'].forEach(function (k) {
      if (KP.lockSatisfies(read('docs/wip/' + n + '-' + k + '.lock'), p, b, k)) locksOk += 1;
    });
  });
  report(locksOk === 10,
    '十把旧锁逐把 lockSatisfies 仍绿（五份旧稿 plan_blob 一字未变）', 'ok=' + locksOk);

  const oldSuites = [
    ['第一刀 self-test 17/17', [TOOL, '--self-test'], /17 例／失败 0/],
    ['第一刀反证 10/10', [path.join(ROOT, 'docs/wip/_int/_review-chain-counterproof.cjs')], /10 例／失败 0/],
    ['第三刀反证 30/30', [path.join(ROOT, 'docs/wip/_int/_knife3-counterproof.cjs')], /30 例／失败 0/],
    ['第四刀反证 45/45', [path.join(ROOT, 'docs/wip/_int/_knife4-counterproof.cjs')], /全绿／共 45 例/],
    ['第五刀反证 27/27', [path.join(ROOT, 'docs/wip/_int/_knife5-counterproof.cjs')], /全绿／共 27 例/]
  ];
  oldSuites.forEach(function (s) {
    const r = cli(s[1], 600000);
    report(s[2].test(both(r)), s[0],
      'exit=' + r.status + ' tail=' + both(r).slice(-160).replace(/\n/g, ' | '));
  });

  /* A0 六例：现网 clean fail=["ota-oss"] ⇒ 体检恒带既有 [RED] A12 clean 真红，
     A0 反证「红=—／exit=0」的期望逐例被打断（本树 0/7，与本刀零交集，不抹平、不改期望）。
     改钉关系：① 每例「实得 红」都含 A12；② 失败形态只许红面／退出码不符，
     「跳过面不符／模式告警不符」零条（那两类才可能是模式层回归）；③ 跳过面逐例与期望相同；
     ④ 声明件字节级复原、输出零快稿字样。 */
  const a0 = both(cli([path.join(ROOT, 'docs/wip/_int/_audit-mode-counterproof.cjs')], 600000));
  const a0Lines = a0.split('\n');
  const gotRed = a0Lines.filter(function (l) { return l.indexOf('实得 红=') >= 0; });
  const arrows = a0Lines.filter(function (l) { return l.indexOf('←') >= 0; });
  const skipOf = function (tag) {
    return a0Lines.filter(function (l) { return l.indexOf(tag) >= 0; })
      .map(function (l) { return (/跳=(\S+)/.exec(l) || [])[1]; }).join('|');
  };
  report(gotRed.length === 7 && gotRed.every(function (l) { return l.indexOf('A12') >= 0; }),
    'A0 六例：7 例「实得 红」逐例含既有 A12 clean 真红（既有差异显形，不抹平）',
    'gotRed=' + gotRed.length + ' ' + gotRed.slice(0, 2).join(' / ').trim());
  report(arrows.length > 0 && arrows.every(function (l) {
    return /红面不符|退出码不符/.test(l) && /跳过面不符|模式告警不符/.test(l) === false;
  }), 'A0 六例：失败形态只有红面／退出码不符，零「跳过面不符／模式告警不符」（模式判定本体零回归）',
  arrows.slice(0, 3).join(' / ').trim());
  /* A0 反证每例打印的是「实得 红=… 跳=…」同一行，没有独立的「实得 跳=」行。 */
  const gotSkip = skipOf('实得 红=');
  const wantSkip = skipOf('期望 红=');
  report(gotSkip.length > 0 && gotSkip === wantSkip,
    'A0 六例：每例跳过面 A1/A16 与期望逐行相同',
    'got=' + gotSkip + ' want=' + wantSkip);
  report(a0.indexOf('声明件复原：字节级一致') >= 0
    && /快稿|queueProof|登记行|runMode|laneId/.test(a0) === false,
    'A0 六例：声明件字节级复原、输出零快稿字样（与本刀零交集）');

  const neg2 = both(cli([path.join(ROOT, 'docs/wip/_int/_knife2-counterproof.cjs')], 600000));
  const neg2Fail = neg2.split('\n').filter(function (l) { return l.indexOf('[FAIL]') === 0; });
  report(neg2Fail.length <= 1 && neg2Fail.every(function (l) {
    return /planRel|右端|锁入库|未入库|严格祖先|无锚|快稿/.test(l) === false
      && l.indexOf('申报面漏列实物件') >= 0;
  }), '第二刀反证：本刀面零新增红（既有红随实物面有无摆动，不钉快照）', neg2Fail.join(' / '));

  const ledger = cli([path.join(ROOT, 'scripts', 'tenonrail-global-ledger.cjs'), '--check'], 180000);
  report(ledger.status === 0 && both(ledger).indexOf('43') >= 0,
    'tenonrail-global-ledger.cjs --check：43 条合规（台账词表未动）', 'exit=' + ledger.status);

  const auditOut = both(cli([AUDIT_CLI, '--report'], 300000));
  const al = auditOut.split('\n').filter(function (l) { return /^\[(OK|WARN|RED|SKIP)\] /.test(l); });
  const a22 = al.filter(function (l) { return l.indexOf('[OK] A22 效果读数') >= 0; }).length;
  const nRed = al.filter(function (l) { return l.indexOf('[RED] ') === 0; }).length;
  const nWarn = al.filter(function (l) { return l.indexOf('[WARN] ') === 0; }).length;
  const nSkip = al.filter(function (l) { return l.indexOf('[SKIP] ') === 0; }).length;
  const sm = /\[体检\][^\n]*红 (\d+) ／警 (\d+) ／跳 (\d+)/.exec(auditOut);
  report(a22 === 1 && !!sm && Number(sm[1]) === nRed
    && Number(sm[2]) === nWarn && Number(sm[3]) === nSkip,
    '体检 A22 恰好 1 行 [OK] 且汇总三数等于判定行逐类计数（钉关系，既有 clean 红不抹平）',
    'a22=' + a22 + ' lines=' + nRed + '/' + nWarn + '/' + nSkip + ' summary=' + (sm ? sm[0] : 'NA'));

  /* ── 末尾复原：反证不写主树 ────────────────────────────────────────── */
  const after = WATCH.map(function (f) { return md5(read(f)); });
  const drift = WATCH.map(function (f, i) {
    return WATCH_BEFORE[i] === after[i] ? '' : f;
  }).filter(Boolean);
  report(drift.length === 0,
    '末尾复原：' + WATCH.length + ' 件主树关键件 md5 逐件不变（反证不写主树）',
    'drift=' + drift.join(','));

  console.log('[反证] ' + (bad ? '失败 ' + bad + ' 例' : '全绿') + '／共 ' + total + ' 例');
  process.exit(bad ? 2 : 0);
}

main().catch(function (e) {
  restore();
  console.error('[FAIL] 反证脚本自身抛错：' + (e && e.stack || e));
  process.exit(2);
});
