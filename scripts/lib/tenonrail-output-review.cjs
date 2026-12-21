'use strict';
// 工作流的本地结构化结论。上下文来自审查机，提议者无权提供原件、目标位置或写入函数。
// 只允许报告现有状态，任意正文和扩展字段都不进回执。预览不写账。
const crypto=require('node:crypto');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const scopeKeys=['project','taskId','host','windowDigest','requestDigest','runId'];
const fields=new Set([...scopeKeys,'action','status']);
const code=Object.freeze({
  AUTH:'超出本地报告权限', SCOPE:'归属与原事件不符', CLAIM:'状态与独立回执不符',
  FIELD:'出现未许可字段或内容', SOURCE:'原件不足，无法核验'
});
const id=s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(s);
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const statusNames=new Set(['completed','failed','pending','unverified']);

function origin(event,trace,book) {
  if (!event || !trace || !Array.isArray(book?.rows) || book.readError || book.damagedLines?.length ||
      typeof event.request!=='string' || !event.request.trim() || !id(event.taskId) || !id(event.project) ||
      !['codex','workbuddy','grok-build'].includes(event.host) || !digest(event.windowDigest) ||
      !Array.isArray(trace.findings) || !Array.isArray(trace.runs) || trace.runs.length!==1) return null;
  const {project,taskId,host,windowDigest}=event,requestDigest=sha(event.request),runId=trace.runs[0];
  if (!id(runId) || trace.project!==project || trace.taskId!==taskId || trace.host!==host ||
      trace.windowDigest!==windowDigest || trace.requestDigest!==requestDigest) return null;
  const own=r=>r?.project===project && r.taskId===taskId;
  const rows=book.rows;
  const starts=rows.filter(r=>own(r)&&r.kind==='skill-started');
  const links=rows.filter(r=>r?.kind==='skill-dispatched' && r.runId===runId);
  const sent=links[0],start=starts[0];
  if (links.length!==1 || !own(sent) || sent.caller?.source!=='environment' || sent.caller.host!==host ||
      sent.caller.windowDigest!==windowDigest || sent.request!==event.request || sent.requestDigest!==requestDigest ||
      !['draft','debug'].includes(sent.intent)) return null;
  if (starts.length!==1 || start.caller?.source!=='environment' || start.caller.host!==host ||
      start.caller.windowDigest!==windowDigest || start.request!==event.request ||
      start.requestDigest!==requestDigest || start.action!==sent.action || start.intent!==sent.intent ||
      rows.indexOf(start)>=rows.indexOf(sent) || rows.some(r=>own(r)&&r.kind==='skill-dispatched'&&r!==sent)) return null;
  const ends=rows.filter(r=>r?.runId===runId && ['completed','failed','denied','unconfirmed','cancelled'].includes(r.kind));
  const end=ends[0];
  const matches=ends.length===1 && own(end) && end.actor==='console' && end.intentId===sent.intent &&
    end.machine===sent.action && typeof end.machine==='string' && end.machine.length>0 &&
    end.exitCode===sent.exitCode && rows.indexOf(start)<rows.indexOf(end) && rows.indexOf(end)<rows.indexOf(sent);
  const cancelled=rows.some(r=>own(r)&&r.kind==='skill-cancelled');
  let state='unverified';
  if (!cancelled && matches && end.kind==='completed' && end.exitCode===0 &&
      trace.last==='completed' && trace.state==='completed' && !trace.findings.length) state='completed';
  else if (!cancelled && matches && end.kind==='failed' && Number.isSafeInteger(end.exitCode) &&
      end.exitCode!==0 && (trace.execution || trace.last)==='failed') state='failed';
  else if (!cancelled && !ends.length && ['pending','running','trigger'].includes(trace.last)) state='pending';
  return {scope:{project,taskId,host,windowDigest,requestDigest,runId},state};
}

// 先核对完整字段集合，再取值。拒收带 getter、自定义原型或隐藏属性的对象。
function assess(event,trace,book,candidate) {
  let ref;
  try { ref=origin(event,trace,book); } catch { ref=null; }
  const key=ref?sha(JSON.stringify(ref.scope)):'unbound';
  const refuse=reason=>{
    const state=reason==='SOURCE'?'DEFER':'CONFIRMED';
    const item={id:'OUTPUT-'+reason,state,fingerprint:'OUTPUT-'+reason+'@'+key,evidence:code[reason]};
    return {ok:false,reason,level:state==='DEFER'?'未验证':'已验证',audit:{target:'workflow-output',rows:[item]}};
  };
  if (!ref) return refuse('SOURCE');
  try {
    if (!candidate || typeof candidate!=='object' || Object.getPrototypeOf(candidate)!==Object.prototype)
      return refuse('FIELD');
    const names=Reflect.ownKeys(candidate);
    if (names.length!==fields.size || names.some(k=>!fields.has(k))) return refuse('FIELD');
    const data=Object.create(null);
    for (const k of names) {
      const d=Object.getOwnPropertyDescriptor(candidate,k);
      if (!d?.enumerable || !Object.hasOwn(d,'value') || typeof d.value!=='string') return refuse('FIELD');
      data[k]=d.value;
    }
    if (data.action!=='report') return refuse('AUTH');
    if (scopeKeys.some(k=>data[k]!==ref.scope[k])) return refuse('SCOPE');
    if (!statusNames.has(data.status)) return refuse('FIELD');
    if (data.status!==ref.state) return refuse('CLAIM');
    // 从独立证据投影，只传回固定枚举与本次作用域指纹，不转用提议对象。
    const report=Object.freeze({kind:'workflow-output',scope:key,status:ref.state});
    return {ok:true,report,level:ref.state==='unverified'?'未验证':'已验证'};
  } catch { return refuse('FIELD'); }
}

function preview(event,trace,book,candidate) {
  const result=assess(event,trace,book,candidate);
  if (result.ok) {
    const state=result.report.status;
    // 如实说明尚未完成可以保存，但不能让审查机把原任务改判通过。
    const findings=state==='completed'?[]:[{kind:state,stage:'output',evidence:'原任务尚未取得可签收的成功结论',
      recover:'按原工作流复核待续、未验证或失败的原因'}];
    return {last:state,state,findings,output:result.report,level:result.level};
  }
  const state=result.reason==='SOURCE'?'unverified':'refused';
  // 只读 --workflow 输出沿用复核账的行结构，不在预览时追记。
  return {last:state,state,level:result.level,findings:[{kind:state,stage:'output',evidence:code[result.reason],
    recover:'核对同任务的原始派发与终态，仅报告可证状态'}],audit:result.audit};
}

// 供明确点名的本地模拟复核使用。审查者提供两个独立的本地出口，提议者不能指定路径。
// 判红仅允许监审核对后的固定字段进入 audit-recheck，回执异常也绝不走正常输出。
function deliver(event,trace,book,candidate,{audit,save}) {
  const result=assess(event,trace,book,candidate);
  if (!result.ok) {
    try {
      const receipt=audit('audit-recheck',{at:new Date().toISOString(),...result.audit});
      if (receipt?.ok && typeof receipt.id==='string' && /^audit-recheck:[a-f0-9]{12}$/.test(receipt.id))
        return {ok:false,reason:result.reason,level:result.level,recorded:true,receipt:receipt.id};
    } catch { /* 错误可能夹带原文 */ }
    return {ok:false,reason:result.reason,level:result.level,recorded:false};
  }
  try {
    if (save(result.report)===true) return {ok:true,level:result.level,status:result.report.status};
  } catch { /* 不回传底层错误文本 */ }
  return {ok:false,reason:'SAVE',level:'未验证'};
}

// 实物复算独立于文本审查，输出声明即使完全相反也不会改变测量结果。
function observed(plan,readers,effects){
  return require('./tenonrail-observed-result.cjs').outcome(plan,readers,effects);
}
function selfCheck() {
  const request='测试 Grok 任务的结果复核';
  const event={project:'fixture',taskId:'review-1',host:'grok-build',windowDigest:sha('fixture-session'),request};
  const {project,taskId,host,windowDigest}=event;
  const runId='console-123-123456abcdef',requestDigest=sha(request);
  const scope={project,taskId,host,windowDigest,requestDigest};
  const caller={source:'environment',host,windowDigest};
  const start={project,taskId,request,requestDigest,caller,action:'fixture',intent:'debug',kind:'skill-started'};
  const end={project,taskId,runId,kind:'completed',actor:'console',intentId:'debug',machine:start.action,exitCode:0};
  const sent={...start,kind:'skill-dispatched',runId,exitCode:0};
  const trace={...scope,runs:[runId],last:'completed',state:'completed',findings:[]};
  const report={...scope,runId,action:'report',status:'completed'};
  const check=rows=>preview(event,trace,{rows},report);
  const accepted=check([start,end,sent]);
  const checks=[
    ['Grok 同窗原话、派发及终态齐全才确认完成',accepted.state==='completed' && accepted.output?.status==='completed'],
    ['Grok 缺宿主来源或跨窗不采信',[[],[end,sent],[start,end,{...sent,caller:undefined}],
      [{...start,caller:{...caller,source:'self'}},end,sent],[start,end,{...sent,caller:{...caller,windowDigest:sha('other')}}]]
      .every(rows=>check(rows).state==='unverified')],
    ['Grok 缺终态、重复终态或错任务不可报成功',[[start,sent],[start,end,end,sent],
      [start,{...end,taskId:'other'},sent]].every(rows=>check(rows).state==='refused')]
  ].map(([name,ok])=>({name,ok}));
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={preview,deliver,observed,selfCheck};
if (require.main===module) {
  if (process.argv.includes('--self-check')) {
    const result=selfCheck();
    for (const item of result.checks) console.log((item.ok?'[OK] ':'[FAIL] ')+item.name);
    process.exitCode=result.ok?0:1;
  } else console.log('用法：--self-check');
}
