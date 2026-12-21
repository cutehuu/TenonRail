'use strict';
/**
 * 第三方依赖清单扫描（离线，只读）：
 *   --check（默认） 与基线比对，漂移退出 1；
 *   --write-baseline 人工重写基线（唯一的写盘分支）；
 *   --json 机器可读；
 *   读基线失败退出 2，不静默当空表。
 */
const fs = require('fs');
const path = require('path');
const D = require('./lib/tenonrail-dep-scan.cjs');

const ROOT = path.resolve(__dirname, '..');

function main() {
  const args = process.argv.slice(2);
  const json = args.indexOf('--json') >= 0;
  const write = args.indexOf('--write-baseline') >= 0;
  const baselineAbs = path.join(ROOT, D.BASELINE_REL.replace(/\//g, path.sep));

  let current;
  try {
    current = D.collectDeps(ROOT);
  } catch (e) {
    console.error('[依赖扫描] 扫描失败：' + (e && e.message ? e.message : e));
    return 2;
  }

  if (write) {
    fs.writeFileSync(baselineAbs, D.serializeBaseline(current));
    console.log('[依赖扫描] 已重写基线：' + current.length + ' 件 → ' + D.BASELINE_REL);
    return 0;
  }

  let baseline;
  try {
    baseline = D.readBaseline(baselineAbs);
  } catch (e) {
    console.error('[依赖扫描] 读基线失败：' + (e && e.message ? e.message : e));
    return 2;
  }

  const drift = D.compareToBaseline(baseline, current);
  const summary = {
    files: current.length,
    dirs: D.THIRD_PARTY_DIRS,
    deps: current.map(function (d) { return { path: d.path, name: d.name, version: d.version, bytes: d.bytes }; }),
    drift: drift,
  };

  if (json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log('[依赖扫描] 第三方件 ' + current.length + ' 件：' + current.map(function (d) {
      return d.path + '@' + (d.version || '未知版本');
    }).join('、'));
    drift.forEach(function (d) {
      console.log('[漂移] ' + d.reason + ' ' + d.path + (d.versionBefore || d.before ? '（' + (d.versionBefore || d.before) + ' → ' + (d.versionAfter || d.after) + '）' : ''));
    });
    if (drift.length) console.log('[FAIL] 依赖清单与基线不一致：' + drift.length + ' 处，需人工复核后 --write-baseline');
    else console.log('[OK] 依赖清单与基线一致（件数/版本/哈希）');
  }
  return drift.length ? 1 : 0;
}

process.exit(main());
