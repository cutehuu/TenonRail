#!/usr/bin/env node
'use strict';
/* P3-6 体检销债行为锁。用独立卫生账执行正式产生端。 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { settleVerifiedDebt } = require('../../scripts/tenonrail-ship-rail.cjs');

function run() {
  const lines = [];
  const pass = (message, ok) => lines.push((ok ? '[OK] ' : '[FAIL] ') + message);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-clean-debt-proof-'));
  const file = path.join(dir, 'debt.json');
  const startedAt = '2026-01-02T00:00:00.000Z';
  const initial = {
    items: {
      'local/fresh.cjs': { lastSeen: '2026-01-01T00:00:00.000Z' },
      reused: { lastSeen: '2026-01-01T00:00:00.000Z' },
      red: { lastSeen: '2026-01-01T00:00:00.000Z' },
      later: { lastSeen: '2026-01-02T00:02:00.000Z' },
    },
  };
  try {
    fs.writeFileSync(file, JSON.stringify(initial));
    const receipt = {
      executionProof: 1, startedAt, at: '2026-01-02T00:05:00.000Z', incompleteChunks: [],
      executed: ['fresh', 'local/red', 'later'], ranList: ['fresh', 'reused', 'red', 'later'], fail: ['red'],
    };
    const before = fs.readFileSync(file, 'utf8');
    pass('缺件或未结束的批次不得写卫生账',
      settleVerifiedDebt({ ...receipt, incompleteChunks: ['timeout'] }, file).length === 0
      && settleVerifiedDebt({ ...receipt, executionProof: 0 }, file).length === 0
      && fs.readFileSync(file, 'utf8') === before);
    const cleared = settleVerifiedDebt(receipt, file);
    const items = JSON.parse(fs.readFileSync(file, 'utf8')).items;
    pass('只销本轮正式通过的债，保留复用、实红和本轮新记的红',
      cleared.join() === 'local/fresh.cjs' && Object.keys(items).sort().join() === 'later,red,reused');
    const settled = fs.readFileSync(file, 'utf8');
    pass('重复消费同一回执不再改账',
      settleVerifiedDebt(receipt, file).length === 0 && fs.readFileSync(file, 'utf8') === settled);
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
  return { ok: !lines.some(line => line.startsWith('[FAIL]')), lines };
}

module.exports = { name: 'local/p3-final-evidence-sisbtx-heart', run };
if (require.main === module) {
  const result = run();
  result.lines.forEach(line => console.log(line));
  process.exitCode = result.ok ? 0 : 1;
}
