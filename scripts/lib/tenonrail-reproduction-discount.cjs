#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:08:35.653Z */
/**
 * reproductionDiscount —— 复现打折：复现须产出与真实现象相同强信号才认否则打折
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 复现打折：复现须产出与真实现象一致的强信号才认，否则只算"复现了但没复现到点上"。
 * 行业心法（AI-Incident-RCA）：复现本身属推导层，须产出与真实现象相同的强信号才可信。
 * 机器只比对信号集合（结构性），信号是否因果由 agent 判。
 * @param {object} input { realSignals:string[], reproSignals:string[] }
 * @returns {{ok:boolean, overlap:string[], missing:string[], discount:number}}
 */
function reproductionDiscount(input) {
  const o = input || {};
  const real = (o.realSignals || []).map(String);
  const repro = (o.reproSignals || []).map(String);
  const overlap = real.filter(function (s) { return repro.indexOf(s) >= 0; });
  const missing = real.filter(function (s) { return repro.indexOf(s) < 0; });
  const discount = real.length ? overlap.length / real.length : 0;
  return { ok: real.length > 0 && discount >= 0.6, overlap: overlap, missing: missing, discount: discount };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('正反例：复现命中全部强信号 → 认', reproductionDiscount({
    realSignals: ['wantId≠liveId', 'arm-play×3'], reproSignals: ['wantId≠liveId', 'arm-play×3', 'extra'],
  }).ok === true);
  ck('反例：复现只命中一半 → 打折不认', reproductionDiscount({
    realSignals: ['wantId≠liveId', 'arm-play×3'], reproSignals: ['wantId≠liveId'],
  }).ok === false);
  ck('反例：空输入不认（不编造）', reproductionDiscount(null).ok === false);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "reproductionDiscount", reproductionDiscount: (typeof reproductionDiscount === 'function' ? reproductionDiscount : undefined), selfCheck: selfCheck };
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
