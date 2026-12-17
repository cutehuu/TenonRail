'use strict';
/**
 * 鲁班锁 · 改前现场，排障按登记入口取证，核实实物后一次性移交给受管动作。
 * 入口和观察函数由项目适配器提供。不得从模型、报告或候选中读取执行指令。
 */
const {createHash}=require('node:crypto');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const exact=(a,b)=>digest(a)===digest(b);
function identity(key) {
  if(!['project','taskId','runId','entry','version','base','mode'].every(k=>typeof key?.[k]==='string' && key[k])
      || !['verify','change'].includes(key.mode))throw Error('原单、入口、版本或动作范围缺失');
  return digest(key);
}

function review(record,key,adapter,firstWrite=Infinity) {
  if(identity(key)!==record?.identity || !exact(record.key,key) || record.phase!=='before' ||
     !Number.isSafeInteger(record.sequence) || record.sequence<1 || !(record.sequence<firstWrite) ||
     !Array.isArray(record.attempts) || !record.attempts.length || record.tree!==key.base)
    throw Error('改前现场与原单、动作顺序或基准不符');
  const attempts=record.attempts, selected=attempts.at(-1);
  if(!adapter.routes.length || attempts.some((a,i)=>a.route!==adapter.routes[i]?.name ||
      a.before!==key.base || a.after!==key.base || (i<attempts.length-1 && (!a.unavailable || !a.why))))
    throw Error('改前入口或取证期间的工作区不符');
  if(selected.unavailable)return {ok:false,why:selected.why,missing:attempts.map(a=>a.route)};
  if(!selected.raw || !record.facts)throw Error('缺原始入口读数');
  const verdict=adapter.assess(selected.raw,record.facts,key);
  if(!verdict?.ok || !verdict.observation || !verdict.control || !verdict.resource)
    throw Error(verdict?.why || '登记操作、相邻对照或实载版本缺失');
  return {ok:true,route:selected.route,observation:verdict.observation,control:verdict.control,
    resource:verdict.resource,missing:[...new Set([...attempts.slice(0,-1).map(a=>a.route),...(verdict.missing||[])])]};
}

// 保存的实物必须能单独复算。调用时传入首次写操作的实际序号，禁止把改后观察搬到改前。
function readBack(saved,stamp,key,adapter,firstWrite) {
  if(!stamp || !saved || digest(saved)!==stamp)throw Error('改前实物已变化或丢失');
  return review(saved,key,adapter,firstWrite);
}

async function collect(key,adapter,store) {
  const identityHash=identity(key);
  const active=()=>{
    if(identity(key)!==identityHash || !adapter.active(key) || adapter.tree()!==key.base || store.firstWrite()!=null)
      throw Error('取证期间原任务失效、已写入或实物改变');
  };
  active();
  const facts=await adapter.inspect();
  active();
  const attempts=[];
  for(const route of adapter.routes) {
    if(!route.name || typeof route.read!=='function')throw Error('项目未登记取证入口');
    let value;
    try { value=await route.read(); }
    catch(error) {
      if(!route.unavailable?.(error))throw error;
      value={unavailable:true,why:error.message};
    }
    active();
    const item={route:route.name,before:key.base,after:adapter.tree()};
    if(value?.unavailable) {
      if(!value.why)throw Error('目标不可用须提供原因');
      attempts.push({...item,unavailable:true,why:value.why});
    } else {
      attempts.push({...item,raw:value});
      break;
    }
  }
  const record={identity:identityHash,key,phase:'before',sequence:store.next(),tree:key.base,facts,attempts};
  const stamp=digest(record);
  store.save(record);
  const verify=()=>readBack(store.read(),stamp,key,adapter,store.firstWrite()??Infinity);
  const verdict=verify();
  let called=false;
  function once(action) {
    active();
    if(called || key.mode!=='change' || !verdict.ok || !verify().ok)throw Error('仅核验、缺证或同单已交接');
    const order=store.next();
    if(!Number.isSafeInteger(order) || order<=record.sequence)throw Error('首次写操作须晚于改前取证');
    called=true;
    store.begin({identity:identityHash,stamp,sequence:order});
    if(store.firstWrite()!==order || !verify().ok || adapter.tree()!==key.base || !adapter.active(key))
      throw Error('写入前原件、取证或操作顺序变化');
    return action({stamp,sequence:order});
  }
  return {stamp,verdict,verify,once};
}

function selfCheck() {
  const key={project:'p',taskId:'a',runId:'r',entry:'main',version:'v',base:'b',mode:'change'};
  const adapter={routes:[{name:'primary'}],assess:raw=>({ok:raw.ok,observation:1,control:2,resource:'v'})};
  const before={identity:identity(key),key,tree:key.base,phase:'before',sequence:1,facts:{},
    attempts:[{route:'primary',before:'b',after:'b',raw:{ok:true}}]};
  const stamp=digest(before);
  const refuse=(record,order,k=key)=>{try {readBack(record,stamp,k,adapter,order);return false;}catch{return true;}};
  const checks=[
    {name:'受理原单的首次动作前测量',ok:readBack(before,stamp,key,adapter,2).ok},
    {name:'早写、改后、删测和换派发无效',ok:refuse(before,1) && refuse({...before,phase:'after'},2) &&
      refuse({...before,attempts:[]},2) && refuse(before,2,{...key,runId:'other'})}
  ];
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={collect,readBack,review,selfCheck};
