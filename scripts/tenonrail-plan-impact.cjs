#!/usr/bin/env node
'use strict';
/* 方案模板自动填充（只读 + 可选 --apply 写回方案）：
 *   影响面清单（依赖图边）＋契约涉及面＋套件锚
 *   node scripts/tenonrail-plan-impact.cjs --plan=docs/xxx.md [--json] [--apply] [--dry-run]
 *   node scripts/tenonrail-plan-impact.cjs --files=a.js,b.js [--json]
 */
const fs = require('fs');
const path = require('path');
const I = require('./lib/tenonrail-plan-impact.cjs');

const ROOT = path.resolve(__dirname, '..');

function arg(name) {
  const p = '--' + name + '=';
  for (const a of process.argv.slice(2)) {
    if (a.indexOf(p) === 0) return a.slice(p.length);
  }
  return '';
}
function hasFlag(name) {
  return process.argv.indexOf('--' + name) >= 0;
}

function main() {
  const plan = arg('plan');
  const filesArg = arg('files');
  if (!plan && !filesArg) {
    process.stderr.write('[plan-impact] 用法：--plan=docs/某实施方案.md 或 --files=a.js,b.js [--json] [--apply] [--dry-run]\n');
    process.exit(2);
  }
  let planAbs = '';
  let planMd = '';
  if (plan) {
    planAbs = path.isAbsolute(plan) ? plan : path.join(ROOT, plan.replace(/\\/g, '/'));
    if (!fs.existsSync(planAbs)) {
      process.stderr.write('[plan-impact] 读不到方案：' + plan + '\n');
      process.exit(2);
    }
    planMd = fs.readFileSync(planAbs, 'utf8');
  }
  const files = filesArg
    ? filesArg.split(/[,\s]+/).filter(function (x) { return x.indexOf('/') >= 0; })
    : I.parseProductFiles(planMd);
  if (!files.length) {
    process.stderr.write('[plan-impact] 方案里读不到「本刀产品文件清单：」裸路径行（§4.2-629 反引号读不到），先用 --files= 指定\n');
    process.exit(2);
  }

  const domainOf = I.loadDomains(ROOT);
  const graph = I.scanGlobals(ROOT);
  const data = {
    files: files,
    graph: { files: graph.files.length, edges: graph.edges },
    impact: I.impact(files, graph, domainOf),
    contracts: I.contractTouch(files, domainOf, ROOT),
    anchors: I.suiteAnchors(files, ROOT)
  };

  if (hasFlag('json')) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return;
  }

  const block = I.render(data);
  if (hasFlag('apply')) {
    const next = I.applyToPlan(planMd, block);
    if (hasFlag('dry-run')) {
      process.stdout.write('[DRY-RUN] 将写入 ' + plan + '（' + block.length + ' 字节）\n');
      return;
    }
    fs.writeFileSync(planAbs, next);
    process.stdout.write('[OK] 已写入 ' + plan + '：影响面 ' + files.length + ' 件 / 依赖边 ' + graph.edges + ' / 套件引用 '
      + data.anchors.filter(function (a) { return a.refs.length; }).length + ' 件命中\n');
    return;
  }
  process.stdout.write(block);
}

try {
  main();
} catch (e) {
  process.stderr.write('[plan-impact] 失败：' + (e && e.message ? e.message : e) + '\n');
  process.exit(2);
}
