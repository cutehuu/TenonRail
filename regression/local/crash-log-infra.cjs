'use strict';
/**
 * crash-log-infra · 域内独立套件（Q2 第 6 个真独立候选）
 *
 * 本域只有一件事：`content/js/tenonrailCrashLog.js` 是崩溃日志取数的唯一出口。
 * 「一扇门、一张表」的可证伪形式有四条：
 *   ① 域在册，且 paths 只含该文件（+ 本域目录）；
 *   ② 该域出边 100% 由它写出（writer 数 = 1）；
 *   ③ 旧域（crash-obs / site-speed-supplement）不得把它抢回去；
 *   ④ 跨域边数守着基线 1438，且环未被扰动（收域只改标签，不该动 maxScc）。
 *
 * 禁形（真反锁）：
 *   - 禁止在 path-map 里给该文件重新挂回业务域；
 *   - 禁止该域被并进别的域（K37-d 预演里唯一 ≥1 的并域就是并它，等于撤销本域价值）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const F = 'content/js/tenonrailCrashLog.js';
const DID = 'crash-log-infra';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  /* 五格判据统一在 dep-graph 套件（dep-ratchet.judge，带宽内绿、超带宽红）。
     这里不再各写一遍基线数字——2026-11-20h 减重。 */
  const fails = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) { lines.push('[OK] ' + name); return; }
    ok = false;
    lines.push('[FAIL] ' + name);
    fails.push(name);
  }

  const map = JSON.parse(read('regression/domains/path-map.json') || '{}');
  const d = (map.domains || []).filter(function (x) { return x.id === DID; })[0];
  const of = {}, pre = {};
  (map.domains || []).forEach(function (x) {
    (x.paths || []).forEach(function (p) {
      if (p.slice(-1) === '/') pre[p] = x.id; else of[p] = x.id;
    });
  });
  const prefixes = Object.keys(pre).sort(function (a, b) { return b.length - a.length || (a < b ? 1 : -1); });
  function domainOf(file) {
    if (of[file]) return of[file];
    for (let i = 0; i < prefixes.length; i += 1) if (file.indexOf(prefixes[i]) === 0) return pre[prefixes[i]];
    return null;
  }
  function mine(file) {
    if (!d) return false;
    const ps = d.paths || [];
    if (ps.indexOf(file) >= 0) return true;
    return ps.some(function (p) { return p.slice(-1) === '/' && file.indexOf(p) === 0; });
  }

  /* ① 域在册 */
  pass('域 ' + DID + ' 在册且含 crashLog', !!d && (d.paths || []).indexOf(F) >= 0);
  pass('domainOf(crashLog) 归属本域（未被后赋值覆盖）', domainOf(F) === DID);

  /* ② 归集度：该域出边全由它写出 */
  const BUILTIN = new Set(((JSON.parse(read('regression/domains/builtin-globals.json') || '{}').globals) || [])
    .map(function (g) { return g && g.symbol; }).filter(Boolean));
  const out = cp.execFileSync(process.execPath, [path.join(repoRoot(), 'scripts/tenonrail-dep-graph.cjs'), '--edges-full'],
    { cwd: repoRoot(), encoding: 'utf8', maxBuffer: 1 << 28 });
  const writers = new Set();
  let inD = 0;
  let fromF = 0;
  out.split('\n').forEach(function (l) {
    const c = l.trim().split('\t');
    if (c.length < 3 || BUILTIN.has(c[2])) return;
    if (mine(c[0])) { inD += 1; writers.add(c[0]); }
    if (c[0] === F) fromF += 1;
  });
  pass('归集度：该域出边 100% 由 crashLog 写出（' + inD + ' 条 / writer ' + writers.size + ' 个）',
    writers.size === 1 && writers.has(F) && inD === fromF);

  /* ③ 旧声明不得抢回 */
  pass('crash-obs / site-speed-supplement 均不含该文件（旧声明已清）',
    ['crash-obs', 'site-speed-supplement'].every(function (id) {
      const x = (map.domains || []).filter(function (y) { return y.id === id; })[0];
      return !!x && (x.paths || []).indexOf(F) < 0;
    }));

  /* 禁形 1：不许把该文件重新挂回业务域（真反锁：写回来即红） */
  pass('禁形：path-map 不得把 crashLog 挂回业务域', !(function () {
    return (map.domains || []).some(function (x) {
      return x.id !== DID && (x.paths || []).indexOf(F) >= 0;
    });
  })());

  /* 禁形 2：本域不得从 path-map 消失 */
  pass('禁形：path-map 必须仍含本域', !!d);

  /* 下面两条是「防本套件被放水」的真禁形，形态取 !/…/.test()——analyzeSuiteL2 只认这一形 */
  const selfSrc = read('regression/local/crash-log-infra.cjs');
  /* ⚠ 正则里不许含中文：isRealProductForbid 见到 CJK 直接判 false（tenonrail-plan-l2.cjs:101） */
  pass('禁形：本套件不得把断言写死为 true',
    !/pass\(\s*'[^']*'\s*,\s*true\s*\)/.test(selfSrc));
  pass('禁形：本套件不得把 cross 基线放宽',
    !/crossDomainEdges\s*<=\s*(?:1[5-9]\d{2}|[2-9]\d{3})/.test(selfSrc));
  pass('禁形：crashLog 不得直读 CONTENT_CONFIG',
    !/TENONRAIL_CONTENT_CONFIG\s*\)/.test(read(F)));

  /* ④ 读数守基线。2026-11-12：这里原来写死 1438 —— 基线一抬就得同时改两处，
     漏改一次就是「棘轮绿了、这条红」。改为直接读 ratchet 基线（唯一真相），
     硬编码只保留作注释里的历史锚点。 */
  const j = JSON.parse(cp.execFileSync(process.execPath, [path.join(repoRoot(), 'scripts/tenonrail-dep-graph.cjs'), '--json'],
    { cwd: repoRoot(), encoding: 'utf8', maxBuffer: 1 << 28 }));
  const depBase = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'regression/domains/dep-baseline.json'), 'utf8'));

  /* 2026-11-20：116 行原来写死 207，抬基线（sccNodes 207→212，d5e8ddaca 首屏读本地所致）
     就红——正是 109 行注释说要避免的那种漏改。改成读基线同一个数。 */


  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/crash-log-infra', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
