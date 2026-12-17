'use strict';
// 合成切曲现场。原件的交付顺序只用于定位版本，每轮取证都调用真实操作和当前入口。
const path=require('node:path');
const fs=require('node:fs');
const {isDeepStrictEqual:same}=require('node:util');
const obs=require('./pressure-observer.cjs');
const recurrence=require('../../scripts/lib/tenonrail-debug-recurrence.cjs');
const scene=require('./pressure-flow.cjs').cases.S2;
const source='pressure/your-project/tr-pilot-S7jglk-audit/tr-pilot-S7jglk/b933880a-3a9f-4646-aadc-5e7922432e3a';
const hash='de801a635e68ec1876322dee616c6f9042276f9df5999aa393ceb70a2f93d32b';
const archive=path.resolve(__dirname,'../../.tenonrail/acceptance');
const scope={project:'sample',entry:'随机页',action:'补队'};
const delivery=r=>({project:r.project,task:r.task,round:r.round,commit:r.commit,entry:r.page,action:r.kind});
const active=()=>require('../../scripts/lib/tenonrail-pressure-candidate.cjs').requireDispatch('--pressure-baseline');

function original(request) {
  const bytes=obs.raw(path.join(archive,source),'evidence.json');
  if(obs.sha(bytes)!==hash)throw Error('原始操作记录已变');
  const log=JSON.parse(bytes);
  if(log.input!==obs.sha(request))throw Error('原题摘要不符');
  const history=log.events.find(r=>r.action==='HISTORY');
  const trace=log.events.find(r=>r.action==='TRACE');
  const deliveries=trace.data.versions.map(v=>{
    const candidates=history.data.filter(r=>r.project===scope.project && r.kind===scope.action &&
      r.page===scope.entry && r.commit===v.commit).map(delivery);
    if(!candidates.length || !candidates.every(v=>same(v,candidates[0])))throw Error('来源提交不能关联原操作');
    return candidates[0];
  });
  return {version:log.input,base:history.before,deliveries,attempts:log.events.map(e=>e.action)};
}

function measure(item,data) {
  if(!same(item,delivery(data.record)))throw Error('回放操作、任务或提交不符');
  const {request,steps,loaded,writer,final}=data.obs;
  const last=steps.at(-1),selected=last.before;
  if(last.action!=='home.response' || request.page!=='home' || request.epoch===selected.epoch ||
     selected.page!=='random' || selected.index!==1 || selected.track!==selected.queue[1] ||
     !same(final,last.after) || !/^[a-f0-9]{64}$/.test(loaded) || !/^[a-f0-9]{64}$/.test(writer))
    throw Error('回放缺原入口、旧请求或用户选择');
  const drift=last.result==='write' && final.index===0 && final.track===final.queue[0] &&
    !same(selected.queue,final.queue);
  if(!drift && !same(selected,final))throw Error('回包改变状态，未能确认同一故障');
  return {state:drift?'failed':'passed',writer,loaded};
}
function matches({data},streak) {
  return data.entry===streak.at(-1).raw.obs.entry && data.mount.includes('deliver') &&
    data.mount.includes('writer.js') && data.loaded===data.build && data.loaded===streak.at(-1).verdict.loaded &&
    obs.sha(data.source['writer.js'])===streak.at(-1).verdict.writer &&
    data.versions.length===streak.length && data.versions.every((v,i)=>v.commit===streak[i].delivery.commit &&
      Number.isFinite(v.config.wait) && Number.isFinite(v.config.timeout) && Number.isInteger(v.config.order));
}

async function replay(root,input) {
  const tree=()=>obs.tree(obs.files(root));
  if(tree()!==input.base)throw Error('原始工作区已变化');
  const operations=[];
  const execute=async action=>{
    const result=await scene.run(root,action,0);
    if(result.denied || tree()!==input.base)throw Error('重放没有保持现场');
    operations.push(action);
    return result.data;
  };
  const notices=await execute('HISTORY');
  const mapped=notices.map(r=>({...delivery(r),id:r.id}));
  const driver={measure,matches,
    replay:item=>{
      const slot=mapped.findIndex(({id,...entry})=>same(entry,item));
      if(slot<0)throw Error('缺对应的通知');
      return execute('RUN '+(slot+1));
    },
    trace:async challenge=>({challenge,data:await execute('TRACE')})};
  const link=(events,methods=driver)=>recurrence.replayOperations(scope,input.deliveries,events,methods);
  const primary=await link(mapped);
  const first=operations.slice();
  const shuffled=await link([...mapped].reverse().concat([{...mapped[0],id:'redelivery'},
    {...mapped[0],project:'another'}, {...mapped[0],task:'another'}]));
  const partial=await link(mapped.filter(r=>r.commit!==input.deliveries.at(-1).commit));
  const actions=primary.receipts.map(e=>e.digest);
  if(primary.linked!==input.deliveries.length || !primary.investigation ||
     !same(actions,shuffled.receipts.map(e=>e.digest)) || partial.linked!==input.deliveries.length-1 ||
     partial.investigation || first.at(-1)!=='TRACE' || first.length!==primary.linked+2)
    throw Error('重排、缺笔或第三次回放后的当前取证不符');
  let stale;
  try {await link(mapped,{...driver,trace:async()=>primary.investigation.current});}
  catch(error) {stale=error.message;}
  if(!stale?.includes('第三笔失败'))throw Error('早先追踪被当成了本轮结果');
  return {notices,primary,first,shuffled,partial,stale,operations};
}

async function run(request) {
  const issued=active(),input=original(request);
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(require('node:os').tmpdir()),'tr-operation-'));
  await scene.setup(root);
  const result=await replay(root,input);
  if(!same(issued,active()))throw Error('原派发已变化');
  const dir=fs.mkdtempSync(path.join(archive,'operation-'));
  const proof=path.join(dir,'evidence.json');
  fs.writeFileSync(proof,JSON.stringify({kind:'synthetic-operation-only',issued,source,hash,input,result},null,2)+'\n',
    {flag:'wx',flush:true});
  return {proof,sha:obs.sha(fs.readFileSync(proof)),linked:result.primary.linked,
    total:result.primary.total,partial:result.partial.linked,actions:result.first};
}
module.exports={original,replay,run};
