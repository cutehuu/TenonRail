#!/usr/bin/env node
'use strict';
/* tenonrail:debug-part-mold seed=2026-11-27T14:55:31.374Z */
/**
 * evidenceBundle —— 证据压缩：去重并按因果价值排序裁成结构化bundle，不堆上下文，机器做结构agent判因果
 *
 * 标准件：由 tenonrail-debug-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 证据压缩：把堆来的证据裁成结构化 Evidence Bundle，不堆上下文。
 * 行业心法：按因果价值裁剪，不是摘要；路径差异/源码锚点/日志错位优先，重复与噪声去掉。
 * 机器只做去重与分类（结构性），因果价值判断仍由 agent 做。
 * @param {object} input { items:[{kind,text}] }  kind ∈ anchor|diff|log|noise
 * @returns {{bundle:object[], dropped:number, order:string[]}}
 */
function evidenceBundle(input) {
  const items = (input && input.items) || [];
  const seen = {};
  const weight = { diff: 3, anchor: 2, log: 1, noise: 0 };
  const bundle = [];
  let dropped = 0;
  items.forEach(function (it) {
    const text = String((it && it.text) || '').trim();
    const kind = String((it && it.kind) || 'log');
    if (!text) { dropped += 1; return; }
    if (seen[text]) { dropped += 1; return; }
    seen[text] = 1;
    bundle.push({ kind: kind, text: text, weight: weight[kind] == null ? 1 : weight[kind] });
  });
  bundle.sort(function (a, b) { return b.weight - a.weight; });
  return { bundle: bundle, dropped: dropped, order: bundle.map(function (b) { return b.kind; }) };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const out = evidenceBundle({ items: [
    { kind: 'log', text: 'same log' }, { kind: 'anchor', text: 'a.js:10' },
    { kind: 'diff', text: 'normal vs abnormal' }, { kind: 'log', text: 'same log' },
    { kind: 'noise', text: '' },
  ] });
  ck('正反例：重复与空被丢', out.dropped === 2 && out.bundle.length === 3);
  ck('正反例：路径差异排最前（因果价值高）', out.order[0] === 'diff');
  ck('反例：空输入不造证据', evidenceBundle(null).bundle.length === 0);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "evidenceBundle", evidenceBundle: (typeof evidenceBundle === 'function' ? evidenceBundle : undefined), selfCheck: selfCheck };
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
