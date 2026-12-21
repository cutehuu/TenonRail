#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 发版在途认领（2026-12-03）
 * 治的病：发了两次发版，第二次撞单飞锁（INTERRUPTED exit6）——没先认领已有 runId 就重发。
 * 数据来源：console-dispatch 派发账（不是后台日志；发版真相源是 .deploy-state.json，
 * 但"有没有在途 runId"这个判断用派发账的 lifecycle 就够）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const BOOK = path.join(ROOT, 'docs', '_机器账本', '册', 'console-dispatch.jsonl');
const deployState = require('./tenonrail-deploy-state.cjs');

/** 纯函数：从派发账行里找还在跑的发版 runId。 */
function inflightRelease(rows, intentId) {
  const target = intentId || 'release';
  const byRun = {};
  (rows || []).forEach(function (r) {
    if (r.intentId !== target || !r.runId) return;
    const g = byRun[r.runId] || (byRun[r.runId] = { runId: r.runId, last: '', started: r.at || '' });
    g.last = r.kind;
    if (r.kind === 'running') g.started = r.at || g.started;
  });
  /* running/planned 且没有终态(completed/failed) = 在途 */
  const live = Object.values(byRun).filter(function (g) {
    return ['running', 'planned'].indexOf(g.last) >= 0;
  });
  return live.sort(function (a, b) { return String(b.started).localeCompare(String(a.started)); });
}

/** 真相源：tenonrail-deploy-state.cjs 的 readState()（单一状态 API；不再自带 STATE 常量直读 JSON） */
function check() {
  let live = [];
  const d = deployState.readState();
  if (d && d.state === 'running' && !d.finishedAt && d.consoleRunId) {
    live = [{ runId: d.consoleRunId, last: 'running', started: d.startedAt || '', pid: d.pid }];
  }
  return { ok: true, inflight: live, hint: live.length
    ? '已有在途发版 ' + live[0].runId + '（running），不重发；查真相：node scripts/tenonrail-console.cjs --status ' + live[0].runId
    : '无在途发版，可以发' };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  const mk = (run, kind, at) => ({ intentId: 'release', runId: run, kind: kind, at: at });
  ck('running无终态=在途', inflightRelease([mk('r1', 'planned', '1'), mk('r1', 'running', '2')]).length === 1);
  ck('有failed终态=不在途', inflightRelease([mk('r1', 'running', '1'), mk('r1', 'failed', '2')]).length === 0);
  ck('有completed终态=不在途', inflightRelease([mk('r1', 'running', '1'), mk('r1', 'completed', '2')]).length === 0);
  ck('两个run一个在途一个终态', inflightRelease([mk('r1', 'running', '1'), mk('r2', 'running', '2'), mk('r1', 'failed', '3')]).length === 1);
  ck('非release意图不算', inflightRelease([{ intentId: 'draft', runId: 'd', kind: 'running' }]).length === 0);
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[发版在途] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const r = check();
  console.log(JSON.stringify(r, null, 2));
}
module.exports = { inflightRelease: inflightRelease, check: check, selfCheck: selfCheck };
if (require.main === module) main();
