#!/usr/bin/env node
'use strict';
/**
 * 发版写闸统一入口（2026-12-03 主人令：产生端根治，不是各处各写一份）
 * 治的病：第1轮边发边改——快照已冻结在发版开始那一刻，此刻改机器件/账册只污染工作树、
 * 快照读不到，还让工作树判据≠HEAD判据。原只在 machine-edit 一处加了 activeRun 检查，
 * part-catalog / part-registry / machine-books 等写入口 0 检查——只堵一个口。
 * 正路：所有受保护写入口共用这一份闸面（单一真相源），新增入口也调它。
 */
const path = require('node:path');
const ds = require('./tenonrail-deploy-state.cjs');
const stateRelative = path.relative(path.resolve(__dirname, '..', '..'), ds.FILE);

/** 返回 {blocked:boolean, why:string, runId}；exempt=true 供恢复流程（核对发版）用。 */
function check(exempt, { root } = {}) {
  if (exempt) return { blocked: false, why: '', runId: '' };
  let ar;
  try {
    ar = ds.activeRun({strict:true, ...(root ? {file:path.join(root,stateRelative)} : {})});
  } catch (error) {
    return {blocked:true, why:'拒写：目标仓发版状态无法完整读取，须核对原轮。', runId:''};
  }
  if (ar && ar.running) {
    const step = ar.step && ar.step.id ? ar.step.id : '启动中';
    return { blocked: true, runId: ar.runId || '',
      why: '拒写：发版正在跑（' + step + '），此刻写入不进本轮快照；等发版完成，或先「核对发版」收尾。' };
  }
  return { blocked: false, why: '', runId: '' };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('豁免一律放行', check(true).blocked === false);
  ck('接口形状稳定', ['blocked', 'why', 'runId'].every(function (k) { return Object.prototype.hasOwnProperty.call(check(), k); }));
  ck('当前无在途时放行', check().blocked === false);
  const fs = require('node:fs');
  const tmp = fs.realpathSync(require('node:os').tmpdir());
  const fixture = fs.mkdtempSync(path.join(tmp, 'tenonrail-release-guard-'));
  try {
    const file = path.join(fixture, stateRelative);
    ck('独立目标没有发版状态时可写', !check(false, {root:fixture}).blocked);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, '{broken');
    ck('独立目标发版状态损坏时停止写入', check(false, {root:fixture}).blocked);
    fs.writeFileSync(file, JSON.stringify({state:'running', runId:'fixture', steps:[]}));
    ck('独立目标在途时停止写入', check(false, {root:fixture}).runId === 'fixture');
  } finally {
    if (path.dirname(fs.realpathSync(fixture)) === tmp) fs.rmSync(fixture, {recursive:true, force:true});
  }
  return { ok: t.every(function (x) { return x[1]; }), checks: t };
}

function main() {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[发版写闸] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const r = check();
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.blocked ? 3 : 0);
}
module.exports = { check: check, selfCheck: selfCheck };
if (require.main === module) main();
