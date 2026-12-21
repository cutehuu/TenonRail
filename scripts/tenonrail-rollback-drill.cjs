#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 回滚演练记录：只跑 rollback-native-ota 的 --list/--dry-run，
 * 把计划写进 docs/plan-exec/回滚演练/（不写发布位、不上 OSS、不部署）。
 *
 *   node scripts/tenonrail-rollback-drill.cjs
 *   node scripts/tenonrail-rollback-drill.cjs --history=<dir> --publish=<dir> --out=<dir>
 */
const fs = require('fs');
const path = require('path');
const hist = require('./ota-history.cjs');
const rb = require('./rollback-native-ota.cjs');

const repoRoot = path.resolve(__dirname, '..');
const defaultOutDir = path.join(repoRoot, 'docs', 'plan-exec', '回滚演练');

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  }
  return '';
}

function stamp(d) {
  function two(n) { return (n < 10 ? '0' : '') + n; }
  return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate())
    + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
}

function day(d) {
  return stamp(d).slice(0, 10);
}

function render(plan, archives, now) {
  const lines = [];
  lines.push('# 回滚演练记录（' + day(now) + '）');
  lines.push('');
  lines.push('- 时间：' + stamp(now));
  lines.push('- 命令：`node scripts/tenonrail-rollback-drill.cjs`');
  lines.push('- 演练类型：dry-run（只核对计划；不写发布位、不上 OSS、不部署）');
  lines.push('- 本机归档：' + (archives.length ? archives.join('、') : '（无）'));
  if (plan.ok) {
    lines.push('- 归档来源：`' + plan.archiveDir + '`');
    lines.push('- revision：' + plan.archiveRevision + ' → ' + plan.newRevision);
    lines.push('- 发布位：`' + plan.publishRoot + '`');
    lines.push('- 步骤：');
    plan.steps.forEach(function (s, i) { lines.push('  ' + (i + 1) + '. ' + s); });
    lines.push('- 结论：可回滚');
  } else {
    lines.push('- 结论：不可演练（' + (plan.reason || '没有归档可回滚') + '）');
  }
  lines.push('');
  lines.push('实跑回滚：`node scripts/tenonrail-console.cjs "回滚发版" --exec --from=<已核验归档号>`（写回 + OSS + 部署 + 校验）。');
  lines.push('');
  return lines.join('\n');
}

function drill(opts) {
  const o = opts || {};
  const historyRoot = o.historyRoot || hist.archiveRoot(repoRoot);
  const outDir = o.outDir || defaultOutDir;
  const archives = hist.listArchives(historyRoot);
  const plan = rb.dryRun({ historyRoot: historyRoot, publishRoot: o.publishRoot });
  const now = o.now || new Date();
  const record = render(plan, archives, now);
  fs.mkdirSync(outDir, { recursive: true });
  const recordPath = path.join(outDir, day(now) + '-回滚演练.md');
  fs.writeFileSync(recordPath, record, 'utf8');
  return { ok: !!plan.ok, recordPath: recordPath, record: record, plan: plan, archives: archives };
}

/**
 * --check：只判「回滚计划现在能不能生成」，把记录写到系统临时目录（不往仓库里丢新文件）。
 * 判定：
 *   - 有归档且计划可生成 ⇒ 0（回滚资产可用）；
 *   - 完全没有归档 ⇒ 0，但明说「无可演练」（没有归档不等于回滚坏了，是这台机器还没发过版）；
 *   - 有归档却生成不出计划 ⇒ 1（真缺口，发版前就该知道）。
 */
function checkMode(options) {
  const os = require('os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-drill-'));
  let r;
  try { r = drill({ ...options, outDir: tmp }); } catch (e) {
    console.log('[drill] 计划生成抛错：' + ((e && e.message) || e));
    process.exit(1);
  }
  if (r.ok) {
    console.log('[drill] 可回滚：' + r.plan.archiveRevision + ' → ' + r.plan.newRevision
      + '（归档 ' + r.archives.length + ' 份；记录写在临时目录，不入库）');
    process.exit(0);
  }
  if (!r.archives.length) {
    console.log('[drill] 本机没有 .ota-history 归档：无可演练（不算红，但也证明不了回滚可用）');
    process.exit(0);
  }
  console.log('[drill] 有归档却生成不出回滚计划：' + (r.plan.reason || '未知原因'));
  process.exit(1);
}

function main() {
  const argv = process.argv.slice(2);
  const options = {
    historyRoot: argVal(argv, 'history') || undefined,
    publishRoot: argVal(argv, 'publish') || undefined,
    outDir: argVal(argv, 'out') || undefined,
  };
  if (argv.indexOf('--check') >= 0) return checkMode(options);
  const r = drill(options);
  console.log('[tenonrail] 演练记录：' + r.recordPath);
  console.log(r.plan.ok
    ? '[tenonrail] 可回滚：' + r.plan.archiveRevision + ' → ' + r.plan.newRevision
    : '[tenonrail] 不可演练：' + (r.plan.reason || '没有归档可回滚'));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { drill: drill, defaultOutDir: defaultOutDir };

if (require.main === module) main();
