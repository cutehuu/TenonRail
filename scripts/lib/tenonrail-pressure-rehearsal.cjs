'use strict';
/**
 * 鲁班锁 · 压测短复验，交件后按原号读取失败实物并执行同例、合法对照和撤改反证。
 * 不执行受测项目、模型输出或存档中的脚本。撤改只从机器提交的直接父版取登记的只读复核函数。
 */
const cp=require('node:child_process'),path=require('node:path');
const crypto=require('node:crypto'),equal=require('node:util').isDeepStrictEqual;
const root=path.resolve(__dirname,'../..');
const guide='scripts/lib/tenonrail-draft-stage-guide.cjs';
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v,(_k,x)=>
  !x||typeof x!=='object'||Array.isArray(x)?x:Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])))).digest('hex');
const guard=(ok,msg)=>{if(!ok)throw Error('压测短复验 '+msg);};
function git(...args){
  return cp.execFileSync('git',args,{cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:8000000});
}
function version(sha,owner) {
  guard(owner===guide&&/^[a-f0-9]{7,40}$/.test(sha),'只接受已登记的点名提交');
  const commit=git('rev-parse','--verify',sha+'^{commit}').trim();
  const parents=git('rev-list','--parents','-n','1',commit).trim().split(' ');
  guard(parents.length===2,'需唯一父版作撤改反证');
  const data=git('show',parents[1]+':'+guide);
  const fn=require('node:vm').compileFunction(data+'\nreturn module.exports;', ['require','module']);
  const without=fn(id=>{
    guard(id==='fs','撤改复核不允许加载其他入口');
    return Object.freeze({});
  },{exports:{}});
  const now=require('./tenonrail-draft-stage-guide.cjs');
  const file=git('rev-parse',commit+':'+guide).trim();
  guard(file!==git('rev-parse',parents[1]+':'+guide).trim()&&
    file===git('rev-parse','HEAD:'+guide).trim()&&file===git('hash-object',guide).trim(),'文件无增量或已被替换');
  return {now,without,commit,file,parent:parents[1]};
}
function issueKey(prior,repair){
  return {project:prior.project,taskId:prior.taskId,sourceRunId:prior.sourceRunId,
    repairRunId:repair.runId,owner:prior.owner,sha:repair.sha};
}
function receipt(rows,kind,key){
  const found=rows.filter(r=>r.kind===kind&&r.project===key.project&&r.taskId===key.taskId&&
    r.sourceRunId===key.sourceRunId&&r.repairRunId===key.repairRunId);
  guard(found.length<=1,'同号重复交接');
  if(!found.length)return null;
  const row=found[0],{at,seal,...fields}=row;
  guard(row.actor==='tenonrail-evolution-machine'&&row.runId===kind+'-'+hash(key)&&seal===hash(fields)&&
    Object.entries(key).every(([k,v])=>row[k]===v),'回执不一致');
  return row;
}
function append(db,kind,key,data){
  const fields={kind,actor:'tenonrail-evolution-machine',runId:kind+'-'+hash(key),...key,...data};
  db.dispatch({...fields,seal:hash(fields)});
  const row=receipt(db.dispatchRows(),kind,key);
  guard(row&&row.seal===hash(fields),'未取得中控回读');
  return row;
}
function provenance(rows,prior,writer){
  const own=rows.filter(r=>r.runId===writer.runId&&r.project===prior.project&&r.taskId===prior.taskId);
  const steps=own.filter(r=>['dry','task-readings','completed','failed'].includes(r.kind));
  const [start,test,done]=steps;
  guard(start?.kind==='dry'&&start.intentId==='machine'&&start.machine==='lib/tenonrail-machine-edit'&&steps.length===3&&!!start.actor&&/^[a-f0-9]{64}$/.test(start.orderHash)&&
    test?.kind==='task-readings'&&test.machine==='tenonrail-machine-edit'&&test.path===prior.owner&&
    test.readings?.latestTest==='clear'&&test.readings.sha===writer.sha&&test.readings.directChecks>0&&
    done?.kind==='completed'&&done.machine===start.machine&&done.exitCode===0&&
    Date.parse(start.at)>Date.parse(prior.at)&&Date.parse(done.at)>=Date.parse(test.at)&&
    Date.parse(test.at)>=Date.parse(start.at),'缺认领、点名验证或提交');
  return {assignee:start.actor,claimedAt:start.at,completedAt:done.at,runId:start.runId,
    order:start.orderHash,readings:hash(test),commit:writer.sha};
}
function active(rows,prior){
  const own=rows.filter(r=>r.project===prior.project&&r.taskId===prior.taskId&&r.intentId==='pressure');
  return own.some(r=>r.kind==='planned'&&!own.some(x=>x.runId===r.runId&&['completed','failed'].includes(x.kind)));
}
function confirm(db,prior,repair,criteria){
  const key=issueKey(prior,repair),rows=db.dispatchRows();
  guard(!active(rows,prior),'原单仍在压测，不能另起');
  const claim=provenance(rows,prior,repair);
  const archive=require('../../regression/lib/pressure-proof.cjs').reviewArchive(db,prior);
  guard(criteria(archive.frozen,archive.frozen.plan.spec)===prior.criteria,'样本或模型身份漂移');
  const trusted=version(key.sha,key.owner);
  const artifact={proof:archive.proof,criteria:prior.criteria,file:trusted.file,commit:trusted.commit,parent:trusted.parent};
  const started=receipt(rows,'pressure-review-start',key);
  const old=receipt(rows,'pressure-review-result',key);
  if(started)guard(equal(started.claim,claim)&&equal(started.artifact,artifact),'原例、提交或施工归属有变');
  if(old){
    guard(started&&old.started===started.seal,'结果缺认领凭据');
    return old;
  }
  guard(!rows.some(r=>r.kind==='pressure-review-result'&&r.project===key.project&&r.taskId===key.taskId&&
    r.sourceRunId===key.sourceRunId&&r.artifact?.file===artifact.file&&!r.ok),'同因同版本已失败');
  const begin=started||append(db,'pressure-review-start',key,{claim,artifact});
  const cases=require('../../regression/lib/pressure-stage-check.cjs').evaluate(key.owner,archive.samples,trusted.now,trusted.without);
  const ok=cases.length>0&&cases.every(c=>c.ok);
  const remaining=prior.failed.map(r=>r.trial).filter(k=>!cases.some(c=>c.trial===k&&c.ok&&!c.partial));
  return append(db,'pressure-review-result',key,{started:begin.seal,artifact,ok,cases,remaining,
    next:ok?'await-independent':'repair',settled:false});
}
module.exports={confirm,active,receipt,issueKey};
