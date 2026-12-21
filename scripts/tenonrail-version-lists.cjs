#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · JS 清单开工前校验（版本与清单单一来源收尾 刀 D）
 *
 *   node scripts/tenonrail-version-lists.cjs              # 等价 --check
 *   node scripts/tenonrail-version-lists.cjs --check      # 四类判据，超基线即退出码 1
 *   node scripts/tenonrail-version-lists.cjs --json       # 机器读
 *   node scripts/tenonrail-version-lists.cjs --write-baseline   # 把「双归属 / 未登记」的现网存量记成基线
 *
 * 只读：本脚本不改写任何 version-lists 文件——成员顺序有语义，自动重排属另一把刀。
 */
const fs = require('fs');
const path = require('path');
const vl = require('./lib/tenonrail-version-lists.cjs');
const islandCensus = require('./tenonrail-island-census.cjs');

const ROOT = path.join(__dirname, '..');
const argv = process.argv.slice(2);

function main() {
  try { islandCensus.update(); } catch (eCensus) { /* 摸底清单不在时不拦清单校验 */ }
  if (argv.indexOf('--write-baseline') >= 0) {
    const a = vl.audit(ROOT);
    const abs = path.join(ROOT, vl.BASE_REL.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify({
      lists: a.names.length,
      doubleOwner: a.doubleOwner.slice().sort(),
      unregistered: a.unregistered.slice().sort(),
    }, null, 2) + '\n', 'utf8');
    console.log('[基线] 双归属 ' + a.doubleOwner.length + ' 条、未登记 ' + a.unregistered.length + ' 条已写入 ' + vl.BASE_REL);
    return 0;
  }
  const v = vl.verdict(ROOT, vl.readBaseline(ROOT));
  const a = v.audit;
  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({
      lists: a.names.length,
      missingList: a.missingList.length,
      memberMissing: a.memberMissing.length,
      doubleOwner: a.doubleOwner.length,
      unregistered: a.unregistered.length,
      newDoubleOwner: v.newDoubleOwner,
      newUnregistered: v.newUnregistered,
      ok: v.ok
    }, null, 2));
    return v.ok ? 0 : 1;
  }
  console.log('[清单] ' + a.names.length + ' 张 · 缺件 ' + a.missingList.length
    + ' · 成员不在盘 ' + a.memberMissing.length
    + ' · 双归属 ' + a.doubleOwner.length
    + ' · 未登记 ' + a.unregistered.length);
  v.hard.forEach(x => console.log('[FAIL] ' + x));
  if (v.ok) console.log('[OK] 四类判据都没新增');
  return v.ok ? 0 : 1;
}

process.exit(main());
