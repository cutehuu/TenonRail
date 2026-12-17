#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:08:36.666Z */
/**
 * factExtract —— 事实抽取：把叙述拆成带来源的事实层与无来源的推导层防锚定偏差
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 事实抽取：把叙述拆成「事实层（带来源）」与「推导层（假设/解释）」——防锚定偏差。
 * 行业心法（CIOAge/AI-RCA）：事实先抽、假设后建，不许边看边猜；复现属推导层要打折。
 * 机器只按「有无来源标记」机械分流（结构性），哪条是真事实由 agent 判。
 * @param {object} input { lines:[{text, hasSource}] }
 * @returns {{facts:object[], reasoning:object[], ratio:number}}
 */
function factExtract(input) {
  const o = input || {};
  const lines = (o.lines || []).map(function (l) {
    return { text: String((l && l.text) || ''), hasSource: !!(l && l.hasSource) };
  });
  const facts = lines.filter(function (l) { return l.hasSource; });
  const reasoning = lines.filter(function (l) { return !l.hasSource; });
  return {
    facts: facts, reasoning: reasoning,
    ratio: lines.length ? facts.length / lines.length : 0,
  };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('正反例：带来源的进事实层、无来源的进推导层', (function () {
    const r = factExtract({ lines: [{ text: '锚A', hasSource: true }, { text: '猜测B', hasSource: false }] });
    return r.facts.length === 1 && r.reasoning.length === 1 && r.ratio === 0.5;
  })());
  ck('反例：全无来源 → 事实层空（防把猜测当事实）', factExtract({ lines: [{ text: '猜', hasSource: false }] }).facts.length === 0);
  ck('反例：空输入不造', factExtract(null).facts.length === 0);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "factExtract", factExtract: (typeof factExtract === 'function' ? factExtract : undefined), selfCheck: selfCheck };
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
