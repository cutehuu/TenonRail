#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 落刀测试器 CLI
 *
 *   node scripts/tenonrail-knife-tester.cjs <稿>
 *   node scripts/tenonrail-knife-tester.cjs --check <稿>   只读回执+台账末条
 *   node scripts/tenonrail-knife-tester.cjs --self-check
 */


const lib = require('./lib/tenonrail-knife-tester.cjs');
const emu = require('./tenonrail-emu-gate.cjs');
const path = require('path');

const argv = process.argv.slice(2);

if (argv.indexOf('--self-check') >= 0) {
  const r = lib.selfCheck();
  process.stdout.write(r.lines.join('\n') + '\n');
  process.exit(r.ok ? 0 : 1);
}

const checkIx = argv.indexOf('--check');
if (checkIx >= 0) {
  const plan = argv[checkIx + 1] || '';
  if (!plan) {
    process.stderr.write('用法：--check <稿>\n');
    process.exit(2);
  }
  const e = emu.check(plan);
  process.stdout.write('[knife-tester] 回执 ' + (e.ok ? '绿' : ('红：' + e.why)) + '\n');
  process.exit(e.ok ? 0 : 1);
}

const plan = argv.filter(function (a) { return a.indexOf('-') !== 0; })[0] || '';
if (!plan) {
  process.stderr.write('用法：node scripts/tenonrail-knife-tester.cjs <稿>\n');
  process.exit(2);
}

const noStart = argv.indexOf('--no-start') >= 0;
const r = lib.runKnifeTest(plan, { noStart: noStart, forceRun: true });
process.stdout.write('[knife-tester] ' + (r.ok ? '结案：测试通过' : ('未结案：' + (r.why || '红'))) + '\n');
if (r.repairPlan) process.stdout.write('[knife-tester] 维修稿：' + r.repairPlan + '\n');
if (r.ledger) process.stdout.write('[knife-tester] 台账：' + r.ledger + '\n');
if (r.out && !r.ok) process.stderr.write(String(r.out).slice(-1500) + '\n');
process.exit(r.ok ? 0 : (r.code || 1));