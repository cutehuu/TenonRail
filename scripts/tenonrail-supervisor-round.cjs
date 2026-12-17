#!/usr/bin/env node
'use strict';
/**
 * 监督方一轮（不等主人口令）：
 *   node scripts/tenonrail-supervisor-round.cjs
 *   node scripts/tenonrail-supervisor-round.cjs --no-commit
 *   node scripts/tenonrail-supervisor-round.cjs --self-check
 */


const lib = require('./lib/tenonrail-supervisor-round.cjs');

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = lib.selfCheck();
    r.lines.forEach(function (ln) { process.stdout.write(ln + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  const noCommit = argv.indexOf('--no-commit') >= 0;
  const r = lib.runSupervisorRound({ commit: !noCommit });
  process.stdout.write(JSON.stringify(r, null, 2) + '\n');
  process.exit(r.ok ? 0 : 1);
}

if (require.main === module) main();