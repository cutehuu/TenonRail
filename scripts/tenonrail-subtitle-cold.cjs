#!/usr/bin/env node
'use strict';
/* A4 冷字幕/next 卡住：读真实 golden cold/warm 证据＋产品锚；next 无样本记阻塞 known-red。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = 'regression/emu/evidence/golden-2026-10-31-19xx.json';
const BASE = 'regression/domains/a4-subtitle-baseline.json';
function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
function readText(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function collect(ev, product) {
  const reds = [];
  const rows = (ev && ev.rows) || [];
  const cold = rows.filter(function (r) { return r && r.case === 'cold'; })[0];
  const warm = rows.filter(function (r) { return r && r.case === 'warm'; })[0];
  if (!cold) reds.push({ check: 'cold-missing', detail: 'no cold row' });
  else if (cold.reason === 'srt-timeout' || (cold.detail && cold.detail.srtMs < 0)) reds.push({ check: 'cold-srt-timeout', detail: String(cold.reason || 'srtMs<0') });
  if (!warm) reds.push({ check: 'warm-missing', detail: 'no warm row' });
  else if (warm.reason === 'warm-over-fast' || (warm.detail && Number(warm.detail.ms) > 3000)) reds.push({ check: 'warm-over-fast', detail: String(warm.reason || (warm.detail && warm.detail.ms)) });
  if (!(ev && ev.next && Number(ev.next.n) > 0)) reds.push({ check: 'next-no-sample', detail: 'next n=0' });
  if (!product || product.measure.indexOf('function waitLyric(') < 0) reds.push({ check: 'lyric-tool-anchor', detail: 'measure.cjs' });
  if (!product || product.native.indexOf('_onNativeEngineSkip = function') < 0 || product.native.indexOf('_adoptNativeTrackId = function') < 0) reds.push({ check: 'next-anchor', detail: 'tenonrailPlayerNative.js' });
  if (!product || product.golden.indexOf('srt-timeout') < 0 || product.golden.indexOf('lyricLimit') < 0) reds.push({ check: 'golden-anchor', detail: 'golden.cjs' });
  return reds;
}
function baselineOf(reds) { return reds.map(function (r) { return { check: r.check, evidence: String(r.detail || r.check), expires: '2026-12-31' }; }); }
function main() {
  if (!fs.existsSync(path.join(ROOT, EVIDENCE))) { console.error('[STOP] evidence missing: ' + EVIDENCE); process.exit(2); }
  const ev = readJson(EVIDENCE);
  const product = {
    measure: readText('regression/emu/lib/measure.cjs'),
    native: readText('content/player-shell/tenonrailPlayerNative.js'),
    golden: readText('regression/emu/suites/golden.cjs'),
  };
  const reds = collect(ev, product);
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
  console.log('[a4] cold=' + (!!ev.rows.filter(function (r) { return r.case === 'cold'; })[0]) + ' warm=' + (!!ev.rows.filter(function (r) { return r.case === 'warm'; })[0]) + ' reds=' + reds.length + ' known=' + known.length + ' fresh=' + fresh.length);
  if (fresh.length) process.exit(1);
}
if (require.main === module) main();
module.exports = { collect: collect, baselineOf: baselineOf };
