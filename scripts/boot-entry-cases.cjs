#!/usr/bin/env node
'use strict';

/**
 * 与 SdyBootEntry.choose / formatCase 同一条公式、同一行输出。
 * 对照 tenonrailNativeOta.js resolveEntry（冷启动 forcedRev=0）。
 */
const CASES = [
  { id: 'A', bundledRev: 100, otaReady: false, otaRev: 0, appliedRev: 0, expect: 'bundled' },
  { id: 'B', bundledRev: 100, otaReady: true, otaRev: 100, appliedRev: 100, expect: 'ota' },
  { id: 'C', bundledRev: 100, otaReady: true, otaRev: 90, appliedRev: 90, expect: 'bundled' },
  { id: 'D', bundledRev: 100, otaReady: true, otaRev: 110, appliedRev: 0, expect: 'ota' },
  { id: 'E', bundledRev: 100, otaReady: true, otaRev: 110, appliedRev: 110, expect: 'ota' },
  { id: 'F', bundledRev: 100, otaReady: false, otaRev: 110, appliedRev: 110, expect: 'bundled' },
  { id: 'G', bundledRev: 100, otaReady: true, otaRev: 90, appliedRev: 200, expect: 'bundled' },
];

function choose(bundledRev, otaReady, otaRev, appliedRev) {
  const activeRev = Math.max(appliedRev, otaRev);
  const useOta = !!(otaReady && otaRev >= bundledRev);
  if (!useOta) {
    return {
      useOta: false,
      source: 'bundled',
      revision: Math.max(bundledRev, activeRev),
      path: 'app/your-project/index.html',
    };
  }
  return {
    useOta: true,
    source: 'ota',
    revision: activeRev || otaRev || bundledRev,
    path: 'tenonrail-ota/current/index.html',
  };
}

function formatCase(id, bundledRev, otaReady, otaRev, appliedRev) {
  const row = choose(bundledRev, otaReady, otaRev, appliedRev);
  return id
    + ' bundledRev=' + bundledRev
    + ' otaReady=' + (otaReady ? '1' : '0')
    + ' otaRev=' + otaRev
    + ' appliedRev=' + appliedRev
    + ' useOta=' + (row.useOta ? '1' : '0')
    + ' source=' + row.source
    + ' revision=' + row.revision
    + ' path=' + row.path;
}

function runCases() {
  const lines = [];
  let ok = true;
  CASES.forEach((row) => {
    const line = formatCase(row.id, row.bundledRev, row.otaReady, row.otaRev, row.appliedRev);
    const source = choose(row.bundledRev, row.otaReady, row.otaRev, row.appliedRev).source;
    if (source !== row.expect) {
      ok = false;
      lines.push('[FAIL] ' + line + ' expect=' + row.expect);
    } else {
      lines.push('[OK] ' + line);
    }
  });
  return { ok, lines };
}

if (require.main === module) {
  const out = runCases();
  out.lines.forEach((line) => {
    console.log(line);
  });
  process.exit(out.ok ? 0 : 1);
}

module.exports = { CASES, choose, formatCase, runCases };
