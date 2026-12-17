#!/usr/bin/env node
'use strict';

/**
 * 鲁班锁 · 落刀前撞锁表（落刀提速刀 ③）
 *
 *   node scripts/tenonrail-lock-values.cjs                      # 用法 + 当前壳号写死位
 *   node scripts/tenonrail-lock-values.cjs docs/某实施方案.md     # 按本刀清单枚举：撞锁字面 / 域与基线登记 / 清单格式 / 回读条数
 *
 * 判据全在 `scripts/lib/tenonrail-lock-registry.cjs`（与 `tenonrail-plan-preflight.cjs` 同一份，无第二实现）。
 * 本命令只报不改、退出码恒 0；真拦人的是 `assert-native-apk-version.cjs`（发版门）与 `--cut-guard`（开刀门）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const reg = require('./lib/tenonrail-lock-registry.cjs');

function main() {
  const arg = process.argv.slice(2)[0];
  const shell = reg.shellHealth(ROOT);
  if (!arg || arg === '--help' || arg === '-h') {
    console.log('[用法] node scripts/tenonrail-lock-values.cjs docs/某实施方案.md');
    console.log('[说明] 只报不改：壳号写死位 / 域与基线登记 / 清单格式 / §4.2-625 回读条数');
    if (shell.current) {
      console.log('[当前壳号] versionCode ' + shell.current.code + ' / versionName ' + shell.current.name);
      const files = {};
      (shell.hits || []).forEach(function (h) { files[h.rel] = (files[h.rel] || 0) + 1; });
      console.log('[写死位] ' + Object.keys(files).length + ' 个文件（--apply 会带齐非产品目录的那些）：');
      Object.keys(files).forEach(function (k) { console.log('  - ' + k + ' ×' + files[k]); });
    }
    return 0;
  }
  const rel = String(arg).replace(/\\/g, '/');
  const abs = path.isAbsolute(arg) ? arg : path.join(ROOT, rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) {
    console.log('[FAIL] 方案读不到：' + arg);
    return 0;
  }
  const md = fs.readFileSync(abs, 'utf8');
  const health = reg.listParseHealth(md);
  const read = reg.readbackHealth(md);
  const gaps = reg.registrationGaps(ROOT, health.products);

  console.log('[方案] ' + rel);
  console.log('① 壳号 ' + (shell.current ? shell.current.code + '/' + shell.current.name : '?') +
    '：写死位 ' + (shell.hits || []).length + ' 处，落后 ' + (shell.lags || []).length + ' 处（闸侧）、' +
    (shell.reportLags || []).length + ' 处（产品/文档，只报）');
  (shell.lags || []).slice(0, 10).forEach(function (h) {
    console.log('   [红预告] ' + h.rel + ':' + h.line + ' 仍是 ' + h.found + '，当前壳号已不是它');
  });

  console.log('② 产品文件登记态（' + gaps.length + ' 个）：');
  gaps.forEach(function (g) {
    console.log('   - ' + g.rel + ' 字面登记=' + (g.literal ? '有' : '无') +
      ' 基线=' + (g.inBaseline ? '有' : '无') + ' 域=' + JSON.stringify(g.domains) +
      ((!g.literal || !g.inBaseline) ? '   ← 不受质量棘轮；补登记要 --write-baseline（会把他窗在途质量写进基线，须独享工作树时做）' : ''));
  });

  console.log('③ 清单可解析：产品 ' + health.products.length + ' 条 / 闸 ' + health.gates.length + ' 条；' +
    '§4.2-625 回读 ' + read.cites + ' 处 vs 标改 ' + read.need + ' 个（已开刀态须 ≥）');
  health.formatFails.forEach(function (f) { console.log('   [会红] ' + f); });
  if (!read.enough) console.log('   [会红] 翻面后 --cut-guard 会拦回读条数（§4.2-625）：还差 ' + (read.need - read.cites) + ' 条');
  return 0;
}

if (require.main === module) main();

module.exports = { main: main };
