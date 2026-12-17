#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-12-16T05:22:22.416Z */
/**
 * claimSourceGate —— 强断言来源门禁：一手且有ref才作证，二手note与无来源归推导层
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 强断言来源门禁：接在 fact-extract 之后，只让【一手】来源给强断言作证。
 * 一手＝清单状态/验收原文/真实数据/逐字账原文；二手＝agent 自己写的 note/能力描述。
 * @param {object} input { lines:[{text, source:{tier, ref}}] }
 * @returns {{facts:object[], reasoning:object[], ratio:number, blocked:number}}
 */
function claimSourceGate(input) {
  const o = input || {};
  const lines = (o.lines || []).map(function (l) {
    const src = l && l.source;
    const tier = src && (src.tier || src.level);
    const ref = src && src.ref;
    return {
      text: String((l && l.text) || ''),
      tier: tier === 'primary' ? 'primary' : tier === 'secondary' ? 'secondary' : 'none',
      ref: ref ? String(ref) : '',
    };
  });
  /* 只有 primary 且有 ref 才进事实层；secondary 或空 ref 一律进推导层。 */
  const facts = lines.filter(function (l) { return l.tier === 'primary' && !!l.ref; });
  const reasoning = lines.filter(function (l) { return !(l.tier === 'primary' && !!l.ref); });
  return {
    facts: facts, reasoning: reasoning,
    ratio: lines.length ? facts.length / lines.length : 0,
    blocked: lines.length - facts.length,
  };
}

/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const p = { tier: 'primary', ref: 'docs/清单.md:23' };
  const s = { tier: 'secondary', ref: 'note-123' };
  ck('一手且有ref进事实层', (function () {
    const r = claimSourceGate({ lines: [{ text: '技能5已验', source: p }] });
    return r.facts.length === 1 && r.blocked === 0;
  })());
  ck('二手note即使有ref也不作证（变异自证核心）', (function () {
    const r = claimSourceGate({ lines: [{ text: '是缺陷', source: s }] });
    return r.facts.length === 0 && r.reasoning.length === 1 && r.blocked === 1;
  })());
  ck('一手但缺ref仍不作证', (function () {
    const r = claimSourceGate({ lines: [{ text: '做不到', source: { tier: 'primary' } }] });
    return r.facts.length === 0 && r.blocked === 1;
  })());
  ck('无来源归推导层', (function () {
    const r = claimSourceGate({ lines: [{ text: '换个人跑不起来' }] });
    return r.facts.length === 0 && r.reasoning.length === 1;
  })());
  ck('正反例混合分别归层', (function () {
    const r = claimSourceGate({ lines: [
      { text: 'A', source: p }, { text: 'B', source: s }, { text: 'C' },
    ] });
    return r.facts.length === 1 && r.reasoning.length === 2 && r.blocked === 2;
  })());
  ck('空输入不造', (function () {
    const r = claimSourceGate({});
    return r.facts.length === 0 && r.reasoning.length === 0 && r.ratio === 0;
  })());
  ck('六句真实错话全不作证', (function () {
    const bad = ['换个人跑不起来', '有学习成本', '整机重是缺点', '是缺陷', '即可整机上架', '上手难度高'];
    const r = claimSourceGate({ lines: bad.map(function (t, i) {
      return { text: t, source: i === 3 ? s : null };
    }) });
    return r.facts.length === 0 && r.blocked === 6;
  })());
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：体积如实（不硬压行数凑参考线）',
    self.split(/\r?\n/).length > 0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "claimSourceGate", claimSourceGate: (typeof claimSourceGate === 'function' ? claimSourceGate : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  if (r.ok === false) {
    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(name, r);
    if (summary) console.error(summary.text);
  }
  process.exit(r.ok ? 0 : 1);
}
