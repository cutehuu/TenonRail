'use strict';
/**
 * 鲁班锁 · 任务结果，从已读回的动作和证据计算整单状态。结论不提供写权限或重放依据。
 * scope 只绑定本次要求。例如机器件提交的验收不能替同任务的后续发版签收。
 */
const crypto=require('node:crypto'),same=require('node:util').isDeepStrictEqual;
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const valid=x=>typeof x==='string'&&x.trim().length>0;
const ensure=(value,message)=>{if(!value)throw Error('任务结果 '+message);};
function bound({project,taskId,runId,version,dispatch}) {
  ensure([project,taskId,runId,version].every(valid),'缺项目、原任务、派发或版本');
  return {project,taskId,runId,version,...(dispatch?{dispatch}:{})};
}
function complete(scope,record) {
  const value={format:1,scope:bound(scope),...record};
  ensure(['completed','failed','pending','unverified'].includes(value.state)&&
    ['passed','failed','unverified'].includes(value.behavior)&&valid(value.action)&&
    Array.isArray(value.parts)&&value.parts.length&&value.parts.every(x=>valid(x.name)&&
      ['passed','failed','unverified'].includes(x.status)),'无效动作或分项');
  for(const key of ['effects','next','evidence'])
    ensure(Array.isArray(value[key])&&value[key].every(valid),'缺副作用、待办或证据');
  if(value.state==='completed')ensure(!value.next.length&&value.evidence.length,'不可依无凭据或未完结记录签收');
  else ensure(value.next.length,'未完成必须保留下一步');
  return {...value,sha256:digest(value)};
}
function read(result,key) {
  const {sha256,scope,format,...record}=result;
  ensure(format===1&&same(bound(scope),scope)&&key.project===scope.project&&key.taskId===scope.taskId&&
    key.runId===scope.runId&&(!key.version||key.version===scope.version)&&
    (!scope.dispatch||key.dispatch===scope.dispatch),'归属不符');
  const actual=complete(scope,record);
  ensure(actual.sha256===sha256,'内容已变');
  return actual;
}

function writer(key,readings,exitCode) {
  const {sha,latestTest,impactChecks,impactIncomplete,remaining,impactAttempts}=readings;
  ensure(/^[a-f0-9]{7,40}$/.test(sha)&&Number.isSafeInteger(exitCode),'缺真实提交或退出');
  const red=latestTest==='red'||remaining>0;
  const clear=latestTest==='clear'&&!impactIncomplete&&impactChecks>0&&!red;
  const behavior=red&&(!impactIncomplete||impactAttempts?.some(a=>a.kind==='failed'))?'failed':
    clear?'passed':'unverified';
  const state=red||exitCode?'failed':clear?'completed':'unverified';
  const next=state==='completed'?[]:[behavior==='unverified'?'补齐复验读数':red?'修复失败项并复验':'核实提交后的收尾'];
  return complete({...key,version:sha},{action:'commit',state,behavior,exitCode,
    parts:[{name:'commit',status:'passed'},{name:'verification',status:red?'failed':behavior}],
    effects:['commit '+sha],evidence:[sha,digest({latestTest,impactChecks,impactIncomplete,remaining,impactAttempts})],next});
}
// 只从本次中控派发的独立读数复算，绝不靠提交字符串或终态文字判成通过。
function writerStatus(rows,runId,ending) {
  const relevant=rows.filter(r=>r.runId===runId);
  const own=r=>r.actor==='console'&&r.intentId==='machine'&&r.machine==='lib/tenonrail-machine-edit';
  const ends=relevant.filter(r=>own(r)&&['completed','failed','unconfirmed','preview'].includes(r.kind));
  const reads=relevant.filter(r=>r.kind==='task-readings'&&r.machine==='tenonrail-machine-edit');
  const originals=relevant.filter(r=>own(r)&&r.kind==='dry');
  if(!reads.length&&!ends.some(r=>r.resultDigest))return;
  if(!originals.length&&!reads.some(r=>r.taskResult||r.resultVersion)&&!ends.some(r=>r.resultDigest))return;
  ensure(originals.length===1&&reads.length===1&&ends.length===(ending?0:1),'缺唯一原派发、读数或退出');
  const [start]=originals,[source]=reads,exit=ending||ends[0];
  const matches=r=>r.project===start.project&&r.taskId===start.taskId&&r.runId===start.runId;
  ensure(matches(source)&&matches(exit)&&source.actor==='console'&&relevant.indexOf(source)>relevant.indexOf(start)&&
    (ending||relevant.indexOf(exit)>relevant.indexOf(source)),'原派发、读数与终态的归属或时序不符');
  if(!source.readings?.sha&&!source.taskResult&&!source.resultVersion&&!exit.resultDigest)return;
  ensure(ending||exit.kind===(exit.exitCode===0?'completed':'failed'),'执行终态与退出码不符');
  const result=writer(start,source.readings,exit.exitCode);
  if(source.resultVersion||source.taskResult||exit.resultDigest) {
    ensure(source.resultVersion===1&&same(result,source.taskResult)&&
      (ending||exit.resultDigest===result.sha256),'提交与分项回执不一致');
    return {taskResult:result,resultSource:'recorded'};
  }
  // 旧号只读展示当时的原始读数；不补交件、不补签收。
  return {taskResult:result,resultSource:'legacy-readings'};
}
function observed(plan,report) {
  const {sha256,...value}=report;
  ensure(report.identity===plan.identity&&report.mode===plan.mode&&digest(value)===sha256,'要求与实测不符');
  const parts=report.facts.map(f=>({name:f.id,status:f.status,role:f.role,target:f.target}));
  const next=report.missing.map(id=>'补验 '+id);
  if(report.violations.length)next.push('复核越界变化');
  if(report.mode==='deliver')next.push(...report.failed.map(id=>'修复 '+id));
  return complete(plan.scope,{action:plan.mode,state:report.state,behavior:report.behavior,parts,
    effects:[...report.effects],evidence:[sha256,...report.facts.map(f=>f.sha256).filter(Boolean)],next});
}
function actions(order,result) {
  const done=result.completed;
  const full=result.state==='complete'&&result.next===null&&done.length>0;
  const saved=result.state==='saved'&&!!result.next&&done.length>0;
  const parts=done.map(row=>({name:row.key.action,status:'passed'}));
  if(!full)parts.push({name:result.next||'read-back',status:'unverified'});
  return complete(order,{action:'advance',parts,state:full?'completed':saved?'pending':'unverified',
    behavior:full?'passed':'unverified',effects:done.map(row=>row.key.action),evidence:done.map(r=>r.digest),
    next:full?[]:[result.next||'核对原动作的实物']});
}
const statusText={passed:'通过',completed:'完成',failed:'失败',pending:'待续',unverified:'未核实'};
function describe(result,key) {
  const {action,parts,effects,behavior,state,next,scope}=read(result,key);
  const label=k=>({commit:'入库',verification:'复验',advance:'续接',inspect:'核验',deliver:'交付',
    current:'当前网页',preview:'预览',device:'手机',dispatch:'派发',save:'存档',claim:'认领',
    verify:'核对',accept:'签收',notify:'通知'})[k]||k;
  const items=parts.map(p=>label(p.name)+(p.role==='control'?'对照':'')+statusText[p.status]).join('、');
  return scope.taskId+' '+items+'。行为'+statusText[behavior]+'，'+
    (action==='commit'?'本次修改':label(action)+'任务')+statusText[state]+
    (effects.length?'，已发生 '+effects.map(x=>x.startsWith('commit ')?'提交 '+x.slice(7):label(x)).join('、'):'')+(next.length?'，待办 '+next.map(label).join('、'):'');
}
module.exports={read,writer,writerStatus,observed,actions,describe};
