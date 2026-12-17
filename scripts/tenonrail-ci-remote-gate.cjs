#!/usr/bin/env node
'use strict';
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
function judge(f) {
  const out = [];
  if (!f || !f.remote) out.push('blocked-external-git-remote');
  if (f && !f.ciConfig) out.push('blocked-external-ci-config');
  if (f && !f.ciSubsetOk) out.push('ci-subset 红');
  if (f && !f.cleanDryOk) out.push('clean dry-run 红');
  return out;
}
function main() {
  const remote = String(cp.spawnSync('git', ['remote', '-v'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
  const ciConfig = fs.existsSync(path.join(ROOT, '.github', 'workflows')) || fs.existsSync(path.join(ROOT, '.gitlab-ci.yml')) || fs.existsSync(path.join(ROOT, 'Jenkinsfile'));
  const sub = cp.spawnSync(process.execPath, ['scripts/tenonrail-ci-subset.cjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  const clean = cp.spawnSync(process.execPath, ['scripts/tenonrail-ci-clean-smoke.cjs', '--dry-run'], { cwd: ROOT, encoding: 'utf8' });
  const f = { remote: !!remote, ciConfig: ciConfig, ciSubsetOk: sub.status === 0, cleanDryOk: clean.status === 0 };
  const fails = judge(f);
  console.log('[ci-remote] remote=' + (f.remote ? 1 : 0) + ' ci=' + (f.ciConfig ? 1 : 0));
  if (fails.length) {
    fails.forEach(function (x) { console.error('[FAIL] ' + x); });
    process.exit(f.remote && f.ciConfig ? 1 : 2);
  }
  console.log('[OK] 远端 CI 条件式预检通过（只跑无网络子集）');
}
if (require.main === module) main();
module.exports = { judge: judge };
