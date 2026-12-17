#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:08:36.178Z */
/**
 * uncertaintyFlag —— 不确定标注：证据不足标不确定加待补采集项不许出确定结论
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 不确定标注：证据不足时标「不确定 + 待补采集项」，不许出确定结论（防幻觉）。
 * 行业心法（Davis AI）：结论必须 back 到证据，证据不够就明确标不确定并给待补项。
 * 机器只判「证据够不够确定」（结构性：条数+是否带 path:line），结论对错由 agent 判。
 * @param {object} input { claim:string, evidence:[{text,cite}] }
 * @returns {{certain:boolean, tag:string, needCollect:string[], verdict:string}}
 */
function uncertaintyFlag(input) {
  const o = input || {};
  const ev = (o.evidence || []).filter(function (e) { return e && String(e.text || '').trim() && String(e.cite || '').trim(); });
  const claim = String(o.claim || '').trim();
  const certain = claim.length >= 4 && ev.length >= 2;
  const need = [];
  if (claim.length < 4) need.push('根因结论太短/空');
  if (ev.length < 2) need.push('证据少于 2 条独立引用');
  return {
    certain: certain,
    tag: certain ? '已证' : '不确定',
    needCollect: need,
    verdict: certain ? '证据齐，可出确定结论（对错仍由 agent 判）' : '不许出确定结论；待补：' + need.join('、'),
  };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('正反例：结论+2条带引用证据 → 已证', uncertaintyFlag({
    claim: 'livePlayId 用错意图值',
    evidence: [{ text: '第10行取 _loadWantId', cite: 'tenonrailQueueActivate.js:10' }, { text: '真机 stale', cite: 'crashlog:18:57' }],
  }).certain === true);
  ck('反例：只有1条证据 → 不确定且点名待补', uncertaintyFlag({
    claim: '某根因', evidence: [{ text: 'x', cite: 'a.js:1' }],
  }).tag === '不确定' && uncertaintyFlag({ claim: '某根因', evidence: [{ text: 'x', cite: 'a.js:1' }] }).needCollect.length > 0);
  ck('反例：证据无引用不算数', uncertaintyFlag({
    claim: '某根因', evidence: [{ text: '无引用1' }, { text: '无引用2' }],
  }).certain === false);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "uncertaintyFlag", uncertaintyFlag: (typeof uncertaintyFlag === 'function' ? uncertaintyFlag : undefined), selfCheck: selfCheck };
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
