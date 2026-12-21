#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:11:10.084Z */
/**
 * debugAnalysisDispatch —— 分析入口分派：把5个行业能力零件调用与死胡同联动集中一处
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 分析入口分派：把 5 个行业能力零件的调用与死胡同联动集中一处，main 只把参数递进来。
 * 机器只做分派与联动（结构性），每个零件的语义判断仍由 agent 做。
 * @param {object} input { part:{name,mod,fn}, data, wrapKey }
 * @returns {{line:string, hint:string}}
 */
function debugAnalysisDispatch(input) {
  const o = input || {};
  const part = o.part || {};
  let data = o.data;
  if (Array.isArray(data) && o.wrapKey) {
    const w = {};
    w[o.wrapKey] = data;
    data = w;
  }
  const mod = require('./tenonrail-' + String(part.mod || '').replace(/^tenonrail-|\.cjs$/g, '') + '.cjs');
  const fn = mod[String(part.fn || '')];
  const out = fn(data);
  let lines = '[' + part.name + '] ' + JSON.stringify(out);
  let hint = '';
  if (part.name === 'hypothesis-falsify' && out.allDead) {
    const dg = require('./tenonrail-deadend-guide.cjs').deadendGuide({ allDead: true, tried: (data && data.tried) || [] });
    hint = dg.done ? '五招已尽，召唤 agent 重审症状定义' : '下一招：' + dg.next;
    lines += '\n[死胡同指路] ' + hint;
  }
  return { line: lines, hint: hint };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const r = debugAnalysisDispatch({
    part: { name: 'fact-extract', mod: 'fact-extract', fn: 'factExtract' },
    data: [{ text: '锚A', hasSource: true }, { text: '猜B', hasSource: false }], wrapKey: 'lines',
  });
  ck('正反例：分派+裸数组包装 → 调对零件出真值', /"facts":\[/.test(r.line) && /"reasoning":\[/.test(r.line));
  const dead = debugAnalysisDispatch({
    part: { name: 'hypothesis-falsify', mod: 'hypothesis-falsify', fn: 'hypothesisFalsify' },
    data: { hypotheses: ['H1'], facts: [{ name: 'f', falsifies: ['H1'] }] },
  });
  ck('正反例：全灭自动联动死胡同指路', /"allDead":true/.test(dead.line) && /下一招：复核采集/.test(dead.hint));
  ck('反例：非全灭不联动', debugAnalysisDispatch({
    part: { name: 'hypothesis-falsify', mod: 'hypothesis-falsify', fn: 'hypothesisFalsify' },
    data: { hypotheses: ['H1', 'H2'], facts: [{ name: 'f', falsifies: ['H1'] }] },
  }).hint === '');
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "debugAnalysisDispatch", debugAnalysisDispatch: (typeof debugAnalysisDispatch === 'function' ? debugAnalysisDispatch : undefined), selfCheck: selfCheck };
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
