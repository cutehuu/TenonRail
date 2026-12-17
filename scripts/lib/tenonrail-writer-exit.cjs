#!/usr/bin/env node
'use strict';
/**
 * 写者命令出口：子进程结束后自动走 edit-tail --follow（正路提交，不依赖 IDE 钩）。
 */
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function cmdLine(relArgs) {
  return ['node'].concat(relArgs || []).join(' ');
}

/**
 * @param {string[]} relArgs node 子进程参数（相对仓根，首项常为 scripts/… 或 regression/…）
 * @param {object} [opts] spawnSync 选项：timeout, env, cwd
 * @returns {{ code: number, out: string, tail?: object }}
 */
function runWriterNode(relArgs, opts) {
  const o = opts || {};
  const cwd = o.cwd || ROOT;
  const r = cp.spawnSync(process.execPath, relArgs, {
    cwd: cwd,
    encoding: 'utf8',
    timeout: o.timeout || 0,
    windowsHide: true,
    env: Object.assign({}, process.env, o.env || {}),
    maxBuffer: 32 * 1024 * 1024,
  });
  const code = r.status == null ? 1 : r.status;
  const out = String(r.stdout || '') + String(r.stderr || '');
  const cmd = cmdLine(relArgs);
  let tail = null;
  if (o.follow !== false) {
    try {
      const editTail = require('./tenonrail-edit-tail.cjs');
      tail = editTail.followAfterCommand(cmd, code);
    } catch { tail = null; }
  }
  return { ...close(code,tail,o.follow!==false), childCode:code, out, tail };
}

// 子进程成功仅证明动作返回。跟尾缺失、复验失败、待提交不能用退出零覆盖。
function outcomeCode(prior,result,key) {
  if(prior!==0)return prior;
  const value=require('./tenonrail-task-result.cjs').read(result,key);
  return value.state==='completed'?0:value.state==='failed'?1:3;
}
function close(code,tail,follow) {
  if(code!==0)return {code,state:'failed'};
  if(!follow)return {code,state:'action-only'};
  if(!tail||tail.ok!==true)return {code:1,state:tail?'failed':'unverified'};
  if(tail.deferred||tail.skipped&&/^TENONRAIL_/.test(tail.why||''))return {code:3,state:'pending'};
  return {code:0,state:'completed'};
}
function selfCheck() {
  const editTail = require('./tenonrail-edit-tail.cjs');
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  t('runWriterNode 函数', typeof runWriterNode === 'function');
  t('follow 调 edit-tail', typeof editTail.followAfterCommand === 'function');
  const dry = runWriterNode(['--version'], { follow: false });
  t('可 spawn', dry.code === 0);
  t('子进程成功不能覆盖跟尾红和缺回执',close(0,{ok:false},true).code===1 &&
    close(0,null,true).state==='unverified' && close(0,null,true).code!==0);
  t('待入库保留待续，不改原退出',close(0,{ok:true,deferred:true},true).code===3 &&
    close(7,{ok:true},true).code===7 && close(0,{ok:true,skipped:true,why:'工作区净'},true).code===0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT,
  cmdLine: cmdLine,
  runWriterNode: runWriterNode,
  outcomeCode, selfCheck: selfCheck,
};