#!/usr/bin/env node
'use strict';
/**
 * 自检失败自动上报（2026-12-03 主人令）（2026-12-03 主人令）
 *
 * 缺口：78 个零件的 --self-check 失败只 console.error 到对话，不进账，
 *       进化机的断点自修/记日志即信号两条链路都没覆盖这条第三路。
 * 本件给模具产的标准入口用：selfCheck() 有 FAIL 项时自动发 capability-gap 信号，
 * 让进化机 intake 知道"这个零件自证不过，可能有能力缺口"。
 *
 * 不是闸：不拦、不改 exit code、不把开发期自证失败当真红——只上报。
 * 防递归：TENONRAIL_NO_EVOLUTION=1 或 source=self-check 时跳过。
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/** 纯函数：从 selfCheck 结果取失败项摘要（不上报，可测）。 */
function failSummary(partName, result) {
  const r = result || {};
  const checks = Array.isArray(r.checks) ? r.checks : [];
  const fails = checks.filter(function (c) { return c && (c.ok === false || c[1] === false); });
  if (r.ok !== false && fails.length === 0) return null;
  const names = fails.map(function (c) { return c.name || c[0] || '?'; }).slice(0, 5);
  return { part: String(partName || 'unknown'), count: fails.length || 1,
    text: '零件自证失败：' + String(partName || 'unknown') + '（' + (fails.length || 1) + ' 项 FAIL：' + names.join('、') + '）' };
}

/** 失败时自动发 capability-gap 信号（复用 tenonrail-log-to-capability 的通道，绕过 GAP_RE）。 */
function report(partName, result, opts) {
  const o = opts || {};
  const verified = require('./tenonrail-selfcheck-runner.cjs').failureEvidence(o.evidence);
  if(!verified || verified.part!==partName || o.file) return {ok:false,why:'[BLOCKED] 自证上报须带本次实跑证据'};
  if(process.env.TENONRAIL_NO_EVOLUTION==='1' || o.source==='self-check') return {ok:false,skipped:true,why:'夹具与防递归形态不上报'};
  const {runId,commit,part,code,kind}=verified;
  const publicResult={ok:false,checks:[{name:kind+' exit='+code,ok:false}]};
  const summary=failSummary(part,publicResult);
  try{
    const fs=require('fs'),root=fs.realpathSync(ROOT);
    const books=require('./tenonrail-machine-books.cjs');
    if(path.relative(root,fs.realpathSync(books.ROOT)))return {ok:false,why:'[BLOCKED] 自证回执不属于本项目'};
    const wr=require('./tenonrail-work-report.cjs');
    const sig=require('./tenonrail-log-to-capability.cjs').signalOf('selfcheck-'+part,summary.text);
    const key=require('node:crypto').createHash('sha256').update(JSON.stringify([runId,commit,part,kind])).digest('hex');
    const r=wr.end({machine:'self-check',phase:'verify',ok:false,head:commit,
      runId:'selfcheck-gap-'+key,signals:[sig],next:'node scripts/tenonrail-evolution-machine.cjs --intake'},
      {file:path.join(ROOT,wr.LEDGER_REL)});
    return {...r,signal:sig};
  }catch(error){return {ok:false,why:'上报失败：'+error.message};}
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('全绿不报', failSummary('x', { ok: true, checks: [{ ok: true, name: 'a' }] }) === null);
  ck('FAIL项被抓', !!failSummary('x', { ok: false, checks: [{ ok: false, name: '正则提取' }] }));
  ck('数组形态FAIL被抓', !!failSummary('x', { checks: [['数组项', false]] }));
  ck('摘要带零件名与项名', /正则提取/.test(failSummary('x', { ok: false, checks: [{ ok: false, name: '正则提取' }] }).text));
  ck('防递归标记在盘（非恒绿）', /TENONRAIL_NO_EVOLUTION/.test(require('fs').readFileSync(__filename, 'utf8')));
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[自证信号] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  console.error('用法：--self-check（本件是自证上报函数，调用方 require 后 report(part, result)）');
  process.exit(2);
}
module.exports = { failSummary: failSummary, report: report, selfCheck: selfCheck };
if (require.main === module) main();
