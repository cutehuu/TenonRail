#!/usr/bin/env node
'use strict';

/**
 * 发版前静态检查（本地回归 + 可选线上）
 *
 *   node scripts/check-release.cjs           # 仅 local
 *   node scripts/check-release.cjs --online  # local + remote
 */
const { spawnSync } = require('child_process');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const online = process.argv.includes('--online');

function runNode(args) {
  const r = spawnSync('node', args, {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
  });
  if (r.status !== 0) process.exit(r.status == null ? 1 : r.status);
}

console.log('[tenonrail] check-release' + (online ? ' (local + online)' : ' (local only)'));
runNode([path.join('regression', 'run.cjs'), 'local']);
runNode(['scripts/tenonrail-quality-scan.cjs', '--all', '--strict']);
if (online) {
  runNode([path.join('regression', 'run.cjs'), 'remote']);
}
console.log('[tenonrail] check-release passed');
