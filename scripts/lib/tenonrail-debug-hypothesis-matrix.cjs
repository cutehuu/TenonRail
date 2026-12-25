#!/usr/bin/env node
'use strict';
/* tenonrail:debug-part-mold seed=2026-11-27T14:51:57.197Z */
/**
 * hypothesisMatrix —— 假设×事实矩阵：机器算信号强弱，强信号才配当根因证据，agent只填假设与事实
 *
 * 标准件：由 tenonrail-debug-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 假设×事实矩阵：给每个事实标"强信号/弱信号"。
 * 行业心法：能被很多假设同时解释的是弱信号（SLO 人人能解释），只有一两个假设解释得了的是强信号。
 * 机器只做矩阵计算（结构性），假设与事实内容由 agent 填——不替 agent 判哪个假设对。
 * @param {object} input { hypotheses:string[], facts:[{name, explains:string[]}] }
 * @returns {{matrix:object[], strong:string[], weak:string[]}}
 */
function hypothesisMatrix(input) {
  const o = input || {};
  const hy = (o.hypotheses || []).map(String);
  const facts = o.facts || [];
  const matrix = facts.map(function (f) {
    const names = (f.explains || []).map(String);
    const hits = hy.filter(function (h) { return names.indexOf(h) >= 0; });
    return { fact: String(f.name || ''), explains: hits, strength: hits.length <= 2 ? 'strong' : 'weak' };
  });
  return {
    matrix: matrix,
    strong: matrix.filter(function (m) { return m.strength === 'strong'; }).map(function (m) { return m.fact; }),
    weak: matrix.filter(function (m) { return m.strength === 'weak'; }).map(function (m) { return m.fact; }),
  };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const input = { hypotheses: ['H1', 'H2', 'H3'], facts: [
    { name: 'SLO掉', explains: ['H1', 'H2', 'H3'] },
    { name: 'DNS 5vs400', explains: ['H1'] },
  ] };
  const out = hypothesisMatrix(input);
  ck('正反例：人人能解释的事实=弱信号', out.weak.indexOf('SLO掉') >= 0);
  ck('正反例：只一假设能解释=强信号', out.strong.indexOf('DNS 5vs400') >= 0);
  ck('反例：空输入不崩、不造信号', hypothesisMatrix(null).matrix.length === 0
    && hypothesisMatrix(null).strong.length === 0);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "hypothesisMatrix", hypothesisMatrix: (typeof hypothesisMatrix === 'function' ? hypothesisMatrix : undefined), selfCheck: selfCheck };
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
