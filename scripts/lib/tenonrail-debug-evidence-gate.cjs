#!/usr/bin/env node
'use strict';
/* tenonrail:debug-part-mold seed=2026-11-27T14:50:51.444Z */
/**
 * evidenceGate —— 证据链门禁：五句自审铁证齐全才准进写稿，防跑一半
 *
 * 标准件：由 tenonrail-debug-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 证据链门禁：五句自审达到「可进写稿」门槛才准往下走。
 * 门槛（行业证据链完整性）：听见 / 最后写入 / 证伪 三句必须「已证」且带 path:line 引用；
 * 错走法 / 对走法 至少「未证」以上（不许待证）。机器只判完整性，不判根因对错。
 * @param {object} card 导航卡的 selfAsk 数组（[{id,status,filled}]）
 * @returns {{ok:boolean, gaps:string[], ready:boolean}}
 */
function evidenceGate(card) {
  const asks = (card && card.selfAsk) || [];
  const byId = {};
  asks.forEach(function (a) { if (a && a.id) byId[a.id] = a; });
  const gate = {
    hear: '已证', lastWrite: '已证', falsify: '已证',   /* 三句铁证 */
    wrongWalk: '未证', rightWalk: '未证',               /* 两句至少推过 */
  };
  const rank = { '待证': 0, '未证': 1, '已证': 2 };
  const gaps = [];
  Object.keys(gate).forEach(function (id) {
    const a = byId[id];
    const got = a && a.status;
    if (!got || (rank[got] || 0) < (rank[gate[id]] || 0)) {
      gaps.push(id + ':' + (got || '缺'));
    }
  });
  return { ok: gaps.length === 0, gaps: gaps, ready: gaps.length === 0 };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const full = { selfAsk: [
    { id: 'hear', status: '已证' }, { id: 'lastWrite', status: '已证' },
    { id: 'falsify', status: '已证' }, { id: 'wrongWalk', status: '未证' },
    { id: 'rightWalk', status: '已证' },
  ] };
  ck('正反例：五句达标 → ready', evidenceGate(full).ready === true);
  const half = { selfAsk: [
    { id: 'hear', status: '已证' }, { id: 'lastWrite', status: '待证' },
    { id: 'falsify', status: '待证' }, { id: 'wrongWalk', status: '待证' },
    { id: 'rightWalk', status: '待证' },
  ] };
  ck('反例：铁证缺 → 不 ready 且点名 gap', evidenceGate(half).ready === false
    && evidenceGate(half).gaps.indexOf('lastWrite:待证') >= 0
    && evidenceGate(half).gaps.indexOf('falsify:待证') >= 0);
  ck('反例：空卡不 ready', evidenceGate(null).ready === false);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "evidenceGate", evidenceGate: (typeof evidenceGate === 'function' ? evidenceGate : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
