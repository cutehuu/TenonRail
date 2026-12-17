#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:08:38.590Z */
/**
 * impactSpread —— 影响面扩散：从根因沿依赖边BFS扩影响面不是从告警反猜
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 影响面扩散：从根因出发沿依赖边扩影响面，不是从告警反猜（因果引擎心法）。
 * 行业心法（Davis 因果引擎）：从根因扩影响面，按跳数分层；不是从一堆告警猜哪个是根。
 * 机器只做图的 BFS 分层（结构性），哪些边是真依赖由 agent 判。
 * @param {object} input { root:string, edges:[{from,to}] }
 * @returns {{root:string, levels:object, order:string[], depth:number}}
 */
function impactSpread(input) {
  const o = input || {};
  const root = String(o.root || '');
  const edges = o.edges || [];
  const levels = {};
  if (root) levels[root] = 0;
  const queue = root ? [root] : [];
  while (queue.length) {
    const cur = queue.shift();
    edges.forEach(function (e) {
      if (e && String(e.from) === cur && levels[e.to] == null) {
        levels[e.to] = levels[cur] + 1;
        queue.push(e.to);
      }
    });
  }
  const order = Object.keys(levels).sort(function (a, b) { return levels[a] - levels[b]; });
  return { root: root, levels: levels, order: order, depth: order.length ? levels[order[order.length - 1]] : 0 };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('正反例：根因A沿边扩散到B/C，B比C近', (function () {
    const r = impactSpread({ root: 'A', edges: [{ from: 'A', to: 'B' }, { from: 'B', to: 'C' }] });
    return r.levels.A === 0 && r.levels.B === 1 && r.levels.C === 2 && r.depth === 2;
  })());
  ck('反例：有环不死循环', impactSpread({
    root: 'A', edges: [{ from: 'A', to: 'B' }, { from: 'B', to: 'A' }],
  }).order.length === 2);
  ck('反例：空输入不造影响面', impactSpread(null).order.length === 0);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "impactSpread", impactSpread: (typeof impactSpread === 'function' ? impactSpread : undefined), selfCheck: selfCheck };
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
