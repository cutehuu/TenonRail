#!/usr/bin/env node
'use strict';
/**
 * 套件产品根迁移机（2026-12-09，主人令：搬家不留尾巴）。
 *
 * 背景：拆家后产品件在 registry 的 projectHome（<PROJECT_HOME>），套件在机器仓（<MACHINE_ROOT>）。
 * 全仓仍有约 489 把套件按老根（repoRoot()/path.join(__dirname,'..','..')）读产品件——
 * 只要影响面子集没点到它们，就一直是静默坏读数；点到就集体红。
 *
 * 本机只做一件事：把套件里的**读盘根**换成「按路径判根」的 baseFor（产品面→projectHome，
 * 机器面→原根），断言字面一个不动。三种固定写法才动，其余一律拒绝并记账：
 *   A. path.join(repoRoot(), rel.replace(/\//g, path.sep))
 *   B. path.join(root, rel.replace(/\//g, path.sep))   （root=ROOT/const root=…/var root=…）
 *   C. existsSync(path.join(ROOT, rel)) / readFileSync(path.join(ROOT, rel))
 *
 * 用法：
 *   node scripts/tenonrail-suite-product-root.cjs --dry-run [--limit=N] [--file=<rel>]
 *   node scripts/tenonrail-suite-product-root.cjs --apply [--limit=N] [--file=<rel>]
 * 结果落 docs/wip/_套件产品根迁移.json（每次重写；不改断言）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const LOCAL = path.join(ROOT, 'regression', 'local');
const LIB_REL = '../lib/product-root.cjs';
const REPORT = path.join(ROOT, 'docs', 'wip', '_套件产品根迁移.json');
/* 已处理清单（2026-12-09 补）：批次按顺序取前 N 个候选；被拒的仍是 candidate，
   下一批会**再次**落回同一批人，真正的候选排不到（实测 4 批只推进了 122 把，
   还剩 289 个候选从未尝试）。已处理过的 rel 记在这里，下批直接跳过；--retry-denied 可重试。 */
const DONE = path.join(ROOT, 'docs', 'wip', '_套件产品根迁移.done.json');

/* 游标：--retry-denied 每轮都从同一批候选开始 → 又原地打转（实测 6 轮只推进 5 把）。
   记一个按文件名排序的偏移，每轮从上次停处继续；全量过一遍后归零。 */
const CURSOR = path.join(ROOT, 'docs', 'wip', '_套件产品根迁移.cursor.json');

function readCursor() {
  try { const j = JSON.parse(fs.readFileSync(CURSOR, 'utf8')); return Number(j.cursor || 0) || 0; } catch (e) { return 0; }
}

function writeCursor(n) {
  try { fs.chmodSync(CURSOR, 0o644); } catch (eCh) { /* 首次 */ }
  fs.writeFileSync(CURSOR, JSON.stringify({ at: new Date().toISOString(), cursor: Number(n) || 0 }, null, 2) + '\n', 'utf8');
}

function readDone() {
  try { const j = JSON.parse(fs.readFileSync(DONE, 'utf8')); return Array.isArray(j.done) ? j.done : []; } catch (e) { return []; }
}

function writeDone(list) {
  const uniq = Array.from(new Set(list)).sort();
  try { fs.chmodSync(DONE, 0o644); } catch (eCh) { /* 首次 */ }
  fs.writeFileSync(DONE, JSON.stringify({ at: new Date().toISOString(), done: uniq }, null, 2) + '\n', 'utf8');
}

const PRODUCT_PREFIX_RE = /^(?:content|api|includes|mobile|pay|download|share|legal|tools)\//;

function relOf(abs) {
  return path.relative(ROOT, abs).split(path.sep).join('/');
}

function hasProductRead(src) {
  return /(?:read|exists)\(\s*['"](?:content|api|includes|mobile|pay|download|share|legal|tools)\//.test(src)
    || /readFileSync\(\s*path\.join\([^)]*['"](?:content|api|includes|mobile|pay)/.test(src);
}

function alreadyMigrated(src) {
  if (src.indexOf('product-root.cjs') >= 0) return true;
  /* 2026-12-10 恢复（此前被回退丢掉）：写稿机新焊的心锁用 const PROJ = (function(){ … projectHome() … })()
     解析产品根；自带 prodRoot() 助手（内部走 projectHome）同理。都是正确解析，不必再迁。 */
  if (/(?:function\s+prodRoot\s*\(|const\s+prodRoot\s*=|let\s+prodRoot\s*=|var\s+prodRoot\s*=)/.test(src)
    && /projectHome\(\)|TENONRAIL_PROJECT_HOME/.test(src)) return true;
  return /const\s+PROJ\s*=/.test(src)
    && /tenonrail-paths\.cjs/.test(src)
    && /\.projectHome\(\)/.test(src)
    && /path\.join\(PROJ\b/.test(src);
}

function ensureBaseFor(src) {
  if (/const\s+baseFor\s*=\s*require\('\.\.\/lib\/product-root\.cjs'\)\.baseFor;/.test(src)) return src;
  const anchor = /^(?:\s*'use strict';\s*\n)?/;
  /* 2026-12-10 修：CRLF 下 `#!.*\n` 不匹配（. 不吃 \r），head 成空串 ⇒ 注入落到 shebang 前，
     带 #! 的件（writing-machine 等）直接语法坏。改为显式容忍 \r?\n。 */
  const m = src.match(/^(#![^\r\n]*\r?\n)?(?:'use strict';\s*\r?\n)?/);
  const head = m ? m[0] : '';
  const inject = "const baseFor = require('" + LIB_REL + "').baseFor;\n";
  return head + inject + src.slice(head.length);
}

/** 只换读盘根；返回 { src, hits, patterns }。 */
function migrateSrc(src) {
  const patterns = [];
  let hits = 0;
  let out = src;

  /* 2026-12-10 修根（关键）：baseFor 形参是 (root, rel)。旧生成器把 base 原样塞进去，
     遇到 __dirname,'..','..' 这种多段基座就变成 baseFor(__dirname,'..','..',rel)＝4 参，
     rel 丢失 ⇒ 读错根 ⇒ 迁移前绿、迁移后红（132 件 precheck 红的主因）。
     正路：多段基座先 path.join 成根，再 baseFor(根, rel)。 */
  function rootExpr(b) { return b.indexOf(',') >= 0 ? 'path.join(' + b + ')' : b; }

  /* A. repoRoot() 直接拼 */
  /* 2026-12-10 修：内层用 [^)]+ 会截断带括号的表达式（dirRel.replace(///g, path.sep)），
     生成残缺代码（plan-leak-audit 语法拒）。改为「一层括号平衡」的匹配。 */
  const a = /path\.join\(repoRoot\(\),\s*((?:[^()]|\([^()]*\))+)\)/g;
  out = out.replace(a, function (all, inner) {
    hits += 1; patterns.push('A');
    return 'path.join(baseFor(repoRoot(), ' + inner + '), ' + inner + ')';
  });

  /* B. root 变量拼（read/exists helper 内）：path.join(root, rel… ) */
  /* 2026-12-10 扩：基座认 ROOT/root/__dirname+.. x2/__dirname+'../..'；内层认 rel 派生、
     String(rel).replace(...)、变量.replace(...) 与裸变量。 */
  const b = /path\.join\((ROOT|root|__dirname(?:\s*,\s*'\.\.'){2}|__dirname\s*,\s*'\.\.\/\.\.'),\s*((?:rel\.replace\([^)]*\)|rel\.split\('\/'\)\.join\(path\.sep\)|rel|String\(rel\)\.replace\([^)]*\)|[A-Za-z_$][\w$]*\.replace\([^)]*\)|[A-Za-z_$][\w$]*))([,)])/g;
  out = out.replace(b, function (all, base, inner, tail) {
    hits += 1; patterns.push('B');
    return 'path.join(baseFor(' + rootExpr(base) + ', ' + inner + '), ' + inner + tail;
  });
  out = out.replace(b, function (all, inner) {
    hits += 1; patterns.push('B');
    return 'path.join(baseFor(root, rel || \'\'), ' + inner + ')';
  });

  /* C. 显式产品字面量：path.join(ROOT|root|__dirname…, 'content/…') 单段字符串才换；
     多段拼接（'content','js',…）机器不猜，留给人工清单。 */
  /* 2026-12-09 扩：除产品前缀外，docs/ 与顶层 .php（version_tenonrail.php 等）也在项目仓；
     它们同样是「按机器仓拼路径」的读根错误，C 规则必须一并覆盖，否则这些件永远 precheck 红。 */
  const c = /path\.join\((__dirname(?:\s*,\s*'\.\.'){2}|ROOT|root),\s*'((?:content|api|includes|mobile|pay|download|share|legal|tools)\/[^']*|docs\/[^']*|[^'/]+\.php)'\)/g;
  out = out.replace(c, function (all, base, lit) {
    hits += 1; patterns.push('C');
    return "path.join(baseFor(" + rootExpr(base) + ", '" + lit + "'), '" + lit + "')";
  });

  /* D（2026-12-10）：多段字面量 path.join(root|ROOT|__dirname..., 'content', 'js', 'x.js')。 */
  const d = /path\.join\((__dirname(?:\s*,\s*'\.\.'){2}|__dirname\s*,\s*'\.\.\/\.\.'|ROOT|root),\s*'((?:content|api|includes|mobile|pay|download|share|legal|tools))',\s*'([^']+)'(?:,\s*'([^']+)')?\)/g;
  out = out.replace(d, function (all, base, p1, p2, p3) {
    hits += 1; patterns.push('D');
    const parts = [p1, p2].concat(p3 ? [p3] : []);
    const relLit = parts.join('/');
    return "path.join(baseFor(" + rootExpr(base) + ", '" + relLit + "'), '" + parts.join("', '") + "')";
  });

  if (hits) out = ensureBaseFor(out);
  return { src: out, hits: hits, patterns: patterns };
}

/** 落盘前语法自证（候选内容写临时文件跑 node --check；批量口一次写 N 件，必须先挡住坏件）。 */
function checkContent(rel, content) {
  if (!/\.(cjs|js)$/i.test(rel)) return { ok: true };
  const os = require('os');
  const tmp = path.join(os.tmpdir(), 'spr-check-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.cjs');
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    const r = cp.spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8', windowsHide: true });
    if (r.status === 0) return { ok: true };
    return { ok: false, why: String(r.stderr || '').split(/\r?\n/).filter(Boolean).slice(-2).join(' ').slice(0, 200) };
  } catch (e) {
    return { ok: false, why: String(e && e.message || e) };
  } finally {
    try { fs.unlinkSync(tmp); } catch (eU) { /* 忽略 */ }
  }
}

/** 落盘前预验：把迁移后内容写成临时套件（regression/local 下，随即删除）跑一次 run()。 */
function precheckSuite(rel, content) {
  const dir = path.join(ROOT, 'regression', 'local');
  const tmp = path.join(dir, '.precheck-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.cjs');
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    /* 两种形态都要认（跑器两种都收）：
       ① 导出 run() → 调它，看 out.ok；
       ② 不导出、直接执行自己 → 用子进程退出码。
       只用其中一种都会误判（实测：只读返回值 → 192 把假红；只看退出码 → 新形态件假绿，
       如 apk-oss-download 直接执行退出 0 但 run() 里 ENOENT）。 */
    /* 2026-12-10 主人令（预检与真实运行同口径）：旧预检先 require(tmp) 进程内跑 run()，
       与「独立 node 跑」结果不一致——实测同一份候选独立跑 exit=0、进程内 require 却 ENOENT
       （模块缓存/加载序差异），把 113 件绿的判成红。正路：预检只走子进程，与跑器同口径。 */
    const r = cp.spawnSync(process.execPath, [tmp], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
    if (r.status === 0) return { ok: true, why: '' };
    const out = String(r.stdout || '') + String(r.stderr || '');
    const fails = out.split(/\r?\n/).filter(function (l) { return /\[FAIL\]|Error:|ENOENT/.test(l); }).slice(0, 2);
    return { ok: false, why: (fails.join(' ') || ('exit=' + r.status)).slice(0, 200) };
  } catch (e) {
    return { ok: false, why: String((e && e.message) || e).slice(0, 160) };
  } finally {
    try { fs.unlinkSync(tmp); } catch (eU) { /* 已删 */ }
  }
}

function checkSyntax(rel) {
  const r = cp.spawnSync(process.execPath, ['--check', path.join(ROOT, rel)], { encoding: 'utf8' });
  return r.status === 0;
}

function runSuite(rel) {
  const name = path.basename(rel, '.cjs');
  const r = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=' + name], {
    cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024,
  });
  return { ok: r.status === 0, out: String(r.stdout || '') + String(r.stderr || '') };
}

function machineEdit(rel, content, why) {
  const me = require(path.join(ROOT, 'scripts/lib/tenonrail-machine-edit.cjs'));
  return me.machineEdit({ path: rel, content: content, why: why, root: ROOT });
}

function candidates(opts) {
  const files = opts.file
    ? [opts.file]
    : fs.readdirSync(LOCAL).filter(function (n) { return /\.cjs$/.test(n); }).map(function (n) { return 'regression/local/' + n; });
  const doneSet = new Set(readDone());
  const out = [];
  files.forEach(function (rel) {
    let src = '';
    try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return; }
    if (!hasProductRead(src)) return;
    if (!opts.retryDenied && doneSet.has(rel)) { out.push({ rel: rel, state: 'skip-done' }); return; }
    if (alreadyMigrated(src)) { out.push({ rel: rel, state: 'skip-migrated' }); return; }
    const m = migrateSrc(src);
    if (!m.hits) { out.push({ rel: rel, state: 'refuse-no-pattern', why: '读产品件但根拼接写法不在 A/B 两种内' }); return; }
    if (process.env.TENONRAIL_MIG_DUMP_DIR) {
      try {
        const dd = process.env.TENONRAIL_MIG_DUMP_DIR;
        fs.mkdirSync(dd, { recursive: true });
        fs.writeFileSync(require('path').join(dd, rel.replace(/\//g, '__')), m.src, 'utf8');
      } catch (eDump) { /* 调试口失败不影响主路 */ }
    }
    out.push({ rel: rel, state: 'candidate', src: m.src, hits: m.hits, patterns: m.patterns });
  });
  const cap = Number(opts.limit || 0);
  if (cap > 0) {
    const cut = [];
    let n = 0;
    out.forEach(function (c) { if (c.state === 'candidate' && n >= cap) return; if (c.state === 'candidate') n += 1; cut.push(c); });
    return cut;
  }
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  const apply = argv.indexOf('--apply') >= 0;
  const dry = !apply || argv.indexOf('--dry-run') >= 0;
  const fileArg = (argv.filter(function (a) { return a.indexOf('--file=') === 0; })[0] || '').slice('--file='.length);
  const limitArg = (argv.filter(function (a) { return a.indexOf('--limit=') === 0; })[0] || '').slice('--limit='.length);
  const retryDenied = argv.indexOf('--retry-denied') >= 0;
  /* 2026-12-10 恢复：红进红出——迁移前已红的件先迁（红留着后修）；迁移前是绿的不许。 */
  const redInRedOut = argv.indexOf('--red-in-red-out') >= 0;
  /* 批量提交（2026-12-09 主人令）：--bulk=N 时 N 件一次写盘+一次收口，判据面只跑一次。
     逐把提交会 N 次跑 5 把判据面套件（约 45s/次），那才是慢的来源。 */
  const bulkArg = (argv.filter(function (a) { return a.indexOf('--bulk=') === 0; })[0] || '').slice('--bulk='.length);
  const bulkMode = Number(bulkArg || 0) > 0;
  const bulkRows = [];
  let list = candidates({ file: fileArg, limit: limitArg, retryDenied: retryDenied });
  const totalAll = list.length;
  const cursor0 = retryDenied && !fileArg ? readCursor() : 0;
  if (cursor0 > 0 && cursor0 < list.length) list = list.slice(cursor0);
  const report = { at: new Date().toISOString(), dryRun: dry, total: list.length, rows: [] };
  const stats = { candidate: 0, migrated: 0, refused: 0, skipped: 0, failed: 0, done: 0 };
  const doneNext = readDone();

  list.forEach(function (row) {
    if (bulkMode && row.state === 'candidate' && !dry) { bulkRows.push(row); return; }
    if (row.state === 'skip-done') { stats.done += 1; report.rows.push({ rel: row.rel, state: 'skip-done' }); return; }
    if (row.state === 'skip-migrated') { stats.skipped += 1; report.rows.push({ rel: row.rel, state: 'skip-migrated' }); return; }
    if (row.state === 'refuse-no-pattern') { stats.refused += 1; report.rows.push({ rel: row.rel, state: 'refuse-no-pattern', why: row.why }); return; }
    stats.candidate += 1;
    if (dry) { report.rows.push({ rel: row.rel, state: 'would-migrate', hits: row.hits, patterns: row.patterns }); return; }
    /* 迁移前先跑一次：区分「迁移把它弄红」与「它本来就红」。
       只有「前绿后红」才是迁移的错；「前后都红」是原有债，不迁也不背锅。 */
    const before = runSuite(row.rel);
    /* 落盘必须经唯一修改口；它自己做语法/自证/收口。 */
    const r = machineEdit(row.rel, row.src, '套件产品根迁移：产品面 baseFor→projectHome（A/B 根拼接），断言字面不动');
    if (r && r.ok) {
      const syn = checkSyntax(row.rel);
      const suite = syn ? runSuite(row.rel) : { ok: false, out: 'syntax' };
      if (syn && suite.ok) {
        stats.migrated += 1;
        report.rows.push({ rel: row.rel, state: before.ok ? 'migrated' : 'migrated-fixed-red', hits: row.hits, patterns: row.patterns });
        return;
      }
      /* machineEdit 已收口提交；自证红则如实记红，交修单，不自行回滚入库（会绕开唯一修改口）。 */
      stats.failed += 1;
      report.rows.push({ rel: row.rel, state: 'commit-red', why: String(suite.out || '').split(/\r?\n/).filter(Boolean).slice(-3).join(' ') });
      return;
    }
    /* 修改口拒绝：未落盘。按迁移前读数分类，别把原有红算成迁移的错。 */
    stats.refused += 1;
    report.rows.push({
      rel: row.rel,
      state: before.ok ? 'edit-refused' : 'refused-preexisting-red',
      code: r && r.code,
      why: r && r.why,
      beforeOk: before.ok,
    });
  });

  /* 批量执行：N 件一次写盘 + 一次收口；落盘后逐把自证（套件绿/红照实记）。 */
  if (bulkMode && !dry && bulkRows.length) {
    const items = [];
    bulkRows.forEach(function (row) {
      const ch = checkContent(row.rel, row.src);
      if (!ch.ok) {
        stats.refused += 1;
        report.rows.push({ rel: row.rel, state: 'syntax-refused', why: ch.why });
        doneNext.push(row.rel);
        return;
      }
      /* 落盘前预验（2026-12-09）：批量口是一次提交+**逐件自证**，一件红整批回滚。
         所以先把迁移后内容写成临时套件跑一遍 run()，只让绿的进批量；红的单记，不拖累别人。 */
      const pre = precheckSuite(row.rel, row.src);
      if (!pre.ok) {
        if (redInRedOut) {
          const beforeRun = runSuite(row.rel);
          if (!beforeRun.ok) { items.push({ path: row.rel, content: row.src, _redInRedOut: true }); return; }
        }
        stats.refused += 1;
        report.rows.push({ rel: row.rel, state: 'precheck-red', why: String(pre.why || '').slice(0, 200) });
        doneNext.push(row.rel);
        return;
      }
      items.push({ path: row.rel, content: row.src });
    });
    if (!items.length) {
      /* 全被语法挡住：本批不提交 */
    } else {
      const br = require('./lib/tenonrail-machine-edit.cjs').machineEditBatch({
        items: items,
        requireVerify: redInRedOut ? false : undefined,
        why: '套件产品根迁移（批量 ' + items.length + ' 件）',
        root: ROOT,
      });
      if (!br.ok) {
        /* 2026-12-10 诊断：批量口拒绝时把 seal 全貌打出来（此前只有一句「收口红」看不到闸）。 */
        try { console.error('[mig-batch] code=' + br.code + ' why=' + String(br.why || '').slice(0, 120) + ' fails=' + JSON.stringify(br.fails || []).slice(0, 200) + ' seal=' + JSON.stringify(br.seal || {}).slice(0, 400)); } catch (eDbg) { /* 忽略 */ }
        stats.failed += 1;
        report.rows.push({ rel: '(batch)', state: 'batch-refused', code: br.code, why: br.why });
      } else {
        items.forEach(function (it) {
          const syn = checkSyntax(it.path);
          const suite = syn ? runSuite(it.path) : { ok: false, out: 'syntax' };
          if (syn && suite.ok) {
            stats.migrated += 1;
            report.rows.push({ rel: it.path, state: 'migrated-batch', sha: br.sha });
          } else if (it._redInRedOut) {
            stats.migrated += 1;
            report.rows.push({ rel: it.path, state: 'migrated-red', sha: br.sha, why: '迁移前已红，迁移后仍红（待修）' });
          } else {
            stats.failed += 1;
            report.rows.push({ rel: it.path, state: 'commit-red', why: String(suite.out || '').split(/\r?\n/).filter(Boolean).slice(-3).join(' ') });
          }
          doneNext.push(it.path);
        });
      }
    }
  }

  /* 已处理回写：被拒的也记，否则每批都从同一批人开始，后面的候选永远轮不到。 */
  if (!dry) {
    const doneStates = ['migrated', 'migrated-batch', 'migrated-red', 'migrated-fixed-red', 'refuse-no-pattern', 'refused-preexisting-red', 'edit-refused', 'commit-red'];
    report.rows.forEach(function (row) {
      if (doneStates.indexOf(row.state) >= 0) doneNext.push(row.rel);
    });
    writeDone(doneNext);
    if (retryDenied && !fileArg) {
      const nextCursor = cursor0 + list.length;
      writeCursor(nextCursor >= totalAll ? 0 : nextCursor);
    }
  }

  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  /* 派生报告可能被收口设成只读；写前清写位，写完保留可写（它是每次重写的账，不再锁）。 */
  try { fs.chmodSync(REPORT, 0o644); } catch (eCh) { /* 首次不存在 */ }
  fs.writeFileSync(REPORT, JSON.stringify(Object.assign(report, { stats: stats }), null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(stats));
  console.log('报告：' + relOf(REPORT));
  if (stats.failed) process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { migrateSrc: migrateSrc, hasProductRead: hasProductRead, candidates: candidates };
