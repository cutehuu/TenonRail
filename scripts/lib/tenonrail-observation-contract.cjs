'use strict';
/**
 * 鲁班锁 · 观察条件，把原话中的每项要求绑定到项目登记的操作、观察者和实物版本。
 * 无写入或执行入口。需要重验时由可信调用方重新读取原单和登记，不从候选取观察条件。
 */
const {createHash}=require('node:crypto');
const same=require('node:util').isDeepStrictEqual;
const valid=x=>typeof x==='string'&&x.trim().length>0;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function guard(ok,why){if(!ok)throw Error('观察条件 '+why);}
function freeze(x){
  if(x===null||typeof x!=='object')return x;
  for(const v of Object.values(x))freeze(v);
  return Object.freeze(x);
}
function copy(x){
  const next=JSON.parse(JSON.stringify(x));
  guard(same(x,next),'只允许可重放的值');
  return next;
}
function item(origin,row){
  const {id,clause,target,entry,trigger,source,operator,version,role,expected,protect}=row;
  guard([id,clause,target,entry,trigger,source,operator,version].every(valid)&&
    /^[a-z][a-z0-9-]{0,62}$/.test(id)&&origin.request.includes(clause),'缺原句或登记信息');
  guard(operator!==origin.writer&&['required','control'].includes(role),'写入者不能签自己的结果，必需项与对照要分列');
  guard(expected&&typeof expected==='object'&&Object.keys(expected).length&&
    Array.isArray(protect)&&protect.every(valid),'缺预期或保护范围');
  return {id,clause,target,entry,trigger,source,operator,version,role,expected:copy(expected),protect:copy(protect)};
}
function compile(origin,registration){
  const {project,taskId,runId,version,request,writer}=origin;
  guard([project,taskId,runId,version,request,writer].every(valid)&&project===registration.project&&
    valid(registration.revision)&&typeof registration.describe==='function','原单、项目或登记缺失');
  const scope={project,taskId,runId,version,request,writer,registry:registration.revision};
  const limits=require('./tenonrail-intent-policy.cjs').limits(request);
  const words=require('../tenonrail-intent-map.cjs').constraints(request);
  const declared=registration.describe(freeze({scope,words,limits}));
  guard(declared&&Array.isArray(declared.items)&&['inspect','deliver'].includes(declared.mode)&&
    (!limits.observe||declared.mode==='inspect'),'无登记或核验被升为施工');
  const items=declared.items.map(r=>item(scope,r));
  guard(items.some(r=>r.role==='required')&&new Set(items.map(r=>r.id)).size===items.length,'必需项缺失或同名');
  for(const endpoint of limits.ends)
    guard(items.some(r=>r.target===endpoint&&r.role==='required'),'原单点名的目标端不得遗漏或降为对照');
  const plan={scope,mode:declared.mode,limits,items};
  return freeze({...plan,identity:digest(plan)});
}
function binding(plan,id){
  const {scope,mode,limits,items,identity}=plan;
  guard(digest({scope,mode,limits,items})===identity,'任务条件已经改变');
  const r=items.find(v=>v.id===id);
  guard(r,'非本单观察项');
  const {project,taskId,runId,version}=scope;
  return {project,taskId,runId,version,identity,id,target:r.target,entry:r.entry,trigger:r.trigger,
    source:r.source,operator:r.operator,artifact:r.version};
}
function matches(plan,id,receipt){
  return !!receipt&&same(binding(plan,id),receipt.binding);
}
module.exports={compile,binding,matches};
