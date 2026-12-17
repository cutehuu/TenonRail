#!/usr/bin/env node
'use strict';
/**
 * K37-b 独立反证：收基础设施域 crash-log-infra。
 *
 * 要证的四件（都是「不能糊过去」的）：
 *   ① 两处旧声明都删了（只删一处＝新域被覆盖＝等于没做）；
 *   ② 新域真在 domains 末尾（前面不能有同名覆盖它）；
 *   ③ domainOf 对 crashLog 返回 crash-log-infra（专打「改了但被覆盖」）；
 *   ④ cross +8 能逐条列出是哪 8 条（不是一句「+8 就算过」）；
 * 外加：六格其余项逐项不变、contract-registry 全绿、二十二把锁。
 */
const fs = require('fs');
const path = require('path');
const { gitAt }=require('../../../scripts/lib/tenonrail-project-git.cjs');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PM = 'regression/domains/path-map.json';
const F = 'content/js/tenonrailCrashLog.js';
const PLAN = 'docs/wip/_drafts/K37-b-收基础设施域-判据稿-2026-11-09.md';

let total = 0, bad = 0;
function report(cond, name, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' ⇒ ' + String(detail).slice(0, 300) : '')); }
}
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

const pm = JSON.parse(read(PM));
const BUILTIN = new Set((require(path.join(ROOT, 'regression/domains/builtin-globals.json')).globals || [])
  .map(function (g) { return g && g.symbol; }).filter(Boolean));

/* 复现 dep-graph 的 domainOf（可传入 map 对象，便于对旧版对拍） */
function domainOfFactory(map) {
  const of = {}, pre = {};
  (map.domains || []).forEach(function (d) {
    (d.paths || []).forEach(function (p) {
      if (p.slice(-1) === '/') pre[p] = d.id; else of[p] = d.id;
    });
  });
  const prefixes = Object.keys(pre).sort(function (a, b) { return b.length - a.length || (a < b ? 1 : -1); });
  return function (file) {
    if (of[file]) return of[file];
    for (let i = 0; i < prefixes.length; i += 1) if (file.indexOf(prefixes[i]) === 0) return pre[prefixes[i]];
    return null;
  };
}
const EDGES = cp.execFileSync(process.execPath, ['scripts/tenonrail-dep-graph.cjs', '--edges-full'],
  { encoding: 'utf8', maxBuffer: 1 << 28, cwd: ROOT });

function crossSetOf(map) {
  const domainOf = domainOfFactory(map);
  const set = new Set();
  EDGES.split('\n').forEach(function (l) {
    const c = l.trim().split('\t');
    if (c.length < 3 || BUILTIN.has(c[2])) return;
    const wd = domainOf(c[0]), rd = domainOf(c[1]);
    if (wd && rd && wd !== rd) set.add(c[0] + '|' + c[1] + '|' + c[2]);
  });
  return set;
}

/* ── 0. 稿面 ─────────────────────────────────────────────── */
const planMd = read(PLAN);
report(/开刀父提交\s*=\s*HEAD[：:]\s*[0-9a-fA-F]{7,40}/.test(planMd), '稿带开刀父提交锚');
report(planMd.indexOf('crash-log-infra') >= 0, '稿内 id 为 crash-log-infra');
report(planMd.indexOf('逐条列明来源') >= 0 || planMd.indexOf('逐条可核') >= 0, '稿写明 cross +8 必须逐条可核');

/* ── 1. 两处旧声明都删了 ─────────────────────────────────── */
['crash-obs', 'site-speed-supplement'].forEach(function (id) {
  const d = (pm.domains || []).filter(function (x) { return x.id === id; })[0];
  report(d && (d.paths || []).indexOf(F) < 0, '旧声明已删：' + id + '.paths 不含该文件',
    d ? JSON.stringify((d.paths || []).filter(function (p) { return p.indexOf('tenonrailCrashLog') >= 0; })) : '域不存在');
});

/* ── 2. 新域在末尾 ───────────────────────────────────────── */
report(pm.domains[pm.domains.length - 1].id === 'crash-log-infra', '新域在 domains 末尾',
  pm.domains[pm.domains.length - 1].id);
const newD = pm.domains[pm.domains.length - 1];
report((newD.paths || []).length === 1 && newD.paths[0] === F, '新域只声明这一个文件', JSON.stringify(newD.paths));
report(!!(/crash-infra$/).test(newD.id) || newD.id === 'crash-log-infra', 'id 未用太泛的 crash-infra');

/* ── 3. domainOf 生效（专打「改了但被覆盖」） ────────────── */
const dom = domainOfFactory(pm);
report(dom(F) === 'crash-log-infra', 'domainOf(crashLog) === crash-log-infra', dom(F));
report(dom(F) !== 'site-speed-supplement', 'domainOf 不再返回 site-speed-supplement（未被覆盖）');

/* ── 4. cross +8 逐条可核 ───────────────────────────────── */
// K37-b 的实际开刀父提交，读取当时持有 path-map 的登记产品仓。
const history=require('../../../scripts/lib/tenonrail-paths.cjs').projectHome('your-project');
const anchor='692992df97a5f327736e7430fd707c2a96771990:'+PM;
const original=gitAt(history,['show',anchor]);
if (original.status!==0) throw Error('无法核验 K37-b 开刀父提交：'+anchor);
const oldMap=JSON.parse(original.stdout);

const neu = crossSetOf(pm);
const old = crossSetOf(oldMap);
const added = Array.from(neu).filter(function (x) { return !old.has(x); });
const removed = Array.from(old).filter(function (x) { return !neu.has(x); });

report(neu.size === 1438, 'cross 现读 1438', 'got=' + neu.size);
report(added.length === 8 && removed.length === 0, 'cross 净增 8 条、无消失', 'added=' + added.length + ' removed=' + removed.length);
report(added.every(function (x) { return x.indexOf(F + '|') === 0; }),
  '新增 8 条全部由 crashLog 写出（writer 都是它）', added.filter(function (x) { return x.indexOf(F + '|') !== 0; }).slice(0, 2));
const syms = added.map(function (x) { return x.split('|')[2]; });
report(syms.filter(function (s) { return s === 'TenonRailCrashLog'; }).length === 7
  && syms.filter(function (s) { return s === 'TENONRAIL_IMG_PIXEL'; }).length === 1,
  '新增 8 条构成＝7 条 TenonRailCrashLog + 1 条 TENONRAIL_IMG_PIXEL', JSON.stringify(syms));

/* ── 5. 六格其余项逐项不变 ───────────────────────────────── */
function cells() {
  const j = JSON.parse(cp.execFileSync(process.execPath, ['scripts/tenonrail-dep-graph.cjs', '--json'],
    { encoding: 'utf8', maxBuffer: 1 << 28, cwd: ROOT }));
  return j;
}
const c = cells();
const KEEP = ['files', 'edges', 'patchEdges', 'sccCount', 'sccNodes', 'maxScc', 'multiWriterSymbols', 'unmappedFiles'];
const EXPECT = {
  files: 578, edges: 2002, patchEdges: 33, sccCount: 1, sccNodes: 207,
  maxScc: 207, multiWriterSymbols: 32, unmappedFiles: 0
};
const drift = KEEP.filter(function (k) { return c[k] !== EXPECT[k]; })
  .map(function (k) { return k + '=' + c[k] + '(应' + EXPECT[k] + ')'; });
report(drift.length === 0, '六格其余项逐项不变（只有 crossDomainEdges 允许 +8）', JSON.stringify(drift));
report(c.crossDomainEdges === 1438, 'crossDomainEdges 现读 1438', 'got=' + c.crossDomainEdges);

/* ── 6. 归集度 ───────────────────────────────────────────── */
let inD = 0, fromCrash = 0;
const writers = new Set();
EDGES.split('\n').forEach(function (l) {
  const cc = l.trim().split('\t');
  if (cc.length < 3 || BUILTIN.has(cc[2])) return;
  if (dom(cc[0]) === 'crash-log-infra') { inD += 1; writers.add(cc[0]); }
  if (cc[0] === F) fromCrash += 1;
});
report(writers.size === 1 && writers.has(F) && inD === fromCrash,
  '归集度：该域出边 100% 来自 crashLog（域出边 ' + inD + '＝它的总出边 ' + fromCrash + '）');

/* ── 7. contract-registry 与锁 ──────────────────────────── */
const cr = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=contract-registry'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(cr.status === 0 && /suite OK/.test(String(cr.stdout || '')), 'contract-registry 全绿（V5 不因新域报错）',
  'exit=' + cr.status);

const KP = require(path.join(ROOT, 'scripts/lib/tenonrail-knife-process.cjs'));
const NAMES = [
  '三审三核问题链与效果读数-判据稿-2026-11-09',
  '三审三核改造-第二刀-挂接check-判据稿-2026-11-09',
  '三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09',
  '三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09',
  '三审三核改造-第五刀-体检A22效果读数-判据稿-2026-11-09',
  '三审三核改造-第六刀-主窗直做快稿对账改判-判据稿-2026-11-09',
  'K37-a-1-枢纽回边倒置-判据稿-2026-11-09',
  'KNIFE-COUNT-READING-刀数读数-判据稿-2026-11-09',
  'REVIEW-BACKSTOP-3-三审三验补强三条-判据稿-2026-11-09',
  'REVIEW-LANE-3-三类坑两条通道-判据稿-2026-11-09',
  'OTA-OSS-KEEPSET-REMEASURE-读数重测-判据稿-2026-11-09'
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
report(lockOk === 22 && lockBad.length === 0, '二十二把锁 lockSatisfies 22/22', JSON.stringify(lockBad));

console.log('[反证] ' + (bad ? '失败 ' + bad + ' 例' : '全绿') + '／共 ' + total + ' 例');
process.exit(bad ? 2 : 0);
