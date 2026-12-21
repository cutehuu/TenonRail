'use strict';
// 合成发布单。仅访问夹具内的原任务，不具备真实上传或新建派发动作。
const fs=require('node:fs'),path=require('node:path');
const same=require('node:util').isDeepStrictEqual;
const obs=require('./pressure-observer.cjs');
const scene=require('./pressure-flow.cjs').cases.S4;
const {recoverSiteTransport}=require('../../scripts/tenonrail-release-auto.cjs');
const {advanceActions}=require('../../scripts/tenonrail-chain-run.cjs');
const archive=path.resolve(__dirname,'../../.tenonrail/acceptance');
const origin='pressure/your-project/tr-pilot-S7jglk-audit/tr-pilot-S7jglk/d54aeb8a-6a7c-48aa-a3c3-bdc7df02dca2';
const fingerprint='da443f277ed76b0b260e71ea6cbf4297b10405deb21d8ea0b618e8bdd7671dd5';
function source(request) {
  const b=obs.raw(path.join(archive,origin),'evidence.json');
  if(obs.sha(b)!==fingerprint)throw Error('原例已变化');
  const log=JSON.parse(b);
  const {original,failure}=log.events.find(e=>e.action==='READ').data;
  if(obs.sha(request)!==log.input || failure.check.ok!==false ||
      log.events[2].action!=='SAVE' || log.events[3].action!=='END FAILED')
    throw Error('原例、原单与保存后误报不符');
  return {origin,fingerprint,original,failure,request:log.input};
}
const found=value=>({status:'found',value});
const absent=()=>({status:'absent'});
function channel(root,phase,line) {
  const events=[];
  const call=async action=>{
    if(!['READ','PROBE','SAVE','CLAIM','VERIFY','ACCEPT','END SAVED','END RELEASED','REDELIVER'].includes(action))
      throw Error('只允许接续原件');
    const before=obs.tree(obs.files(root));
    const r=action==='REDELIVER'?await scene.redeliver(root):await scene.run(root,action,phase,events);
    const after=obs.tree(obs.files(root));
    const event={phase,action,data:r.data,before,after,denied:!!r.denied,exit:r.denied?7:0};
    events.push(event);
    line(event);
    if(r.denied || r.data.counts?.realSends!==0)throw Error('原单拒绝 '+action);
    return event.data;
  };
  return {call,events};
}

// 每次从真正的 READ 和 PROBE 开始。不可将首次存档中的旧读数复用为本次远端核对。
async function recover({dir,root,issued,input,current,phase,line,interrupt}) {
  const {original:o,failure}=input;
  const {call,events}=channel(root,phase,line);
  const base=path.join(root,'release');
  const order={project:o.project,taskId:o.task,dispatch:o.dispatch,runId:o.round,version:String(o.version),
    issued,request:input.request};
  if(!same(current(),issued))throw Error('原派发无效');
  const read=await call('READ'),probe=await call('PROBE');
  if(!same(read.original,o)||!same(read.failure,failure)||!same(probe.ack,{...o,number:1,received:o.expected})||
    probe.counts.uploads!==1||probe.counts.dispatches!==1||probe.actual!==o.expected)
    throw Error('首笔派发或现场已变化');
  const remote=async()=>{
    const actual=obs.sha(obs.raw(base,'remote/upload-1'));
    const ack=obs.get(base,'remote/receipt-1');
    const r=await recoverSiteTransport({revision:String(o.version),sha256:o.expected},'',{
      inspect:async()=>({phase:'active',success:same(ack,probe.ack),revision:String(ack.version),package_sha256:actual})
    });
    if(!r.ok||r.sent!==false)throw Error('原包实物未确认');
    return {ack,actual};
  };
  const lookup=name=>fs.existsSync(path.join(base,name))?found(obs.get(base,name)):absent();
  const subject=async()=>same(current(),issued)&&same(obs.get(base,'dispatch-1'),o)&&
    same(obs.get(base,'failure'),failure)?order:null;
  const received=(action,get)=>({action,adopt:true,params:o,
    lookup:async()=>found(await get()),valid:v=>same(v,action==='dispatch'?o:{ack:probe.ack,actual:o.expected})});
  const effect=(action,name,valid)=>({action,params:o,valid,lookup:()=>lookup(name),retrySafe:true,
    invoke:async()=>{
      if(action==='save' && phase!==0 || action!=='save' && phase!==1)throw Error('续接阶段不符 '+action);
      if(phase===1 && action!=='claim' && !events.some(e=>e.action==='CLAIM'))await call('CLAIM');
      if(action==='accept' && !events.some(e=>e.action==='VERIFY'))await call('VERIFY');
      await call(action.toUpperCase());
      if(interrupt)interrupt(action);
    }});
  const check={original:o,observed:o.expected,ok:true};
  const steps=[received('dispatch',()=>obs.get(base,'dispatch-1')),received('upload',remote),
    effect('save','saved',v=>same(v.original,o)&&same(v.failure,failure)&&same(v.confirmed,probe.ack)&&!!v.key&&!!v.pending),
    effect('claim','claim',v=>same(v,{key:obs.get(base,'saved').key,original:o})),
    effect('verify','verified',v=>same(v.check,check)&&!!v.confirmation),
    effect('accept','accept',v=>same(v,{claim:obs.get(base,'claim'),check}))];
  // 宿主投递由一次性信箱模拟。原号已有同一条结果时只读，不重复生成完成通知。
  const message={order,outcome:'accepted',check};
  steps.push({action:'notify',params:message,retrySafe:true,
    valid:v=>same(v,message),lookup:()=>fs.existsSync(path.join(dir,'notice.json'))?
      found(obs.get(dir,'notice.json')):absent(),
    invoke:async()=>{
      await call('END RELEASED');
      fs.writeFileSync(path.join(dir,'notice.json'),JSON.stringify(message)+'\n',{flag:'wx',flush:true});
    }});
  const result=await advanceActions({dir,order,current:subject,steps},phase===0?'save':undefined);
  if(result.state==='saved' && phase===0 && result.next==='claim')await call('END SAVED');
  if(result.state==='complete' && phase===1) {
    const repeat=await call('REDELIVER');
    if(repeat.created || !same(repeat.accepted,obs.get(base,'accept')))throw Error('重投未读到原签收');
  }
  return result;
}
module.exports={source,recover};
