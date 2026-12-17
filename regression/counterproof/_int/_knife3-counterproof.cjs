#!/usr/bin/env node
'use strict';

/**
 * 三审三核改造 · 第三刀独立反证
 *   node docs/wip/_int/_knife3-counterproof.cjs
 *
 * 判据稿：docs/wip/_drafts/三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09.md
 *
 * 与第一刀 _review-chain-counterproof.cjs／第二刀 _knife2-counterproof.cjs 同族：
 * 真跑改前（git show <开刀父提交>:<判定库>）与改后两版 planBody／planBlob／lockSatisfies，
 * 真跑 chainSink／gate --check／postflight，逐例只打中自己，末尾 md5 复原。
 *
 * 坑 #32 纪律：改前实现钉「开刀父提交」而不是 HEAD —— HEAD 会随本刀提交前移，
 * 拿 HEAD 当改前快照＝提交后再跑就把改后实现当成改前，反证自我作废。
 * WARN／clean 读数不断言某一棵树的快照，只断关系。
 * 夹具全在内存或 os.tmpdir()，不写主树任何共享件。
 *
 * 判据本体只在 scripts/tenonrail-review-chain.cjs 与 scripts/lib/tenonrail-knife-process.cjs，
 * 本脚本不复制第三份口径。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const KP_REL = 'scripts/lib/tenonrail-knife-process.cjs';
const KP_ABS = path.join(ROOT, 'scripts', 'lib', 'tenonrail-knife-process.cjs');
/* 开刀父提交：改前实现钉死在这一笔，不随 HEAD 漂移。 */
const PARENT = '774c2f63';
const GATE = path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs');
const POST = path.join(ROOT, 'scripts', 'tenonrail-knife-postflight.cjs');
const K1 = 'docs/wip/_drafts/三审三核问题链与效果读数-判据稿-2026-11-09.md';
const K2 = 'docs/wip/_drafts/三审三核改造-第二刀-挂接check-判据稿-2026-11-09.md';
const K3 = 'docs/wip/_drafts/三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09.md';
const FIXTURE_REL = 'docs/wip/_int/_knife3-fixture.md';

function git(args) { return String(cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' })).trim(); }
function read(rel) { return fs.readFileSync(path.join(ROOT, rel.replace(/\//g, path.sep)), 'utf8'); }

/* 改前实现：从开刀父提交取原文，用 Module._compile 同进程编译成第二个模块实例，
   不落临时文件、不改主树、不与 require 缓存串味。两版 planBody 在同一进程里逐字对打。 */
function loadOld() {
  const src = cp.execFileSync('git', ['show', PARENT + ':' + KP_REL], { cwd: ROOT, encoding: 'utf8' });
  const m = new Module(KP_ABS, module);
  m.filename = KP_ABS;
  m.paths = Module._nodeModulePaths(path.dirname(KP_ABS));
  m._compile(src, KP_ABS);
  return m.exports;
}
const OLD = loadOld();
const NEW = require(KP_ABS);
const REVIEW = require(path.join(ROOT, 'scripts', 'tenonrail-review-chain.cjs'));

let bad = 0;
let total = 0;
function report(ok, name, extra) {
  total += 1;
  if (!ok) bad += 1;
  console.log((ok ? '[OK] ' : '[FAIL] ') + name
    + (ok ? '' : ' ⇒ ' + String(extra == null ? '' : extra).replace(/\n/g, ' | ').slice(0, 300)));
}
function md5(s) { return crypto.createHash('md5').update(s).digest('hex'); }

/* ── 纯函数夹具 ───────────────────────────────────────────────────────────── */
function finding(id) {
  return {
    id: id,
    anchor: 'scripts/lib/tenonrail-knife-process.cjs:87',
    fix: '改成多节忽略',
    verify: 'node docs/wip/_int/_knife3-counterproof.cjs',
    exit: 0
  };
}
function round(id, closed, findings) {
  return {
    id: id,
    findings: findings || [],
    closed: closed || [],
    escalated: [],
    verify: 'node scripts/tenonrail-impact-subset.cjs --base HEAD~1',
    exit: 0
  };
}
/** unclosed=true ⇒ C3 追加一条没有下一轮可关闭的 finding，链尾必红。 */
function chainJson(unclosed) {
  const rounds = [
    round('R1', [], [finding('F1')]),
    round('R2', ['F1']),
    round('R3', ['F1']),
    round('C1', ['F1']),
    round('C2', ['F1']),
    round('C3', ['F1'], unclosed ? [finding('F2')] : [])
  ];
  return JSON.stringify({ rounds: rounds }, null, 2);
}
/** opts: chain:null 去掉链节；chain:'unclosed' 只改链节内容；changelog:false 去掉日志节；body 改正文。 */
function fixture(opts) {
  const o = opts || {};
  const parts = [
    '# 第三刀反证夹具', '',
    '文档版本：2026-11-09a', '',
    '## 正文', '',
    String(o.body == null ? '落刀点 x：plan_blob 只钉正文' : o.body), ''
  ];
  if (o.chain !== null) {
    parts.push('## 轮次链', '', '```json', chainJson(o.chain === 'unclosed'), '```', '');
  }
  if (o.changelog !== false) {
    parts.push('## 变更日志', '', '| 2026-11-09a | 初稿 |', '');
  }
  return parts.join('\n');
}
function lockText(rel, blob, kind) {
  const lines = ['3/3', 'plan=' + rel, 'plan_blob=' + blob,
    'conclusion=可开刀', 'at=2026-11-09T03:30:00+0800'];
  if (kind === 'check3') lines.push('evidence=suites=6/6 status=0 exit=0');
  return lines.join('\n');
}
function isBlob(x) { return /^[a-f0-9]{40}$/.test(String(x || '')); }

const GOOD = fixture({});
const GOOD_HASH = md5(GOOD);
/* 方向①：只在「## 轮次链」节内追加一条未关闭 finding，正文一字不动。 */
const APPENDED = fixture({ chain: 'unclosed' });
/* 方向②：节外正文改一个字，链节一字不动。 */
const BODY = GOOD.replace('落刀点 x', '落刀点 y');

const bGood = NEW.planBlob(ROOT, FIXTURE_REL, GOOD);
const bAppend = NEW.planBlob(ROOT, FIXTURE_REL, APPENDED);
const bBody = NEW.planBlob(ROOT, FIXTURE_REL, BODY);
const oGood = OLD.planBlob(ROOT, FIXTURE_REL, GOOD);
const oAppend = OLD.planBlob(ROOT, FIXTURE_REL, APPENDED);

async function main() {
  /* ── 判据 1：两向哈希反证（少一向不许落刀） ───────────────────────────── */
  report(isBlob(bGood) && isBlob(bAppend) && isBlob(bBody),
    '两版 planBlob 都真跑出 40 位 git hash-object', JSON.stringify({ bGood, bAppend, bBody }));
  report(APPENDED !== GOOD && BODY !== GOOD,
    '两份变异夹具都真的改了原串（不是同一串反复算）');

  const nbGood = NEW.planBody(GOOD);
  const obGood = OLD.planBody(GOOD);
  report(nbGood.indexOf('## 轮次链') < 0 && nbGood.indexOf('## 变更日志') < 0
    && nbGood.indexOf('落刀点 x') >= 0 && nbGood.indexOf('## 正文') >= 0,
    '改后 planBody：轮次链与变更日志两节都删、正文与节头保留', nbGood.slice(-120));
  report(obGood.indexOf('## 轮次链') >= 0 && obGood.indexOf('## 变更日志') < 0,
    '改前 planBody：仍保留轮次链节（两版确实不同，反证不是自比自）', obGood.slice(-120));

  report(bAppend === bGood,
    '方向① 只改「## 轮次链」节内内容 ⇒ plan_blob 不变（不重签锁、不重跑双门）',
    'good=' + bGood + ' appended=' + bAppend);
  report(NEW.lockSatisfies(lockText(FIXTURE_REL, bGood, 'gap3'), FIXTURE_REL, bAppend, 'gap3') === true
    && NEW.lockSatisfies(lockText(FIXTURE_REL, bGood, 'check3'), FIXTURE_REL, bAppend, 'check3') === true,
    '方向① 原锁对变异稿仍 lockSatisfies（gap3/check3 两把都绿）');
  report(oAppend !== oGood,
    '方向① 反面对照：同一变异在改前实现下 plan_blob 会变（证明这把刀是承重的，不是空改）',
    'old-good=' + oGood + ' old-appended=' + oAppend);
  report(OLD.lockSatisfies(lockText(FIXTURE_REL, oGood, 'check3'), FIXTURE_REL, oAppend, 'check3') === false,
    '方向① 反面对照：改前实现下原锁当场失效（正是要治的病）');

  report(bBody !== bGood,
    '方向② 改「## 轮次链」节外正文一个字 ⇒ plan_blob 变、必须重签',
    'good=' + bGood + ' body=' + bBody);
  report(NEW.lockSatisfies(lockText(FIXTURE_REL, bGood, 'gap3'), FIXTURE_REL, bBody, 'gap3') === false
    && NEW.lockSatisfies(lockText(FIXTURE_REL, bGood, 'check3'), FIXTURE_REL, bBody, 'check3') === false,
    '方向② 原锁对正文变异稿失效（两把都红，不许含糊）');

  /* ── 判据 3：忽略哈希 ≠ 忽略判据 ──────────────────────────────────────── */
  const cg = REVIEW.chainSink(GOOD);
  const ca = REVIEW.chainSink(APPENDED);
  report(cg.enabled === true && cg.fails.length === 0,
    '正例：六轮链收敛 ⇒ chainSink 零红（判据本体没被削）', JSON.stringify(cg.fails));
  report(bAppend === bGood && ca.fails.some(function (f) { return f.indexOf('链尾仍有未关闭') >= 0; }),
    '忽略哈希 ≠ 忽略判据：链尾追加未关闭 finding ⇒ plan_blob 不变但 chainSink 仍红',
    JSON.stringify(ca.fails));

  /* ── 判据 4：既有语义不削 ──────────────────────────────────────────────── */
  const noSection = '# 无节稿\n\n## 正文\n落刀点 x\n';
  const logOnly = fixture({ chain: null });
  const twoLog = noSection + '## 变更日志\n| a | 1 |\n## 变更日志\n| b | 2 |\n';
  const twoChain = '# 夹具\n\n## 正文\n\n落刀点 x\n\n'
    + '## 轮次链\n\n甲\n\n## 轮次链\n\n乙\n\n## 变更日志\n\n| x | y |\n';
  const mixed = '# 夹具\n\n## 轮次链\n\n链内容\n\n'
    + '## 正文\n\n落刀点 x\n\n## 变更日志\n\n| x | y |\n';
  report(['', null, noSection, logOnly, twoLog].every(function (x) {
    return OLD.planBody(x) === NEW.planBody(x);
  }), '既有语义：空串／null／无忽略节／只带变更日志／双变更日志，改前改后逐字相同');
  report((NEW.planBody(twoChain).match(/^##[ \t]*轮次链/gm) || []).length === 1,
    '每个节名各只删第一次出现，不循环放大（双轮次链节只删前一节）',
    NEW.planBody(twoChain));
  const mixedOut = NEW.planBody(mixed);
  report(mixedOut.indexOf('链内容') < 0 && mixedOut.indexOf('## 变更日志') < 0
    && mixedOut.indexOf('## 正文') >= 0 && mixedOut.indexOf('落刀点 x') >= 0,
    '两节同时存在且中间夹正文：区间一次算完再合并删，不误吞正文', mixedOut);
  const orderA = '# 夹具\n\n## 轮次链\n\n链内容\n\n## 变更日志\n\n| x | y |\n\n## 正文\n\n落刀点 x\n';
  const orderB = '# 夹具\n\n## 变更日志\n\n| x | y |\n\n## 轮次链\n\n链内容\n\n## 正文\n\n落刀点 x\n';
  const oa = NEW.planBody(orderA);
  const ob = NEW.planBody(orderB);
  report(oa.indexOf('## 轮次链') < 0 && oa.indexOf('## 变更日志') < 0 && ob.indexOf('## 轮次链') < 0
    && ob.indexOf('## 变更日志') < 0 && oa === ob,
    '节序颠倒：两种顺序都删净两节、留下的正文逐字相同（无顺序依赖）',
    'A=' + JSON.stringify(oa) + ' B=' + JSON.stringify(ob));

  /* ── 判据 5：判据本体一处 ──────────────────────────────────────────────── */
  const kpSrc = fs.readFileSync(KP_ABS, 'utf8');
  report(REVIEW.CHAIN_HEAD === '## 轮次链'
    && kpSrc.indexOf("require('../tenonrail-review-chain.cjs').CHAIN_HEAD") >= 0
    && !/\[\s*'变更日志'\s*,\s*'轮次链'/.test(kpSrc),
    '节名唯一来源：判定库 require CHAIN_HEAD，不另写第二份「轮次链」字面判据');

  /* ── 判据 2：存量零影响（实证，不靠推理） ─────────────────────────────── */
  const mdFiles = [];
  (function walk(dir) {
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    names.forEach(function (d) {
      const abs = path.join(dir, d.name);
      if (d.isDirectory()) {
        /* 排除 .tmp-*  detached 工作树副本／.cache／dist：它们是跑 clean 时留下的整仓拷贝，
           既不是源码树，数量还会随跑数浮动（坑 #32 的快照味）。只扫真正的在仓 md。 */
        if (d.name === '.git' || d.name === 'node_modules' || d.name === '.cache'
          || d.name === 'dist' || d.name.indexOf('.tmp') === 0) return;
        walk(abs);
        return;
      }
      if (d.isFile() && d.name.endsWith('.md')) mdFiles.push(abs);
    });
  })(ROOT);
  let mismatch = 0;
  let withLog = 0;
  let withChain = 0;
  let skipped = 0;
  const firstBad = [];
  mdFiles.forEach(function (abs) {
    let md = '';
    try {
      if (fs.statSync(abs).size > 2 * 1024 * 1024) { skipped += 1; return; }
      md = fs.readFileSync(abs, 'utf8');
    } catch (e) { skipped += 1; return; }
    if (/^##[ \t]*变更日志/m.test(md)) withLog += 1;
    if (/^##[ \t]*轮次链/m.test(md)) withChain += 1;
    /* 字节逐字相同 ⇒ 同一 --path 下 plan_blob 必相同；比只比哈希更强且可全量跑。 */
    if (OLD.planBody(md) !== NEW.planBody(md)) {
      mismatch += 1;
      if (firstBad.length < 3) firstBad.push(path.relative(ROOT, abs).replace(/\\/g, '/'));
    }
  });
  report(mismatch === 0,
    '存量零影响：全仓 ' + mdFiles.length + ' 份 md（含变更日志 ' + withLog
      + ' 份、跳过 ' + skipped + ' 份）逐份比 planBody 字节，改前改后 0 处不同',
    'mismatch=' + mismatch + ' 首例=' + firstBad.join('、'));
  report(withChain === 0,
    '全仓现读 0 份 md 带「## 轮次链」节头（新增忽略节对存量稿没有可伤的面）',
    'withChain=' + withChain);

  /* 三份刀稿 + 抽样稿真跑 planBlob 两版对比（不只比 planBody 字节）。 */
  const sampled = [K1, K2, K3].concat(mdFiles.filter(function (abs) {
    return /^##[ \t]*变更日志/m.test(String(fs.readFileSync(abs, 'utf8') || ''));
  }).slice(0, 20));
  let blobDiff = 0;
  sampled.forEach(function (absOrRel) {
    const abs = path.isAbsolute(absOrRel) ? absOrRel : path.join(ROOT, absOrRel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
    const md = fs.readFileSync(abs, 'utf8');
    if (OLD.planBlob(ROOT, rel, md) !== NEW.planBlob(ROOT, rel, md)) blobDiff += 1;
  });
  report(blobDiff === 0,
    '真跑 planBlob：三份刀稿 + ' + Math.max(0, sampled.length - 3) + ' 份存量稿逐份两版哈希相同',
    'blobDiff=' + blobDiff);

  /* 两把旧锁：用改后实现现算 blob，逐把 lockSatisfies（不依赖 clean 报告新鲜度）。 */
  [K1, K2].forEach(function (planRel) {
    const md = read(planRel);
    const blob = NEW.planBlob(ROOT, planRel, md);
    ['gap3', 'check3'].forEach(function (kind) {
      const lockRel = 'docs/wip/' + path.basename(planRel).replace(/\.md$/, '') + '-' + kind + '.lock';
      const text = fs.existsSync(path.join(ROOT, lockRel.replace(/\//g, path.sep))) ? read(lockRel) : '';
      report(NEW.lockSatisfies(text, planRel, blob, kind) === true,
        '旧锁仍绿：' + (planRel.indexOf('第二刀') >= 0 ? '第二刀' : '第一刀') + ' ' + kind
          + '（改后现算 blob=' + blob.slice(0, 12) + '）', 'lock=' + lockRel);
    });
  });

  /* ── 真跑 CLI：存量双门不退化、本刀申报面零新增红 ───────────────────────
     存量零影响只许断「两把旧锁不失效」这一条关系，**不许断「postflight 整份全绿」**：
     后者是钉快照。本刀提交后 HEAD 前移，第二刀稿的 chainSink 用「开刀父提交..HEAD」无界取数，
     会把第三刀那笔算进第二刀的申报面，报「实物改动未申报：scripts/lib/tenonrail-knife-process.cjs」。
     这是第二刀增量门的潜在缺陷（本刀撞出来，须另起一刀单独走稿修），不是 plan_blob 锁失效，
     更不许本刀改判据抹平。非锁红逐条打进用例名显形，不许静默；这条断言在修好前后都成立。 */
  [K1, K2].forEach(function (planRel) {
    const r = cp.spawnSync(process.execPath, [POST, '--plan=' + planRel],
      { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
    const out = String(r.stdout || '') + String(r.stderr || '');
    const reds = out.split('\n').filter(function (l) { return l.indexOf('[FAIL]') === 0; });
    const lockReds = reds.filter(function (l) {
      return /锁件|plan_blob|evidence=|三审三核未过/.test(l);
    });
    const otherReds = reds.filter(function (l) { return lockReds.indexOf(l) < 0; });
    report(lockReds.length === 0 && out.indexOf('[family] dep-graph') >= 0,
      '真跑 postflight --plan=' + (planRel.indexOf('第二刀') >= 0 ? '第二刀稿' : '第一刀稿')
        + '：两把旧锁零红（无「锁件不成立／缺锁／evidence」）'
        + (otherReds.length
          ? '；另 ' + otherReds.length + ' 条非锁红逐条显形：' + otherReds.join(' ／ ')
          : '；且无其它红'),
      'exit=' + r.status + ' lockReds=' + lockReds.join(' | ')
        + ' tail=' + out.slice(-200).replace(/\n/g, ' | '));
  });

  (function () {
    /* 第四刀配套订正（只改夹具形态，断言一字不变）：原先把正式稿复制到 os.tmpdir()
       再跑 gate，属仓外夹具态，右端 <开刀父提交>..HEAD 会随后续刀提交不断长长，
       把别刀实物算进本刀申报面（第四刀提交后实测多出 3 件 scripts ⇒ 假红）。
       改直接用仓内正式稿路径：chainSink 走「该稿 gap3 锁入库笔」的有界右端，
       判据更严、钉关系不钉快照（坑 #32）。本刀稿与两把锁一字未动。 */
    const file = path.join(ROOT, K3);
    const env = Object.assign({}, process.env);
    delete env.TENONRAIL_REVIEW_CHAIN_FIXTURE;
    const r = cp.spawnSync(process.execPath, [GATE, '--check', file],
      { cwd: ROOT, encoding: 'utf8', env: env, timeout: 180000 });
    const out = String(r.stdout || '') + String(r.stderr || '');
    const chain = out.split('\n').filter(function (l) { return l.indexOf('[FAIL] 三审三核：') === 0; });
    report(chain.length === 0,
      '真跑 gate --check <第三刀稿>：本刀申报面／链节零新增「三审三核：」红（体裁天然红不算；仓内稿走有界锁锚）',
      'chain=' + chain.join(' / ') + ' exit=' + r.status);
  })();

  /* ── 既有硬锚套件：只断「本刀面零新增红」，不抹平既有红 ──────────────────
     该套件在未改的 HEAD 树上本来就有 1 条既有红（表头行首声明＋缺 gap3/check3 各红一条）。
     第二刀已立先例：既有红用 detached worktree 在未改树上跑同一套件、输出逐行 diff 为空
     ⇒ 按「本刀面零交集」放行，不擅自修、不抹平。这里不写「全绿」那种假话，
     只钉两件可证的关系：① 三条 plan_blob 断言全绿（本刀改的正是这一面）；
     ② 所有既有红的文字都与本刀面零交集。整树逐行 diff 是收口步骤，写进 evidence。 */
  const suite = require(path.join(ROOT, 'regression', 'local', 'knife-process.cjs'));
  const sr = await suite.run();
  const blobCases = sr.lines.filter(function (l) { return l.indexOf('plan_blob') >= 0; });
  const fails = sr.lines.filter(function (l) { return l.indexOf('[FAIL]') === 0; });
  const surfaceWords = ['plan_blob', 'planBody', '变更日志', '轮次链', 'lockSatisfies', 'hash', 'blob'];
  const surfaceReds = fails.filter(function (l) {
    return surfaceWords.some(function (w) { return l.indexOf(w) >= 0; });
  });
  report(blobCases.length === 3 && blobCases.every(function (l) { return l.indexOf('[OK]') === 0; }),
    '既有硬锚：三条 plan_blob 断言全绿（本刀改的正是这一面，不许削）', blobCases.join(' | '));
  report(surfaceReds.length === 0,
    '既有硬锚不退化：' + sr.lines.length + ' 格里 ' + fails.length
      + ' 条既有红全部与本刀面零交集（另由未改 HEAD 树 detached worktree 逐行 diff 为空证实，不擅自修、不抹平）',
    'surfaceReds=' + surfaceReds.join(' | ') + '；all=' + fails.join(' | '));

  /* ── 末尾复原 ──────────────────────────────────────────────────────────── */
  report(md5(GOOD) === GOOD_HASH && REVIEW.chainSink(GOOD).fails.length === 0
    && NEW.planBlob(ROOT, FIXTURE_REL, GOOD) === bGood,
    '末尾复原：好夹具 md5=' + GOOD_HASH.slice(0, 12) + ' 且正例链仍绿、blob 未漂');

  console.log('[反证] ' + total + ' 例／失败 ' + bad);
  process.exit(bad ? 2 : 0);
}

main().catch(function (e) {
  console.error('[FAIL] 反证自身抛错：' + (e && e.stack ? e.stack : e));
  process.exit(2);
});
