#!/usr/bin/env node
'use strict';

/**
 * docs 根方案整理：已开刀收进待核夹、完结稿与待核夹一并进 docs/历史方案/。
 * 对照 docs/鲁班锁-docs根旧稿处置.md、规范 §4.2-617 / §4.2-619。
 *
 *   node scripts/tenonrail-plan-docs-tidy.cjs
 *   node scripts/tenonrail-plan-docs-tidy.cjs --dry
 */

const path = require('path');
const archive = require('./lib/tenonrail-plan-archive.cjs');

const dry = process.argv.indexOf('--dry') >= 0;

function main() {
  const root = path.join(__dirname, '..');
  const sc = archive.selfCheck();
  if (!sc.ok) {
    process.stderr.write('tenonrail-plan-archive selfCheck 未过：\n' + sc.lines.join('\n') + '\n');
    process.exit(2);
  }
  if (dry) {
    const cls = archive.classifyDocsRoot(root);
    process.stdout.write('[dry] 将归档 ' + cls.move.length + ' 份：\n');
    cls.move.forEach(function (n) {
      process.stdout.write('  - ' + n + '\n');
    });
    process.stdout.write('[dry] 留根 ' + cls.keep.length + ' 份\n');
    process.exit(0);
  }
  const r = archive.migrateDocsRoot(root);
  process.stdout.write('方案整理完成\n');
  if (r.restored && r.restored.length) {
    process.stdout.write('  自历史方案拉回（产品未发）：' + r.restored.length + ' 份\n');
    r.restored.forEach(function (n) { process.stdout.write('    ← docs/' + n + '\n'); });
  }
  process.stdout.write('  归档：' + r.moved.length + ' 份\n');
  if (r.moved.length) r.moved.forEach(function (n) { process.stdout.write('    → docs/历史方案/' + n + '\n'); });
  process.stdout.write('  收进待核夹：' + r.tucked.length + ' 份\n');
  if (r.tucked.length) r.tucked.forEach(function (n) { process.stdout.write('    → docs/' + n.replace(/\.md$/, '') + '-待核文件/' + n + '\n'); });
  if (r.reviewDirs && r.reviewDirs.length) {
    process.stdout.write('  待核夹归档：' + r.reviewDirs.length + ' 个\n');
    r.reviewDirs.forEach(function (p) { process.stdout.write('    → ' + p + '\n'); });
  }
  process.stdout.write('  留根：' + r.keep.length + ' 份\n');
}

main();
