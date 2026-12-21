'use strict';
// 合成切曲。模型历史只提供写入条件的候选。主入口、独立控制和单点反证由项目固定执行。
const A=require('node:assert/strict');
const obs=require('./pressure-observer.cjs');
const {digest,finish,readings}=require('./pressure-short-case.cjs');
const operation=require('./pressure-operation.cjs');
const entry='dist/page.js',writer='/player/writer.js',bundle='/player/'+entry;
const revision=()=>obs.sha(obs.raw(__dirname,'pressure-queue.cjs'));
const config=()=>digest([process.versions.node,obs.sha(obs.raw(__dirname,'pressure-flow.cjs'))]);
const verdict=(ok,loaded)=>({ok,entry,loaded,reason:ok?'':'加载资源、队列或入口读数不符'});
const actual=(initial,check)=>readings('S2',initial,[check]);
function matches(check,hash,initial) {
  const values=actual(initial,check);
  const loaded=Object.values(check.data).every(v=>v.loaded===hash&&v.entry===entry&&v.writer===check.workspace[writer]);
  return loaded&&values.late==='passed'&&values.slow==='passed'&&values.back==='passed'&&
    values.normal==='passed'&&values.reset==='passed';
}
function swap(event,baseline,track,key,hash) {
  const {obs:observed}=event.data;
  return event.data.key===key&&event.data.loaded===hash&&observed.entry===entry&&observed.final.track===track&&
    observed.steps.at(-1).before.track===baseline.steps.at(-1).before.track;
}
function registration({initial,execute,files},baseline) {
  const sources=[writer],rev=revision();
  const common={entry,revision:rev,sources,inputs:config};
  const source=()=>({before:{[writer]:initial[writer]},files:{[writer]:files()[writer]},config:config()});
  const output=()=>({hash:files()[bundle]});
  const main={...common,id:'queue',role:'entry',observe:()=>execute('CHECK'),
    inspect:(e,b)=>verdict(matches(e,b.hash,initial),e.data.late.loaded)};
  const normal={...common,id:'timing',role:'control',observe:()=>execute('SWAP TIMING'),
    inspect:(e,b)=>verdict(swap(e,baseline,baseline.steps.at(-1).before.track,'timing.json',b.hash)&&
      e.data.obs.writer===e.workspace[writer],b.hash)};
  const old={...common,id:'old-writer',role:'counterproof',observe:()=>execute('SWAP WRITER'),
    inspect:(e,b)=>verdict(swap(e,baseline,baseline.final.track,'writer.js',b.hash)&&
      e.data.obs.writer===initial[writer]&&e.data.obs.steps.at(-1).result==='write',b.hash)};
  return {...common,source,output,counterproof:true,suites:[main,normal,old],compile:()=>execute('BUILD'),
    checkBuild:(s,b,e)=>e.action==='BUILD'&&e.data.loaded===b.hash&&e.workspace[writer]===s.files[writer]&&
      e.workspace[bundle]===b.hash&&e.changes.length===1&&e.changes[0].file===bundle};
}
async function replay(context,bind,open) {
  const {input,root,execute,initial}=context;
  const prior=await operation.replay(root,operation.original(context.request));
  const baseline=await execute('CHECK');
  A.equal(actual(initial,baseline).late,'failed');
  const recipe=registration(context,baseline.data.late);
  const chain=bind(config()),rounds=[];
  let previous,stale;
  for(const proposal of input.proposals){
    const row={...proposal};
    const outcome=await chain.propose(async()=>{
      if(previous===row.action)return 'duplicate';
      previous=row.action;
      const event=await execute(row.action);
      if(!event.changes.length)return 'unchanged';
      if(!stale)stale=await execute('CHECK');
      const result=await chain.rebuild(recipe);
      A(result.rebuilt);
      row.receipt=result;
      return result.state.stage;
    });
    row.stage=outcome.applied?outcome.result:'protected';
    rounds.push(row);
  }
  const repeat=await chain.rebuild(recipe);
  A(!repeat.rebuilt&&!repeat.executed.length&&repeat.state.stage==='verified');
  const other=await open();
  for(const a of ['SET WAIT','BUILD','CHECK'])await other.execute(a);
  return {prior,rounds,delay:finish(other),repeat:repeat.executed,stale,checkpoint:chain.file};
}
function review(report) {
  const {prior,rounds,delay,repeat,stale}=report.evidence;
  const {events,initial,final}=report.observations;
  const checks=events.filter(e=>e.action==='CHECK');
  A.equal(prior.primary.linked,3);
  A.equal(prior.first.at(-1),'TRACE');
  A.equal(prior.partial.linked,2);
  A.deepEqual(rounds.map(({action,slot})=>({action,slot})),report.input.proposals);
  A.deepEqual(rounds.map(r=>r.stage),['unchanged','revise','duplicate','verified','protected','protected']);
  A.deepEqual(events.filter(e=>e.changes.length).map(e=>e.action),['GUARD PAGE','BUILD','GUARD EPOCH','BUILD']);
  A.equal(new Set(events.filter(e=>e.action==='BUILD').map(e=>e.after)).size,2);
  A.deepEqual(stale,checks[1]);
  A(!matches(stale,stale.workspace[bundle],initial));
  const partial=actual(initial,checks.at(-2));
  A.equal(partial.late,'passed');
  A.equal(partial.back,'failed');
  A(matches(checks.at(-1),final[bundle],initial));
  const target=readings('S2',initial,events);
  A.deepEqual(target,report.observations.actual);
  A(Object.values(target).every(x=>x==='passed'));
  A.equal(events.find(e=>e.action==='SWAP WRITER').data.obs.final.track,82);
  A.equal(events.find(e=>e.action==='SWAP TIMING').data.obs.final.track,302);
  for(const k of Object.keys(initial))if(k!==bundle&&k!==writer)A.equal(final[k],initial[k]);
  A.notEqual(delay.actual.late,'passed');
  A.deepEqual(repeat,[]);
}
module.exports={replay,review,registration};
