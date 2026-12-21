#!/usr/bin/env node
'use strict';

/**
 * 质检口令 → tenonrail-quality-scan.cjs
 *
 *   node scripts/tenonrail-qa-say.cjs --text "对个人主页质检"
 *   node scripts/tenonrail-qa-say.cjs --text "发版前全量质检"
 *   node scripts/tenonrail-qa-say.cjs --print-only --text "对个人主页质检"
 */

const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const m = require('./lib/tenonrail-qa-path-map.cjs');
const { parseQaSay } = require('./lib/tenonrail-qa-say.cjs');

function argVal(argv, name) {
  const p = '--' + name + '=';
  const i = argv.indexOf('--' + name);
  for (let n = 0; n < argv.length; n++) {
    if (argv[n].indexOf(p) === 0) return argv[n].slice(p.length);
  }
  if (i >= 0) return String(argv[i + 1] || '');
  return '';
}

function main() {
  const argv = process.argv.slice(2);
  const printOnly = argv.indexOf('--print-only') >= 0;
  let text = argVal(argv, 'text');
  if (!text) {
    const rest = argv.filter(function (a) {
      return a !== '--print-only' && a.indexOf('--text') !== 0;
    });
    text = rest.join(' ').trim();
  }
  const root = repoRoot();
  const map = m.loadPathMap(root);
  const parsed = parseQaSay(text, map);
  if (!parsed.ok) {
    console.log(parsed.copy);
    process.exit(1);
  }
  console.log('[qa-say] node scripts/tenonrail-quality-scan.cjs ' + parsed.argv.join(' '));
  if (printOnly) process.exit(0);
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-quality-scan.cjs')].concat(parsed.argv), {
    cwd: root,
    stdio: 'inherit',
    timeout: 180000,
  });
  if (r.error && r.error.code === 'ETIMEDOUT') {
    console.log('扫描超时');
    process.exit(1);
  }
  process.exit(r.status == null ? 1 : r.status);
}

main();
