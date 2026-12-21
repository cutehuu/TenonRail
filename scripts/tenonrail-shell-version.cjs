#!/usr/bin/env node
'use strict';

/**
 * 鲁班锁 · 壳号一处命令带齐四处（落刀提速刀 ①）
 *
 *   node scripts/tenonrail-shell-version.cjs            # 用法 + 当前壳号 + 写死位清单
 *   node scripts/tenonrail-shell-version.cjs --check     # 只查：非产品锁里是否留着旧号（红则退出码 1）
 *   node scripts/tenonrail-shell-version.cjs --apply     # 升一号：gradle + PHP + 登记的正式壳号锁
 *   node scripts/tenonrail-shell-version.cjs --apply --dry-run
 *   node scripts/tenonrail-shell-version.cjs --apply --code 659 --name 1.5.89.2
 *
 * 为什么不再手改：以前升壳号只改 gradle 与 PHP 两处，`iron-rules.cjs`、`ship-spec-lock.cjs` 里写死的旧号
 * 会让三把套件红（第四刀实测返工 8 分钟）。产品树里的壳号只列不动——改它属产品码，须另轮「开工」。
 */
const path = require('path');
const sv = require('./lib/tenonrail-shell-version.cjs');

const ROOT = path.join(__dirname, '..');
const argv = process.argv.slice(2);

function argVal(name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  if (hit) return hit.split('=').slice(1).join('=');
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : '';
}

function printUsage(cur, scanned) {
  console.log('[用法] ' + ['--check（默认只查）', '--apply（升一号并带齐四处）', '--apply --dry-run', '--apply --code N --name X'].join(' | '));
  console.log('[入口] 无参跑本脚本即打印本用法与当前壳号，不必翻手册');
  if (!cur) { console.log('[FAIL] 读不到 gradle 的 versionCode/versionName'); return; }
  console.log('[现值] versionCode ' + cur.code + ' / versionName ' + cur.name);
  const byFile = {};
  const readOnly = {};
  (scanned.hits || []).forEach(function (h) {
    if (h.mode === 'report') { readOnly[h.rel] = (readOnly[h.rel] || 0) + 1; return; }
    (byFile[h.rel] = byFile[h.rel] || []).push(h.kind + ':' + h.line);
  });
  console.log('[写死位] 正式壳号锁（--apply 会带齐）' + Object.keys(byFile).length + ' 个文件：');
  Object.keys(byFile).forEach(function (k) {
    console.log('  - ' + k + ' ×' + byFile[k].length + '（' + byFile[k].join(' ') + '）');
  });
  console.log('[只报] 产品/文档侧 ' + Object.keys(readOnly).length + ' 个文件含号（不动它们，改它们属产品码或历史快照）');
}

function main() {
  const scanned = sv.scanShell(ROOT);
  if (argv.indexOf('--help') >= 0 || argv.indexOf('-h') >= 0) {
    printUsage(scanned.current, scanned);
    return 0;
  }
  if (argv.indexOf('--lists') >= 0) {
    const vl = require('./lib/tenonrail-version-lists.cjs');
    const v = vl.verdict(ROOT, vl.readBaseline(ROOT));
    v.hard.forEach(function (x) { console.log('[FAIL] ' + x); });
    console.log(v.ok
      ? '[清单] ' + v.audit.names.length + ' 张 · 四类判据（missingList / memberMissing / doubleOwner / unregisteredUsed）无新增'
      : '[清单] 红 ' + v.hard.length + ' 条');
    return v.ok ? 0 : 1;
  }
  if (argv.indexOf('--apply') >= 0) {
    const dry = argv.indexOf('--dry-run') >= 0;
    const r = sv.bumpShell(ROOT, { code: argVal('code'), name: argVal('name'), dryRun: dry });
    if (!r.ok) {
      console.error('[FAIL] ' + r.error);
      return 1;
    }
    if (!dry) {
      // Apply returns only after the producer has read back the exact version bytes.
      const ledger = require('./lib/tenonrail-machine-ledger.cjs');
      r.changed.forEach(c => ledger.record(ROOT, 'apply', c.rel));
    }
    console.log('[壳号] ' + r.from.code + ' / ' + r.from.name + ' → ' + r.to.code + ' / ' + r.to.name + (dry ? '（dry-run 未写盘）' : ''));
    r.changed.forEach(function (c) { console.log('  ' + (dry ? '将改 ' : '已改 ') + c.rel + ' ×' + c.count); });
    if (r.reportOnly.length) {
      console.log('[只报不动] 产品/文档里也写着壳号，改它属产品码：' + r.reportOnly.join(' , '));
    }
    const after = sv.scanShell(ROOT);
    if (!dry && !after.ok) { console.error('[FAIL] ' + after.error); return 1; }
    if (!dry && after.lags.length) {
      console.error('[FAIL] 带完还有落后位：' + JSON.stringify(after.lags.slice(0, 4)));
      return 1;
    }
    if (!dry) console.log('[下一步] node scripts/assert-native-apk-version.cjs 应绿；`npm run deploy:fast` 才会发到用户手上');
    return 0;
  }
  // 默认 --check
  if (!scanned.current) {
    console.error('[FAIL] ' + scanned.error);
    return 1;
  }
  printUsage(scanned.current, scanned);
  if (scanned.reportLags.length) {
    const head = scanned.reportLags.slice(0, 8).map(function (h) { return h.rel + ':' + h.line; });
    console.log('[提醒] 产品/文档里另有 ' + scanned.reportLags.length + ' 处号与壳号不同源（不拦，只报；文档快照属历史，别改）：' +
      head.join(' , ') + (scanned.reportLags.length > 8 ? ' …' : ''));
  }
  if (scanned.lags.length) {
    sv.lagErrors(ROOT).forEach(function (e) { console.error('[FAIL] ' + e); });
    return 1;
  }
  console.log('[OK] 壳号同源：Gradle 与正式比对锁一致');
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = { main: main };
