#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:11:09.546Z */
/**
 * debugExtraCards —— 导航仪附加摆卡：把门禁进度与矩阵反证事实确定位拼成一张卡
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 导航仪附加摆卡：把证据链门禁 + 进度 + 矩阵位/反证位/事实位/确定位拼成一张卡。
 * 机器只摆卡与算结构性结论（齐没齐/强弱/下一步），不判根因——导航仪本体不改，这是外挂层。
 * @param {object} input { gate, prog, matrix, counter, fact, uncertain, given }
 *   given 是布尔位：{ hypotheses, falsify, lines, claim }，没给就摆「待填」提示
 * @returns {string} 附加卡文本
 */
function debugExtraCards(input) {
  const o = input || {};
  const g = o.gate || {}, p = o.prog || {}, given = o.given || {};
  const out = [];
  out.push('[证据链门禁] ' + (g.ok ? '铁证齐' : '未齐：' + (g.gaps || []).join('、')));
  out.push('[进度] ' + (p.next || '待补'));
  out.push(given.hypotheses && o.matrix
    ? '[假设×事实矩阵] 强信号：' + ((o.matrix.strong || []).join('、') || '无') + '｜弱信号：' + ((o.matrix.weak || []).join('、') || '无')
    : "[假设×事实矩阵] 待 agent 填 --hypotheses=<H1,H2> --facts='[...]'（机器只算强弱，假设由 agent 出）");
  out.push(given.falsify && o.counter
    ? '[反证] ' + (o.counter.reason || '') + (o.counter.callAgent ? '（已留召唤位）' : '')
    : "[反证] 待 agent 补 --falsify='{\"file\":\"...\",\"line\":N,\"quote\":\"...\"}'（独立文件+原文引用）");
  out.push(given.lines && o.fact
    ? '[事实/推导] 事实 ' + ((o.fact.facts || []).length) + ' 条、推导 ' + ((o.fact.reasoning || []).length) + ' 条（事实占比 ' + Math.round((o.fact.ratio || 0) * 100) + '%）'
    : "[事实/推导] 待 agent 补 --lines='[{\"text\":\"...\",\"hasSource\":true}]'（先抽事实再建假设）");
  out.push(given.claim && o.uncertain
    ? '[确定性] ' + (o.uncertain.tag || '') + '：' + (o.uncertain.verdict || '')
    : "[确定性] 待 agent 给 --claim='<结论>' --evidence='[...]'（不足不许出确定结论）");
  return '\n' + out.join('\n') + '\n';
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const allGiven = { gate: { ok: true, gaps: [] }, prog: { next: '可进写稿' },
    given: { hypotheses: true, falsify: true, lines: true, claim: true },
    matrix: { strong: ['DNS错位'], weak: ['SLO掉'] },
    counter: { reason: '证伪独立', callAgent: false },
    fact: { facts: [1], reasoning: [2], ratio: 0.5 },
    uncertain: { tag: '不确定', verdict: '待补证据' } };
  const all = debugExtraCards(allGiven);
  ck('正反例：全给时出真值不摆待填', /强信号：DNS错位/.test(all) && /证伪独立/.test(all)
    && /事实 1 条/.test(all) && /不确定/.test(all) && !/待 agent/.test(all));
  const none = debugExtraCards(null);
  ck('反例：空输入全摆待填、不编造', (none.match(/待 agent/g) || []).length >= 4);
  ck('反例：门禁未齐点名 gap', /未齐：hear/.test(debugExtraCards({ gate: { ok: false, gaps: ['hear:待证'] } })));
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "debugExtraCards", debugExtraCards: (typeof debugExtraCards === 'function' ? debugExtraCards : undefined), selfCheck: selfCheck };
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
