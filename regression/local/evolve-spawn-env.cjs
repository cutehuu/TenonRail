'use strict';
/* 防：!/TENONRAIL_EVOLVE_RERUN/；防：!/分块缓存回放/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const FILES = [
  'scripts/tenonrail-ci-clean-smoke.cjs',
  'scripts/lib/tenonrail-two-door.cjs',
  'scripts/tenonrail-ship-ready.cjs',
  'scripts/tenonrail-quality-scan.cjs',
  'scripts/tenonrail-ci-subset.cjs',
  'scripts/tenonrail-plan-gate.cjs',
  'scripts/check-release.cjs',
];
function read(rel) { return fs.readFileSync(path.join(repoRoot(), rel), 'utf8'); }
function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  FILES.forEach(function (rel, i) {
    pass('E' + (i + 1) + ' ' + rel + ' 带 TENONRAIL_EVOLVE_RERUN=1', read(rel).indexOf("TENONRAIL_EVOLVE_RERUN: '1'") >= 0);
  });
  pass('E8 负向：裸命令不带 env', String('node regression/run.cjs local').indexOf("TENONRAIL_EVOLVE_RERUN: '1'") < 0);
  pass('E9 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/evolve-spawn-env.cjs'),") >= 0);
  pass('L2 禁 目标表缩水', !/const FILES\s*=\s*\[\s*\]/.test(read('regression/local/evolve-spawn-env.cjs')));
  pass('L2 禁 只查 clean', !/FILES\s*=\s*\['scripts\/tenonrail-ci-clean-smoke\.cjs'\]/.test(read('regression/local/evolve-spawn-env.cjs')));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/evolve-spawn-env', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (x) { console.log(x); });
  process.exit(r.ok ? 0 : 1);
}
