#!/usr/bin/env node
'use strict';
/**
 * 故障→回归用例提案（2026-11-29 主人令结合外部调研第5条）
 *
 * 主人："架构机本身的自进化，应该都账里有记录，有没有在运行中进化架构机自己，
 * 是不是每次有坑、故障，都能及时进化。" 外部调研：Evals 从生产失败案例自动生成测试用例。
 *
 * 本件做一件小事：读修红账（repair-log），为每个"修过的故障"生成一条回归用例**提案**
 * （写到进化账 evolution），并给出去哪落判据的指路。不自动落判据——那会违背"产出即对"：
 * 判据要走写稿机正路产出，本件只给"该造什么"的提案（产生端），不是事后加闸。
 *
 * 用法：
 *   node scripts/tenonrail-regression-from-bug.cjs --preview [--hours=N] [--json]
 *   node scripts/tenonrail-console.cjs 账本馆 regression-proposals --write [--hours=N] --exec
 *   node scripts/tenonrail-regression-from-bug.cjs --self-check
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EVOL = path.join(ROOT, 'docs', '_机器账本', '册', 'evolution.jsonl');

function scan(hours = 0) {
  const books = require('./lib/tenonrail-machine-books.cjs');
  const cutoff = hours > 0 ? Date.now() - hours * 3600 * 1000 : 0;
  const repairs = books.proposalBookRows('repair-log').filter(row=>!cutoff || Date.parse(row.at)>=cutoff);
  const seen = new Set();
  const proposals = [];
  repairs.forEach(function (r) {
    /* class 在 raw 里（归一后顶层读不到——防红追溯器踩过同坑） */
    const raw = r.raw && typeof r.raw === 'object' ? r.raw : {};
    const cls = String(r.class || raw.class || '未分类故障');
    if (seen.has(cls)) return;
    seen.add(cls);
    proposals.push({
      class: cls,
      symptom: String(r.what || '').slice(0, 120),
      fix: String(r.outcome || '').slice(0, 160),
      proposal: '回归用例候选（写稿机正路产出，不直接落判据）：'
        + '遇到「' + cls + '」类故障 → 验证修法「' + String(r.outcome || '').slice(0, 60) + '」的条件是否仍成立',
      sourceAt: r.at || '',
    });
  });
  return { repairs: repairs.length, classes: seen.size, proposals: proposals };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--scan') || argv.includes('--write')) {
    console.error('[BLOCKED] 入账由 node scripts/tenonrail-console.cjs 账本馆 regression-proposals --write [--hours=N] --exec 派发；仅查看使用 --preview');
    process.exit(7);
  }
  const hv = argv.filter(function (a) { return a.indexOf('--hours=') === 0; })[0];
  const hours = hv ? Number(hv.slice(8)) : 0;
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    const r = scan(0);
    ck('不炸（修红账可空）', Array.isArray(r.proposals));
    ck('提案带类与指路', r.proposals.every(function (p) { return p.class && p.proposal.indexOf('写稿机') >= 0; }));
    ck('进化账在盘', fs.existsSync(EVOL));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  if (argv.includes('--preview')) {
    const r = scan(hours);
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(r, null, 2));
    else {
      console.log('[故障→回归] 修红 ' + r.repairs + ' 条，故障类 ' + r.classes + ' 个');
      r.proposals.forEach(function (p) { console.log('  · ' + p.class + '：' + p.proposal.slice(0, 80)); });
    }
    process.exit(0);
  }
  console.error('用法：node scripts/tenonrail-regression-from-bug.cjs --preview [--hours=N] [--json] | --self-check');
  process.exit(2);
}

module.exports = { scan };
if (require.main === module) main();
