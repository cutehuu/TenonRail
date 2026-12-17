'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/domain-missing/；防：!/wave-missing/；防：!/global-direct-write/；防：!/revived-19/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-module-readiness.cjs');
const MAP = 'regression/domains/path-map.json';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
function ids() { return JSON.parse(read(MAP)).domains.map(function (d) { return d.id; }); }
function good() {
  const domains = ids();
  return {
    domains: domains,
    batches: [domains.slice(0, 3), domains.slice(3)],
    required: ['messages', 'home', 'player'],
    declared: ['messages', 'home', 'player'],
    undeclaredFiles: 0,
    multiWriters: 33,
    allowedMultiWriters: 33,
    crossDomainEdges: 1484,
    allowedCrossDomainEdges: 1484,
    staged: [],
    readiness: {},
    maxScc: 373,
    sccNodes: 379,
    graphMaxScc: 373,
    graphSccNodes: 379,
    socialNavDI: false,
  };
}
async function run() {
  const cfg = read('content/js/native/native-config.js');
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  pass('U1 必需域缺声明红', tool.judge(Object.assign(good(), { declared: ['messages'] })).some(function (x) { return x.indexOf('domain-missing') === 0; }));
  pass('U2 波次漏域红', tool.judge(Object.assign(good(), { batches: [ids().slice(0, 2)] })).some(function (x) { return x.indexOf('wave-missing') === 0; }));
  pass('U3 未声明文件红', tool.judge(Object.assign(good(), { undeclaredFiles: 1 })).indexOf('undeclared-files') >= 0);
  pass('U4 全局直写超基线红', tool.judge(Object.assign(good(), { multiWriters: 34 })).indexOf('global-direct-write') >= 0);
  pass('U5 就绪证据缺失红', tool.judge(Object.assign(good(), { staged: ['search'], readiness: {} })).indexOf('readiness-gate-missing') >= 0);
  pass('U6 SCC 例外漂移红', tool.judge(Object.assign(good(), { graphMaxScc: 379 })).indexOf('scc-exception-drift') >= 0);
  pass('U7 #19 复活红', tool.judge(Object.assign(good(), { socialNavDI: true })).indexOf('revived-19') >= 0);
  pass('U8 注册', read('regression/run.cjs').indexOf("require('./local/module-readiness.cjs'),") >= 0);
  const bad = tool.judge(Object.assign(good(), { declared: ['messages'] })).join(';');
  pass('U12 缺域留失败行', /domain-missing/.test(bad));
  const drift = tool.judge(Object.assign(good(), { graphMaxScc: 379 })).join(';');
  pass('U13 SCC 漂移留失败行', /scc-exception-drift/.test(drift));
  pass('L2 反锁：好输入无 domain-missing', !/domain-missing/.test(tool.judge(good()).join(';')));
  pass('L2 反锁：好输入无 scc-exception-drift', !/scc-exception-drift/.test(tool.judge(good()).join(';')));
  pass('U11 产品锚仍在', cfg.indexOf('if (!r.ok)') >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/module-readiness', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
