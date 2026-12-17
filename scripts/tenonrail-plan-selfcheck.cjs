'use strict';

/**
 * 自查驱动。任何方案都能跑，不看文档版本。
 *   node scripts/tenonrail-plan-selfcheck.cjs --plan=docs/某实施方案.md
 * 该不该改：对照打印出的目标摘录和那一行代码，把取舍写回方案后再跑。
 * 依据必须是方案「已拍板 / 明确不做 / 更合适 / 禁止岔路 / 文首金路径」里的原句。
 */

const fs = require('fs');
const path = require('path');
const drive = require('./lib/tenonrail-plan-selfdrive.cjs');
require('./lib/tenonrail-docs-read.cjs').installFsFallback();

const ROOT = path.join(__dirname, '..');

function planArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf('--plan=') === 0) return argv[i].slice('--plan='.length);
    if (argv[i] === '--plan') return argv[i + 1] || '';
  }
  return '';
}

function main() {
  const rel = planArg(process.argv.slice(2)).replace(/\\/g, '/');
  if (!rel) {
    process.stderr.write('[tenonrail-plan-selfcheck] 用法：--plan=docs/某实施方案.md\n');
    process.exit(2);
  }
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  if (!fs.existsSync(abs)) {
    process.stderr.write('[tenonrail-plan-selfcheck] 读不到 ' + rel + '\n');
    process.exit(2);
  }
  const md = fs.readFileSync(abs, 'utf8');
  process.stdout.write(drive.report(md, ROOT) + '\n');
  const fails = [];
  drive.judge(md, fails, ROOT);
  if (!fails.length) {
    process.stdout.write('[OK] 自查驱动：调用、旗标、取舍都对上了方案目标。\n');
    process.exit(0);
  }
  fails.forEach(function (f) { process.stderr.write('[FAIL] ' + f + '\n'); });
  process.exit(1);
}

main();
