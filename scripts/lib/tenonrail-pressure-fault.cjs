'use strict';
/**
 * 鲁班锁 · 压测故障分流。只由固定批次的宿主报告故障，失败材料不作计分凭据。
 * 正常批次按试次分组。整批不能交接时，只派查缺失阶段，禁止触发写入和模型重跑。
 */
const crypto=require('node:crypto');
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const routes={
  environment:['执行环境','regression/lib/pressure-lab.cjs','以相同执行端复查资源、超时和进程退出码'],
  scoring:['判分器','regression/lib/pressure-observer.cjs','在旧原件上独立复算判定，对照已知正反样本'],
  evidence:['采集与存证','regression/lib/pressure-proof.cjs','对照冻结清单及事件顺序，在首个缺段处续查'],
  handoff:['交接','scripts/lib/tenonrail-evolution-pressure.cjs','接回原批，按原件核对两册和中控，禁止再跑模型'],
  behavior:['行为未达标','scripts/lib/tenonrail-draft-stage-guide.cjs','重放首个偏离点，核验原变更、合法操作和撤销修改的反例']
};
function classify(result){
  if(result.state!=='missing')throw Error('只有中断或缺证可以分诊');
  const fault=result.fault;
  if(!fault)return 'evidence';
  const expected=require('../../regression/lib/pressure-observer.cjs').failure(fault.node,fault.code);
  if(!require('node:util').isDeepStrictEqual(fault,expected))throw Error('故障来源与类别不一致');
  return expected.type;
}
function groups(source){
  const found=new Map();
  for(const g of source.groups){
    const type=g.key==='unrun'?'evidence':Object.hasOwn(routes,g.key)?g.key:'behavior';
    const [reason,owner,check]=routes[type];
    const row=found.get(type)||{type,reason,owner,check,trials:[],signals:[]};
    row.trials=[...new Set([...row.trials,...g.trials])];
    row.signals.push(g.key);
    found.set(type,row);
  }
  return [...found.values()];
}
// 只有从进化机当前 session 取得的回调会走到这里，手工提交的目录不产生故障任务。
function report(db,deliver,link,context,cause){
  const {node,tag='',binding:origin='',consoleRunId=''}=context,project=db.project;
  if(!Object.hasOwn(routes,node)||node==='behavior'||link.project!==project||
    (tag&&!/^tr-(?:pilot|lab)-[a-zA-Z0-9]{6}$/.test(tag))||(origin&&!/^[a-f0-9]{64}$/.test(origin))||
    (!origin&&!consoleRunId&&!tag))throw Error('压测派查缺同项目的批次或运行号');
  const binding=hash([project,tag,origin||consoleRunId,link.taskId,link.previous,node]);
  const taskId=link.taskId||'pressure-'+hash([project,tag,origin||consoleRunId]).slice(0,24);
  const old=db.rows('evolution').find(r=>r.binding===binding&&r.project===project);
  if(old)return deliver(db,old);
  const [reason,owner,check]=routes[node];
  const sourceRunId='pressure-'+binding;
  const row={project,binding,sourceRunId,taskId,tag,fingerprint:taskId,runId:'evo-'+sourceRunId,
    action:'investigate',kind:'workflow-evolution',actor:'tenonrail-evolution-machine',stage:'pressure',
    owner,reason,at:new Date().toISOString(),mode:'diagnostic',verified:false,origin,consoleRunId,
    fault:{node,errorHash:hash([cause.name,cause.code||null,cause.message])},
    work:{check,automaticProductWrite:false,allowRerun:false},text:'压测'+reason+'异常。'+check+'。本条仅派查，不计入模型成绩。'};
  return deliver(db,row);
}
module.exports={classify,groups,report};
