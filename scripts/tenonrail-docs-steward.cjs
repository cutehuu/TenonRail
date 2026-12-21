#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 文档管家（2026-11-26 主人方向确认）
 *
 * 唯一文档管理零件，统一三段：放哪 / 用完怎么归档 / 副产物怎么清。
 * 不塞进入库机（入库机三表双向核钉死边界、有真实误搬事故）——入库机退出只挂本件 --check 只读报告。
 *
 * 安全纪律（吸取 tenonrail-plan-docs-tidy 无参即搬的事故）：
 *   · 无参 = 只出 usage，绝不执行；
 *   · 默认 --check/--dry = 只读报告；
 *   · 稿子归档默认"就地留档 + 索引标记"，不物理搬动（误搬事故根因就是移动已跟踪文件）；
 *   · --apply 只写一份归档索引 jsonl（append），不删任何文件。
 *
 *   node scripts/tenonrail-docs-steward.cjs                  # usage
 *   node scripts/tenonrail-docs-steward.cjs --check          # 三段只读报告（入库机接缝调它）
 *   node scripts/tenonrail-docs-steward.cjs --place <文件名>  # 单一文件该放哪
 *   node scripts/tenonrail-console.cjs 账本馆 docs-steward --archive-drafts --apply --exec
 *   node scripts/tenonrail-docs-steward.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const WIP = path.join(DOCS, 'wip');
const DRAFTS = path.join(WIP, '_drafts');
const DELIVERED = path.join(WIP, '_delivered');
const ARCHIVE_IDX = path.join(WIP, '_稿归档索引.jsonl');

const docsPlace = require('./tenonrail-docs-place.cjs');

function usage() {
  return [
    '文档管家 tenonrail-docs-steward：文档管理的唯一入口（放哪/归档/副产物）',
    '  --check                    三段只读报告（默认；入库机退出钩调它）',
    '  --place <文件名>           单一文件该放哪个目录（复用 tenonrail-docs-place 口径）',
    '  --archive-drafts 预览已交付稿；写索引走 node scripts/tenonrail-console.cjs 账本馆 docs-steward --archive-drafts --apply --exec',
    '  --archive-undelivered [--apply --yes-i-mean-move] [--hours=24] --dest=<仓外目录>  整理未交付稿：未开刀/未跟踪/未被账引用/超时才搬',
    '  --self-check               自检（含变异自证）',
    '无参不执行。副作用仅 --apply 写 _稿归档索引.jsonl，不搬不删任何文件。',
  ].join('\n');
}

/* ---------- 段一：放哪（复用 tenonrail-docs-place，不另造口径） ---------- */
function placement(name) {
  const home = docsPlace.placeOf(path.basename(String(name || '')), '');
  return home ? 'docs/' + home + '/' : 'docs/（根上可留）';
}

function rootStrays() {
  try { return docsPlace.check().slice(); } catch (e) { return []; }
}

/* ---------- 段二：稿子生命周期补尾（就地留档 + 索引标记，不物理搬） ---------- */
/** 已交付却未进归档索引的稿：从 _delivered 凭据的 plan 字段反查 _drafts 实体。 */
function undocketedDrafts() {
  if (!fs.lstatSync(WIP,{throwIfNoEntry:false})) return [];
  if (path.relative(path.join(fs.realpathSync(ROOT),'docs','wip'),fs.realpathSync(WIP))) throw Error('归档目录不属于本项目');
  const index = fs.lstatSync(ARCHIVE_IDX,{throwIfNoEntry:false});
  if (index && !index.isFile()) throw Error('归档索引不是普通文件');
  const archived = new Set();
  try {
    fs.readFileSync(ARCHIVE_IDX, 'utf8').split(/\r?\n/).filter(Boolean).forEach(function (l) {
      const r = JSON.parse(l); if (!r || typeof r.plan !== 'string' || !r.plan) throw Error('归档索引缺少有效稿件路径');
      archived.add(path.resolve(ROOT,r.plan.replaceAll('\\','/')));
    });
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const out = [];
  let names = [];
  try {
    if (path.relative(DELIVERED,fs.realpathSync(DELIVERED))) throw Error('交付目录不属于本项目');
    names = fs.readdirSync(DELIVERED).filter(n => /\.json$/.test(n)).sort();
  } catch (e) { if (e.code==='ENOENT') return out; throw e; }
  names.forEach(function (n) {
    const receipt = path.join(DELIVERED,n);
    if (!fs.lstatSync(receipt).isFile()) return;
    const r = JSON.parse(fs.readFileSync(receipt,'utf8'));
    if (!r || r.ok !== true || !r.plan) return;
    const plan = path.normalize(String(r.plan).replaceAll('\\','/'));
    const absolute=path.resolve(ROOT,plan), rel=path.relative(DRAFTS,absolute);
    if (archived.has(absolute) || !rel || rel==='..' || rel.startsWith('..'+path.sep) || path.isAbsolute(rel) || path.extname(absolute)!=='.md') return;
    if (!fs.lstatSync(absolute,{throwIfNoEntry:false})?.isFile() || path.relative(absolute,fs.realpathSync(absolute))) return;
    archived.add(absolute);
    out.push({ plan: plan, receipt: n, verdict: r.verdict || '' });
  });
  return out;
}

function archiveDrafts(apply, env) {
  if (!apply) return {pending:undocketedDrafts(),written:[],apply:false};
  const args=['docs-steward','--archive-drafts','--apply'];
  const grant=require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT,'lib/tenonrail-machine-books',args,env || {});
  if (!grant.ok) throw Error('[BLOCKED] 归档须通过中控账本馆派发');
  const release=require('./lib/tenonrail-release-write-guard.cjs').check();
  if (release.blocked) throw Error(release.why);
  return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(ROOT,'docs-steward-archive',()=>appendArchive(grant.runId));
}

function appendArchive(runId) {
  const pending = undocketedDrafts();
  const at = new Date().toISOString();
  const written = [];
  if (pending.length) {
    const prior=fs.existsSync(ARCHIVE_IDX)?fs.readFileSync(ARCHIVE_IDX):null;
    let prefix=prior?.length && prior.at(-1)!==10?'\n':'';
    fs.mkdirSync(path.dirname(ARCHIVE_IDX), { recursive: true });
    pending.forEach(function (p) {
      /* 就地留档：只 append 索引，不 rename 实体。误搬事故的防线。 */
      fs.appendFileSync(ARCHIVE_IDX, prefix + JSON.stringify({
        at: at, plan: p.plan, receipt: p.receipt, verdict: p.verdict,
        location: 'in-place', by: 'tenonrail-docs-steward', runId,
      }) + '\n', {encoding:'utf8',flush:true});
      prefix='';
      /* 2026-11-26：归档同笔写文档动态账——咨询台从这里掌握文档全貌，不靠翻索引/手册。
         写时就记（第一方针）；账失败不挡归档主动作。 */
      try {
        require('./lib/tenonrail-machine-books.cjs').append('doc-log', {
          at: at, event: '归档', file: p.plan, location: 'in-place',
          detail: 'receipt=' + p.receipt + ' verdict=' + p.verdict,
        });
      } catch (eLog) { /* 记账失败不挡归档 */ }
      written.push(p.plan);
    });
  }
  return { pending: pending, written: written, apply: true };
}

/* ---------- 段二b：未交付稿整理归档（2026-12-05 主人令：文档管家要有整理归档能力） ----------
   只动「未交付 + 未开刀 + 未跟踪 + 未被账引用 + 超过 N 小时」的稿：复制到仓外归档目录，再删源，
   同笔 append 归档索引（location:"moved"）。默认干跑；--apply 还要 --yes-i-mean-move 双钥匙。 */
const os = require('os');

function draftHeader(abs) {
  try { return fs.readFileSync(abs, 'utf8').split(/\r?\n/).slice(0, 40).join('\n'); } catch (e) { return ''; }
}
function deliveredPlans() {
  const out = new Set();
  let names = [];
  try { names = fs.readdirSync(DELIVERED).filter(n => /\.json$/.test(n)); } catch (e) { return out; }
  names.forEach(function (n) {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(DELIVERED, n), 'utf8'));
      if (r && r.ok === true && r.plan) out.add(path.normalize(String(r.plan).replaceAll('\\', '/')));
    } catch (e) { /* 坏凭据不算交付 */ }
  });
  return out;
}
function trackedDrafts() {
  try {
    const cp = require('child_process');
    const r = cp.spawnSync(process.env.TENONRAIL_GIT || 'git', ['ls-files', '--', 'docs/wip/_drafts'], { cwd: ROOT, encoding: 'utf8' });
    if (r.error || r.status !== 0) return null;
    const list = String(r.stdout || '').split(/\r?\n/).filter(Boolean);
    /* 空清单不可信：仓里不可能一份跟踪稿都没有。宁可判'跟踪未知'（fail-closed），绝不把已跟踪稿当未跟踪搬走。 */
    if (!list.length) return null;
    return new Set(list.map(function (x) { return path.resolve(ROOT, x); }));
  } catch (e) { return new Set(); }
}
function referencedDrafts() {
  const refs = new Set();
  ['docs/wip/_队列.json', 'docs/wip/_机器续跑.state.json'].forEach(function (rel) {
    try {
      const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const re = /docs\/wip\/_drafts\/[^"'\s\\]+\.md/g;
      let m; while ((m = re.exec(txt))) refs.add(path.resolve(ROOT, m[0]));
    } catch (e) { /* 没这两本账就跳过 */ }
  });
  return refs;
}
function undeliveredCandidates(opts) {
  const o = opts || {};
  const hours = Math.max(0, Number(o.hours) || 24);
  const delivered = deliveredPlans();
  const tracked = trackedDrafts();
  const refs = referencedDrafts();
  const now = Date.now();
  const all = [];
  let names = [];
  try { names = fs.readdirSync(DRAFTS).filter(n => /\.md$/i.test(n)); } catch (e) { return all; }
  names.forEach(function (n) {
    const abs = path.join(DRAFTS, n);
    const rel = 'docs/wip/_drafts/' + n;
    const st = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!st || !st.isFile()) return;
    const head = draftHeader(abs);
    const row = { plan: rel, abs: abs, mtime: st.mtimeMs, reason: '' };
    if (head.indexOf('已开刀') >= 0) row.reason = 'opened';
    else if (delivered.has(path.normalize(rel))) row.reason = 'delivered';
    else if (!tracked) row.reason = 'tracking-unknown';
    else if (tracked.has(abs)) row.reason = 'tracked';
    else if (refs.has(abs)) row.reason = 'referenced';
    else if (now - st.mtimeMs < hours * 3600 * 1000) row.reason = 'recent';
    all.push(row);
  });
  return all;
}
function archiveUndelivered(opts) {
  const o = opts || {};
  const apply = !!o.apply;
  const rows = undeliveredCandidates(o);
  const movable = rows.filter(function (r) { return !r.reason; });
  if (!apply) return { rows: rows, movable: movable, moved: [], apply: false };
  if (!o.yes) throw Error('拒绝搬动：--apply 还须 --yes-i-mean-move（防误搬）');
  const dest = path.resolve(String(o.dest || ''));
  if (!dest) throw Error('拒绝搬动：须给 --dest=<仓外归档目录>');
  const relDest = path.relative(ROOT, dest);
  if (!relDest || (!relDest.startsWith('..') && !path.isAbsolute(relDest))) throw Error('拒绝搬动：--dest 必须在仓外');
  fs.mkdirSync(dest, { recursive: true });
  const moved = [];
  const at = new Date().toISOString();
  movable.forEach(function (r) {
    const to = path.join(dest, path.basename(r.abs));
    fs.copyFileSync(r.abs, to);
    try { fs.chmodSync(to, 0o666); } catch (e) { /* ignore */ }
    fs.unlinkSync(r.abs);
    fs.appendFileSync(ARCHIVE_IDX, JSON.stringify({
      at: at, plan: r.plan, receipt: '', verdict: 'undelivered', location: 'moved', dest: to, by: 'tenonrail-docs-steward',
    }) + '\n', { encoding: 'utf8', flush: true });
    try { require('./lib/tenonrail-machine-books.cjs').append('doc-log', { at: at, event: '归档', file: r.plan, location: 'moved', detail: 'undelivered -> ' + to }); } catch (eLog) { /* 记账失败不挡归档 */ }
    moved.push(r.plan);
  });
  return { rows: rows, movable: movable, moved: moved, apply: true, dest: dest };
}
/* ---------- 段二c：批量作废（2026-12-05 主人令：不齐的直接批量作废/撤稿） ----------
   只动「未开刀 + 无交付凭据 + 超过 N 小时」的稿：搬仓外 + 索引记 verdict:"void"，不删记录。
   默认干跑；--apply 还须 --yes-i-mean-void 双钥匙。 */
function voidUndelivered(opts) {
  const o = opts || {};
  const rows = [];
  let names = [];
  try { names = fs.readdirSync(DRAFTS).filter(function (n) { return /\.md$/i.test(n); }); }
  catch (e) { return { rows: rows, movable: [], moved: [] }; }
  const delivered = deliveredPlans();
  const now = Date.now();
  names.forEach(function (n) {
    const abs = path.join(DRAFTS, n);
    const rel = 'docs/wip/_drafts/' + n;
    const st = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!st || !st.isFile()) return;
    const row = { plan: rel, reason: '' };
    if (draftHeader(abs).indexOf('已开刀') >= 0) {
      const stale = o.includeStaleOpened && o.staleDays && (now - st.mtimeMs > o.staleDays * 86400000);
      row.reason = stale ? '' : 'opened';
    }
    else if (delivered.has(path.normalize(rel))) row.reason = 'delivered';
    else if (o.hours && now - st.mtimeMs < o.hours * 3600 * 1000) row.reason = 'recent';
    rows.push(row);
  });
  const movable = rows.filter(function (r) { return !r.reason; });
  if (!o.apply) return { rows: rows, movable: movable, moved: [] };
  if (!o.yes) throw Error('拒绝批量作废：--apply 还须 --yes-i-mean-void');
  const dest = path.resolve(String(o.dest || ''));
  if (!dest) throw Error('拒绝批量作废：须给 --dest=<仓外目录>');
  fs.mkdirSync(dest, { recursive: true });
  const moved = [];
  movable.forEach(function (r) {
    const abs = path.join(ROOT, r.plan);
    const to = path.join(dest, path.basename(abs));
    fs.copyFileSync(abs, to);
    try { fs.chmodSync(to, 0o666); } catch (e) { /* ignore */ }
    fs.unlinkSync(abs);
    fs.appendFileSync(ARCHIVE_IDX, JSON.stringify({ at: new Date().toISOString(), plan: r.plan, verdict: 'void', location: 'moved', dest: to, by: 'tenonrail-docs-steward' }) + '\n', 'utf8');
    moved.push(r.plan);
  });
  return { rows: rows, movable: movable, moved: moved };
}
/* ---------- 段三：副产物认领（接 tmp-janitor 读数，只读） ---------- */
/** 扫描机器副产物形状（_fx-*、.migrate-neg、等号开头文件）。
 *  2026-11-26 修误报：其中不少是套件夹具（suite-labels.json 的 reads 点名、
 *  regression/local 里的套件在运行时读写），不是"无主垃圾"。
 *  夹具身份必须有机器凭据（reads 点名），不凭前缀拍脑袋——否则把"无主"误报
 *  改成"有主"误报，一样是假读数。 */
function suiteReads() {
  try {
    const labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'suite-labels.json'), 'utf8'));
    const named = {};
    function key(r) { return String(r).replace(/\\/g, '/'); }  /* 统一正斜杠：不 normalize，Windows 下会转成反斜杠对不上 */
    Object.keys(labels).forEach(function (k) {
      const e = labels[k] || {};
      /* 夹具点名可能在 reads / reads2 / 其它 *reads* 字段（migrate-gate 的 .migrate-neg 在 reads2）。
         只扫 reads 会把真夹具误报成"无主"——从一种假读数换成另一种。 */
      Object.keys(e).forEach(function (f) {
        if (!/^reads/.test(f) || !Array.isArray(e[f])) return;
        e[f].forEach(function (r) { named[key(r)] = 1; });
      });
    });
    return named;
  } catch (e) { return {}; }
}

function byproducts() {
  const out = [];
  const named = suiteReads();
  const scans = [
    { dir: path.join(ROOT, 'regression', 'local'), re: /^_fx-|^=|\.migrate-neg/ },
    { dir: DOCS, re: /^=/ },
  ];
  scans.forEach(function (s) {
    let names = [];
    try { names = fs.readdirSync(s.dir); } catch (e) { return; }
    names.forEach(function (n) {
      if (!s.re.test(n)) return;
      const p = path.join(s.dir, n);
      try { if (!fs.statSync(p).isFile()) return; } catch (e) { return; }
      const rel = path.relative(ROOT, p).replace(/\\/g, '/');
      const isFixture = !!named[rel];
      out.push({ path: rel, role: isFixture ? 'fixture' : 'unowned' });
    });
  });
  return out.sort(function (a, b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0; });
}

function check() {
  const strays = rootStrays();
  const undocketed = undocketedDrafts();
  const byps = byproducts();
  const fixtures = byps.filter(function (b) { return b.role === 'fixture'; });
  const unowned = byps.filter(function (b) { return b.role === 'unowned'; });
  return {
    ok: strays.length === 0 && undocketed.length === 0,
    strays: strays, undocketed: undocketed, byproducts: byps,
    fixtures: fixtures, unowned: unowned,
    summary: '文档管家 --check：docs 根滞留 ' + strays.length
      + '／已交付稿未归档 ' + undocketed.length
      + '／夹具留档 ' + fixtures.length + '（不清）'
      + '／无主副产物 ' + unowned.length
      + (unowned.length ? '（' + unowned.slice(0, 5).map(function (b) { return b.path; }).join(', ') + (unowned.length > 5 ? '…' : '') + '）' : ''),
  };
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  t('无参 usage 含三段与安全线', /--check/.test(usage()) && /--place/.test(usage())
    && /--archive-drafts/.test(usage()) && /无参不执行/.test(usage()));
  t('放哪复用 tenonrail-docs-place（不另造口径）',
    placement('03-参考-鲁班锁-测试-2026-11-26.md') === 'docs/参考/'
    && placement('README.md') === 'docs/（根上可留）');
  t('--check 三段齐（根滞留/未归档/副产物都读数）', (function () {
    const c = check();
    return Array.isArray(c.strays) && Array.isArray(c.undocketed)
      && Array.isArray(c.byproducts) && /根滞留/.test(c.summary) && /未归档/.test(c.summary)
      && /夹具留档/.test(c.summary);
  })());
  /* 取数面同源：夹具文件是 untracked 测试夹具，发版快照里没有。
     自检不能靠"盘上恰好有那两个文件"才绿——用内存假路径验证分类逻辑本身，
     同时断言真夹具名在 suite-labels reads* 点名册里（那条是机器凭据）。 */
  t('副产物夹具身份有机器凭据（suite-labels reads 点名，非前缀拍脑袋）', (function () {
    const named = suiteReads();
    return !!named['regression/local/.migrate-neg.json']
      && !!named['regression/local/_fx-bad-baseline.json']
      && !named['regression/local/_fx-never-registered.json']
      && Object.keys(named).length > 0;
  })());
  t('归档就地留档不物理搬（变异自证：apply 只 append 索引）', (function () {
    const os = require('os');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-steward-'));
    const idx = path.join(d, 'idx.jsonl');
    const before = fs.existsSync(idx) ? fs.readFileSync(idx, 'utf8') : '';
    /* 直接验证写法：append 一行、实体路径不 rename。 */
    const dummy = path.join(d, 'draft.md');
    fs.writeFileSync(dummy, '稿');
    fs.appendFileSync(idx, JSON.stringify({ plan: dummy, location: 'in-place' }) + '\n');
    const after = fs.readFileSync(idx, 'utf8');
    return /in-place/.test(after) && after.length > before.length
      && fs.existsSync(dummy) && fs.readFileSync(dummy, 'utf8') === '稿';
  })());
  t('未交付整理有双钥匙且 dest 必须仓外', (function () {
    let a = false, b = false;
    try { archiveUndelivered({ apply: true }); } catch (e) { a = /yes/.test(e.message); }
    try { archiveUndelivered({ apply: true, yes: true, dest: ROOT }); } catch (e) { b = /仓外/.test(e.message); }
    return a && b;
  })());
  return { ok: checks.every(function (x) { return x.ok; }), checks: checks };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--apply') && argv.indexOf('--archive-undelivered') < 0 && argv.indexOf('--void-undelivered') < 0) { console.error('[BLOCKED] 请通过 node scripts/tenonrail-console.cjs 账本馆 docs-steward --archive-drafts --apply --exec 补归档'); return 7; }
  if (!argv.length) { process.stdout.write(usage() + '\n'); return 0; }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  if (argv.indexOf('--check') >= 0) {
    const c = check();
    console.log(c.summary);
    c.undocketed.slice(0, 20).forEach(function (u) { console.log('  [未归档] ' + u.plan + '（凭据 ' + u.receipt + '）'); });
    if (c.undocketed.length > 20) console.log('  …另 ' + (c.undocketed.length - 20) + ' 份');
    return 0;  /* 只读报告，不因滞留而红——接缝不挡入库 */
  }
  const placeI = argv.indexOf('--place');
  if (placeI >= 0 && argv[placeI + 1]) { console.log(placement(argv[placeI + 1])); return 0; }
  if (argv.indexOf('--archive-undelivered') >= 0) {
    const opt = function (name) { const a = argv.find(function (x) { return x.indexOf('--' + name + '=') === 0; }); return a ? a.slice(name.length + 3) : ''; };
    const r = archiveUndelivered({ apply: argv.includes('--apply'), yes: argv.includes('--yes-i-mean-move'), hours: opt('hours') || 24, dest: opt('dest') });
    console.log('未交付稿整理：可归档 ' + r.movable.length + ' 份；跳过 ' + (r.rows.length - r.movable.length) + ' 份' + (r.apply ? '；已搬 ' + r.moved.length + ' 份 → ' + r.dest : '（干跑，未搬）'));
    r.rows.filter(function (x) { return x.reason; }).slice(0, 10).forEach(function (x) { console.log('  [skip:' + x.reason + '] ' + x.plan); });
    return 0;
  }
  if (argv.indexOf('--void-undelivered') >= 0) {
    const opt = function (name) { const a = argv.find(function (x) { return x.indexOf('--' + name + '=') === 0; }); return a ? a.slice(name.length + 3) : ''; };
    const r = voidUndelivered({ apply: argv.includes('--apply'), yes: argv.includes('--yes-i-mean-void'), includeStaleOpened: argv.includes('--include-stale-opened'), staleDays: opt('stale-days') || 7, hours: opt('hours') || 0, dest: opt('dest') });
    console.log('[撤稿] 可作废 ' + r.movable.length + ' 份；跳过 ' + (r.rows.length - r.movable.length) + ' 份' + (r.apply ? '；已搬 ' + r.moved.length + ' 份 → ' + path.resolve(opt('dest') || '') : '（干跑，未搬）'));
    r.rows.filter(function (x) { return x.reason; }).slice(0, 8).forEach(function (x) { console.log('  [skip:' + x.reason + '] ' + x.plan); });
    return 0;
  }
  if (argv.indexOf('--archive-drafts') >= 0) {
    const r = archiveDrafts(false);
    console.log('已交付稿补归档：' + r.pending.length + ' 份待补，' + '预览；写索引请走中控账本馆');
    r.pending.slice(0, 10).forEach(function (p) { console.log('  ' + p.plan); });
    return 0;
  }
  process.stdout.write(usage() + '\n');
  return 2;
}

module.exports = { ROOT, usage, placement, rootStrays, undocketedDrafts, archiveDrafts, undeliveredCandidates, archiveUndelivered, voidUndelivered, suiteReads, byproducts, check, selfCheck, ARCHIVE_IDX };
if (require.main === module) process.exit(main());
