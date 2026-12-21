#!/usr/bin/env node
/**
 * clean 报告 × 套件账 差集同步（2026-11-20 立，2026-11-22 改为委托）
 *
 * **为什么改**：本件原来自己实现一套差集（读 `ranList`、算「账里有报告没跑过」、跑那几个、并进报告），
 * 与 `tenonrail-ci-clean-smoke.cjs` 的四态判据重复——而且口径更旧：它没有 `reads` 失效判定、
 * 没有「上游绿但依赖文件改过」的重跑、也没有域兜底。
 *
 * 两份实现最大的害处不是重复，是**判据会分叉**：改了一边、另一边还是旧口径，
 * 于是「--repair 说补完了，clean 说还差」这种自相矛盾迟早出现。
 *
 * 所以现在统一委托：`tenonrail-ci-clean-smoke.cjs` 自己就四态机器判（无事可跑／增量／全量／--full），
 * 自己录读集、自己并进报告。本件只保留名字，免得破坏调用方（`tenonrail-ship-machine.cjs` 的 `repairGateRoster`）。
 *
 * 用法（保留兼容）：
 *   node scripts/tenonrail-clean-roster-sync.cjs           等价于跑一次 clean（机器自己判跑多少）
 *   node scripts/tenonrail-clean-roster-sync.cjs --dry-run 只打印会怎么判，不跑
 */
'use strict';
const cp = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const dry = argv.indexOf('--dry-run') >= 0;

const args = [path.join(ROOT, 'scripts', 'tenonrail-ci-clean-smoke.cjs')];
args.push(dry?'--dry-run':'--write');

const r = cp.spawnSync(process.execPath, args, {
  cwd: ROOT,
  encoding: 'utf8',
  timeout: 900000,
  env: {...process.env,...require('./lib/tenonrail-console-gate.cjs').cleanChildEnv(ROOT,args)},
});
const out = String(r.stdout || '');
const err = String(r.stderr || '');
/* 把 clean 的「机器判」那一行顶到前面：这是调用方最该看到的信息 */
const decision = out.split(/\r?\n/).filter(function (l) { return l.indexOf('机器判：') >= 0; })[0] || '';
if (decision) console.log(decision);
process.stdout.write(out.split(/\r?\n/).filter(function (l) { return l && l.indexOf('机器判：') < 0; }).join('\n') + (out ? '\n' : ''));
if (err) process.stderr.write(err);
process.exit(r.status == null ? 1 : r.status);
