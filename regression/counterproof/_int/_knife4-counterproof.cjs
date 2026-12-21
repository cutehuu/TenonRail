#!/usr/bin/env node
'use strict';

/**
 * 三审三核改造 · 第四刀独立反证（增量门右端有界）
 *   node docs/wip/_int/_knife4-counterproof.cjs
 *
 * 与前三刀同族：真跑改前实现（git show <开刀父提交>:scripts/tenonrail-review-chain.cjs，
 * 用 Module._compile 同进程编译成第二个模块实例，坑 #32：钉父提交不钉 HEAD）、
 * 真跑 chainSink／planEndSha／gate --check／postflight／四套旧反证，逐例只打中自己。
 * 夹具全在内存或 os.tmpdir()，除「多份锁」一例外不碰主树，该例用完即删并校目录复原。
 * 判据本体只在 scripts/tenonrail-review-chain.cjs，本脚本不复制第二份口径。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const REVIEW = require(path.join(ROOT, 'scripts', 'tenonrail-review-chain.cjs'));
const KP = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-knife-process.cjs'));
const GATE = path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs');
const POST = path.join(ROOT, 'scripts', 'tenonrail-knife-postflight.cjs');
const TOOL = path.join(ROOT, 'scripts', 'tenonrail-review-chain.cjs');
const LOCKDIR = path.join(ROOT, 'docs', 'wip');

/* 开刀父提交：改前实现钉死在这一笔，不随本刀提交前移（坑 #32）。 */
const PARENT = 'd3bb586a';
const K1 = 'docs/wip/_drafts/三审三核问题链与效果读数-判据稿-2026-11-09.md';
const K2 = 'docs/wip/_drafts/三审三核改造-第二刀-挂接check-判据稿-2026-11-09.md';
const K3 = 'docs/wip/_drafts/三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09.md';
const K4 = 'docs/wip/_drafts/三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09.md';
const NAMES = [
  '三审三核问题链与效果读数-判据稿-2026-11-09',
  '三审三核改造-第二刀-挂接check-判据稿-2026-11-09',
  '三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09',
  '三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09'
];
const UNSIGNED_REL = 'docs/wip/_drafts/_k4-unsigned-fixture.md';
const DUP_LOCK = '_k4-dup-gap3.lock';

function git(args) {
  return String(cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' })).trim();
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function md5(s) { return crypto.createHash('md5').update(s).digest('hex'); }
function cli(args, timeout) {
  return cp.spawnSync(process.execPath, args, {
    cwd: ROOT, encoding: 'utf8', timeout: timeout || 180000
  });
}
function both(r) { return String(r.stdout || '') + String(r.stderr || ''); }
function chainReds(out) {
  return out.split('\n').filter(function (l) { return l.indexOf('[FAIL] 三审三核：') === 0; });
}
function tmpFile(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-knife4-'));
  const file = path.join(dir, 'fixture.md');
  fs.writeFileSync(file, text, 'utf8');
  return { dir: dir, file: file };
}
function gateChain(file) {
  const env = Object.assign({}, process.env);
  delete env.TENONRAIL_REVIEW_CHAIN_FIXTURE;
  const r = cp.spawnSync(process.execPath, [GATE, '--check', file],
    { cwd: ROOT, encoding: 'utf8', env: env, timeout: 180000 });
  return { status: r.status, out: both(r), chain: chainReds(both(r)) };
}

/* 改前实现：从开刀父提交取原文，同进程编译成第二个模块实例。 */
const CHAIN_REL = 'scripts/tenonrail-review-chain.cjs';
const oldSrc = cp.execFileSync('git', ['show', PARENT + ':' + CHAIN_REL],
  { cwd: ROOT, encoding: 'utf8' });
const chainAbs = path.join(ROOT, CHAIN_REL);
const oldMod = new Module(chainAbs, module);
oldMod.filename = chainAbs;
oldMod.paths = Module._nodeModulePaths(path.dirname(chainAbs));
oldMod._compile(oldSrc, chainAbs);
const OLD = oldMod.exports;

let bad = 0;
let total = 0;
function report(ok, name, extra) {
  total += 1;
  if (!ok) bad += 1;
  console.log((ok ? '[OK] ' : '[FAIL] ') + name
    + (ok ? '' : ' ⇒ ' + String(extra || '').replace(/\n/g, ' | ').slice(0, 300)));
}

const NOW = git(['rev-parse', 'HEAD']);
const PREV = git(['rev-parse', 'HEAD~1']);
const FACE_RE = /^(scripts|regression|content|api|includes|mobile)\//;
function faceOf(s) { return String(s || '').split('\n').filter(function (x) { return FACE_RE.test(x.trim()); }); }

/* 主树关键件 md5 起点：反证不写主树，末尾逐件复原校验。 */
const WATCH = [
  CHAIN_REL, 'scripts/tenonrail-plan-gate.cjs', 'scripts/tenonrail-knife-postflight.cjs',
  K1, K2, K3, K4, 'regression/manifests/ci-clean-smoke.json'
].concat(NAMES.slice(0, 3).reduce(function (a, n) {
  return a.concat(['docs/wip/' + n + '-gap3.lock', 'docs/wip/' + n + '-check3.lock']);
}, []));
const WATCH_BEFORE = WATCH.map(function (f) { return md5(read(f)); });
const LOCK_COUNT_BEFORE = fs.readdirSync(LOCKDIR).filter(function (f) { return /-gap3\.lock$/.test(f); }).length;

async function main() {
  const md1 = read(K1), md2 = read(K2), md3 = read(K3), md4 = read(K4);

  /* ── 判据 2 · 两向反证（少一向不许落刀） ─────────────────────────────── */
  const after2 = REVIEW.chainSink(md2, K2);
  const before2 = OLD.chainSink(md2);
  report(after2.enabled === true && after2.fails.length === 0,
    '方向① 存量解红：有界后第二刀稿 chainSink 零红（不是把红降级成 WARN）',
    JSON.stringify(after2.fails));
  report(before2.fails.some(function (f) { return f.indexOf('实物改动未申报：scripts/lib/tenonrail-knife-process.cjs') >= 0; }),
    '方向① 反面对照：改前实现同一份第二刀稿当场红「实物改动未申报」（这把刀承重，不是空改）',
    JSON.stringify(before2.fails));
  report(typeof OLD.planEndSha !== 'function' && typeof REVIEW.planEndSha === 'function',
    '改前实现没有 planEndSha、改后才有（两版不是同一个模块，反证不是自比自）');

  const dropped = md2.replace(/^- scripts\/tenonrail-review-chain\.cjs$/m, '');
  const miss = REVIEW.chainSink(dropped, K2);
  report(dropped !== md2 && miss.fails.some(function (f) {
    return f.indexOf('实物改动未申报：scripts/tenonrail-review-chain.cjs') >= 0;
  }),
    '方向② 硬红没被削：把申报面删一件 ⇒ 仍红「实物改动未申报」',
    JSON.stringify(miss.fails));
  report(miss.warns.length === 0,
    '方向② 该红进 fails 不进 warns（不许降级成 WARN）', JSON.stringify(miss.warns));
  const missFixture = REVIEW.chainSink(dropped, K2, { until: REVIEW.planEndSha(K2).sha, fixture: true });
  report(missFixture.fails.some(function (f) { return f.indexOf('实物改动未申报') >= 0; }),
    '方向② 显式夹具右端同样漏列必红（夹具通道不绕过 faceFails）',
    JSON.stringify(missFixture.fails));

  /* ── 判据 1 · 三把刀锚与窗口复算 ─────────────────────────────────────── */
  const anchors = [K1, K2, K3].map(function (p) { return REVIEW.planEndSha(p); });
  report(anchors.every(function (a) { return a.ok === true && /^[0-9a-f]{40}$/.test(a.sha); }),
    '三把刀的 gap3 锁入库笔都取到 40 位锚', JSON.stringify(anchors.map(function (a) { return a.sha; })));
  [K1, K2, K3].forEach(function (p, i) {
    const independent = git(['log', '--diff-filter=A', '-1', '--format=%H', '--', anchors[i].lockFile]);
    report(independent === anchors[i].sha,
      '锚可独立复算：' + ['第一刀', '第二刀', '第三刀'][i] + ' ' + anchors[i].sha.slice(0, 8),
      'independent=' + independent);
  });
  const windows = [
    ['第二刀', REVIEW.parentSha(md2), anchors[1].sha, md2],
    ['第三刀', REVIEW.parentSha(md3), anchors[2].sha, md3]
  ];
  windows.forEach(function (w) {
    const real = faceOf(git(['diff', '--name-only', w[1] + '..' + w[2]]));
    const declared = REVIEW.declaredOf(w[3]) || [];
    const leaked = real.filter(function (f) { return declared.indexOf(f) < 0; });
    report(leaked.length === 0,
      '窗口复算 ' + w[0] + '：判据面 ' + real.length + ' 件逐件 ⊆ 申报面 ' + declared.length + ' 件',
      'leaked=' + leaked.join(','));
  });
  const w2 = faceOf(git(['diff', '--name-only', REVIEW.parentSha(md2) + '..' + anchors[1].sha]));
  report(w2.indexOf('scripts/lib/tenonrail-knife-process.cjs') < 0
    && w2.indexOf('scripts/tenonrail-knife-postflight.cjs') >= 0,
    '有界窗口不含后续刀的实物（第三刀件不在第二刀窗口里，第二刀自己的件仍在）',
    w2.join(','));
  const a4 = REVIEW.planEndSha(K4);
  const k4Lock = 'docs/wip/' + NAMES[3] + '-gap3.lock';
  const k4LockSha = git(['log', '--diff-filter=A', '-1', '--format=%H', '--', k4Lock]);
  report(a4.unsigned === true || (a4.ok === true && a4.sha === k4LockSha),
    '第四刀稿锚两态合法：签锁前未入库（预签态）／主体提交后等于本刀 gap3 锁入库笔；不许是别的值',
    JSON.stringify(a4) + ' lockSha=' + k4LockSha);

  /* ── 判据 3 · fail-closed 各支 ──────────────────────────────────────── */
  report(REVIEW.planEndSha('').ok === false && REVIEW.planEndSha('').unsigned !== true,
    '仓内稿取不到 planRel ⇒ 硬红级「右端无锚」，不许退回 HEAD',
    JSON.stringify(REVIEW.planEndSha('')));
  const mdUnsigned = [
    '# 第四刀反证夹具', '', '## 本笔申报面', '- scripts/tenonrail-review-chain.cjs', '',
    '开刀父提交 = HEAD：2a7a53e8f63eeaf7ecd303a03295b7633e01f597', ''
  ].join('\n');
  const crossed = REVIEW.chainSink(mdUnsigned, UNSIGNED_REL);
  report(crossed.fails.some(function (f) { return f.indexOf('HEAD 已越过开刀父提交') >= 0; }),
    '仓内稿无锁且 HEAD 已越过父提交 ⇒ 硬红（不许静默退回 ..HEAD 蒙绿）',
    JSON.stringify(crossed.fails));
  const mdPresign = mdUnsigned.replace(/2a7a53e8f63eeaf7ecd303a03295b7633e01f597/, NOW);
  const presign = REVIEW.chainSink(mdPresign, UNSIGNED_REL);
  report(presign.fails.length === 0,
    '预签态：仓内稿无锁且父提交恰等于当前 HEAD ⇒ 空窗口放行（签锁那一拍）',
    JSON.stringify(presign.fails));
  report(REVIEW.planOutside(UNSIGNED_REL) === false
    && REVIEW.planRelOf(UNSIGNED_REL) === UNSIGNED_REL,
    '仓内正式稿路径归一后仍在仓内，绝不走仓外夹具通道');

  const badOutside = tmpFile([
    '# 第四刀反证夹具', '', '## 本笔申报面', '- scripts/tenonrail-review-chain.cjs', '',
    '开刀父提交 = HEAD：' + NOW, ''
  ].join('\n'));
  const outsideBad = gateChain(badOutside.file);
  fs.rmSync(badOutside.dir, { recursive: true, force: true });
  report(outsideBad.chain.some(function (l) { return l.indexOf('严格祖先') >= 0; }),
    '仓外夹具稿 parent 等于 HEAD（非严格祖先）⇒ 硬红',
    outsideBad.chain.join(' / '));
  /* 仓外夹具稿没有本刀锁锚，按 <parent>..HEAD 核增量；申报面必须按该窗口的实物逐件如实申报。
     写死第四刀那 4 件会被后续刀的实物面污染（第六刀 bb0fb84c 带进 scripts/lib/tenonrail-plan-fast-lane.cjs，
     faceFails 按设计报「实物改动未申报」硬红）⇒ 坑 #32 变体：钉关系不钉快照。
     不削判据：faceFails 照跑，窗口取错／漏列一件照样红；夹具只是不再拿旧清单冒充当前实物面。 */
  const outsideReal = faceOf(git(['diff', '--name-only', PREV + '..HEAD']));
  const goodOutside = tmpFile([
    '# 第四刀反证夹具', '', '## 本笔申报面'
  ].concat(outsideReal.map(function (f) { return '- ' + f; }), [
    '', '开刀父提交 = HEAD：' + PREV, ''
  ]).join('\n'));
  const outsideGood = gateChain(goodOutside.file);
  fs.rmSync(goodOutside.dir, { recursive: true, force: true });
  report(outsideReal.length > 0 && outsideGood.chain.length === 0,
    '仓外夹具稿 parent 是 HEAD 严格祖先 ⇒ 按 <parent>..HEAD 核增量，申报面按窗口实物逐件如实申报 ⇒ 零三审三核红（后续刀实物面不污染旧反证）',
    'real=' + outsideReal.join(',') + ' chain=' + outsideGood.chain.join(' / '));

  const noMark = REVIEW.chainSink(md2, K2, { until: anchors[1].sha });
  report(noMark.fails.some(function (f) { return f.indexOf('fixture=true') >= 0; }),
    '显式右端不带 fixture=true ⇒ 硬红（不许生产态绕过锁锚）', JSON.stringify(noMark.fails));
  const badEnd = REVIEW.chainSink(md2, K2, { until: 'a'.repeat(40), fixture: true });
  report(badEnd.fails.some(function (f) { return f.indexOf('不是开刀父提交的后代') >= 0; }),
    '右端不是父提交后代 ⇒ 硬红（不许倒置或无界窗口）', JSON.stringify(badEnd.fails));
  const endEqParent = REVIEW.chainSink(md2, K2,
    { until: git(['rev-parse', REVIEW.parentSha(md2)]), fixture: true });
  report(endEqParent.fails.some(function (f) { return f.indexOf('右端等于开刀父提交') >= 0; }),
    '右端等于父提交 ⇒ 硬红（窗口为空不许当绿）', JSON.stringify(endEqParent.fails));
  const badUntil = REVIEW.actualOf(['--since', PARENT, '--until', 'zzz'], false);
  report(badUntil.ok === false && badUntil.why.indexOf('--until') >= 0,
    'actualOf 的 --until 非法 ⇒ 取数失败（增量门右端不许无界）', JSON.stringify(badUntil));
  report(REVIEW.actualOf(['--since', PARENT], false).until === 'HEAD',
    '不给 --until 时 CLI --check 的 ..HEAD 语义逐字不变（存量不削）');

  /* 命中多份锁：唯一一条写主树的夹具，用完即删并校目录复原。 */
  const dupPath = path.join(LOCKDIR, DUP_LOCK);
  let dupResult = null;
  try {
    fs.writeFileSync(dupPath, '3/3\nplan=' + K2 + '\n', 'utf8');
    dupResult = REVIEW.planEndSha(K2);
  } finally {
    if (fs.existsSync(dupPath)) fs.rmSync(dupPath, { force: true });
  }
  report(dupResult && dupResult.ok === false && /命中 2 份/.test(dupResult.why),
    'plan= 命中多份 gap3 锁 ⇒ 硬红「右端锚不唯一」', JSON.stringify(dupResult));
  report(!fs.existsSync(dupPath)
    && fs.readdirSync(LOCKDIR).filter(function (f) { return /-gap3\.lock$/.test(f); }).length === LOCK_COUNT_BEFORE,
    '多份锁夹具已删除且 docs/wip 锁目录件数复原');

  /* ── 判据 4 · 存量零误伤 / 六把旧锁 / 旧反证不退化 ──────────────────── */
  report(REVIEW.chainSink(md1, K1).enabled === false,
    '第一刀稿无申报面/轮次链节 ⇒ enabled=false 零新增红');
  const noSection = '# 第四刀反证夹具\n\n## 正文\n落刀点 x\n';
  report(REVIEW.chainSink(noSection, K1).enabled === false,
    '无节的历史稿 ⇒ enabled=false 零新增红');
  let scanned = 0;
  let histRed = 0;
  fs.readdirSync(LOCKDIR).filter(function (f) { return f.endsWith('.md'); }).forEach(function (f) {
    const rel = 'docs/wip/' + f;
    const text = fs.readFileSync(path.join(LOCKDIR, f), 'utf8');
    if (/^##[ \t]*本笔申报面/m.test(text) || /^##[ \t]*轮次链/m.test(text)) return;
    scanned += 1;
    if (REVIEW.chainSink(text, rel).enabled !== false) histRed += 1;
  });
  report(scanned > 0 && histRed === 0,
    'docs/wip 下 ' + scanned + ' 份无节历史 md 逐份零新增红', 'histRed=' + histRed);

  const blobs = [K1, K2, K3].map(function (p) { return KP.planBlob(ROOT, p, read(p)); });
  let locksOk = 0;
  NAMES.slice(0, 3).forEach(function (n, i) {
    ['gap3', 'check3'].forEach(function (kind) {
      const f = 'docs/wip/' + n + '-' + kind + '.lock';
      if (KP.lockSatisfies(read(f), 'docs/wip/_drafts/' + n + '.md', blobs[i], kind)) locksOk += 1;
    });
  });
  report(locksOk === 6, '六把旧锁逐把 lockSatisfies 仍绿（三份稿 plan_blob 一字未变）', 'ok=' + locksOk);

  const oldSuites = [
    ['第一刀 self-test 17/17', [TOOL, '--self-test'], /17 例／失败 0/],
    ['第一刀反证 10/10', [path.join(ROOT, 'docs/wip/_int/_review-chain-counterproof.cjs')], /10 例／失败 0/],
    ['第三刀反证 30/30', [path.join(ROOT, 'docs/wip/_int/_knife3-counterproof.cjs')], /30 例／失败 0/]
  ];
  oldSuites.forEach(function (s) {
    const r = cli(s[1], 600000);
    report(s[2].test(both(r)), s[0], 'exit=' + r.status + ' tail=' + both(r).slice(-160).replace(/\n/g, ' | '));
  });
  const neg2 = cli([path.join(ROOT, 'docs/wip/_int/_knife2-counterproof.cjs')], 600000);
  const neg2Out = both(neg2);
  const neg2Fail = neg2Out.split('\n').filter(function (l) { return l.indexOf('[FAIL]') === 0; });
  const neg2New = neg2Fail.filter(function (l) {
    return /planRel|右端|锁入库|未入库|严格祖先|无锚/.test(l);
  });
  report(neg2New.length === 0 && neg2Fail.length <= 1
    && neg2Fail.every(function (l) { return l.indexOf('申报面漏列实物件') >= 0; }),
    '第二刀反证：本刀面零新增红（既有红随 HEAD~1..HEAD 实物面有无自消，坑 #32 变体，不钉快照）',
    'fails=' + neg2Fail.join(' / '));

  /* ── 真跑闸件：postflight / gate / 仓外旁路 / 生产态 --actual ─────────── */
  [K1, K2, K3].forEach(function (p, i) {
    const r = cli([POST, '--plan=' + p], 600000);
    const out = both(r);
    report(r.status === 0 && out.indexOf('本刀面红=0') >= 0 && /\[OK\] 每刀五件套/.test(out),
      '真跑 postflight --plan=' + ['第一刀稿', '第二刀稿', '第三刀稿'][i]
        + ' ⇒ exit 0・本刀面红 0（放行非本刀面红的既有字样逐枚显形，不钉「全绿」快照）',
      'exit=' + r.status + ' tail=' + out.slice(-180).replace(/\n/g, ' | '));
  });
  const pf4 = cli([POST, '--plan=' + K4], 600000);
  report(chainReds(both(pf4)).length === 0,
    '真跑 postflight --plan=第四刀稿 ⇒ 零「三审三核：」新增红（预签锁红不算，签锁后自消）',
    chainReds(both(pf4)).join(' / '));
  const g2 = gateChain(path.join(ROOT, K2));
  report(g2.chain.length === 0,
    '真跑 gate --check <第二刀稿> ⇒ 零「三审三核：」新增红（体裁天然红不算）',
    g2.chain.join(' / '));
  const g3 = gateChain(path.join(ROOT, K3));
  report(g3.chain.length === 0,
    '真跑 gate --check <第三刀稿> ⇒ 仓内稿走有界锁锚，零「三审三核：」新增红',
    g3.chain.join(' / '));

  const bypass = tmpFile(md4);
  const pfOutside = cli([POST, '--plan=' + bypass.file], 600000);
  fs.rmSync(bypass.dir, { recursive: true, force: true });
  const pfOut = both(pfOutside);
  const pfFailLines = pfOut.split('\n').filter(function (l) { return l.indexOf('[FAIL]') === 0; });
  report(pfOutside.status !== 0,
    '仓外夹具稿走 postflight 签锁路径不绿（旁路产不出绿灯；红形态随 tmpdir 位置变化，不钉快照）'
      + (pfFailLines.length
        ? '；本次显形 ' + pfFailLines.length + ' 条 [FAIL]'
        : '；本次为路径解析报错，显形：' + pfOut.slice(-90).replace(/\n/g, ' | ')),
    'exit=' + pfOutside.status + ' tail=' + pfOut.slice(-160).replace(/\n/g, ' | '));

  const actual = tmpFile(md4);
  const actualRun = cp.spawnSync(process.execPath,
    [TOOL, '--check', actual.file, '--actual', 'scripts/a.cjs', '--since', PARENT],
    { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  fs.rmSync(actual.dir, { recursive: true, force: true });
  report(actualRun.status === 2 && both(actualRun).indexOf('只在夹具态可用') >= 0,
    '生产态仍不认 --actual（exit 2，不许手填清单冒充实物面）', 'exit=' + actualRun.status);

  /* ── 末尾复原：主树关键件 md5 逐件不变 ───────────────────────────────── */
  const WATCH_AFTER = WATCH.map(function (f) { return md5(read(f)); });
  const drift = WATCH.map(function (f, i) { return WATCH_BEFORE[i] === WATCH_AFTER[i] ? '' : f; }).filter(Boolean);
  report(drift.length === 0,
    '末尾复原：' + WATCH.length + ' 件主树关键件 md5 逐件不变（反证不写主树）',
    'drift=' + drift.join(','));
  report(REVIEW.chainSink(md2, K2).fails.length === 0,
    '末尾正例复跑：第二刀稿仍零红（不是一次性的快照绿）');

  console.log('[反证] ' + (bad ? '失败 ' + bad + ' 例' : '全绿') + '／共 ' + total + ' 例');
  process.exit(bad ? 2 : 0);
}

main().catch(function (e) {
  console.error('[FAIL] 反证脚本自身抛错：' + (e && e.stack || e));
  process.exit(2);
});
