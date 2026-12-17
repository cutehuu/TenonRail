#!/usr/bin/env node
'use strict';
/* 网络条件 E2E：读真实 AVD golden 证据＋产品 HTTP 锚，不空跑 rows=[]。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = process.env.TENONRAIL_NET_EVIDENCE || 'regression/emu/evidence/golden-2026-10-31-19xx.json';
const BASE = 'regression/domains/net-e2e-baseline.json';
function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
function readText(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function classify(row) {
  const reason = String((row && row.reason) || '');
  const ms = Number((row && row.detail && row.detail.ms) || (row && row.ms) || 0);
  if (/timeout|srt-timeout/i.test(reason)) return 'net-timeout';
  if (/no-next/i.test(reason)) return 'net-next';
  if (/slow|warm-over-fast/i.test(reason) || ms > 3000) return 'net-slow';
  return row && row.ok ? 'ok' : 'net-fail';
}
function collect(ev, cfg) {
  const reds = [];
  const rows = (ev && ev.rows) || [];
  if (!rows.length) reds.push({ check: 'evidence-empty', detail: 'no rows' });
  rows.forEach(function (r, i) {
    const cond = classify(r);
    if (cond !== 'ok') reds.push({ check: cond, detail: String((r && r.case) || '') + ':' + i + ':' + String((r && r.reason) || '') });
  });
  if (!cfg || cfg.indexOf('if (!r.ok)') < 0 || cfg.indexOf('httpStatus') < 0) reds.push({ check: 'http-anchor-missing', detail: 'native-config.js' });
  return reds;
}
function baselineOf(reds) {
  return reds.map(function (r) { return { check: r.check, evidence: String(r.detail || r.check), expires: '2026-12-31' }; });
}
function main() {
  const ev = readJson(EVIDENCE);
  const cfg = readText('content/js/native/native-config.js');
  const reds = collect(ev, cfg);
  if (process.argv.indexOf('--write') >= 0) {
    fs.mkdirSync(path.dirname(path.join(ROOT, BASE)), { recursive: true });
    const out = { version: 1, 'known-red': baselineOf(reds) };
    fs.writeFileSync(path.join(ROOT, BASE), JSON.stringify(out, null, 2) + '\n');
    console.log('[write] known-red=' + out['known-red'].length);
    return;
  }
  const base = readJson(BASE);
  const known = (base && base['known-red']) || [];
  const fresh = reds.filter(function (r) { return !known.some(function (b) { return b && b.check === r.check; }); });
  reds.forEach(function (r) { console.log('[RED] ' + r.check + ' ' + String(r.detail || '')); });
  console.log('[net] evidence=' + EVIDENCE + ' rows=' + ((ev && ev.rows) || []).length + ' reds=' + reds.length + ' known=' + known.length + ' fresh=' + fresh.length);
  if (fresh.length) process.exit(1);
}
if (require.main === module) main();
module.exports = { collect: collect, baselineOf: baselineOf, classify: classify };
