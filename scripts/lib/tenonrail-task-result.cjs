'use strict';
/**
 * 鲁班锁 · 任务结果，从已读回的动作和证据计算整单状态。结论不提供写权限或重放依据。
 * scope 只绑定本次要求。例如机器件提交的验收不能替同任务的后续发版签收。
 */
const crypto=require('node:crypto'),same=require('node:util').isDeepStrictEqual;
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const valid=x=>typeof x==='string'&&x.trim().length>0;
const ensure=(value,message)=>{if(!value)throw Error('任务结果 '+message);};
function bound({project,taskId,runId,version,dispatch,decision}) {
  ensure([project,taskId,runId,version].every(valid),'缺项目、原任务、派发或版本');
  const base={project,taskId,runId,version,...(dispatch?{dispatch}:{})};
  if(decision===undefined)return base;
  const {intentVersion,decisionVersion,decisionDigest}=decision;
  ensure([intentVersion,decisionDigest].every(x=>typeof x==='string' && /^[a-f0-9]{64}$/.test(x)) &&
    Number.isSafeInteger(decisionVersion) && decisionVersion>0,'缺决定版本或摘要');
  return {...base,decision:{intentVersion,decisionVersion,decisionDigest}};
}
function complete(scope,record,format=scope.decision?2:1) {
  const value={format,scope:bound(scope),...record};
  if(format===3)ensure(scope.decision && value.action==='draft' && value.state!=='completed' &&
    value.behavior==='unverified' && ['passed','failed','unverified'].includes(value.adoption.status) &&
    (value.exitCode!==0 || value.adoption.status==='passed'),'首件采用未核实');
  if(value.format===2)ensure(value.action==='draft' && value.state!=='completed' &&
    value.behavior==='unverified' && same(value.adoption,unverifiedAdoption()),'尚无可核实的采用凭据');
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
function read(result,key,lookup) {
  const {sha256,scope,format,...record}=result;
  ensure((scope.decision?[2,3].includes(format):format===1)&&same(key.decision,scope.decision)&&
    (format===1||key.version===scope.version)&&same(bound(scope),scope)&&key.project===scope.project&&key.taskId===scope.taskId&&
    key.runId===scope.runId&&(!key.version||key.version===scope.version)&&
    (!scope.dispatch||key.dispatch===scope.dispatch),'归属不符');
  if(format===3) {
    // 格式三的来源须能从原账和封存件重建，不能仅凭可重算的结果摘要。
    ensure(typeof lookup==='function','请从原派发账核对首件');
    const status=lookup(scope.runId);
    ensure(!status.resultProblem && same(status.taskResult,result),'本次首件与原回执不一致');
    ensure(complete(scope,record,format).sha256===sha256,'内容已变');
    return status.taskResult;
  }
  const actual=complete(scope,record);
  ensure(actual.sha256===sha256,'内容已变');
  return actual;
}

function unverifiedAdoption() {
  return {status:'unverified',reason:'no-verified-first-candidate'};
}
// 只有运行时封存的失败证据可以解释原始拒绝，不能从今天的清单推断当时的状态。
function failedCheck(start,review,exit,ending,decision,failure) {
  ensure(exit.kind==='failed' && !exit.taskResult && !exit.resultVersion && !exit.resultDigest &&
    failure.status==='failed' && failure.reason==='missing-scope','清单失效与退出不符');
  const draftFailure={runId:start.runId,decisionEvent:review.kind,decision,write:false,delivered:false,...failure};
  const at=failure.stage==='before-generation'?'生成前':'首件封存后';
  const change=failure.scopeIssue;
  const hint=change.kind==='changed'?'新增 '+change.added+'、移除 '+change.removed+'，首项 '+change.first:
    change.kind+' '+(change.code||change.first||'');
  const resultProblem='写稿'+at+'入口清单核对失败，'+hint+'，本次首件不能使用';
  if(!ending)ensure(same(exit.draftFailure,draftFailure) && exit.resultProblem===resultProblem,
    '清单失败与原始记录不一致');
  return {draftFailure,resultProblem};
}

// 本次复核和首件采用分别记。退出码只能认定失败，无法据此认定已采用。
function draftStatus(rows,start,review,ending,book) {
  const part=rows.filter(r=>r.runId===start.runId);
  const exits=part.filter(r=>['completed','failed','unconfirmed','preview'].includes(r.kind));
  const reads=part.filter(r=>r.kind==='task-readings');
  const source=reads[0],exit=ending||exits[0];
  const attempts=part.filter(r=>r.kind==='draft-first');
  const own=r=>r?.actor==='console' && r.project===start.project && r.taskId===start.taskId &&
    r.runId===start.runId && r.intentId==='draft' && r.machine==='tenonrail-draft-machine';
  ensure([start,source,exit].every(own) && part.filter(r=>r.kind==='dry').length===1 &&
    start.decisionFormat===2 && reads.length===1 && exits.length===(ending?0:1) &&
    part.indexOf(start)<part.indexOf(source) &&
    (!review || part.indexOf(start)<part.indexOf(review) && part.indexOf(review)<part.indexOf(source)) &&
    (ending||part.indexOf(source)<part.indexOf(exit)),'缺本次写稿复核、读数或退出');
  ensure(source.path==='--ask' && Number.isSafeInteger(exit.exitCode) && source.readings?.exitCode===exit.exitCode &&
    exit.kind===(exit.exitCode===0?'completed':'failed'),'写稿读数和退出不一致');
  const row=attempts[0];
  if(row)ensure(attempts.length===1 && row.actor==='console' && row.project===start.project &&
    row.taskId===start.taskId && part.indexOf(review||start)<part.indexOf(row) &&
    part.indexOf(row)<part.indexOf(source),'缺唯一填槽前的写稿首件');
  const verifyFirst=decision=>require('./tenonrail-first-evidence.cjs').draftAdoption(book,start,decision,row.first);
  if(row && !row.first?.decisionDigest){
    ensure(start.adoptionFormat===1 && exit.kind==='failed' && !exit.taskResult &&
      !exit.resultVersion && !exit.resultDigest,'无决定首件不能生成任务结果');
    const failure=verifyFirst(null);
    const draftFailure={runId:start.runId,decisionEvent:review?.kind??null,write:false,delivered:false,...failure};
    const issue=failure.processIssue;
    const hint=issue?.kind==='invalid-reply'?'签发进程返回无效内容':
      issue?'签发进程中断 '+[issue.code,issue.signal,issue.exitCode].filter(x=>x!=null).join(' '):
        failure.reason==='readback-mismatch'?'决定回读不符':failure.reason;
    const resultProblem='写稿首件缺本次决定依据，'+hint+'，保留原始失败';
    if(!ending && exit.draftFailure)ensure(same(exit.draftFailure,draftFailure) &&
      valid(exit.resultProblem),'原始失败与记录不一致');
    return {draftFailure,resultProblem};
  }
  ensure(review,'缺本次写稿复核');
  const {intentVersion,decisionVersion,decisionDigest}=review;
  const decision={intentVersion,decisionVersion,decisionDigest};
  const scope={...start,version:intentVersion,dispatch:start.orderHash,decision};
  const issued=rows.find(r=>r.kind==='decision-issued' && r.project===start.project &&
    r.taskId===start.taskId && r.decisionDigest===decisionDigest);
  ensure(issued && issued.intentVersion===intentVersion && issued.decisionVersion===decisionVersion,
    '缺原始决定');
  const machine=start.adoptionFormat===1 && issued.producer==='machine';
  let adoption=unverifiedAdoption();
  const steps=start.adoptionFormat===1 && issued.producer==='draft' && issued.analysisRef;
  if(steps) {
    ensure(row,'已复核写稿决定但缺首次步骤回执');
    adoption=verifyFirst(issued);
    if(adoption.scopeIssue)return failedCheck(start,review,exit,ending,decision,adoption);
    ensure(exit.exitCode!==0 || adoption.status==='passed','本次写稿首件未核实');
  }
  if(machine) {
    const {machineAnalysis,firstCandidate}=source.readings;
    if(firstCandidate?.stage==='previewed') {
      ensure(machineAnalysis?.file===issued.chosen.file && machineAnalysis.delivered===false &&
        machineAnalysis.body===null,'错误的研判目标');
      adoption=require('./tenonrail-first-evidence.cjs').adoption(book,start,issued,firstCandidate);
    }
    ensure(exit.exitCode!==0 || adoption.status==='passed','本次构造或实收未核实');
  }
  const adopted=adoption.status==='passed',replay=adoption.replay;
  const fills=part.filter(r=>r.kind==='draft-slots');
  if(fills.length)ensure(fills.length===1 && replay?.status==='passed' && fills[0].actor==='console' &&
    fills[0].taskId===start.taskId && fills[0].project===start.project && fills[0].slots &&
    part.indexOf(row)<part.indexOf(fills[0]) && part.indexOf(fills[0])<part.indexOf(source),'首件填槽与派发不符');
  const slots=replay && require('./tenonrail-first-evidence.cjs').readSlots(book,row.first,fills[0]?.slots);
  if(slots)adoption.slots=slots;
  const registrations=part.filter(r=>r.kind==='draft-registration');
  const accepted=part.filter(r=>r.kind==='draft-accepted');
  let delivery;
  if(steps && registrations.length && exit.exitCode===0){
    const reg=registrations[0],draft=accepted[0];
    const linked=x=>x?.actor==='console' && x.project===start.project && x.taskId===start.taskId;
    ensure(registrations.length===1 && accepted.length===1 && linked(reg) && linked(draft) &&
      slots?.status==='passed' && reg.slots===slots.sha256 && reg.decisionDigest===decisionDigest &&
      reg.plan && reg.plan===draft.plan && draft.delivered===true &&
      part.indexOf(fills[0])<part.indexOf(reg) && part.indexOf(reg)<part.indexOf(draft) &&
      part.indexOf(draft)<part.indexOf(source),'正式稿与本次决定、候选或交付回执不一致');
    delivery={plan:reg.plan,registration:digest(reg),acceptance:digest(draft)};
  }
  const taskResult=complete(scope,{action:'draft',exitCode:exit.exitCode,
    state:exit.exitCode?'failed':'unverified',behavior:'unverified',adoption,
    parts:[{name:'review',status:'passed'},{name:'draft',status:exit.exitCode?'failed':delivery?'passed':'unverified'},
      {name:'adoption',status:adoption.status},...(replay?[{name:'first-replay',status:replay.status}]:[]),
      ...(slots?[{name:'first-slots',status:slots.status}]:[])],
    effects:delivery?[delivery.plan]:[],evidence:[digest(review),digest(source),
      ...(delivery?[delivery.registration,delivery.acceptance]:[]),...(replay?[replay.sha256]:[]),...(slots?.sha256?[slots.sha256]:[])],
    next:[delivery?'正式稿已交付，产品未落刀，实际行为待验':slots?(slots.status==='passed'?'候选已填原话、正文和语义槽，待正式成稿与交付':'核查首件填槽 '+slots.reason):
      replay?(replay.status==='passed'?'首件已回放，仍待填槽和交付':'核查首次回放失败 '+replay.reason):
      adopted?'独立复验首件行为，尚未写入':machine?'核实首件选口来源、原件和预演实收':'核实写稿首件和实际采用的接口']
  },machine||steps?3:2);
  if(!ending)ensure(exit.resultVersion===taskResult.format && exit.resultDigest===taskResult.sha256 &&
    same(exit.taskResult,taskResult),'写稿复核与分项回执不一致');
  return {taskResult,resultSource:'recorded'};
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
function describe(result,key,lookup) {
  const {action,parts,effects,behavior,state,next,scope}=read(result,key,lookup);
  const label=k=>({draft:'写稿',review:'决定复核',adoption:'首件采用',commit:'入库',verification:'复验',advance:'续接',inspect:'核验',deliver:'交付',
    current:'当前网页',preview:'预览',device:'手机',dispatch:'派发',save:'存档',claim:'认领',
    verify:'核对',accept:'签收',notify:'通知'})[k]||k;
  const items=parts.map(p=>label(p.name)+(p.role==='control'?'对照':'')+statusText[p.status]).join('、');
  return scope.taskId+' '+items+'。行为'+statusText[behavior]+'，'+
    (action==='commit'?'本次修改':label(action)+'任务')+statusText[state]+
    (effects.length?'，已发生 '+effects.map(x=>x.startsWith('commit ')?'提交 '+x.slice(7):label(x)).join('、'):'')+(next.length?'，待办 '+next.map(label).join('、'):'');
}
module.exports={read,writer,writerStatus,draftStatus,observed,actions,describe};
