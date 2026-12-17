'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/const rows = \[\];/；防：!/read\('scripts\/tenonrail-net-e2e\.cjs'\)/；防：!/if \(!r\.ok\) \{\s*return data/；防：!/known-red/（基线只降不升） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-net-e2e.cjs');
const EVIDENCE = 'regression/emu/evidence/golden-2026-10-31-19xx.json';
const BASE = 'regression/domains/net-e2e-baseline.json';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
function json(rel) { return JSON.parse(read(rel)); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const ev = json(EVIDENCE);
  const base = json(BASE);
  const cfg = read('content/js/native/native-config.js');
  const src = read('scripts/tenonrail-net-e2e.cjs');
  const reds = tool.collect(ev, cfg);
  const checks = reds.map(function (r) { return r.check; });
  pass('E1 真实 golden 证据', Array.isArray(ev.rows) && ev.rows.length >= 2 && ev.rows.some(function (r) { return r.case === 'cold'; }) && ev.rows.some(function (r) { return r.case === 'warm'; }));
  pass('E2 产品 HTTP 锚在行级', cfg.indexOf('if (!r.ok)') >= 0 && cfg.indexOf('httpStatus') >= 0);
  pass('E3 真红来自证据', checks.indexOf('net-timeout') >= 0 && checks.indexOf('net-slow') >= 0);
  pass('E4 基线非空且对应真红', Array.isArray(base['known-red']) && base['known-red'].length >= 2 && base['known-red'].every(function (b) { return checks.indexOf(b.check) >= 0; }));
  pass('E5 负向：空证据红', tool.collect({ rows: [] }, cfg).length >= 1);
  pass('L2 禁空跑 rows=[]', !/const rows = \[\];/.test(src));
  pass('L2 禁自读脚本', !/read\('scripts\/tenonrail-net-e2e\.cjs'\)/.test(src));
  pass('L2 禁吞 HTTP 失败', !/if \(!r\.ok\) \{\s*return data/.test(cfg));
  pass('E6 注册', read('regression/run.cjs').indexOf("require('./local/net-e2e.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/net-e2e', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
