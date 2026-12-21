#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 套件 reads 生成器（把「自录的一轮读数」写进 suite-labels.json）
 *
 * 背景：域收窄实际失效（changed=102 → 419/450）。套件标签里精确 `reads` 一条都没有，
 * 全靠 289 条「一挂 10–14 个域」的粗标签，任何改动都命中一大片。
 * 这里把 `regression/run.cjs --record-reads=<json>` 录到的真实读集写成 `reads`，
 * 让选择器有牙：reads 命不中就真的不跑（域标签降级为「没有 reads 时的兜底」）。
 *
 * 用法：
 *   node scripts/tenonrail-console.cjs 账本馆 suite-reads --from=.tmp-reads/full.json --sha256=<录制摘要> --apply --exec
 *   node scripts/tenonrail-suite-reads.cjs --check                只校验覆盖率与路径有效性
 *   node scripts/tenonrail-suite-reads.cjs --from=... --dry-run    只打印会写什么
 *
 * 三条边界：
 *   1. 只写「真实存在、且不在跳过面」的文件；录到的目录、临时件、构建产物一律丢；
 *   2. `always` 原样保留（恒跑套件不因 reads 变小而少跑）；
 *   3. 不删 `domains`：没有 reads 的套件仍按域选，域标签是兜底不是被废。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LABELS = path.join(ROOT, 'regression', 'suite-labels.json');
const DROP = /(?:^|\/)(?:node_modules|\.git|\.tmp[^/]*|\.cache|dist|\.build|app\/mobile\/native|app\/mobile\/native-stable)(?:\/|$)/;

/**
 * 冻结键：这些套件**不许**出现在 suite-labels.json 里（口径源：regression/local/suite-domain-label.cjs
 * 的 FREEZE_NAMES）。从那个文件里现读，不另立第二份名单——两份必漂。
 */
function frozenNames() {
  try {
    const src = fs.readFileSync(path.join(ROOT, 'regression', 'local', 'suite-domain-label.cjs'), 'utf8');
    const m = /FREEZE_NAMES\s*=\s*\[([\s\S]*?)\];/.exec(src);
    if (!m) return [];
    const out = [];
    m[1].replace(/'([^']+)'/g, function (_, n) { out.push(n); return _; });
    return out;
  } catch (e) { return []; }
}

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

/** 只留真实文件；录到的目录（readdirSync/existsSync 的副作用）与产物一律丢 */
/* 2026-11-25：目录读（readdirSync/git ls-files 具名目录）是**可证依赖**（前缀判据），
   不能一概丢；只丢不存在的项。 */
function keepOnlyFiles(list) {
  const out = [];
  (list || []).forEach(function (r) {
    const s0 = String(r || '');
    if (s0.slice(-1) !== '/' || DROP.test(s0) || path.isAbsolute(s0) || s0.split('/').includes('..')) return;
    try { if (require('fs').statSync(require('path').join(ROOT, s0)).isDirectory()) out.push(s0); } catch (e) { /* 不存在就丢 */ }
  });
  (list || []).forEach(function (rel) {
    const s = String(rel || '').replace(/\\/g, '/');
    if (!s || DROP.test(s) || out.indexOf(s) >= 0) return;
    let st = null;
    try { st = fs.statSync(path.join(ROOT, s)); } catch (e) { return; }
    if (!st.isFile()) return;
    out.push(s);
  });
  return out.sort();
}

/**
 * 宽读者（一次读几千个文件：全树扫、清单枚举）不写精确 reads：
 *   它读的东西太多，精确命中退化成「几乎任何改动都命中」，还会把 labels 撑到几 MB。
 * 处置：撤掉 reads，保留 domains（有域就按域选）；连域都没有就标 always（它本来就近乎恒跑），
 *   并在 broad 字段留下「为什么」。CAP 取 400（现网 p90 是 115，中位 9）。
 */
function generate(dump, opts) {
  const o = opts || {};
  const cap = Number(o.cap) > 0 ? Number(o.cap) : 400;
  const labels = readJson(LABELS);
  const frozen = frozenNames();
  frozen.forEach(function (n) { delete labels[n]; });
  const suites = (dump && dump.suites) || {};
  const changedSuites = [];
  const skipped = [];
  const broad = [];
  const pinned = [];
  Object.keys(suites).forEach(function (name) {
    if (name === '(outside)' || name === '(unnamed)') return;
    if (frozen.indexOf(name) >= 0) return;
    const prev = labels[name] || {};
    /* `readsPinned`：这一份 reads 是套件自己当契约断言的（如特区围墙逐件打开），
       不是「尽量记全的真实读集」。录制读数必然把审计扫描（content/js 全目录）也带进来，
       按条数判宽会把它清成 reads_broad → 认领断言当场红。钉住的件一律不覆盖。
       2026-11-24 晚（实测事故）：`claim:true` 的围墙套件没写 `readsPinned`，于是被降级成
       reads_broad（home/message/discover/library/settings-zone + s6-impact 六把当场红，
       发版 qa_local 连续两轮卡在 regression-local）。**claim 即契约**：与 readsPinned 同权。 */
    if (prev.readsPinned === true || prev.claim === true) { pinned.push(name); return; }
    /* 2026-11-25 主人令（164 把不可证清账）：只认 dump.read（真实内容读＋require），
       绝不用 suites 并集。并集混着 existsSync 的存在性探查：registry-sync 实测
       1213 条并集里只有 55 条真读，按并集判宽会整把降级，reads 永远回不到账上。
       老 dump 没有 read 字段才退回 suites（兼容历史产物）。 */
    const rawReads = (dump.read && dump.read[name]) || (dump.read ? [] : suites[name]);
    const reads = keepOnlyFiles(rawReads);
    if (!reads.length) { skipped.push(name); return; }
    const next = Object.assign({}, prev);
    /* 2026-11-25 §2c 旁听版：三字段写进标签，rail 暂不读——先攒证据再切判据。
       reads2＝真读∪子进程回写；productProbes≤50；generated 只用于 rail 判 ship，不进增量。
       都不进 `reads` ⇒ 不改变现有分轨与「读集变了」的触发。 */
    const r2 = keepOnlyFiles((dump.reads2 && dump.reads2[name]) || []);
    if (r2.length) next.reads2 = r2;
    const probes = keepOnlyFiles((dump.productProbes && dump.productProbes[name]) || []).slice(0, 50);
    if (probes.length) next.productProbes = probes;
    const gen = keepOnlyFiles((dump.generated && dump.generated[name]) || []);
    if (gen.length) next.generated = gen;
    if (reads.length > cap) {
      delete next.reads;
      next.reads_broad = reads.length;
      if (!(next.domains || []).length) next.always = true;
      labels[name] = next;
      broad.push({ name: name, reads: reads.length, always: next.always === true });
      return;
    }
    next.reads = reads;
    delete next.reads_broad;
    labels[name] = next;
    changedSuites.push({ name: name, before: (prev.reads || []).length, after: reads.length });
  });
  return { labels: labels, changed: changedSuites, skipped: skipped, broad: broad, pinned: pinned, cap: cap };
}

/**
 * 覆盖读数（两套分母必须分开报，混在一起就会假绿）：
 *   - `shelf`（在册套件名，唯一来源＝`regression/run.cjs local --list`）：`unlabeled` 是从这个面算的；
 *   - `labels` 键空间：`dead`（键名对不上任何在册名、也没有同名 .cjs 文件）从这里算。
 * 2026-11-17 B-08 前的口径只有第二个面，于是「裸奔 0」而实际有 46 把在册套件一条标签都没有。
 * 传 shelf 时必须同时报 `frozen`（FREEZE_NAMES，故意不写标签、恒跑），否则那六把会被误算成无标签。
 */
function coverage(labels, shelf) {
  const names = Object.keys(labels);
  const list = Array.isArray(shelf) ? shelf.slice() : [];
  const frozen = frozenNames();
  const { applySuiteLabels } = require('../regression/lib/suite-labels.cjs');
  const effective = applySuiteLabels(list.map(name => ({ name })), labels);
  const unlabeled = effective.filter(entry => !frozen.includes(entry.name) && entry.always !== true
    && !(entry.reads || []).length && !(entry.domains || []).length).map(entry => entry.name);
  const dead = !list.length ? [] : names.filter(function (k) {
    const norm = k.replace(/\.cjs$/, '');
    if (list.indexOf(k) >= 0 || list.indexOf(norm) >= 0) return false;
    const base = norm.replace(/^(?:local|locks)\//, '');
    const file = norm.indexOf('locks/') === 0
      ? path.join(ROOT, 'regression', 'locks', base + '.cjs')
      : path.join(ROOT, 'regression', 'local', base + '.cjs');
    if (fs.existsSync(file)) return false;   // env 红件：本机不上货架，但套件真存在
    return true;
  });
  const withReads = names.filter(function (k) { return (labels[k].reads || []).length; }).length;
  const always = names.filter(function (k) { return labels[k].always === true; }).length;
  const domainsOnly = names.filter(function (k) {
    return labels[k].always !== true && !(labels[k].reads || []).length && (labels[k].domains || []).length;
  }).length;
  const bare = names.filter(function (k) {
    return labels[k].always !== true && !(labels[k].reads || []).length && !(labels[k].domains || []).length;
  }).length;
  return {
    total: list.length, labeled: names.length, withReads: withReads, always: always,
    domainsOnly: domainsOnly, bare: bare, dead: dead, unlabeled: unlabeled, frozen: frozen, shelfKnown: list.length > 0
  };
}

/** 货架现取：run.cjs --list 打完就退，不跑任何套件；取不到必须判红，不许退回 ci-subset 的旧总数。 */
function readShelf() {
  const r = require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'regression', 'run.cjs'), 'local', '--list'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
  });
  const m = /TENONRAIL_LIST=(\[[\s\S]*?\])/.exec(String(r.stdout || ''));
  if (r.status !== 0 || !m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
}

// 录制件限定在本项目的读集目录。派发把这次读到的字节摘要与任务一同交给账本馆。
function dispatchReadDump(file) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const digest = require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const args = ['scripts/tenonrail-console.cjs','账本馆','suite-reads','--from='+rel,'--sha256='+digest,'--apply','--exec'];
  const env = process.env;
  let taskId = env.TENONRAIL_TASK_ID || '';
  if (env.TENONRAIL_DISPATCH_ACTION || env.TENONRAIL_DISPATCH_PROOF) {
    let context;
    try { context = JSON.parse(env.TENONRAIL_DISPATCH_ACTION); } catch { /* 派发信息不完整时中止 */ }
    if (!context || !Array.isArray(context.args)
        || !require('./lib/tenonrail-console-gate.cjs').verifyAction(ROOT,context.machine,context.args,env).ok
        || (taskId && context.taskId && taskId !== context.taskId)) {
      return {status:7,stdout:'',stderr:'[BLOCKED] 读集回填的中控凭据或所属任务不一致'};
    }
    taskId = context.taskId || taskId;
  }
  if (taskId) args.push('--task-id='+taskId);
  return require('node:child_process').spawnSync(process.execPath,args,{cwd:ROOT,encoding:'utf8',windowsHide:true,timeout:120000});
}

function mergeReadDumps(files) {
  const merged = {};
  for (const file of files) {
    const recorded = readJson(file);
    const dump = recorded && !Object.hasOwn(recorded,'suites') && Object.values(recorded).every(Array.isArray)
      ? {suites:recorded} : recorded;
    if (!dump?.suites || typeof dump.suites !== 'object' || Array.isArray(dump.suites)) throw Error('读集缺少 suites');
    for (const key of ['suites','read','reads2','productProbes','generated']) {
      const group = dump[key] ?? (key==='read' ? dump.suites : {});
      if (typeof group!=='object' || Array.isArray(group)) throw Error('读集字段有误：'+key);
      const rows = merged[key] ||= Object.create(null);
      for (const [suite,paths] of Object.entries(group)) {
        if (!Array.isArray(paths) || paths.some(p=>typeof p!=='string')) throw Error('读集行有误：'+suite);
        rows[suite] = [...new Set([...(rows[suite] || []), ...paths])].sort();
      }
      if (key==='read') for (const suite of Object.keys(dump.suites)) rows[suite] ||= [];
    }
  }
  return merged;
}

function main() {
  const argv = process.argv.slice(2);
  const from = argVal(argv, 'from');
  const apply = argv.indexOf('--apply') >= 0;
  if (apply) { console.error('[BLOCKED] 读集写回须由中控账本馆派发'); process.exit(7); }
  const check = argv.indexOf('--check') >= 0;

  if (check) {
    const labels = readJson(LABELS);
    const shelf = readShelf();
    if (!shelf) {
      console.error('[reads] 判红：取不到套件货架（run.cjs local --list 失败或没打 TENONRAIL_LIST）。');
      console.error('[reads] 货架是唯一分母，取不到就不许拿标签键数冒充「裸奔 0」。');
      process.exit(2);
    }
    const c = coverage(labels, shelf);
    const bad = [];
    Object.keys(labels).forEach(function (k) {
      (labels[k].reads || []).forEach(function (rel) {
        if (!fs.existsSync(path.join(ROOT, rel))) bad.push(k + ' → ' + rel);
      });
    });
    console.log('[reads] 货架 ' + c.total + ' 把（run.cjs local --list 现取）／有标签 ' + c.labeled
      + '／有 reads ' + c.withReads + '／恒跑 ' + c.always + '／仅域 ' + c.domainsOnly);
    console.log('[reads] 在册无标签 ' + c.unlabeled.length + '／死键 ' + c.dead.length
      + '／冻结免标 ' + c.frozen.length);
    if (c.unlabeled.length) {
      console.log('[reads] 无标签（既无 reads 也无 domains，等于恒跑，须录读或显式标 always）：');
      c.unlabeled.slice(0, 10).forEach(function (x) { console.log('  - ' + x); });
      if (c.unlabeled.length > 10) console.log('  ...（共 ' + c.unlabeled.length + ' 把）');
    }
    if (c.dead.length) {
      console.log('[reads] 死键（键名对不上任何在册套件，也没有同名 .cjs）：');
      c.dead.slice(0, 10).forEach(function (x) { console.log('  - ' + x); });
    }
    if (bad.length) {
      console.log('[reads] reads 里有 ' + bad.length + ' 条指向不存在的文件（须重录或手修）：');
      bad.slice(0, 10).forEach(function (x) { console.log('  - ' + x); });
    }
    const ok = c.withReads > 0 && bad.length === 0 && c.unlabeled.length === 0 && c.dead.length === 0;
    if (!ok) {
      console.log('[reads] 判红：' + (c.withReads === 0 ? '一条 reads 都没有＝域收窄等于全量；'
        : c.dead.length ? '标签里有对不上在册套件的死键（标签被静默丢弃）；'
          : c.unlabeled.length ? '有在册套件既无 reads 也无 domains（等于恒跑，须录读或显式标 always）；'
            : 'reads 指向不存在的文件；'));
    }
    process.exit(ok ? 0 : 1);
  }

  if (!from) {
    console.error('[reads] 缺 --from=<record-reads 产物>；或改用 --check');
    process.exit(2);
  }
  let dump;
  try { dump = readJson(path.resolve(ROOT, from)); } catch (e) {
    console.error('[reads] 读不到自录产物：' + from + '（' + ((e && e.message) || e) + '）');
    process.exit(2);
  }
  const r = generate(dump, {});
  const c = coverage(r.labels);
  console.log('[reads] 本轮可写 ' + r.changed.length + ' 个套件的 reads（跳过 ' + r.skipped.length + ' 个：一个文件都没读到）');
  r.changed.slice(0, 8).forEach(function (x) {
    console.log('  ' + x.name + '：' + x.before + ' → ' + x.after + ' 条');
  });
  if (r.changed.length > 8) console.log('  ...（共 ' + r.changed.length + ' 个）');
  console.log('[reads] 覆盖（写后）：有 reads ' + c.withReads + '／恒跑 ' + c.always
    + '／仅域 ' + c.domainsOnly + '／裸奔 ' + c.bare);
  if (r.pinned.length) {
    console.log('[reads] 认领契约钉住 ' + r.pinned.length + ' 个（readsPinned，刷新链不覆盖：'
      + r.pinned.slice(0, 4).join(', ') + (r.pinned.length > 4 ? '…' : '') + '）');
  }
  console.log('[reads] 宽读者 ' + r.broad.length + ' 个（reads > ' + r.cap + ' 条，不写精确 reads'
    + (r.broad.length ? '：' + r.broad.slice(0, 4).map(function (x) { return x.name + '=' + x.reads; }).join(', ') : '') + '）');
  console.log('[reads] 干跑结束');
}

module.exports = { dispatchReadDump, mergeReadDumps, keepOnlyFiles: keepOnlyFiles, generate: generate, coverage: coverage, frozenNames: frozenNames, readShelf: readShelf };

if (require.main === module) main();
