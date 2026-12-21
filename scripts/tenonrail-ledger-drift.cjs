#!/usr/bin/env node
'use strict';
/* 账漂清理 runbook：读真实 _台账.jsonl＋git 校验 cut_sha/计划件；清理是停点，默认只报不改。 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = process.env.TENONRAIL_LEDGER_ROOT || path.resolve(__dirname, '..');
const LEDGER = 'docs/plan-exec/耗时复盘/_台账.jsonl';
const EVIDENCE = process.env.TENONRAIL_LEDGER_EVIDENCE || 'regression/emu/evidence/ledger-drift-2026-10-31.json';
const BASE = process.env.TENONRAIL_LEDGER_BASE || 'regression/domains/ledger-drift-baseline.json';
const DIRS = ['docs/plan-exec/耗时复盘/', 'docs/plan-exec/落刀复盘/', 'docs/历史方案/', 'docs/wip/', 'docs/wip/_drafts/'];
function readLines() {
  return fs.readFileSync(path.join(ROOT, LEDGER), 'utf8').split(/\r?\n/).filter(Boolean).map(function (l, i) {
    try { return { line: i + 1, row: JSON.parse(l) }; } catch (e) { return { line: i + 1, bad: true }; }
  });
}
function shaOk(sha) {
  if (!sha) return false;
  return cp.spawnSync('git', ['cat-file', '-e', String(sha) + '^{commit}'], { cwd: ROOT, stdio: 'ignore' }).status === 0;
}
function planOk(name) {
  if (!name || name === '_跳过') return false;
  return DIRS.some(function (d) { return fs.existsSync(path.join(ROOT, d + name)); });
}
function rowFaults(r) {
  const out = [];
  const row = r || {};
  if (typeof row.active_min !== 'string' || row.active_min === '' || !Number.isFinite(Number(row.active_min))) {
    out.push('active-min-bad');
  }
  if (String(row.round || '') === '落刀') {
    const e = row.elapsed_min;
    const ok = e != null && e !== '' && (typeof e === 'number' || typeof e === 'string') && Number.isFinite(Number(e));
    if (!ok) out.push('elapsed-missing');
  }
  return out;
}
function collect() {
  const cs = [];
  const rows = readLines();
  cs.push({ check: 'ledger-rows', ok: rows.length >= 100, detail: String(rows.length) });
  const seen = {};
  rows.forEach(function (x) {
    if (x.bad) { cs.push({ check: 'json-bad', detail: 'line ' + x.line }); return; }
    const r = x.row || {};
    if (seen[r.key]) cs.push({ check: 'key-dup', detail: String(r.key) });
    seen[r.key] = 1;
    if (!shaOk(r.cut_sha)) cs.push({ check: 'cut-sha-missing', detail: String(r.key || '') + ' ' + String(r.cut_sha || '') });
    if (!planOk(r.plan)) cs.push({ check: 'plan-file-missing', detail: String(r.plan || '') });
    rowFaults(r).forEach(function (name) { cs.push({ check: name, detail: String(r.key || '') }); });
  });
  cs.push({ check: 'cleanup-stop', ok: true, detail: '默认只报；--confirm+TENONRAIL_LEDGER_CLEAN=1 才列删除清单' });
  return cs;
}
function baselineOf(cs) { return cs.filter(function (x) { return !x.ok; }).map(function (x) { return { check: x.check, evidence: String(x.detail || ''), expires: '2026-12-31' }; }); }
function main() {
  if (process.argv.indexOf('--confirm') >= 0) {
    if (process.env.TENONRAIL_LEDGER_CLEAN !== '1') {
      console.error('[STOP] 停点：需 TENONRAIL_LEDGER_CLEAN=1；未改台账');
      process.exit(2);
    }
    const cs = collect().filter(function (x) { return !x.ok; });
    cs.forEach(function (x) { console.log('[TO-REMOVE] ' + x.check + ' ' + x.detail); });
    console.log('[STOP] 只打印删除清单，不写台账；确认后由主人点名清理');
    process.exit(2);
  }
  const cs = collect();
  if (process.argv.indexOf('--run') >= 0) {
    const evAbs = path.isAbsolute(EVIDENCE) ? EVIDENCE : path.join(ROOT, EVIDENCE); fs.mkdirSync(path.dirname(evAbs), { recursive: true });
    fs.writeFileSync(evAbs, JSON.stringify({ version: 1, at: new Date().toISOString(), checks: cs }, null, 2) + '\n');
    console.log('[run] checks=' + cs.length + ' red=' + baselineOf(cs).length);
    return;
  }
  if (process.argv.indexOf('--write') >= 0) {
    const baseAbs = path.isAbsolute(BASE) ? BASE : path.join(ROOT, BASE); fs.mkdirSync(path.dirname(baseAbs), { recursive: true });
    const out = { version: 1, 'known-red': baselineOf(cs) };
    fs.writeFileSync(baseAbs, JSON.stringify(out, null, 2) + '\n');
    console.log('[write] known-red=' + out['known-red'].length);
    return;
  }
  const ev = JSON.parse(fs.readFileSync(path.isAbsolute(EVIDENCE) ? EVIDENCE : path.join(ROOT, EVIDENCE), 'utf8'));
  const base = JSON.parse(fs.readFileSync(path.isAbsolute(BASE) ? BASE : path.join(ROOT, BASE), 'utf8'));
  const checks = (ev && ev.checks) || [];
  const known = (base && base['known-red']) || [];
  const reds = checks.filter(function (x) { return !x.ok; });
  const fresh = reds.filter(function (r) { return !known.some(function (b) { return b && b.check === r.check && b.evidence === r.detail; }); });
  checks.forEach(function (x) { console.log('[' + (x.ok ? 'OK' : 'RED') + '] ' + x.check + ' ' + String(x.detail || '')); });
  console.log('[ledger] checks=' + checks.length + ' reds=' + reds.length + ' known=' + known.length + ' fresh=' + fresh.length);
  if (fresh.length) process.exit(1);
}
if (require.main === module) main();
module.exports = { collect: collect, baselineOf: baselineOf, rowFaults: rowFaults };
