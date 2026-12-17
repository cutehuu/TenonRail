#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const BASE = 'regression/domains/module-readiness.json';
const MAP = 'regression/domains/path-map.json';
const SCC = 'regression/domains/scc-baseline-exception.json';
const exitFails = require('../regression/local/scc-baseline-exception.cjs').exitFails;
function judge(f) {
  const out = [];
  if (!f || !Array.isArray(f.domains) || !f.domains.length) out.push('domain-missing');
  const flat = [].concat.apply([], (f && f.batches) ? f.batches : []);
  ((f && f.domains) ? f.domains : []).forEach(function (d) {
    if (flat.indexOf(d) < 0) out.push('wave-missing:' + d);
  });
  ((f && f.required) ? f.required : []).forEach(function (d) {
    if ((f.declared || []).indexOf(d) < 0) out.push('domain-missing:' + d);
  });
  if (f && f.undeclaredFiles > 0) out.push('undeclared-files');
  if (f && (f.multiWriters > f.allowedMultiWriters || f.crossDomainEdges > f.allowedCrossDomainEdges)) out.push('global-direct-write');
  if (f && (f.staged || []).some(function (d) { return !(f.readiness || {})[d]; })) out.push('readiness-gate-missing');
  if (f && f.exceptionMissing) {
    exitFails(false, { maxScc: f.graphMaxScc, sccNodes: f.graphSccNodes }, { maxScc: f.maxScc, sccNodes: f.sccNodes }, { maxScc: 377, sccNodes: 379 }).forEach(function (w) { out.push(w); });
  } else if (f && (f.maxScc !== 373 || f.sccNodes !== 379 || f.graphMaxScc !== f.maxScc || f.graphSccNodes !== f.sccNodes)) out.push('scc-exception-drift');
  if (f && f.socialNavDI) out.push('revived-19');
  return out;
}
function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
function facts() {
  const base = readJson(BASE);
  const map = readJson(MAP);
  const sccPath = path.join(ROOT, SCC);
  const scc = fs.existsSync(sccPath) ? readJson(SCC) : null;
  const dep = scc ? null : readJson('regression/domains/dep-baseline.json');
  const g = JSON.parse(cp.execFileSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-dep-graph.cjs'), '--json'], { cwd: ROOT, encoding: 'utf8' }));
  return {
    domains: map.domains.map(function (d) { return d.id; }),
    batches: base.batches || [],
    required: base.required || [],
    declared: base.declared || [],
    undeclaredFiles: g.unmappedFiles,
    multiWriters: g.multiWriterSymbols,
    allowedMultiWriters: base.allowedMultiWriters,
    crossDomainEdges: g.crossDomainEdges,
    allowedCrossDomainEdges: base.allowedCrossDomainEdges,
    staged: base.staged || [],
    readiness: base.readiness || {},
    exceptionMissing: !scc,
    maxScc: scc ? scc.maxScc : dep.maxScc,
    sccNodes: scc ? scc.sccNodes : dep.sccNodes,
    graphMaxScc: g.maxScc,
    graphSccNodes: g.sccNodes,
    socialNavDI: base.socialNavDI === true,
  };
}
function main() {
  const f = facts();
  const fails = judge(f);
  if (fails.length) { fails.forEach(function (x) { console.error('[FAIL] ' + x); }); process.exit(1); }
  console.log('[OK] 模块声明/就绪闸通过（49 域波次，33 多写者基线，SCC 373/379，不复活 #19）');
}
if (require.main === module) main();
module.exports = { judge: judge, facts: facts };
