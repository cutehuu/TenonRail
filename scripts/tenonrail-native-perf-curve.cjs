#!/usr/bin/env node
/**
 * 鲁班锁 · 原生页真机曲线
 * 读 query-crash-logs dump（或 --json）里 handoff.openMs + fog jank + native-perf.tick。
 * perf extra 无 frameMs 时该点不算卡顿结案。
 */
'use strict';

const fs = require('fs');
const path = require('path');

function parseExtra(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch (e) {
    return {};
  }
}

function probeOf(row) {
  const msg = String((row && row.message) || '');
  const m = msg.match(/\[accept\]\s+(\S+)/);
  if (m) return m[1];
  const ex = parseExtra(row && row.extra);
  return String(ex.probe || '');
}

function pointsFromDump(dump) {
  const items = dump && Array.isArray(dump.items) ? dump.items : [];
  const points = [];
  items.forEach(function (row) {
    const probe = probeOf(row);
    const extra = parseExtra(row && row.extra);
    const at = String((row && row.created_at) || '');
    if (probe === 'native-ui.handoff' && extra.openMs != null) {
      points.push({ t: at, kind: 'openMs', v: Number(extra.openMs) || 0, id: row.id });
    }
    if (probe === 'native-fog.jank') {
      points.push({
        t: at,
        kind: 'fogJank',
        v: Number(extra.p95) || 0,
        jank: extra.p95 > 33 || extra.maxGap > 50 || extra.over > 8 ? 1 : 0,
        id: row.id,
      });
    }
    if (probe === 'native-perf.tick') {
      const pt = {
        t: at,
        kind: 'perfTick',
        v: extra.openMs != null ? Number(extra.openMs) || 0 : Number(extra.jankMs) || 0,
        openMs: extra.openMs != null ? Number(extra.openMs) || 0 : null,
        jankMs: extra.jankMs != null ? Number(extra.jankMs) || 0 : null,
        id: row.id,
      };
      if (extra.frameMs != null && extra.frameMs !== '') {
        pt.frameMs = Number(extra.frameMs);
        pt.jank = Number(extra.frameMs) > 33 ? 1 : 0;
      }
      points.push(pt);
    }
  });
  return points;
}

function loadDump(abs) {
  const raw = fs.readFileSync(abs, 'utf8');
  return JSON.parse(raw);
}

function argVal(name) {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === name && argv[i + 1]) return String(argv[i + 1]).trim();
    if (a.indexOf(name + '=') === 0) return a.slice(name.length + 1).trim();
  }
  return '';
}

function main() {
  const jsonArg = argVal('--json');
  const dumpArg = argVal('--dump');
  const abs = jsonArg
    ? path.resolve(jsonArg)
    : dumpArg
      ? path.resolve(dumpArg)
      : path.join(__dirname, '..', '.tmp-crash-logs.json');
  if (!fs.existsSync(abs)) {
    process.stdout.write(JSON.stringify({ points: [], err: 'no-dump' }) + '\n');
    process.exit(0);
    return;
  }
  const dump = loadDump(abs);
  const points = pointsFromDump(dump);
  process.stdout.write(JSON.stringify({ points: points, n: points.length }) + '\n');
}

if (require.main === module) {
  main();
}

module.exports = { pointsFromDump };
