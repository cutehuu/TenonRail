#!/usr/bin/env node
'use strict';
/**
 * 产品仓准入闸（跨仓查机器仓写账，2026-12-23）
 *
 * 拆仓后产品仓 .git/hooks/pre-commit 退役成 exit 0，导致机器写账 C 段「手落刀」
 * 只在机器仓生效、产品仓提交无人管，手改产品件可绕过 knife-line 直接提交。
 * 本件补回这一道：由产品仓 pre-commit 调用，跨仓读机器仓写账，判暂存的
 * 产品件（落刀面）是否都有机器 apply 物证且哈希吻合，否则拒绝提交。
 *
 * 口径与 tenonrail-single-writer.machineJudge 一致，唯一差别是账源：
 *   - 账：机器仓 docs/wip/_机器写账.jsonl（发版产生端写账统一归机器仓）
 *   - 暂存面与哈希：传进来的产品仓
 *   - alt 含 index crlf/lf 与工作树 hash（消除 Windows 换行假红，与发版链 tenonrail-shell-version 口径对齐）
 *
 * 用法：node scripts/lib/tenonrail-product-gate.cjs --pre-commit [--root=<产品仓>]
 *       node scripts/lib/tenonrail-product-gate.cjs --check    [--root=<产品仓>]  人查，不拦
 * 退出码：0 放行 / 1 拒（手落刀或读不到账）/ 2 用法错
 */
const path = require('path');
const cp = require('child_process');
const ledger = require('./tenonrail-machine-ledger.cjs');

const MACHINE_ROOT = path.resolve(__dirname, '..', '..');

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  }
  return '';
}

function productRoot(argv) {
  const r = argVal(argv, 'root');
  return r ? path.resolve(r) : process.cwd();
}

function judgeProduct(root) {
  let rows;
  try {
    rows = ledger.readLedger(MACHINE_ROOT);
  } catch (e) {
    return { allow: false, fails: ['机器仓写账读不到，无法核产品件物证：' + (e && e.message)], judged: 0 };
  }
  const staged = ledger.stagedEntries(root);
  if (!staged) {
    return { allow: false, fails: ['暂存面读不到（git diff --cached 失败）：准入闸无法取证，拒绝提交'], judged: 0 };
  }
  return ledger.judge(rows, staged, {
    root: root,
    hashFor: function (rel) { return ledger.hashOfIndex(root, rel); },
    hashForAlt: function (rel) {
      return [
        ledger.hashOfIndex(root, rel, { crlf: true }),
        ledger.hashOfIndex(root, rel, { lf: true }),
        ledger.hashOfFile(root, rel),
      ];
    },
  });
}

function main() {
  const argv = process.argv.slice(2);
  const check = argv.indexOf('--check') >= 0;
  const pre = argv.indexOf('--pre-commit') >= 0;
  if (!check && !pre) {
    console.error('用法：node scripts/lib/tenonrail-product-gate.cjs --pre-commit|--check [--root=<产品仓>]');
    process.exit(2);
  }
  const root = productRoot(argv);
  const r = judgeProduct(root);
  if (r.allow) {
    console.log('[产品仓准入闸] 通过：暂存面 ' + r.judged + ' 件均有机器物证');
    process.exit(0);
  }
  console.error('[产品仓准入闸] 拒绝提交：' + r.fails.length + ' 件无机器物证');
  r.fails.forEach(function (f) { console.error('  - ' + f); });
  console.error('  正路：产品件改法走 tenonrail-knife-line --apply；发版升号走发版链，二者均由机器写账');
  process.exit(1);
}

if (require.main === module) main();
module.exports = { judgeProduct, MACHINE_ROOT };