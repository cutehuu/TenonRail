'use strict';
/**
 * 鲁班锁 · 动作回执，沿原派发在调用前留存实例，重投先向登记目标核对。
 * 调用者提供可信操作和观察函数。账内只读摘要、次序和实物，不从账中执行命令。
 */
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const equal=require('node:util').isDeepStrictEqual;
function normalized(value) {
  if(Array.isArray(value))return value.map(normalized);
  if(value && typeof value==='object' && Object.getPrototypeOf(value)===Object.prototype)
    return Object.fromEntries(Object.keys(value).sort().map(k=>[k,normalized(value[k])]));
  if(value===null || ['string','boolean'].includes(typeof value) || Number.isFinite(value))return value;
  throw Error('动作参数须为确定的 JSON 值');
}
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(normalized(v))).digest('hex');
function instance(order,action,params) {
  if(!['project','taskId','dispatch','runId','version'].every(k=>typeof order?.[k]==='string' && order[k].trim()) ||
     typeof action!=='string' || !/^[a-z][a-z0-9._-]{0,80}$/.test(action))throw Error('原单或动作身份不完整');
  return {id:digest([order,action]),action,parameters:digest(params)};
}

function restore(file,order,plan) {
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!stat)return {order,plan,completed:[],started:null,next:plan[0].action};
  if(!stat.isFile() || stat.nlink!==1 || path.relative(file,fs.realpathSync.native(file)))throw Error('动作账必须是独立原件');
  const book=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!equal(order,book.order) || !equal(plan,book.plan) || !Array.isArray(book.completed) ||
      book.completed.length>plan.length || book.next!==(plan[book.completed.length]?.action||null) ||
      (book.started!==null && !equal(book.started,plan[book.completed.length])))throw Error('原单、参数、动作或次序已经变化');
  book.completed.forEach((row,i)=>{
    if(!equal(row.key,plan[i]) || row.digest!==digest([row.key,row.value]))throw Error('原动作凭据不完整 '+plan[i].action);
  });
  return book;
}

// 持锁到本轮记录完成。执行后中断即使没来得及记账，恢复也必须先查目标端。
async function advance({dir,order,steps,active,through}) {
  const original=normalized(order);
  const plan=steps.map(s=>instance(order,s.action,s.params));
  if(!plan.length || new Set(plan.map(k=>k.id)).size!==plan.length || typeof active!=='function' ||
     through!=null && !plan.some(k=>k.action===through))throw Error('动作未登记、重复或缺原单核验');
  const root=fs.realpathSync.native(dir);
  if(path.relative(root,path.resolve(dir)))throw Error('动作账目录不允许重定向');
  const key=digest([order.dispatch,order.runId]);
  const file=path.join(root,key+'.json');
  const {withProjectLock}=require('./tenonrail-deploy-state.cjs');
  const run=async()=>{
    const book=restore(file,original,plan),executed=[],readBack=[];
    const result=(state,why)=>({state,why,executed,readBack,next:book.next,completed:book.completed,file});
    const save=()=>{
      const tmp=file+'.'+crypto.randomUUID()+'.tmp';
      fs.writeFileSync(tmp,JSON.stringify(book)+'\n',{flag:'wx',flush:true,mode:0o600});
      fs.renameSync(tmp,file);
    };
    if(!fs.existsSync(file)) {
      if(await active()!==true)throw Error('原单已撤销');
      save();
    }
    for(const [i,step] of steps.entries()){
      const k=plan[i],prior=book.completed[i];
      const check=async()=>{
        if(await active()!==true || !equal(k,instance(order,step.action,step.params)))throw Error('原单失效或参数已变 '+k.action);
      };
      await check();
      let observed=await step.lookup(k);
      const matches=o=>o?.status==='found' && step.valid(o.value,k)===true;
      if(prior) {
        await check();
        if(!matches(observed) || !equal(observed.value,prior.value))return result('pending','既有实物无法确认 '+k.action);
        readBack.push(k.action);
      } else {
        const retry=book.started!==null;
        if(!retry && observed?.status!=='absent' && !(step.adopt===true && matches(observed)))
          return result('pending','首次动作前目标端已有记录或缺读数 '+k.action);
        if(observed?.status==='absent' && (!retry || step.retrySafe===true)){
          await check();
          if(!retry){book.started=k;save();}
          await step.invoke(k);
          executed.push(k.action);
          observed=await step.lookup(k);
        } else readBack.push(k.action);
        if(!matches(observed))return result('pending','目标端尚未证实 '+k.action);
        await check();
        const value=normalized(observed.value);
        book.completed.push({key:k,value,digest:digest([k,value])});
        book.started=null;
        book.next=plan[i+1]?.action||null;
        save();
      }
      if(through===k.action && book.next)return result('saved');
    }
    return result('complete');
  };
  try {return await withProjectLock(root,'action:'+key,run);}
  catch(e){if(e.code==='EADDRINUSE')return {state:'busy',file};throw e;}
}
module.exports={instance,advance};
