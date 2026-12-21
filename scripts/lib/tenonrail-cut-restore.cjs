'use strict';
/**
 * 鲁班锁 · 失败落刀局部恢复，复核原派发和唯一字面替换，只发布原任务未入库片段的逆向差异。
 * 仅供持有任务锁的走链机使用。恢复完毕仍保留原执行失败，不能代替正向验收或发版。
 */
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const reversal=require('./tenonrail-cut-reversal.cjs');
const batch=require('./tenonrail-knife-batch.cjs');
const boundary=require('./tenonrail-intent-boundary.cjs');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

function pending(st) {
  const last=st.history?.at(-1);
  if(st.pos!=='draft' || st.dispatching || st.pendingReview || last?.act!=='failed' ||
     last.hop!=='draft->cut' || !(last.code>0))return null;
  const receipt=last.reversal;
  return ['authorized','resuming','restored'].includes(receipt?.state) && receipt.parent &&
    receipt.digest && receipt.version && receipt.writes?.length ? receipt : null;
}

function checkParent(key,saved) {
  const ctx=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
  const issued=require('./tenonrail-console-gate.cjs').verifyAction(root,'tenonrail-chain-run',ctx.args);
  if(!issued.ok || ctx.taskId!==key.taskId || !ctx.args.some(a=>a==='--run' || a==='--finish') ||
      ctx.args.some(a=>['--status','--reset','--self-check','--dry-run'].includes(a)))
    throw Error('恢复需要中控同任务的走链派发');
  const log=require('./tenonrail-console-bus.cjs').inspect();
  if(log.readError || log.damagedLines.length)throw Error('原派发账不完整');
  const rows=log.rows.filter(r=>r.taskId===key.taskId && r.project===key.project);
  const own=r=>r.intentId==='chain' && r.machine==='tenonrail-chain-run' && r.kind==='dry';
  const parent=rows.filter(r=>r.runId===saved.parent && own(r));
  const child=rows.find(r=>r.runId===saved.runId && r.intentId==='cut' && r.kind==='dry');
  const active=rows.filter(r=>r.runId===issued.runId && r.intentId==='chain');
  if(parent.length!==1 || !child || rows.indexOf(parent[0])>=rows.indexOf(child) ||
     active.length!==1 || !own(active[0]) || rows.findLast(own)!==active[0])
    throw Error('缺原走链派发或当前执行已失效');
}

function authorized(key,saved,home) {
  checkParent(key,saved);
  if(boundary.registered(key.project)!==home)throw Error('恢复期间项目根变化');
  const result=reversal.afterFailure(key,saved.runId,saved);
  if(!['authorized','resuming','restored'].includes(result?.state) || result.digest!==saved.digest)
    throw Error(result?.why || '原单未授权或恢复范围已失效');
  if(saved.state==='restored' && (result.state!=='restored' || saved.batch!==result.batch))
    throw Error('旧恢复实物发生变化，不重复执行');
  return result;
}

function publish(key,saved,home) {
  const initial=authorized(key,saved,home);
  if(initial.state==='restored')return initial;
  const {pieces}=reversal.inspectTask(key,saved);
  const section=require('./tenonrail-draft-route.cjs').replacementSection(pieces.map(p=>p.change));
  const md=['状态：已开刀','本刀产品文件清单：'+initial.files.join('、'),section].join('\n');
  const knife=require('./tenonrail-knife-machine.cjs');
  const {files,expected,steps}=knife.prepareRestoration(md,home);
  const grant={kind:'verified-reversal',project:key.project,taskId:key.taskId,runId:saved.runId,
    digest:saved.digest,batch:pieces[0].batch};
  const identity=batch.identityOf(grant,md);
  if(initial.state==='resuming')batch.position(home,steps,identity);
  else if(!same(initial.writes,expected))throw Error('复审与恢复步骤不符');
  const confirm=()=>{
    if(!same(authorized(key,saved,home),initial))throw Error('准备期间派发或恢复依据变化');
  };
  // 使用同一落刀批次和恢复协议。禁止调用会额外升壳、入库或发版的正向收尾。
  const tx=batch.publish(home,steps,expected,files,identity,confirm);
  const result=authorized(key,saved,home);
  if(result.state!=='restored' || result.batch!==tx.id)throw Error('恢复后缺同一批次实物回执');
  return result;
}

async function settle(st) {
  const saved=pending(st);
  if(!saved)throw Error('无可复核的失败落刀');
  const key={project:st.project,taskId:st.taskId};
  const home=boundary.registered(key.project);
  const done=await require('./tenonrail-deploy-state.cjs').withProjectLock(home,'knife-apply',()=>publish(key,saved,home));
  return {...done,parent:saved.parent};
}

function selfCheck() {
  const checks=[];
  const pass=(name,ok)=>checks.push({name,ok:!!ok});
  const base={parent:'p',runId:'child',state:'authorized',version:'v',digest:'d',writes:[{}]};
  const test=(patch={},rest={})=>pending({pos:'draft',history:[
    {act:'failed',code:3,hop:'draft->cut',reversal:{...base,...patch}}],...rest});
  pass('按失败派发识别待恢复和完成回执',test() && test({state:'restored'}));
  pass('仅取证、缺父派发、在途和发版状态均不能执行',!test({state:'evidence-only'}) &&
    !test({parent:''}) && !test({},{dispatching:{}}) && !test({},{pos:'release'}));
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={pending,settle,selfCheck};
