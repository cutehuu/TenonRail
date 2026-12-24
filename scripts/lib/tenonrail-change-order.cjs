'use strict';
/** 变更步骤规划。按原任务和已核实的读取操作安排验证、候选、交接与恢复，预览不授予写权。
 * @partWhen 变更前只读分析选定操作后排次序，写稿机在编排前核对两路生成输入
 * @partCaller scripts/lib/tenonrail-change-analysis.cjs#propose
 * @partCaller scripts/lib/tenonrail-draft-analyze.cjs#preview
 * @partCaller scripts/lib/tenonrail-first-body.cjs#preview
 */
const {isDeepStrictEqual:equal}=require('node:util');
const copy=value=>JSON.parse(JSON.stringify(value));
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const own=(o,k)=>Object.hasOwn(o,k);

function binding(row) {
  const {scope,requirements,dispatch,inputsDigest}=row;
  const source=requirements.source;
  if(!requirements.complete || !scope.taskId || !scope.project || !dispatch.runId || !dispatch.start ||
      !digest(dispatch.baseline) || !digest(inputsDigest) || source.runId!==dispatch.runId ||
      source.start!==dispatch.start || source.taskId!==scope.taskId || source.project!==scope.project ||
      requirements.raw!==scope.request || !(source.kind==='task-request' && source.intentVersion===null ||
      source.kind==='intent-source' && digest(source.intentVersion)))return;
  const ids=requirements.items.map(i=>i.id).sort();
  if(!equal(ids,['exclude-other','keep-fallback','read-current']) ||
      requirements.items.some(i=>!i.text || requirements.raw.slice(i.start,i.end)!==i.text))return;
  return {project:scope.project,taskId:scope.taskId,intentVersion:source.intentVersion,
    start:dispatch.start,baseline:dispatch.baseline,inputsDigest};
}

function reader(row) {
  const {operation:op,route,scope,consumers,observed,choices,localChange}=row;
  const {symbol,parameter,fallback}=observed.declaration;
  const producer=scope.owner==='product'?'draft':scope.owner==='machine'?'machine':null;
  const target=row.inputs.find(x=>x.file===scope.target);
  const split=route.kind==='read-config-by-presence';
  if(!producer || !digest(target?.sha256) || !equal(localChange.edit,[target]) ||
      localChange.callerEdits.length || localChange.migrations.length || localChange.newDependencies.length ||
      !consumers.length || !['read-config','read-config-by-presence'].includes(route.kind))return;
  const expected=split?{kind:route.kind,ifPresent:route.ifPresent,otherwise:route.otherwise}:
    {kind:route.kind,port:route.port};
  if(!equal(expected,route) || !equal(op,{...expected,file:target.file,symbol,parameter,method:'read',
      key:symbol,defaultWhen:'absent',fallback,producer,restore:target.sha256}))return;
  const viable=choices.filter(c=>!c.counterexamples.length);
  if(viable.length!==1 || Object.entries(route).some(([k,v])=>v!==viable[0][k]))return;
  const bindings=consumers.map(c=>{
    const port=split?(own(c.bindings,route.ifPresent)?route.ifPresent:route.otherwise):route.port;
    if(!own(c.bindings,port) || c.bindings[port]!==scope.project)return;
    return {file:c.file,port,data:c.data,owner:scope.project};
  });
  if(bindings.some(x=>!x) || !equal(bindings,viable[0].coverage) ||
      new Set(bindings.map(x=>x.port)).size!==(split?2:1))return;
  return {target,producer,bindings,split};
}

function sequence(producer,split,target) {
  const order=[];
  function append(id,uses,proof,failure) {
    order.push({id,after:order.at(-1)?.id??null,uses,proof,failure,
      edits:id==='apply'?[target]:[],protect:['protected','preserve']});
  }
  append('baseline',['reads','requirements','checks'],'original-behavior-and-counterexamples','refresh-inputs');
  if(split)append('distinguish',['bindings','operation'],'both-interface-shapes','recompare');
  append('compose',['decision','operation','target'],producer==='draft'?'first-steps-before-fill':'first-body-before-preview','keep-first-result');
  append('replay',['first-result','checks'],'isolated-difference-and-behavior','retain-failure');
  append('apply',['verified-candidate','write-authority'],producer==='draft'?'reviewed-cut':'reviewed-machine-edit','check-actual-changes');
  append('readback',['target','protected','checks'],'actual-difference-and-behavior','recover-if-owned');
  return order;
}

// 只接受本次受理产生的分析。跨进程复核时重新取现状，不从旧计划重建分析。
function propose(row) {
  if(row?.status!=='selected' || row.write!==false || !row.operation)return;
  try{
    const basis=binding(row),selection=reader(row);
    if(!basis || !selection)return;
    const {target,producer,bindings,split}=selection;
    if(!Array.isArray(row.preserve)||!row.preserve.length)return;
    const reads=row.inputs.slice();
    const manifest=row.observed.runtime.manifest;
    if(manifest)reads.push({file:manifest.file,sha256:manifest.sha256});
    const files=new Set(reads.map(i=>i.file));
    if(files.size!==reads.length || reads.some(i=>!i.file || !digest(i.sha256)) ||
        bindings.some(b=>!files.has(b.file) || !files.has(b.data)))return;
    const checks=row.consumers.map(({file,entry})=>({file,entry,
      cases:['current','empty-string','absent','other-project']}));
    if(!equal(checks,row.localChange.verify))return;
    const protect=reads.filter(r=>r.file!==target.file);
    const counterexamples=row.choices.flatMap(c=>c.counterexamples);
    if(split && !counterexamples.length)return;
    return copy({format:1,write:false,basis,producer,target,reads,protected:protect,
      requirements:row.requirements.items.map(i=>i.id),preserve:row.preserve,
      operation:row.operation,bindings,checks,counterexamples,order:sequence(producer,split,target.file),
      recovery:{before:target.sha256,onlyIfOwned:true,verify:checks.map(c=>c.file)}});
  }catch{return;}
}

// 仅给出待签发的生成输入。对照必须取新分析，不能以调用者提交的步骤为准。
function preview(live,proposal,producer) {
  const wait=code=>({state:'unavailable',code,write:false});
  if(live?.status!=='selected')return wait(live?.code || 'unverified-analysis');
  if(!live.operation)return wait('missing-operation');
  const expected=propose(live);
  if(!expected)return wait('unverified-analysis');
  if(expected.producer!==producer)return wait('wrong-producer');
  if(!proposal)return wait('missing-order');
  if(!equal(expected.basis,proposal.basis))return wait('stale-order');
  if(!equal(expected.order,proposal.order))return wait('changed-sequence');
  if(!equal(expected,proposal))return wait('changed-scope');
  return {state:'needs-decision',write:false,producer,basis:expected.basis,
    operation:expected.operation,target:expected.target,checks:expected.checks,
    output:expected.order.find(s=>s.id==='compose').proof};
}

function selfCheck(){
  const direct=sequence('machine',false,'a.cjs'),split=sequence('draft',true,'a.js');
  const checks=[
    {name:'复用不排兼容改造',ok:equal(direct.map(s=>s.id),['baseline','compose','replay','apply','readback'])},
    {name:'分支证据在生成前',ok:split[2].after==='distinguish'&&split[2].proof==='first-steps-before-fill'},
    {name:'两路保留不同首次证据',ok:direct[1].proof==='first-body-before-preview'},
    {name:'未决和空操作无计划',ok:!propose({status:'unknown'})&&!propose({status:'selected',write:false})},
    {name:'自报成功不提供输入',ok:preview({ok:true},{ok:true},'machine').state==='unavailable'}
  ];
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={propose,preview,selfCheck};
if(require.main===module){
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
