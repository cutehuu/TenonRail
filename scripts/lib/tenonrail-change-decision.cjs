'use strict';
/** 技术决定回读。核实受理身份、原件和实际调用后重建取舍，复核有序版本。
 * @partWhen 正式受理的写稿动作提议或按原任务恢复时，复算技术决定及其版本链
 * @partCaller scripts/lib/tenonrail-console-bus.cjs#prepare
 * @partCaller scripts/lib/tenonrail-console-bus.cjs#resolve
 */
const {createHash}=require('node:crypto');
const {isDeepStrictEqual:equal}=require('node:util');
const required=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{decisionCode:code});};
const sorted=value=>Array.isArray(value)?value.map(sorted):
  value!==null && typeof value==='object'?
    Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])])):value;
const digest=value=>createHash('sha256').update(JSON.stringify(sorted(value))).digest('hex');
const set=values=>[...new Set(values)].sort();
const named=items=>items.slice().sort((a,b)=>a.file<b.file?-1:a.file>b.file?1:0);
const own=(key,r)=>key.project===r.project && key.taskId===r.taskId;
function identity(key) {
  required([key?.project,key?.taskId].every(v=>typeof v==='string' && v.trim()),'missing-task');
  return {project:key.project,taskId:key.taskId};
}
function content(row) {
  const {at,runId,orderHash,decisionDigest,...body}=row;
  return digest(body);
}

const ref=({intentVersion,decisionVersion,decisionDigest})=>({intentVersion,decisionVersion,decisionDigest});
const revision=r=>{const {eventDigest,...body}=r;return digest(body);};
const causes=['no-common-reader','ambiguous-ownership','module-conflict','incompatible-config'];
function history(key,page,archive=false) {
  const who=identity(key);
  required(!page.readError && !page.damagedLines?.length,'damaged-book');
  const starts=new Map(),reviews=new Map(),used=new Set();
  let last=null,invalidated=null,cancelled=false;
  for(const r of page.rows) {
    if(r.kind==='dry')starts.set(r.runId,starts.has(r.runId)?null:r);
    if(!own(who,r))continue;
    if(r.kind==='skill-cancelled')cancelled=true;
    if(!r.kind.startsWith('decision-'))continue;
    const start=starts.get(r.runId);
    required(!cancelled && start && own(who,start) && start.intentId==='draft' &&
      start.orderHash===r.orderHash && r.schemaVersion===1 && r.actor==='console' &&
      !used.has(r.runId),'wrong-dispatch');
    used.add(r.runId);
    if(r.kind==='decision-issued') {
      required(r.decisionVersion===(last?.decisionVersion??0)+1 && r.previousDigest===(last?.decisionDigest??'') &&
        r.afterInvalidation===invalidated?.eventDigest && r.decisionDigest===content(r),'broken-chain');
      required(start.decisionParent===r.previousDigest && start.invalidationParent===r.afterInvalidation &&
        start.baselineRef?.sha256===r.base.sha256 && start.coverageBase?.sha256===r.scopeRef.sha256,'wrong-dispatch');
      last=r;
      invalidated=null;
    } else {
      required(start.decisionFormat===2 && last && !invalidated && equal(ref(r),ref(last)) &&
        r.eventDigest===revision(r),'broken-reference');
      if(r.kind==='decision-invalidated') {
        required(start.decisionParent===last.decisionDigest && causes.includes(r.reason) &&
          r.inputs && r.inputs!==last.inputs && r.observations?.length,'missing-counterexample');
        invalidated=r;
        continue;
      }
      required(r.kind==='decision-reviewed','unexpected-record');
    }
    if(start.decisionFormat===2)reviews.set(r.runId,r);
  }
  required(archive || !cancelled,'task-cancelled');
  return {last,invalidated,reviews,used};
}

// 历史终态只认当时执行的复核。当前是否仍能使用另由 resolve 复算。
function review(key,page) {
  return history(key,page,true).reviews.get(key.runId);
}

// 只解释本次核验的拒绝，不重读目录推断过去，也不把故障说明纳入决定身份。
function scopeIssue(row,scope) {
  const issue={runId:row.runId};
  if(!row.coverageBase?.sha256)return {...issue,kind:'not-frozen'};
  if(scope.fault){
    const kind=scope.fault.code==='ERR_SCOPE_DIGEST'?'snapshot-mismatch':'read-failed';
    return {...issue,kind,...scope.fault};
  }
  if(scope.delta?.contentVerified===false)return {...issue,kind:'missing-digests'};
  if(scope.delta && !scope.delta.unchanged){
    const {added,removed,modified=[]}=scope.delta;
    return {...issue,kind:'changed',added:added.length,removed:removed.length,
      ...(modified.length?{modified:modified.length}:{}),
      first:(added[0]||removed[0]||modified[0]||'').slice(0,240)};
  }
  if(scope.observerChanged)return {...issue,kind:'observer-changed'};
  if(scope.unknown?.length)return {...issue,kind:'unknown-adapter',first:scope.unknown[0].slice(0,240)};
  return {...issue,kind:'unverified'};
}

// 盘点照报字节变化。普通机器模块的同级调用方由 fromBaseline 逐件重读，
// 相关输入须重新取舍，无关输入才可复用。入口增删、引擎所在目录和目标自身不走此路。
function rescanCallers(scope,target,engine) {
  const d=scope.delta;
  if(scope.state!=='changed' || !d?.modified?.length || d.added.length || d.removed.length ||
      scope.observerChanged || scope.unknown?.length || scope.evidence?.localChanged?.length ||
      !target.startsWith('scripts/') || !Array.isArray(engine) || !engine.length)return false;
  const {dirname}=require('node:path').posix,dir=dirname(target);
  return !engine.some(x=>dirname(x.file)===dir) &&
    d.modified.every(file=>file!==target && dirname(file)===dir && file.endsWith('.cjs'));
}

// 只从已受理的原话、独立冻结的范围及当前调用方重取事实，不读取提交方自报的选择。
function facts(key,page,runId,io,ask,previous,request) {
  const matches=page.rows.filter(r=>r.kind==='dry' && r.runId===runId);
  const row=matches[0];
  required(matches.length===1 && own(key,row) && row.intentId==='draft' &&
    typeof row.decisionParent==='string','wrong-dispatch');
  const base=io.baselineFor(runId,page);
  required(base.state==='unchanged' && base.project===key.project &&
    base.before.items.length===1 && base.intentVersion,'stale-baseline');
  const scope=io.coverageFor(runId,page);
  const target=base.before.items[0].file;
  if(!scope.sha256 || !scope.start ||
    (scope.state!=='unchanged' && !rescanCallers(scope,target,base.before.engine) &&
      !require('./tenonrail-first-evidence.cjs').registeredSuite(scope,page.rows,previous)))
    throw Object.assign(Error('missing-scope'),{decisionCode:'missing-scope',scopeIssue:scopeIssue(row,scope)});
  const source=require('../tenonrail-intent-map.cjs').revisions(key,page).at(-1);
  required(source && source.version===base.intentVersion,'wrong-request');
  const machine=target.startsWith('scripts/');
  if(request)required(row.decisionFormat===2 && row.adoptionFormat===1 &&
    equal(request,{status:machine?'review-machine':'review-draft',write:false,file:target,runId}),'wrong-analysis-request');
  const prior=previous?.intentVersion===source.version && (machine || previous.analysisRef) ?
    io.readAnalysis(previous):undefined;
  const verifyOnly=!!prior && ask===undefined;
  const live=require('./tenonrail-change-analysis.cjs').fromBaseline(base,key.taskId,ask??source.effective,target,page,
    prior,verifyOnly);
  if(verifyOnly)required(live.status==='selected','changed-inputs');
  if(causes.includes(live.code) && live.inputsDigest && live.inputs?.length &&
     live.requirements.source.kind==='intent-source' && live.requirements.source.intentVersion===source.version)
    return {live,row,conflict:{reason:live.code,inputs:live.inputsDigest,observations:live.inputs,
      alternatives:live.choices??[],file:live.file??null}};
  const plan=live.proposal;
  if(request && (!plan || live.status!=='selected'))return {live,row};
  required(live.status==='selected' && plan && plan.basis.intentVersion===source.version &&
    live.requirements.source.kind==='intent-source','unverified-choice');
  const data=decisionData(key,base,scope,source,live,plan);
  if(prior && previous.inputs===data.inputs)data.analysisRef=previous.analysisRef;
  return {data,plan,row,live};
}

function decisionData(key,base,scope,source,live,plan) {
  const {basis,producer,reads,protected:protectedFiles,preserve,operation,bindings,order,checks,recovery}=plan;
  return {...identity(key),intentVersion:source.version,
    base:{start:base.start,sha256:base.sha256,where:base.before.where,git:base.before.git},
    scopeRef:{start:scope.start,sha256:scope.sha256},policyRevision:digest(base.before.engine),
    inputs:basis.inputsDigest,requirements:live.requirements.items,preserve:set(preserve),
    alternatives:live.choices,chosen:operation,bindings:named(bindings),reasons:[live.reason],
    limits:set(live.limits),reads:named(reads),protected:named(protectedFiles),
    producer,writes:[plan.target],order,checks:named(checks),recovery,write:false};
}

function resolve(key,page,io) {
  const {last,invalidated}=history(key,page);
  if(!last)return {state:'absent',write:false};
  required(!invalidated,'decision-invalidated');
  const {data}=facts(key,page,last.runId,io,undefined,last);
  const {schemaVersion,kind,actor,at,reason,orderHash,decisionDigest,previousDigest,decisionVersion,
    runId,afterInvalidation,...saved}=last;
  required(equal(saved,data),'changed-inputs');
  return {state:'current',write:false,decision:last};
}

function prepare(key,page,io,runId,proposal,ask) {
  const {last,invalidated,used}=history(key,page);
  // 正式受理只带本次路由，不接收调用方提供的事实或接口。首次取舍在原任务互斥区内进行。
  const automatic=['review-machine','review-draft'].includes(proposal?.status);
  const {data,plan,row,conflict,live}=facts(key,page,runId,io,ask,invalidated?null:last,automatic?proposal:null);
  const analysis=automatic?live:undefined;
  if(automatic && !plan && (!conflict || !last || invalidated))return {unresolved:true,analysis};
  const previousDigest=last?.decisionDigest??'';
  const event={schemaVersion:1,actor:'console',at:new Date().toISOString(),runId,orderHash:row.orderHash};
  const reference=(kind,details={})=>{
    const item={...event,kind,...identity(key),...ref(last),...details};
    return {...item,eventDigest:revision(item)};
  };
  if(conflict) {
    required((automatic || proposal===null) && row.decisionFormat===2 && last && !invalidated && !used.has(runId) &&
      row.decisionParent===previousDigest && conflict.inputs!==last.inputs,'unverified-conflict');
    return {analysis,invalidated:true,row:reference('decision-invalidated',conflict)};
  }
  required(automatic || equal(proposal,plan),'proposal-mismatch');
  if(last && !invalidated && last.intentVersion===data.intentVersion && last.inputs===data.inputs) {
    required(resolve(key,page,io).state==='current','stale-decision');
    if(used.has(runId))required(equal(ref(page.rows.find(r=>r.runId===runId && r.kind.startsWith('decision-'))),
      ref(last)),'closed-review');
    return {analysis,reused:true,row:last,...(!used.has(runId) && row.decisionFormat===2?
      {review:reference('decision-reviewed')}:{})};
  }
  required(!used.has(runId) && row.decisionParent===previousDigest &&
    row.invalidationParent===invalidated?.eventDigest,'conflicting-parent');
  const issued={...event,kind:'decision-issued',decisionVersion:(last?.decisionVersion??0)+1,previousDigest,
    ...(invalidated?{afterInvalidation:invalidated.eventDigest}:{}),
    reason:invalidated?'reassessed':last?'related-inputs-changed':'unique-supported-choice',...data};
  if(automatic || issued.producer==='machine')issued.analysisRef=io.saveAnalysis(issued,live);
  return {analysis,reused:false,row:{...issued,decisionDigest:content(issued)}};
}

function selfCheck() {
  const key={project:'a',taskId:'t'};
  const checks=[
    {name:'对象按字段序，次序按原序',ok:digest({a:1,b:[2,3]})===digest({b:[2,3],a:1}) &&
      digest({b:[2,3]})!==digest({b:[3,2]})},
    {name:'集合规范化',ok:equal(set(['z','a','a']),['a','z'])},
    {name:'无记录不补签',ok:resolve(key,{rows:[]}).state==='absent'},
    {name:'普通事件不能当决定',ok:!history(key,{rows:[{kind:'dry',...key}]}).last}
  ];
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={prepare,resolve,review,selfCheck};
if(require.main===module) {
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
