'use strict';
/**
 * 鲁班锁 · 压测独立复验，沿同一进化单核对固定提议与六笔公开派发。
 * 仅允许给原单留下同版本复测依据。不会发版、启动模型或改写原成绩。
 */
const A=require('node:assert/strict');
const run=require('../../regression/lib/pressure-short-run.cjs');
const protocol=()=>require('../tenonrail-red-lab.cjs').pressureProtocol().cases;
const identity=(prior,short)=>({project:prior.project,taskId:prior.taskId,sourceRunId:prior.sourceRunId,
  tag:prior.tag,repairRunId:short.repairRunId,review:short.seal,proof:short.artifact.proof,remaining:short.remaining});
function proof(rows,parent,source,sha256) {
  const found=rows.filter(r=>r.runId===parent.runId&&r.kind==='pressure-independent');
  A.equal(found.length,1);
  const rec=found[0];
  A.equal(rec.actor,'tenonrail-red-lab');
  A.equal(rec.intentId,'pressure');
  A(rec.pass===true&&rec.sha256===sha256);
  for(const key of ['project','taskId','runId'])A.equal(rec[key],parent[key]);
  A.deepEqual(rec.source,source);
  const report=run.read(parent,sha256,rows,protocol());
  A.deepEqual(report.source,source);
  A.equal(report.head,rec.head);
  A(source.remaining.every(key=>report.results.some(r=>r.name===key.split('-')[0])));
  return report;
}
function verified(rows,prior,short,decision) {
  try{
    lineage(rows,prior,short);
    const source=identity(prior,short);
    const parent={project:source.project,taskId:source.taskId,runId:decision.dispatchId};
    const issued=rows.filter(r=>r.runId===parent.runId);
    const valid=r=>r.project===parent.project&&r.taskId===parent.taskId&&r.intentId==='pressure';
    A.equal(issued.filter(r=>r.kind==='dry'&&valid(r)).length,1);
    A.equal(issued.filter(r=>r.kind==='completed'&&valid(r)&&r.exitCode===0).length,1);
    A(!issued.some(r=>['failed','cancelled','skill-cancelled'].includes(r.kind)));
    A.equal(source.review,decision.review);
    A.equal(source.sourceRunId,decision.sourceRunId);
    proof(rows,parent,source,decision.evidence);
    return true;
  }catch{return false;}
}
// 新建预试的派发号与进化任务号分属两段。按中控原始参数摘要核验两段，不给新批补造上一轮。
function pilotOrder(rows,row) {
  const {project,consoleRunId:id,sourceRunId,taskId,binding}=row;
  A.equal(project,'your-project');
  A.match(binding,/^[a-f0-9]{64}$/);
  A.equal(taskId,'pressure-'+binding.slice(0,24));
  A.equal(row.originTask,'');
  A.equal(row.originRun,'');
  for(const key of ['previous','previousHead','writer'])A(!Object.hasOwn(row,key));
  A.match(id,/^console-\d+-[a-f0-9]{12}$/);
  const links=rows.filter(r=>r.kind==='pressure-evolution'&&(r.sourceRunId===sourceRunId||r.consoleRunId===id));
  A.equal(links.length,1);
  A.deepEqual(links[0],{...row,kind:'pressure-evolution'});
  const life=rows.filter(r=>r.runId===id);
  A.deepEqual(life.map(r=>r.kind),['planned','running','failed']);
  const [start,active,end]=life;
  A(start.taskId&&start.input==='压测'&&start.command==='scripts/tenonrail-red-lab.cjs');
  A(life.every(r=>r.actor==='console'&&r.intentId==='pressure'&&r.machine==='tenonrail-red-lab'&&
    r.project===project&&r.taskId===start.taskId&&!r.pressure));
  A(Number.isSafeInteger(active.pid)&&active.pid>0&&active.pid===end.pid&&end.exitCode===3);
  A(!rows.some(r=>r.kind==='skill-cancelled'&&r.project===project&&[taskId,start.taskId].includes(r.taskId)));
  const args=[id,'pressure',start.input,start.machine,project,start.taskId,'','',start.command,['--pressure-pilot']];
  A.equal(start.orderHash,require('node:crypto').createHash('sha256').update(JSON.stringify(args)).digest('hex'));
}

// 短验的固定提议仍取原封存样本。当前进化单另验本批实物，只接受相同协议的完整首区组。
function pilotRoot(rows,row) {
  pilotOrder(rows,row);
  A.equal(row.verified,false);
  A.equal(row.runId,'evo-'+row.sourceRunId);
  A.equal(row.fingerprint,row.taskId);
  const db={key:require('node:path').resolve(__dirname,'../..'),project:row.project};
  const {proof,frozen,samples}=require('../../regression/lib/pressure-proof.cjs').reviewArchive(db,row);
  A.equal(proof,row.proofDigest);
  A.equal(frozen.mode,'pilot');
  A.deepEqual(frozen.evolution,{project:row.project,taskId:'',previous:''});
  const plan=require('../tenonrail-red-lab.cjs').pressureProtocol().plan;
  const trials=plan.trials.filter(r=>r.group==='C'&&r.pair.endsWith('-1'));
  A.equal(trials.length,6);
  A.deepEqual(frozen.plan,{spec:plan.spec,trials});
  A.equal(frozen.pins.C.head,row.head);
  A(samples.length>0&&samples.length===row.failed.length);
}

// 当前失败原件必须已由本次直写者做过短复验，不能把祖先轮的修复或独立验收算到本轮。
function lineage(rows,prior,short) {
  const {project,taskId,criteria}=prior;
  A.equal(prior.mode,'pilot');
  A.equal(short.artifact.criteria,criteria);
  A.equal(short.sourceRunId,prior.sourceRunId);
  A.equal(short.taskId,taskId);
  A(short.ok&&short.cases?.length&&short.cases.every(c=>c.ok));
  const seen=new Set();
  let row=prior;
  for(;;){
    A(row&&row.actor==='tenonrail-evolution-machine'&&row.action==='takeover');
    A.equal(row.project,project);
    A.equal(row.taskId,taskId);
    A.equal(row.criteria,criteria);
    A.equal(row.mode,'pilot');
    A.equal(row.trials,6);
    A.equal(row.sourceRunId,'pressure-'+row.binding);
    A(!seen.has(row.sourceRunId));
    seen.add(row.sourceRunId);
    if(row.tag==='tr-pilot-S7jglk'){
      A.equal(row.binding,'7ad3d733c54d320611d82132e24e51579e5d49a620d065ffd30f40a78524daa1');
      return;
    }
    A(/^tr-pilot-[a-zA-Z0-9]{6}$/.test(row.tag));
    if(row.originTask===''){
      if(row===prior)A.equal(short.artifact.proof,row.proofDigest);
      return pilotRoot(rows,row);
    }
    A.equal(row.originTask,taskId);
    A(row.previous&&row.previous===row.originRun&&row.previous===row.writer?.sourceRunId);
    A(/^[a-f0-9]{64}$/.test(row.proofDigest));
    if(row===prior)A.equal(short.artifact.proof,row.proofDigest);
    const launch=rows.filter(r=>r.kind==='planned'&&r.intentId==='pressure'&&r.runId===row.consoleRunId);
    A.equal(launch.length,1);
    const [order]=launch;
    A(order.taskId===taskId&&order.project===project&&order.pressure?.mode==='pilot');
    A.equal(order.pressure.sourceRunId,row.previous);
    A.equal(order.pressure.repairRunId,row.writer.runId);
    A.equal(order.pressure.sha,row.writer.sha);
    const origin=rows.filter(r=>r.kind==='pressure-evolution'&&r.sourceRunId===row.previous&&r.project===project);
    A.equal(origin.length,1);
    A.equal(origin[0].head,row.previousHead);
    A.equal(origin[0].owner,order.pressure.owner);
    A.equal(origin[0].owner,row.writer.owner);
    row=origin[0];
  }
}
function confirm(db,prior,short,checkOriginal) {
  A.equal(db.project,prior.project);
  A(short.ok&&short.artifact?.proof&&short.sourceRunId===prior.sourceRunId&&short.taskId===prior.taskId);
  lineage(db.dispatchRows(),prior,short);
  const current=()=>require('./tenonrail-pressure-candidate.cjs').requireDispatch('--pressure-short='+prior.taskId);
  const parent=current(),source=identity(prior,short);
  A.equal(parent.taskId,prior.taskId);
  A.equal(parent.project,prior.project);
  const receipt=run.run(parent,source,protocol(),db.dispatchRows,current);
  checkOriginal();
  A.deepEqual(current(),parent);
  const {sha256,dir,report}=receipt;
  db.dispatch({...parent,kind:'pressure-independent',actor:'tenonrail-red-lab',intentId:'pressure',pass:true,
    head:report.head,source,sha256});
  const result=proof(db.dispatchRows(),parent,source,sha256);
  db.dispatch({project:prior.project,taskId:prior.taskId,sourceRunId:prior.sourceRunId,
    kind:'pressure-review-decision',actor:'tenonrail-evolution-machine',runId:'pressure-review-'+parent.runId,
    dispatchId:parent.runId,phase:'resume',review:short.seal,evidence:sha256});
  return {ok:true,dir,sha256,head:report.head,results:result.results,mode:'fixed-only'};
}
function checkPilotOrder(hash){
  const binding=hash('sample-root'),id='console-123-123456789abc';
  const event={actor:'console',project:'your-project',runId:id,taskId:'initial',intentId:'pressure',machine:'tenonrail-red-lab'};
  const command='scripts/tenonrail-red-lab.cjs';
  const orderHash=hash(JSON.stringify([id,'pressure','压测',event.machine,event.project,event.taskId,'','',command,['--pressure-pilot']]));
  const row={project:event.project,binding,sourceRunId:'pressure-'+binding,consoleRunId:id,originTask:'',originRun:'',
    taskId:'pressure-'+binding.slice(0,24),kind:'pressure-evolution'};
  const start={...event,kind:'planned',input:'压测',command,orderHash};
  const active={...event,kind:'running',pid:42},end={...event,kind:'failed',pid:42,exitCode:3};
  const rows=[start,active,row,end];
  pilotOrder(rows,row);
  for(const bad of [{originTask:event.taskId},{originRun:'old'},{previous:'old'},{writer:{}},{taskId:'other'}]){
    const changed={...row,...bad};
    A.throws(()=>pilotOrder([start,active,changed,end],changed));
  }
  for(const modified of [[start,active,end],[...rows,row],[...rows,end],[start,row,end],
    [{...start,orderHash:hash('another')},active,row,end],[start,active,row,{...end,pid:44}],
    [start,active,row,{...end,exitCode:0}],[...rows,{...event,kind:'skill-cancelled',runId:'other'}]])
    A.throws(()=>pilotOrder(modified,row));
}
// 只做纯函数的原单与后继关系对照，不发起其他操作，也不把构造样本当实际回执。
function selfCheck(){
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  checkPilotOrder(hash);
  const scope={project:'sample',taskId:'task-test',mode:'pilot'};
  const binding='7ad3d733c54d320611d82132e24e51579e5d49a620d065ffd30f40a78524daa1';
  const base={...scope,tag:'tr-pilot-S7jglk',binding,head:'base',sourceRunId:'pressure-'+binding,
    owner:'sample-guide',trials:6,kind:'pressure-evolution',actor:'tenonrail-evolution-machine',
    action:'takeover',criteria:hash('conditions')};
  const writer={sourceRunId:base.sourceRunId,owner:base.owner,sha:'12345678',runId:'submit'};
  const order={...scope,runId:'next',intentId:'pressure',kind:'planned',
    pressure:{mode:'pilot',...writer,repairRunId:writer.runId}};
  const next={...base,tag:'tr-pilot-Xy1234',sourceRunId:'pressure-'+hash('second'),binding:hash('second'),
    previous:base.sourceRunId,originRun:base.sourceRunId,previousHead:base.head,originTask:base.taskId,
    consoleRunId:order.runId,proofDigest:hash('next'),writer};
  const short={taskId:base.taskId,sourceRunId:next.sourceRunId,cases:[{ok:true}],ok:true,
    artifact:{proof:next.proofDigest,criteria:base.criteria}};
  const rows=[base,order];
  lineage(rows,next,short);
  for(const bad of [{project:'other'},{originTask:'other'},{criteria:hash('new')},{mode:'formal'},
    {previousHead:'changed'},{proofDigest:hash('old')},{writer:{...writer,sha:'other'}},
    {previous:next.sourceRunId},{tag:base.tag}])A.throws(()=>lineage(rows,{...next,...bad},short));
  for(const input of [[base],[order],[...rows,order],[...rows,base]])A.throws(()=>lineage(input,next,short));
  for(const bad of [{cases:[]},{cases:[{ok:false}]},{sourceRunId:base.sourceRunId}])
    A.throws(()=>lineage(rows,next,{...short,...bad}));
  return {ok:true};
}
module.exports={verified,confirm,selfCheck};
