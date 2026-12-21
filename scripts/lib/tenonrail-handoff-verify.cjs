#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:08:38.117Z */
/**
 * handoffVerify —— 回填校验：agent回填后校验质量再放行从resumeAt续
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 回填校验：agent 召唤后回填 answer，校验质量再放行从 resumeAt 续（防"回填了但没回填"）。
 * 行业心法（治理可审计）：召唤→回填→校验→续跑，回填空/无引用不算完成。
 * 机器只判回填的形状（非空+带引用+对得上 question），语义对错由 agent 判。
 * @param {object} input { question:string, answer:string, resumeAt:string }
 * @returns {{ok:boolean, gaps:string[], verdict:string}}
 */
function handoffVerify(input) {
  const o = input || {};
  const gaps = [];
  if (String(o.question || '').trim().length < 4) gaps.push('question 缺失');
  if (String(o.answer || '').trim().length < 8) gaps.push('answer 太短/空');
  if (!/[\w.\/-]+:\d+/.test(String(o.answer || ''))) gaps.push('answer 无 path:line 引用');
  if (String(o.resumeAt || '').trim().length < 4) gaps.push('resumeAt 缺失');
  return {
    ok: gaps.length === 0, gaps: gaps,
    verdict: gaps.length ? '回填不合格，从 resumeAt 续之前先补：' + gaps.join('、') : '回填合格，从 resumeAt 续',
  };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('正反例：question+带引用answer+resumeAt → 合格', handoffVerify({
    question: '哪个字段是实况真值？', answer: '见 tenonrailLoadCut.js:19 的 _nativeTrackId', resumeAt: '第③步五句自审',
  }).ok === true);
  ck('反例：answer 无引用 → 不合格且点名', handoffVerify({
    question: '哪个字段是实况真值？', answer: '应该是那个实况字段吧', resumeAt: '第③步',
  }).ok === false && handoffVerify({ question: '哪个字段是实况真值？', answer: '应该是那个实况字段吧', resumeAt: '第③步' }).gaps.some(function (g) { return /引用/.test(g); }));
  ck('反例：空回填 → 多项缺失', handoffVerify(null).gaps.length >= 3);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "handoffVerify", handoffVerify: (typeof handoffVerify === 'function' ? handoffVerify : undefined), selfCheck: selfCheck };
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
