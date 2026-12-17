#!/usr/bin/env node
'use strict';
/* tenonrail:debug-part-mold seed=2026-11-27T15:19:52.377Z */
/**
 * counterProof —— 反证召唤：根因结论必须配独立文件的证伪证据，否则召唤agent补，防自说自话
 *
 * 标准件：由 tenonrail-debug-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 反证召唤：agent 给出根因结论后，机器强制要一条独立证伪证据。
 * 行业心法：对抗评审做"排除器"——找反例、要证据引用；同文件同证据不算数。
 * 机器只判"证伪是否存在且独立"，不判证伪是否真能推翻（那是 agent 的判断）。
 * @param {object} input { rootCause:{file,line}, falsify:{file,line,quote} }
 * @returns {{ok:boolean, reason:string, callAgent:boolean}}
 */
function counterProof(input) {
  const o = input || {};
  const rc = o.rootCause || {};
  const fp = o.falsify || {};
  if (!fp.file || !fp.line) return { ok: false, reason: '缺证伪证据：必须给一条独立 path:line', callAgent: true };
  const sameFile = String(fp.file) === String(rc.file || '');
  if (sameFile) return { ok: false, reason: '证伪与根因同文件，不算独立反证', callAgent: true };
  if (!fp.quote || String(fp.quote).length < 8) {
    return { ok: false, reason: '证伪须附原文引用（≥8字），防空话', callAgent: true };
  }
  return { ok: true, reason: '证伪形式合格（独立文件+引用≥8字）；是否真能推翻根因由 agent 判，机器只核形式', callAgent: false };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const rc = { file: 'content/js/a.js', line: 10 };
  ck('正反例：独立文件+引用 → 过', counterProof({ rootCause: rc,
    falsify: { file: 'content/js/b.js', line: 5, quote: 'guard early exit statement' } }).ok === true);
  ck('反例：缺证伪 → 召唤 agent', counterProof({ rootCause: rc }).callAgent === true);
  ck('反例：同文件不算独立', counterProof({ rootCause: rc,
    falsify: { file: 'content/js/a.js', line: 20, quote: 'some long enough quote' } }).ok === false);
  ck('反例：证伪无引用不算数', counterProof({ rootCause: rc,
    falsify: { file: 'content/js/b.js', line: 5, quote: 'x' } }).ok === false);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "counterProof", counterProof: (typeof counterProof === 'function' ? counterProof : undefined), selfCheck: selfCheck };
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
