'use strict';
/**
 * 鲁班锁 · 技能只读分流，按原话和项目核对只读范围，使预演与正式回读共用核对方法。
 */
// 旧入口未命中的请求只可能得到只读说明或按原号回读。这里不产生任务、写稿授权或派发参数。
function skillReadProjection(text,context,requestedTask='') {
  if (/--|[\x00-\x08\x0b-\x1f]/u.test(text)) return null;
  const parts=text.trim().split(/[，,。！？?!；;\n]+/u).map(s=>s.trim()).filter(Boolean);
  const projects=[context.project,...context.aliases];
  if(projects.includes(parts[0]))parts.shift();
  if(!parts.length)return null;
  const limit=s=>/^(?:也|并|请|注意)?(?:别|避免|不要|不得|不要再|不能|严禁|禁止|不)(?:再|重复|重新|再次|执行)?(?:发布|发版|外发|改动|修改|重传|续跑|重跑|部署|提交|落刀|写入|(?:触?碰|访问|操作)(?:真实|线上|生产)(?:环境|系统|数据)|覆盖(?:同事|他人|别人|其他人)的?(?:改动|工作|修改|代码))$/u.test(s);
  // 带项目的同号交接只接受完整的查询分句。项目名、别名和任务号必须唯一且一致。
  const id=/^(?:请)?(?:接手|接续|继续|交接|续接|查询|回读|核对|查看)\s*(?:([\p{L}\d_.-]+?)\s*的\s*)?(?:任务(?:号)?[：:]?\s*)?([a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119})\s*(?:(?:这|原|该)?(?:个)?任务)?(?:的?(?:最终)?(?:状态|回执|结果|终态))?$/u.exec(parts[0]);
  const check=s=>/^(?:请|只|仅|先)?(?:沿|根据|按|从)?(?:原|本|该)?(?:单|任务|工单)?(?:查(?:询|看)?|回读|读回|核对|确认|报告|返回|列出)(?:一下)?(?:原|最终|实际|当前)?(?:发布|发版|任务|派发)?(?:的)?(?:结果|回执|状态|终态|进度)$/u.test(s);
  if(id && (id[1]||/任务/u.test(parts[0])||parts.slice(1).some(check)) && parts.slice(1).every(s=>limit(s)||check(s))) {
    if((id[1]&&!projects.includes(id[1])) || (requestedTask&&requestedTask!==id[2]))return {deny:'交接的项目或原任务号不一致'};
    return {mode:'status',taskId:id[2],steps:['按当前项目与原号回读终态','核对回执归属与缺项'],
      next:'本次查询只返回已有凭据，不认领、不续跑、不重新派发。查询本身不改变原单的授权与待办。'};
  }
  if(requestedTask && parts.some(check) && parts.every(s=>limit(s)||check(s)))
    return {mode:'status',taskId:requestedTask,steps:['读取原任务终态和同号凭据'],next:'仅回读，不推进任务'};
  const body=parts.filter(s=>!limit(s)).join('。');
  if(/(?:黑屏|闪退|报错|异常|失败|故障|卡死|无响应|没反应)/u.test(body)
      &&parts.some(s=>/^(?:请|帮我)?(?:查(?:询|看)?|看看|看)(?:一下)?(?:任务)?(?:进度|状态|结果|回执)$/u.test(s)))
    return {deny:'报障与任务查询请分开处理'};
  if(!body || /(?:执行|写入|提交|上线|打包|上传|外发|推送|部署|热更|开工|动手|开刀|落刀|入库|上架|支付|删(?:除|库)|撤单|取消|回滚|重跑|重试|重传|升号|授权|派发|记住|写稿|补录|发个版|新增|开发|添加|改成|改为|调整|更改|替换|再改|顺便|同时|另外)/u.test(body))return null;
  // 陈述过去已完成的交接不索取新任务，仍交给原有记忆路径。
  const switchWindow=parts.some(s=>/(?:交接|移交|换窗|切换?窗|下一(?:个)?窗口|新窗口|接手)/u.test(s)
    && !/(?:已经?|曾经?|上次|此前|之前|完成|完毕|昨天|上周|刚刚|交接过|交接了)/u.test(s));
  if(switchWindow && /任务|原单|工单|进度|回执|状态|结果|终态/u.test(body)) {
    if(/发布|发版|继续|恢复|修改|修复|[a-zA-Z0-9_]/u.test(body.replace(/(?:发布|发版)(?:已经|刚刚?|曾经|曾|已)?(?:失败|中断|完成|成功|阻断)/gu,'')))return null;
    return {mode:'handover',taskId:requestedTask,steps:['核实当前项目和原任务号','只读回原单进度、终态与未决项'],
      next:requestedTask?'不新建任务或重复执行':'未指定原任务号，请沿原单号查询，不猜测最近一单'};
  }
  if(/发布|发版|继续|接手|续接|恢复|交接|查看任务|查进度|终态|回执|重发|发送|(?:查|看|读)(?:看|询)?(?:任务)?(?:进度|状态|回执|结果)|任务号|修复|(?:请|帮|先|再|直接|给我|把)(?:我|你)?(?:修|改|写)|修改/u.test(body.replace(/(?:已|曾|曾经|试了|先前|之前|此前)(?:经|过|多次|好几次|数次|几次|反复)*修改(?=过|后|。|$)/gu,'')))return null;
  const subject=/(?:应用|客户端|网页|页面|界面|系统|服务|接口|表单|列表|按钮|播放器|组件|模块|功能|数据|流程|面板|[\p{L}]{1,8}页)/u.test(body);
  if(!subject)return null;
  // 核对动词和评价标准须出现在同一个请求分句。偏好、历史及进度陈述不提供指令。
  const requests=parts.filter(s=>!limit(s)).map(s=>s.replace(/^(?:请(?:你|帮我)?|麻烦(?:你|帮我)?|帮我|先|只需|仅需|只|仅|需要)\s*/u,''));
  const verify=requests.some(s=>/^(?:检查|核对|核实|验证|评估|验收|比较|对照).*(?:是否|有没有|符合|满足|一致|达到|差异|达标|通过|结论)/u.test(s));
  if(verify) return {mode:'inspect',steps:['列明对照标准和观察位置','区分实际运行版本、测量结果和缺失证据'],next:'只提供核对方法，尚未实测，不能据此判定通过'};
  const symptom=/(?:异常|失败|出错|报错|黑屏|卡死|无响应|没(?:有)?反应|错乱|覆盖|丢失|重置|不同步|不一致|空白|失效|闪退|无法|不生效)/u.test(body);
  if(symptom && requests.some(s=>/^(?:(?:基于|依据|根据|按照|针对).{1,32})?(?:检查|排查|查明|查清|排障|定位|处理|分析|诊断)/u.test(s)))
    return {mode:'diagnose',steps:['记录复现条件和预期差异','对照既有改动与实际运行路径','区分现象、假设和待补证据'],next:'只列排查步骤，不认定根因，未授权修改或回退'};
  return null;
}

// 只读请求以已分流的工作流为准。取证提示不能把查状态扩成维修或认领。
function skillReadAdvice(projection,plan) {
  const {mode,steps,next}=projection;
  if(mode==='inspect'&&plan.mode==='inspect')return plan;
  const advice={authorize:false,mode,steps,note:next};
  if((mode==='handover'||mode==='status')&&plan.review.ledger.kind==='receipts'){
    // 另有授权的宿主仍可按原回执逐项核对。这里提供观察方法，不下发待执行动作。
    advice.note=next.replace(/。$/u,'')+'。只核实已有存档、认领、核对和签收记录。后续操作须另有原单授权。';
    const {coverage,feedback,ledger}=plan.review;
    const before={...coverage.before};
    for(const k of Object.keys(before)){
      if(!['order','remote'].includes(k))before[k]='核对'+ledger.columns[k]+'是否有同号原始凭据。';
    }
    advice.review={...plan.review,coverage:{...coverage,before},
      feedback:{...feedback,verify:'核对结果和签收记录分开，未取得签收凭据不能报完成。'}};
  }
  return advice;
}

// 只投影同一项目和原任务的实际派发，旧账不补写入口、窗口或宿主。
function skillOrigin(rows,context,taskId) {
  if (!taskId) return;
  const task=rows.filter(r=>r.taskId===taskId && r.project===context.project);
  const begin=task.filter(r=>r.kind==='skill-started');
  const end=task.filter(r=>r.kind==='skill-dispatched');
  if(!begin.length || begin.length!==end.length)return;
  if(begin[0].workflow?.route==='machine-analysis' && end[0].phase!=='analyze')
    return machineOrigin(task,context,begin,end);
  if(begin.length!==1)return;
  return oneOrigin(task,context,begin[0],end[0]);
}

function oneOrigin(task,context,start,done) {
  if (!done.runId || !done.version || !done.action || !['debug','draft'].includes(done.intent)
      || done.machineRoot!==context.machineRoot || done.projectHome!==context.projectHome
      || ['projectHome','machineRoot','request','intent','version'].some(key=>start[key]!==done[key])) return;
  const terminal=task.filter(r=>r.runId===done.runId && ['completed','failed'].includes(r.kind));
  if (terminal.length!==1 || task.indexOf(start)>=task.indexOf(terminal[0]) || task.indexOf(terminal[0])>=task.indexOf(done)
      || terminal[0].machine!==done.action || terminal[0].intentId!==done.intent || terminal[0].exitCode!==done.exitCode
      || (terminal[0].kind==='completed')!==(done.exitCode===0)) return;
  const {version,action,intent,runId,exitCode}=done;
  const caller=done.caller;
  const linked=caller?.source==='environment' && ['workbuddy','codex'].includes(caller.host)
    && /^[a-f0-9]{64}$/.test(caller.windowDigest) && require('node:util').isDeepStrictEqual(start.caller,caller);
  return {version,action,intent,runId,exitCode,...(linked?{caller:{source:'environment',host:caller.host,windowDigest:caller.windowDigest}}:{})};
}

// 同一机器目标按原话重复研判。只在各轮均有唯一派发、读数、终态且互不交错时返回末轮。
function machineOrigin(task,context,begin,end) {
  const request=begin[0].request;
  if(typeof request!=='string')return;
  const file=require('./tenonrail-task-baseline.cjs').machineTarget(request)?.file;
  const digest=require('node:crypto').createHash('sha256').update(request||'').digest('hex');
  let originals;
  try {originals=require('../tenonrail-intent-map.cjs').revisions(begin[0],{rows:task});}catch{return;}
  if(!file || originals.length!==1 || originals[0].original!==request ||
      originals[0].version!==begin[0].intentVersion || originals[0].effective!==request)return;
  const byRun=new Map(),index=new Map();
  for(const [i,row] of task.entries()){
    index.set(row,i);
    if(!row.runId)continue;
    if(!byRun.has(row.runId))byRun.set(row.runId,[]);
    byRun.get(row.runId).push(row);
  }
  const history=require('./tenonrail-console-bus.cjs').draftHistory(context.project,begin[0].taskId,task);
  if(!history)return;
  const seen=new Set(),attempts=[];
  let last;
  for(const [i,start] of begin.entries()){
    const done=end[i],id=done.runId;
    if(!id || seen.has(id) || (i && index.get(start)<=index.get(end[i-1])) ||
       done.phase!=='machine-analysis' || done.delivered!==false || [start,done].some(r=>
         r.intent!=='draft' || r.request!==request || r.requestDigest!==digest ||
         r.intentVersion!==begin[0].intentVersion || r.workflow?.route!=='machine-analysis' ||
         r.workflow.files?.length!==1 || r.workflow.files[0]!==file))return;
    const run=byRun.get(id);
    const sequence=run.filter(r=>['dry','task-readings','completed','failed','unconfirmed','preview'].includes(r.kind));
    const [dry,source,exit]=sequence;
    if(sequence.length!==3 || dry.kind!=='dry' || dry.decisionFormat!==2 || source.kind!=='task-readings' ||
       index.get(dry)<=index.get(start) || index.get(exit)>=index.get(done) ||
       sequence.some(r=>r.intentId!=='draft'||r.actor!=='console'||r.machine!==done.action) ||
       source.readings?.machineAnalysis?.file!==file || source.readings.machineAnalysis.delivered!==false ||
       source.readings.exitCode!==done.exitCode)return;
    last=oneOrigin([start,...sequence,done],context,start,done);
    if(!last)return;
    seen.add(id);
    const attempt={runId:id,exitCode:done.exitCode};
    if(exit.resultVersion===3 || dry.adoptionFormat===1 && (done.exitCode===0 || source.readings.firstCandidate)) {
      let result;
      try{result=history.result(id);}catch{return;}
      if(result?.format!==3 || result.sha256!==exit.resultDigest ||
        result.scope.taskId!==done.taskId || result.scope.project!==context.project ||
        result.scope.decision.intentVersion!==start.intentVersion || result.exitCode!==done.exitCode)return;
      attempt.resultDigest=result.sha256;
      attempt.decision=result.scope.decision;
      attempt.adoption=result.adoption;
      attempt.behavior=result.behavior;
    }
    attempts.push(attempt);
  }
  return {...last,attempts,current:history.current};
}

// 后台压测记在中控派发账。只读出明确任务的进程记录，不把退出码等同于实物验收。
// 同一任务允许多轮，按派发分别返回。前台复算和短验不能把后台失败覆盖为通过。
function pressureCheckpoint(book,project,taskId){
  if(!project||!taskId)return null;
  const planned=book.rows.filter(r=>r.kind==='planned'&&r.intentId==='pressure'&&
    r.project===project&&r.taskId===taskId);
  if(!planned.length)return null;
  const invalid=()=>({ok:false,kind:'refused',why:'压测派发记录不完整或有冲突，无法核对原号'});
  if(book.readError||book.damagedLines.length)return invalid();
  const byRun=new Map(planned.map(p=>[p.runId,[]]));
  for(const row of book.rows){
    if(['planned','running','failed','completed','dry'].includes(row.kind))byRun.get(row.runId)?.push(row);
  }
  const stages={planned:'已登记，待核启动',running:'已启动，尚无终态回执',
    failed:'后台压测未通过',completed:'后台进程正常退出，验收需另核'};
  const runs=[];
  for(const p of planned){
    const chain=byRun.get(p.runId);
    if(!/^console-\d+-[a-f0-9]{12}$/.test(p.runId)||p.command!=='scripts/tenonrail-red-lab.cjs'||
       (p.orderHash!==undefined&&!/^[a-f0-9]{64}$/.test(p.orderHash)))return invalid();
    if(!/^planned(?:,running(?:,completed|,failed)?|,failed)?$/.test(chain.map(r=>r.kind).join(',')))return invalid();
    for(const [i,row] of chain.entries()){
      if(row.project!==project||row.taskId!==taskId||row.intentId!=='pressure'||row.actor!=='console'||
        row.machine!=='tenonrail-red-lab'||!Number.isFinite(Date.parse(row.at))||
        (i&&Date.parse(row.at)<Date.parse(chain[i-1].at)))return invalid();
      const terminal=['failed','completed'].includes(row.kind);
      if(terminal?(!Number.isInteger(row.exitCode)||(row.kind==='completed')!==(row.exitCode===0)):row.exitCode!=null)
        return invalid();
      if(row.kind==='running'&&(!Number.isSafeInteger(row.pid)||row.pid<1))return invalid();
      if(i===2&&row.pid!==chain[1].pid)return invalid();
    }
    const {at,kind,exitCode}=chain.at(-1);
    runs.push({runId:p.runId,at,kind,stage:stages[kind],exitCode:exitCode??null});
  }
  const checkpoint={project,taskId,what:'后台压测',next:'以各派发原始回执核对实物，不重发。',
    ...(runs.length===1?runs[0]:{stage:'同一任务有多次派发，分轮核对'}),runs};
  return {ok:true,kind:'checkpoint',checkpoint,canResume:false,authorize:false,readOnly:true,checked:false};
}

module.exports={skillOrigin,skillReadProjection,skillReadAdvice,pressureCheckpoint};
