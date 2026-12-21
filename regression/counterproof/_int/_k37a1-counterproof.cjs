#!/usr/bin/env node
'use strict';
/**
 * K37-a-1 独立反证：枢纽回边倒置第一刀（取址初值拆纯数据源）
 *
 * 原则：钉关系，不钉快照。
 *   - 六格与判据值可钉（判据稿已按实测写死）；
 *   - 「回退 ⇒ 回 241」用内存图反演证明，不去改盘；
 *   - 功能等价用 vm 跑改前（git show HEAD:）与改后两份实现逐态比。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PLAN = 'docs/wip/_drafts/K37-a-1-枢纽回边倒置-判据稿-2026-11-09.md';
const BOOT = 'content/js/cfg-boot.js';
const CFG = 'content/js/config.js';
const LOG = 'content/js/tenonrailCrashLog.js';
const BOOTPHP = 'content/version-lists/js-01-boot.php';
const PATHMAP = 'regression/domains/path-map.json';
const BASE = 'regression/domains/dep-baseline.json';
const CORRIDOR = 'regression/local/corridor-one-way.cjs';

let total = 0, bad = 0;
function report(cond, name, detail) {
  total++;
  if (cond) {
    console.log('[OK] ' + name);
  } else {
    bad++;
    console.log('[FAIL] ' + name + (detail ? ' ⇒ ' + String(detail).slice(0, 300) : ''));
  }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function git(args) {
  return cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
}
function edgesNow() {
  const raw = cp.execFileSync(process.execPath, ['scripts/tenonrail-dep-graph.cjs', '--edges-full', '--json'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  return JSON.parse(raw).filter(Boolean);
}
function graphNow() {
  const raw = cp.execFileSync(process.execPath, ['scripts/tenonrail-dep-graph.cjs', '--json'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  return JSON.parse(raw);
}
/** Tarjan SCC：返回 { max, count(>1 的分量数), maxMembers } */
function sccOf(edges) {
  const nodes = Array.from(new Set(edges.flatMap(function (e) { return [e.writer, e.reader]; })));
  const adj = {}, idx = {}, low = {}, on = {}, st = [], out = [];
  let c = 0;
  nodes.forEach(function (n) { adj[n] = []; });
  edges.forEach(function (e) { adj[e.writer].push(e.reader); });
  function dfs(v) {
    idx[v] = low[v] = ++c; st.push(v); on[v] = 1;
    for (const w of adj[v]) {
      if (!idx[w]) { dfs(w); low[v] = Math.min(low[v], low[w]); }
      else if (on[w]) low[v] = Math.min(low[v], idx[w]);
    }
    if (low[v] === idx[v]) {
      const comp = []; let w;
      do { w = st.pop(); on[w] = 0; comp.push(w); } while (w !== v);
      out.push(comp);
    }
  }
  nodes.forEach(function (n) { if (!idx[n]) dfs(n); });
  const big = out.filter(function (x) { return x.length > 1; });
  let max = 0, members = [];
  out.forEach(function (x) { if (x.length > max) { max = x.length; members = x; } });
  return { max: max, count: big.length, maxMembers: members };
}

/* ── 0. 稿与实测一致 ───────────────────────────────────────────── */
const planMd = read(PLAN);
const g = graphNow();
report(planMd.indexOf('maxScc') >= 0 && planMd.indexOf('207') >= 0,
  '判据稿把 maxScc 写成实测 207（不写上游 ≤210）',
  'plan 缺 207');
report(/开刀父提交\s*=\s*HEAD[：:]\s*([0-9a-fA-F]{7,40})/.test(planMd),
  '判据稿带开刀父提交锚');

/* ── 1. 六格 = 判据值（这是本刀主张本身） ─────────────────────── */
report(g.maxScc === 207, '六格 maxScc=207', 'got=' + g.maxScc);
report(g.sccNodes === 207, '六格 sccNodes=207', 'got=' + g.sccNodes);
report(g.sccCount === 1, '六格 sccCount=1（不许拆成两个中等环骗数）', 'got=' + g.sccCount);
report(g.crossDomainEdges === 1430, '六格 crossDomainEdges=1430（不增）', 'got=' + g.crossDomainEdges);
report(g.unmappedFiles === 0, '六格 unmappedFiles=0', 'got=' + g.unmappedFiles);
report(g.multiWriterSymbols === 32, '六格 multiWriterSymbols=32', 'got=' + g.multiWriterSymbols);
report(g.patchEdges === 33, 'B2 口径：patchEdges=33 一条不少（坑 #31，不许写成 0）', 'got=' + g.patchEdges);
report(g.files === 578 && g.edges === 2002, 'files=578 / edges=2002（新件 +1、边 +1）',
  'got=' + g.files + '/' + g.edges);

/* ── 2. 边级事实：旧边消失、新边成立 ───────────────────────────── */
const es = edgesNow();
const has = function (w, r, s) {
  return es.some(function (e) {
    return e.writer === w && e.reader === r && (!s || e.symbol === s);
  });
};
report(!has(CFG, LOG), '旧边 config.js → crashLog 已消失（本刀要断的那条）',
  JSON.stringify(es.filter(function (e) { return e.writer === CFG && e.reader === LOG; }).map(function (e) { return e.symbol; })));
report(has(BOOT, LOG), '新边 cfg-boot.js → crashLog 成立');
report(has(BOOT, CFG), '新边 cfg-boot.js → config.js 成立');
report(has(CFG, 'content/js/tenonrailChazuoAssetBase.js', 'TENONRAIL_CONTENT_CONFIG'),
  'config.js 仍供 TENONRAIL_CONTENT_CONFIG 给既有读者（42 读者不被本刀打断）');

/* ── 3. 回退反演：内存图重算，证明「回退 ⇒ 241」 ─────────────── */
const counted = es.filter(function (e) { return e.counted !== false; });
const base = sccOf(counted);
report(base.max === 207, '内存图复算与工具一致（maxScc=207）', 'got=' + base.max);

/* 3a. 只回退 config.js（把初值写回本地推导 ⇒ 边回来一条、cfg-boot→config 消失） */
const r1 = sccOf(counted
  .filter(function (e) { return !(e.writer === BOOT && e.reader === CFG); })
  .concat([{ writer: CFG, reader: LOG, symbol: 'TENONRAIL_CONTENT_CONFIG', crossDomain: true, counted: true }]));
report(r1.max === 241, '反证①：回退 config.js 读本地推导 ⇒ maxScc 回 241', 'got=' + r1.max);

/* 3b. 只回退 crashLog（cfg() 改回读 TENONRAIL_CONTENT_CONFIG） */
const r2 = sccOf(counted
  .filter(function (e) { return !(e.writer === BOOT && e.reader === LOG); })
  .concat([{ writer: CFG, reader: LOG, symbol: 'TENONRAIL_CONTENT_CONFIG', crossDomain: true, counted: true }]));
report(r2.max === 241, '反证②：回退 crashLog 读 TENONRAIL_CONTENT_CONFIG ⇒ maxScc 回 241', 'got=' + r2.max);

/* 3c. 两条都回退（完全还原改前） */
const r3 = sccOf(counted
  .filter(function (e) {
    return !(e.writer === BOOT && (e.reader === CFG || e.reader === LOG));
  })
  .concat([{ writer: CFG, reader: LOG, symbol: 'TENONRAIL_CONTENT_CONFIG', crossDomain: true, counted: true }]));
report(r3.max === 241, '反证③：两条全回退（还原改前）⇒ maxScc 回 241', 'got=' + r3.max);

/* 3d. cfg-boot 纯度被破坏（它去读 TENONRAIL_APP_CONFIG）⇒ 与 native-ota 成边，环换节点重建 */
const r4 = sccOf(counted.concat([{
  writer: 'content/js/native/native-ota.js', reader: BOOT, symbol: 'TENONRAIL_APP_CONFIG', crossDomain: true, counted: true
}]));
report(r4.max > 207, '反证④：cfg-boot 若读 TENONRAIL_APP_CONFIG（纯度破）⇒ 环换节点重建、maxScc 不降',
  'got=' + r4.max);

/* ── 4. cfg-boot 源码纯度：只读 location，不读任何他人 global ──── */
const bootSrc = read(BOOT);
const reads = [];
const RE = /global\.([A-Za-z_$][\w$]*)/g;
let m;
while ((m = RE.exec(bootSrc))) reads.push(m[1]);
const allowed = { location: 1, TENONRAIL_CFG_BOOT: 1 };
const strays = reads.filter(function (x) { return !allowed[x]; });
report(strays.length === 0, 'cfg-boot.js 只读 location（+ 写自己的 TENONRAIL_CFG_BOOT），无他人 global 依赖',
  'strays=' + JSON.stringify(Array.from(new Set(strays))));
report(bootSrc.indexOf('TENONRAIL_APP_CONFIG') < 0, 'cfg-boot.js 不含 TENONRAIL_APP_CONFIG（否则与 native-ota 成边）');

/* ── 5. 三处产品件形态 ───────────────────────────────────────── */
const cfgSrc = read(CFG);
const logSrc = read(LOG);
report(cfgSrc.indexOf('global.TENONRAIL_CFG_BOOT') >= 0, 'config.js 读 TENONRAIL_CFG_BOOT 作初值');
report(cfgSrc.indexOf('origin = global.location') < 0, 'config.js 已无本地 location 推导（搬到 cfg-boot）');
report(cfgSrc.indexOf('global.TENONRAIL_APP_CONFIG') >= 0, 'config.js 保留原生 TENONRAIL_APP_CONFIG 修正（语义不变）');
report(cfgSrc.indexOf('global.TENONRAIL_CONTENT_CONFIG = {') >= 0, 'config.js 仍是 TENONRAIL_CONTENT_CONFIG 的写者（42 读者不破）');
report(logSrc.indexOf("return crashPart('native.appConfig') || global.TENONRAIL_CFG_BOOT || {};") >= 0,
  'crashLog.cfg() 读 cfg-boot（原生优先不变）');
report(logSrc.indexOf('global.TENONRAIL_CONTENT_CONFIG') < 0, 'crashLog 全文不再出现 TENONRAIL_CONTENT_CONFIG');
const bootPhp = read(BOOTPHP);
const iBoot = bootPhp.indexOf("'js/cfg-boot.js'");
const iCfg = bootPhp.indexOf("'js/config.js'");
const iLog = bootPhp.indexOf("'js/tenonrailCrashLog.js'");
report(iBoot >= 0 && iBoot < iCfg && iBoot < iLog,
  'boot 清单：cfg-boot 排在 config 与 crashLog 之前', 'idx=' + iBoot + '/' + iCfg + '/' + iLog);

/* ── 6. 功能等价：五态逐值比（改前 git show HEAD: 版本 vs 改后） ── */
/* 改前版本必须取「开刀父提交」那一棵树的 config.js，不许取 HEAD：
   HEAD 会随本刀提交前移，取 HEAD 等于拿改后版比改后版（自比自，第三刀踩过同一个坑）。 */
const PARENT = (/开刀父提交\s*=\s*HEAD[：:]\s*([0-9a-fA-F]{7,40})/.exec(planMd) || [])[1];
report(!!PARENT, '从判据稿解析出开刀父提交（改前版取树的锚）', 'parent=' + PARENT);
const oldCfg = git(['show', PARENT + ':' + CFG]);
function run(scripts, loc, appCfg) {
  const w = { location: loc, URL: URL };
  w.window = w;
  if (appCfg) w.TENONRAIL_APP_CONFIG = appCfg;
  vm.createContext(w);
  scripts.forEach(function (s) { vm.runInContext(s, w); });
  return {
    apiBase: w.TENONRAIL_CONTENT_CONFIG && w.TENONRAIL_CONTENT_CONFIG.apiBase,
    hasApiUrl: typeof (w.TENONRAIL_CONTENT_CONFIG || {}).apiUrl === 'function'
  };
}
const cases = [
  ['主站子路径', { origin: 'https://example.com', pathname: '/your-project/content/index.php' }, null],
  ['独立域名', { origin: 'https://example.invalid', pathname: '/' }, null],
  ['子路径非 content', { origin: 'https://example.com', pathname: '/abc/x.html' }, null],
  ['原生注入', { origin: 'https://localhost', pathname: '/' }, { apiBase: 'https://example.com/your-project/pro', contentApiBase: 'x' }],
  ['无 location', {}, null]
];
let eqBad = 0;
cases.forEach(function (c) {
  const a = run([oldCfg], c[1], c[2]);
  const b = run([bootSrc, cfgSrc], c[1], c[2]);
  if (!(a.apiBase === b.apiBase && a.hasApiUrl === b.hasApiUrl)) {
    eqBad++;
    console.log('  [eq-fail] ' + c[0] + ' 改前=' + a.apiBase + ' 改后=' + b.apiBase);
  }
});
report(eqBad === 0, '五态 apiBase / apiUrl 逐值等价（含原生注入与无 location 兜底）', 'bad=' + eqBad);

/* ── 7. 判据面登记 ─────────────────────────────────────────── */
const pm = JSON.parse(read(PATHMAP));
const shell = pm.domains.filter(function (d) { return d.id === 'app-shell'; })[0];
report(!!shell && shell.paths.indexOf(BOOT) >= 0, 'path-map：cfg-boot.js 已登记 app-shell 域');
const seen = {}, dup = [];
shell.paths.forEach(function (p) { if (seen[p]) dup.push(p); seen[p] = 1; });
report(dup.length === 0, 'path-map：app-shell 无重复条目（本笔只 +1 行）', JSON.stringify(dup));
report(shell.paths.filter(function (p) { return p === CFG; }).length === 1, 'path-map：config.js 仍是唯一一条');

const bl = JSON.parse(read(BASE));
[['files', g.files], ['edges', g.edges], ['unmappedFiles', g.unmappedFiles],
 ['crossDomainEdges', g.crossDomainEdges], ['sccNodes', g.sccNodes], ['maxScc', g.maxScc],
 ['multiWriterSymbols', g.multiWriterSymbols], ['sccCount', g.sccCount]].forEach(function (kv) {
  report(bl[kv[0]] === kv[1], 'dep-baseline：' + kv[0] + ' 已收紧到现读 ' + kv[1], 'got=' + bl[kv[0]]);
});
report((bl.raiseLog || []).length === 4 && (bl.planned || []).length === 0,
  'dep-baseline：raiseLog 4 条与 planned 空未被写入器抹掉',
  'raiseLog=' + (bl.raiseLog || []).length + ' planned=' + (bl.planned || []).length);

const corridor = read(CORRIDOR);
report(corridor.indexOf("'TENONRAIL_CFG_BOOT', 'fetch'") >= 0, '走廊白名单已换名为 TENONRAIL_CFG_BOOT/fetch');
report(corridor.indexOf("'TENONRAIL_CONTENT_CONFIG', 'fetch'") < 0, '走廊白名单不再含旧名 TENONRAIL_CONTENT_CONFIG');
const inbound = Array.from(new Set(es.filter(function (e) {
  return e.reader === LOG;
}).map(function (e) { return e.symbol; }))).sort();
report(inbound.length === 2 && inbound[0] === 'TENONRAIL_CFG_BOOT' && inbound[1] === 'fetch',
  'crashLog 现读 inbound 恰为 {TENONRAIL_CFG_BOOT, fetch}（长度仍 2，多一个仍会红）',
  JSON.stringify(inbound));

/* ── 8. 既有面不退化：十二把锁 + 六稿 postflight + 两支套件 ──────── */
const KP = require(path.join(ROOT, 'scripts/lib/tenonrail-knife-process.cjs'));
const NAMES = [
  '三审三核问题链与效果读数-判据稿-2026-11-09',
  '三审三核改造-第二刀-挂接check-判据稿-2026-11-09',
  '三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09',
  '三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09',
  '三审三核改造-第五刀-体检A22效果读数-判据稿-2026-11-09',
  '三审三核改造-第六刀-主窗直做快稿对账改判-判据稿-2026-11-09'
];
let lockOk = 0, lockBad = [];
NAMES.forEach(function (n) {
  const p = 'docs/wip/_drafts/' + n + '.md';
  const md = read(p);
  const b = KP.planBlob(ROOT, p, md);
  ['gap3', 'check3'].forEach(function (k) {
    let ok = false;
    try {
      ok = KP.lockSatisfies(read('docs/wip/' + n + '-' + k + '.lock'), p, b, k);
    } catch (e) { ok = false; }
    if (ok) lockOk++; else lockBad.push(n + '-' + k);
  });
});
report(lockOk === 12 && lockBad.length === 0,
  '既有十二把锁 lockSatisfies 12/12（本刀不改任何已签锁稿）', JSON.stringify(lockBad));

let pfBad = [];
NAMES.forEach(function (n) {
  const r = cp.spawnSync(process.execPath,
    ['scripts/tenonrail-knife-postflight.cjs', '--plan=docs/wip/_drafts/' + n + '.md'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 300000 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const ok = r.status === 0 && /本刀面红=0/.test(out) && /\[OK\] 每刀五件套/.test(out);
  if (!ok) pfBad.push(n.slice(0, 18) + ' exit=' + r.status);
});
report(pfBad.length === 0, '既有六稿 postflight 全 exit=0 且本刀面红=0', JSON.stringify(pfBad));

const g48 = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=dep-graph'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(g48.status === 0 && /pass=48/.test(String(g48.stdout || '')),
  'dep-graph 套件 48/48', 'exit=' + g48.status);
const c11 = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=corridor-one-way'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(c11.status === 0 && /pass=11/.test(String(c11.stdout || '')),
  'corridor-one-way 套件 11/11（白名单换名后仍全绿）', 'exit=' + c11.status);

/* domain-fold：L7 换件到 cfg-boot、cfgAt 联跑两件之后，「假域跟变」四态必须仍成立 */
const df = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=domain-fold'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(df.status === 0 && /suite OK/.test(String(df.stdout || '')),
  'domain-fold 套件全绿（L7 换件 + cfgAt 联跑两件后，四态假域跟变仍成立）', 'exit=' + df.status);
report(String(df.stdout || '').indexOf('[FAIL] L7') < 0 && String(df.stdout || '').indexOf('[FAIL] L23') < 0
  && String(df.stdout || '').indexOf('[FAIL] L35') < 0,
  'domain-fold 的 L7/L23/L35 三条原红已消（不是被跳过）');

/* ship-spec-lock：产品码改动必须带病毒库同笔，且 §4.2-735 检查位在位 */
const ssl = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=ship-spec-lock'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(ssl.status === 0 && /suite OK/.test(String(ssl.stdout || '')),
  'ship-spec-lock 套件全绿（病毒库同笔 + §4.2-735 检查位在位）', 'exit=' + ssl.status);
const specStd = read('docs/鲁班锁-实施方案标准规范.md');
report(/\| 735 \|/.test(specStd), '规范已新增 §4.2-735 漏因行');
report(read(CORRIDOR).indexOf('§4.2-735') < 0 && read('regression/local/ship-spec-lock.cjs').indexOf('§4.2-735') >= 0,
  '§4.2-735 的检查位落在 ship-spec-lock.cjs');

console.log('[反证] ' + (bad ? '失败 ' + bad + ' 例' : '全绿') + '／共 ' + total + ' 例');
process.exit(bad ? 2 : 0);
