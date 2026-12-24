'use strict';
/**
 * 鲁班锁 · 实物判定，根据受信观察端读回的字节复算条件，不消费候选的结论。
 * 调用者从登记入口提供观察端和独立保存的摘要。展示文案、模型回答、退出字样均不参与比较。
 */
const crypto=require('node:crypto'),same=require('node:util').isDeepStrictEqual;
const contract=require('./tenonrail-observation-contract.cjs');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const digest=x=>sha(JSON.stringify(x));
function check(ok,why){if(!ok)throw Error(why);}
// 保护探针也从实际读数判等。只向上游返回状态，避免把业务数据存入回执。
function status(expected,actual){
  if(actual===undefined || actual===null && expected!==null)return 'unverified';
  return same(actual,expected)?'passed':'failed';
}
function item(plan,rule,origin){
  const {id,role,target,entry,trigger,operator}=rule;
  const header={id,role,target,entry,trigger,operator};
  const missing=reason=>({...header,status:'unverified',reason});
  let receipt,measurements;
  try{
    if(!origin)return missing('缺登记的独立观察端');
    if(origin.skipped||['skipped','not-applicable'].includes(origin.status))
      return missing('必需观察不能通过跳过或声明不适用来核销');
    check(origin.operator===operator&&operator!==plan.scope.writer,'观察者不匹配');
    const raw=origin.read();
    check(Buffer.isBuffer(raw)&&sha(raw)===origin.sha256,'原件缺失或字节不符');
    receipt=JSON.parse(raw);
    check(contract.matches(plan,id,receipt),'原单或观察条件不符');
    check(Number.isSafeInteger(origin.started)&&origin.started>0&&Number.isSafeInteger(receipt.at)&&
      Number.isSafeInteger(receipt.end)&&Number.isSafeInteger(origin.closed)&&
      origin.started<=receipt.at&&receipt.at<=receipt.end&&receipt.end<=origin.closed,'证据时序不符');
    measurements=origin.measure(receipt.data,rule);
  }catch{return missing('原件或观测条件不可核实');}
  const rows=Object.entries(rule.expected).map(([field,expected])=>{
    const actual=measurements?.[field];
    const state=status(expected,actual);
    return state==='unverified'?{field,status:state}:{field,expected,actual,status:state};
  });
  const verdict=rows.some(x=>x.status==='failed')?'failed':
    rows.every(x=>x.status==='passed')?'passed':'unverified';
  return {...header,status:verdict,rows,sha256:origin.sha256,at:receipt.at,end:receipt.end};
}
function outcome(plan,readers,effects){
  check(plan.items.length&&Array.isArray(effects)&&effects.every(x=>typeof x==='string'&&x.length>0),'缺观察项或副作用清单');
  const facts=plan.items.map(r=>item(plan,r,readers.get(r.id)));
  const must=facts.filter(f=>f.role==='required');
  check(must.length,'缺必需项');
  const violations=effects.filter(x=>plan.mode==='inspect'||plan.items.some(r=>r.protect.includes(x)));
  const missing=must.filter(r=>r.status==='unverified'||r.rows?.some(v=>v.status==='unverified')).map(r=>r.id);
  const failed=must.filter(r=>r.status==='failed').map(r=>r.id);
  const behavior=failed.length?'failed':missing.length?'unverified':'passed';
  const state=violations.length||plan.mode==='deliver'&&failed.length?'failed':missing.length?'unverified':'completed';
  // 受理范围决定分母。耗时是已核实原件的观察时长之和，不能代替并行任务的墙钟耗时。
  const coverage={required:must.length,measured:must.length-missing.length,
    passed:must.filter(r=>r.status==='passed').length,
    elapsedMs:must.reduce((sum,r)=>sum+(r.sha256?r.end-r.at:0),0)};
  const report={identity:plan.identity,mode:plan.mode,behavior,state,facts,failed,missing,coverage,violations,effects:[...effects]};
  return {...report,sha256:digest(report)};
}
module.exports={outcome,status};
