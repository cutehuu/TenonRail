#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 发版方式历史查询（2026-11-29 主人令「这类东西以后记忆馆里都要有，不再现翻」）
 *
 * 病：发版账（deploy-log 册）记了每次发的什么，但「发版方式的历史变迁」——
 *     哪天开始打 APK、哪天纯 OTA、APK 与 OTA 代码版本差多少——散在 deploy-runs.jsonl，
 *     每次要现写脚本翻 1198 行。本件把这类问题变成一条命令。
 *
 * 用法：
 *   node scripts/tenonrail-deploy-history.cjs --by=day         按天：发版/打APK/成功
 *   node scripts/tenonrail-deploy-history.cjs --by=month       按月聚合
 *   node scripts/tenonrail-deploy-history.cjs --since=2026-11-20 --until=2026-11-29
 *   node scripts/tenonrail-deploy-history.cjs --apk-only       只列打了 APK 的发版
 *   node scripts/tenonrail-deploy-history.cjs --drift           APK/OTA 版本对账（当前）
 *   node scripts/tenonrail-deploy-history.cjs --self-check
 *
 * 真相源：docs/plan-exec/发布记录/deploy-runs.jsonl（发版机实时写）。只读聚合，不改账。
 */
const fs = require('fs');
const path = require('path');
const cp = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const RUNS = path.join(ROOT, 'docs/plan-exec/发布记录/deploy-runs.jsonl');


function loadRuns() {
  const out = [];
  try {
    String(fs.readFileSync(RUNS, 'utf8')).split(/\r?\n/).filter(Boolean).forEach(function (l) {
      try { out.push(JSON.parse(l)); } catch (e) {}
    });
  } catch (e) {}
  return out;
}
function stepPassed(row, name) {
  return row?.steps?.some(step => step.id === name && step.status === 'ok') === true;
}
function hasApk(row) { return stepPassed(row, 'apk_build'); }
function dayOf(r) { return String(r && r.at || '').slice(0, 10); }
function committedRuns() {
  const out = cp.spawnSync('git', ['show', 'HEAD:docs/plan-exec/发布记录/deploy-runs.jsonl'], {
    cwd:ROOT, encoding:'utf8', windowsHide:true, maxBuffer:32*1024*1024,
  });
  if (out.status !== 0) return [];
  return out.stdout.split(/\r?\n/).filter(Boolean).flatMap(line => {
    try { return [JSON.parse(line)]; } catch (_) { return []; }
  });
}

function driftFrom(rows) {
  const verified = rows.filter(row =>
    row.ok === true && stepPassed(row, 'verify') && /^\d{1,16}$/.test(row.shipIdentity?.onlineRevision || '')
    && row.shipIdentity.otaRevision === row.shipIdentity.onlineRevision
    && row.shipIdentity.nativeRevision === row.shipIdentity.onlineRevision);
  const current = verified.at(-1);
  const currentApk = current?.shipIdentity.apkSha256;
  const build = /^[a-f0-9]{64}$/.test(currentApk || '') && verified.findLast(row =>
    hasApk(row) && stepPassed(row, 'apk_upload') && stepPassed(row, 'assert_oss_apk')
    && row.shipIdentity.apkSha256 === currentApk && row.shipIdentity.revision === row.shipIdentity.onlineRevision);
  const b = Number(build?.shipIdentity.onlineRevision || 0);
  const t = Number(current?.shipIdentity.onlineRevision || 0);
  return {mode:'drift', bundledRev:b, otaRev:t, otaAhead:!!(b && t && t>b), gap:b && t ? Math.max(0,t-b) : 0,
    apkRun:build?.runId || '', otaRun:current?.runId || '',
    verdict: b && t ? (t>=b ? 'OTA 版本不早于 APK（已归档）' : 'APK 版本晚于 OTA（查）')
      : '缺同一 APK 字节的实发与线上归档凭据'};
}

function query(opts) {
  const o = opts || {};
  const runs = loadRuns();
  let rows = runs.filter(function (r) {
    const d = dayOf(r);
    if (o.since && d < o.since) return false;
    if (o.until && d > o.until) return false;
    if (o.apkOnly && !hasApk(r)) return false;
    return true;
  });
  if (o.drift) return driftFrom(committedRuns());
  const by = o.by === 'month' ? 7 : 10;
  const groups = {};
  rows.forEach(function (r) {
    const k = dayOf(r).slice(0, by) || '(无日期)';
    const g = groups[k] || (groups[k] = { day: k, runs: 0, apk: 0, ok: 0 });
    g.runs += 1;
    if (hasApk(r)) g.apk += 1;
    if (r.ok) g.ok += 1;
  });
  return { mode: o.by === 'month' ? 'month' : 'day', totalRuns: rows.length,
    totalApk: rows.filter(hasApk).length,
    rows: Object.keys(groups).sort().map(function (k) { return groups[k]; }) };
}

function selfCheck() {
  const runs = loadRuns();
  const checks = [
    { name: '发版记录可读（非空）', ok: runs.length > 0 },
    { name: '按天聚合有发版/打APK/成功三维', ok: (function () {
      const r = query({ by: 'day' });
      return r.rows.length > 0 && 'runs' in r.rows[0] && 'apk' in r.rows[0] && 'ok' in r.rows[0];
    })() },
    { name: 'apk_only 只留打 APK 的', ok: (function () {
      const all = query({ by: 'day' }).totalRuns, apk = query({ by: 'day', apkOnly: true }).totalRuns;
      return apk > 0 && apk <= all;
    })() },
    { name: 'drift 有 APK/OTA 版本对账', ok: (function () {
      const d = query({ drift: true }); return 'bundledRev' in d && 'otaRev' in d && 'otaAhead' in d;
    })() },
  ];
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module) {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  function arg(n) { const x = a.filter(function (v) { return v.indexOf('--' + n + '=') === 0; })[0]; return x ? x.slice(n.length + 3) : ''; }
  const opts = {
    by: arg('by') || 'day', since: arg('since'), until: arg('until'),
    apkOnly: a.indexOf('--apk-only') >= 0, drift: a.indexOf('--drift') >= 0,
  };
  console.log(JSON.stringify(query(opts), null, 2));
}
module.exports = { query, selfCheck, hasApk, loadRuns, driftFrom };
