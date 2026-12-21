'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/known-red/；防：!/const rows = \[\];/；防：!/read\('scripts\/tenonrail-ledger-drift\.cjs'\)/；防：!/writeFileSync\([^)]*_台账/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const EVIDENCE = 'regression/emu/evidence/ledger-drift-2026-10-31.json';
const BASE = 'regression/domains/ledger-drift-baseline.json';
const LEDGER = 'docs/plan-exec/耗时复盘/_台账.jsonl';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
function json(rel) { return JSON.parse(read(rel)); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const ev = json(EVIDENCE);
  const base = json(BASE);
  const rows = read(LEDGER).split(/\r?\n/).filter(Boolean);
  const src = read('scripts/tenonrail-ledger-drift.cjs');
  const cfg = read('content/js/native/native-config.js');
  const checks = (ev && ev.checks) || [];
  const by = {};
  checks.forEach(function (c) { by[c.check] = c; });
  pass('E1 真实台账行数', rows.length >= 100);
  pass('E2 账漂真红', !!by['cut-sha-missing'] && !!by['plan-file-missing']);
  pass('E3 清理停点', by['cleanup-stop'] && src.indexOf("--confirm") >= 0 && src.indexOf("TENONRAIL_LEDGER_CLEAN !== '1'") >= 0);
  pass('E4 基线非空且对应真红', Array.isArray(base['known-red']) && base['known-red'].length >= 2 && base['known-red'].every(function (b) { return !!by[b.check]; }));
  pass('E5 产品锚仍在', cfg.indexOf('if (!r.ok)') >= 0);
  pass('L2 禁空跑 rows=[]', !/const rows = \[\];/.test(src));
  pass('L2 禁自读脚本', !/read\('scripts\/tenonrail-ledger-drift\.cjs'\)/.test(src));
  pass('L2 禁直写台账', !/writeFileSync\([^)]*_台账/.test(src));
  pass('E6 注册', read('regression/run.cjs').indexOf("require('./local/ledger-drift.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/ledger-drift', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
