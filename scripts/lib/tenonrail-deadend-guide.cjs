#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:08:37.660Z */
/**
 * deadendGuide —— 死胡同指路：全假设被证伪时按五招给下一步不胡乱提新假设
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 死胡同指路：所有假设全被证伪时，按行业五招给下一步，不胡乱提新假设。
 * 行业心法（CIOAge）：全不成立时五招——复核采集/拆粗/并细/组合/才提新假设。
 * 机器只按「已试过哪些招」给下一招（结构性流程），招怎么用由 agent 判。
 * @param {object} input { allDead:boolean, tried:string[] }
 * @returns {{needGuide:boolean, next:string, order:string[], done:boolean}}
 */
function deadendGuide(input) {
  const o = input || {};
  const order = ['复核采集', '拆粗', '并细', '组合', '才提新假设'];
  if (!o.allDead) return { needGuide: false, next: '', order: order, done: false };
  const tried = (o.tried || []).map(String);
  const next = order.filter(function (s) { return tried.indexOf(s) < 0; })[0] || '';
  return { needGuide: true, next: next, order: order, done: !next };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('正反例：全灭给第一招', deadendGuide({ allDead: true, tried: [] }).next === '复核采集');
  ck('正反例：试过前四招 → 给"才提新假设"', deadendGuide({
    allDead: true, tried: ['复核采集', '拆粗', '并细', '组合'],
  }).next === '才提新假设');
  ck('反例：五招试尽 → done，不再空转', deadendGuide({
    allDead: true, tried: ['复核采集', '拆粗', '并细', '组合', '才提新假设'],
  }).done === true);
  ck('反例：未全灭不需要指路', deadendGuide({ allDead: false }).needGuide === false);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "deadendGuide", deadendGuide: (typeof deadendGuide === 'function' ? deadendGuide : undefined), selfCheck: selfCheck };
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
