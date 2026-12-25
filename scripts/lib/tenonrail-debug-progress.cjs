#!/usr/bin/env node
'use strict';
/* tenonrail:debug-part-mold seed=2026-11-27T14:54:37.236Z */
/**
 * progress —— 排障进度：五句+三道门齐才准进写稿，防跑一半/抄近路，机器只算齐没齐
 *
 * 标准件：由 tenonrail-debug-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 排障进度追踪：五句自审 + 三道门（根因/修法/证据）→ 下一步该干什么。
 * 机器只算"齐没齐、下一步是什么"，不判内容对不对——防 agent 跑一半或抄近路。
 * @param {object} input { selfAsk:[{id,status}], rootCause, fix, evidence:[string] }
 * @returns {{done:boolean, next:string, gaps:string[]}}
 */
function progress(input) {
  const o = input || {};
  const asks = (o.selfAsk || []).reduce(function (m, a) { if (a && a.id) m[a.id] = a.status; return m; }, {});
  const gaps = [];
  Object.keys({ hear: 1, lastWrite: 1, wrongWalk: 1, rightWalk: 1, falsify: 1 }).forEach(function (id) {
    if (asks[id] !== '已证') gaps.push('selfAsk:' + id);
  });
  if (!o.rootCause) gaps.push('rootCause');
  if (!o.fix) gaps.push('fix');
  if (!Array.isArray(o.evidence) || o.evidence.length === 0) gaps.push('evidence');
  if (gaps.length) {
    return { done: false, next: '补：' + gaps.slice(0, 4).join('、') + (gaps.length > 4 ? '…' : ''), gaps: gaps };
  }
  return { done: true, next: '可进写稿（--to-draft）', gaps: [] };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const done = { selfAsk: [
    { id: 'hear', status: '已证' }, { id: 'lastWrite', status: '已证' },
    { id: 'wrongWalk', status: '已证' }, { id: 'rightWalk', status: '已证' },
    { id: 'falsify', status: '已证' }], rootCause: 'x', fix: 'y', evidence: ['cite'] };
  ck('正反例：五句+三道门齐 → done', progress(done).done === true);
  const half = Object.assign({}, done, { fix: '' });
  ck('反例：缺修法 → 不 done 且点名', progress(half).done === false
    && progress(half).gaps.indexOf('fix') >= 0);
  const empty = progress(null);
  ck('反例：空输入不 done', empty.done === false && empty.gaps.length >= 3);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "progress", progress: (typeof progress === 'function' ? progress : undefined), selfCheck: selfCheck };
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
