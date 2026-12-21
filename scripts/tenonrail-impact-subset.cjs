#!/usr/bin/env node
'use strict';

/**
 * 单刀影响子集：按刀父到当前的改动文件跑 regression local --changed-file。
 * 全量 clean 仍只在发版/轮末跑；本脚本只缩短单刀反馈环。
 *
 *   node scripts/tenonrail-impact-subset.cjs --base HEAD~1
 *   node scripts/tenonrail-impact-subset.cjs --base <刀父> --dry-run
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const PRODUCT_RE = /^(?:content|api|includes|mobile\/android\/app\/src|regression|scripts)\//;

function changedFiles(base) {
  return require('./lib/tenonrail-machine-scope.cjs').files(base, { root: ROOT });
}
function selectProduct(files) {
  return (files || []).filter(function (f) { return PRODUCT_RE.test(f); });
}
function main() {
  const args = process.argv.slice(2);
  const bi = args.indexOf('--base');
  const base = bi >= 0 ? args[bi + 1] : 'HEAD~1';
  if (!base) { console.error('[impact] --base 缺 ref'); process.exit(2); }
  const all = changedFiles(base);
  const list = path.join(os.tmpdir(), 'tenonrail-impact-' + process.pid + '.txt');
  fs.writeFileSync(list, all.join('\n'), 'utf8');
  const childArgs = [path.join('regression', 'run.cjs'), 'local', '--changed-file=' + list];
  if (args.includes('--dry-run') || args.includes('--json')) childArgs.push('--print-selection');
  const r = cp.spawnSync(process.execPath, childArgs, {
    cwd: ROOT,
    stdio: 'inherit',
  });
  try { fs.unlinkSync(list); } catch (e) { /* ignore */ }
  process.exit(r.status == null ? 1 : r.status);
}

module.exports = { changedFiles: changedFiles, selectProduct: selectProduct, PRODUCT_RE: PRODUCT_RE };
if (require.main === module) main();
