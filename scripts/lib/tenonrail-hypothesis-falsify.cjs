#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:08:37.123Z */
/**
 * hypothesisFalsify —— 假设证伪扫描：拿全部事实验证每个假设被证伪就丢弃
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 假设证伪扫描：拿全部事实验证每个假设，被任一事实证伪就丢弃该假设。
 * 行业心法（CIOAge）：全部事实验证每个假设，矛盾一条就丢弃；全不成立才进死胡同流程。
 * 机器只做「事实×假设」的证伪匹配（结构性），事实是否真矛盾由 agent 判。
 * @param {object} input { hypotheses:string[], facts:[{name, falsifies:string[]}] }
 * @returns {{survivors:string[], killed:object[], allDead:boolean}}
 */
function hypothesisFalsify(input) {
  const o = input || {};
  const hy = (o.hypotheses || []).map(String);
  const facts = o.facts || [];
  const killed = {};
  facts.forEach(function (f) {
    ((f && f.falsifies) || []).forEach(function (h) { killed[String(h)] = String((f && f.name) || '事实'); });
  });
  const survivors = hy.filter(function (h) { return !killed[h]; });
  return { survivors: survivors, killed: killed, allDead: hy.length > 0 && survivors.length === 0 };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('正反例：H1被事实证伪 → 只剩H2', (function () {
    const r = hypothesisFalsify({ hypotheses: ['H1', 'H2'], facts: [{ name: '真机stale', falsifies: ['H1'] }] });
    return r.survivors.length === 1 && r.survivors[0] === 'H2' && !!r.killed.H1;
  })());
  ck('反例：全被证伪 → allDead（进死胡同流程）', hypothesisFalsify({
    hypotheses: ['H1'], facts: [{ name: 'f', falsifies: ['H1'] }],
  }).allDead === true);
  ck('反例：空输入不造假设', hypothesisFalsify(null).survivors.length === 0);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "hypothesisFalsify", hypothesisFalsify: (typeof hypothesisFalsify === 'function' ? hypothesisFalsify : undefined), selfCheck: selfCheck };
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
