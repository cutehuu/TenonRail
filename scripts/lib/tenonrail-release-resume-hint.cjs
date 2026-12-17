#!/usr/bin/env node
'use strict';

const deployState = require('./tenonrail-deploy-state.cjs');
function statusFor(id) {
  return /^console-\d+-[a-f0-9]+$/.test(id || '') ? 'node scripts/tenonrail-console.cjs --status '+id : '';
}

function describe(st, act) {
  if (!st) return { lines: ['[发版断点] 无状态账'], cmd: '' };
  if (act.running && act.alive) {
    const step = act.step && act.step.id;
    return { lines: ['[发版断点] 链在跑 pid=' + act.pid + ' step=' + (step || '待选')], cmd: '' };
  }
  if (st.state === 'ok') {
    return { lines: ['[发版断点] 上轮已全绿，轮次 ' + st.runId], cmd: '' };
  }
  const cmd=statusFor(st.consoleRunId);
  const uncertain=st.state==='running' || deployState.reconciliationNeed(st).length;
  const note=uncertain ? '原轮需核对，结果未明不得重发' : '发版收齐红因后由进化机接手，续发须核对同轮复验、提交与交接';
  return {lines:['[发版断点] '+note+'，轮次 '+st.runId,
    '[发版断点] '+(cmd || '缺原派发绑定，按运行号保留待核')],cmd};
}

function linesForStatus() {
  const st=deployState.readState({strict:true});
  const active=deployState.activeRun();
  if (st?.state==='failed' && !active.running) {
    const recovered=deployState.archivedRecovery(st);
    if (recovered) return {lines:['[发版断点] 原轮已恢复 '+st.runId+' rev='+recovered.revision],cmd:''};
  }
  return describe(st,active);
}

function selfCheck() {
  const id='console-1234567890000-aabbccddee00';
  const stopped={state:'failed',consoleRunId:id,runId:'old-round'};
  const remote=describe({...stopped,effects:{upload_fast:{phase:'started'}}},{});
  const before=describe(stopped,{});
  const checks = [
    { name: '无账只显示状态', ok: describe(null, {}).cmd === '' },
    { name: '发版仍在跑只显示进度', ok: describe({ state: 'running' }, { running: true, alive: true }).cmd === '' },
    { name:'外部结果未明只给原派发查询',ok: remote.cmd==='node scripts/tenonrail-console.cjs --status '+id &&
      remote.lines.join(' ').includes('不得重发') },
    { name:'未上传的失败轮不指示另起派发',ok: before.cmd===remote.cmd && before.lines.join(' ').includes('复验、提交与交接') },
    { name:'缺绑定、异常编号和成功轮不发命令',ok: !describe({state:'failed'},{}).cmd && !statusFor(id+' --exec')
      && !describe({...stopped,state:'ok'},{}).cmd },
  ];
  return { ok: checks.every(check => check.ok), checks };
}

module.exports = { linesForStatus, statusFor, selfCheck };
if (require.main === module) {
  if (process.argv.includes('--self-check')) {
    const result = selfCheck();
    result.checks.forEach(check => console.log((check.ok ? '[OK] ' : '[FAIL] ') + check.name));
    process.exitCode = result.ok ? 0 : 1;
  } else {
    linesForStatus().lines.forEach(line => console.log(line));
  }
}
