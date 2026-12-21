'use strict';
// 发版记录和中控派发独立取证。联网、重跑、读取宿主配置及回写历史均不在此入口。
const fs=require('node:fs'),path=require('node:path');
const hash=v=>require('node:crypto').createHash('sha256').update(JSON.stringify(v)).digest('hex');
const eq=require('node:util').isDeepStrictEqual;
const each=rows=>[...new Set(rows)];
const one=a=>a.length===1?a[0]:null;
const full=v=>typeof v==='string' && /^[a-f0-9]{40}$/.test(v);
const valid=n=>Number.isSafeInteger(n) && n>=0;
const rate=(n,d,missing=0)=>({n,d,missing,rate:d?n/d:null});
const byTime=(a,b)=>Date.parse(a.at)-Date.parse(b.at);
const ARCHIVE='docs/plan-exec/发布记录/deploy-runs.jsonl';
const ROOT=path.resolve(__dirname,'../..');
// 两张原样本按原派发固定。795/796 各自只在样本内部出现一次。
const cases=[
  ['home-return-1213-web','console-1797155277311-4374f642eb7b'],
  ['home-warm-1213-web','console-1797160186193-79d89b72a33b'],
  ['home-pool-1213-web','console-1797165585920-f9c72f7194f7'],
  ['store-tenonrail-1213-2209','console-1797170975026-44d464980752'],
  ['player-web-1214-rise','console-1797233498245-c70146210862'],
  ['player-rise-1215-whole','console-1797276103831-5fa844c93cb7'],
  ['status-contrast-1215','console-1797311766649-9cdd663e690b'],
  ['home-night-1215','console-1797320648221-336efc5c7e6b']
];
function selected(archive,{sample,project,taskId,runId}) {
  if (!project) throw Error('需要指定项目');
  if (['initial','795-799'].includes(sample)) {
    if (project!=='your-project' || taskId || runId) throw Error('历史样本必须整组核算，拒绝更换项目、任务和派发');
    return sample==='initial'?cases.slice(0,5):cases.slice(3);
  }
  if (sample!=='release' || !runId && !taskId) throw Error('请按项目和任务或原派发查发版读数');
  const list=new Map();
  for (const r of archive) if (r.project===project && r.taskId && r.consoleRunId
      && (!taskId || taskId===r.taskId) && (!runId || runId===r.consoleRunId)) list.set(r.consoleRunId,r.taskId);
  if (!list.size) throw Error('没有同项目同派发的已归档记录');
  return [...list].map(([id,t])=>[t,id]);
}

function checkedHandoff(root,from,next,last,order) {
  if (!order?.preset || from.preset!==next.preset || (order.preset==='store')!==from.steps.some(s=>s.id==='apk_build') || !/^[\w-]+$/.test(from.runId)) return null;
  try {
    const {gitAt}=require('./tenonrail-project-git.cjs');
    const before=(a,b)=>full(a)&&full(b)&&gitAt(root,['merge-base','--is-ancestor',a,b]).status===0;
    const dir=path.join(root,'.tenonrail','release-repairs',from.runId);
    if (path.relative(dir,fs.realpathSync(dir))) return null;
    const h=require('../tenonrail-evolution-rhythm.cjs').checkedHandoff(dir,{
      runId:from.runId,consoleRunId:from.consoleRunId,taskId:from.taskId,project:from.project,preset:order.preset,
      productHead:from.shipIdentity.productHead,originalSnapshot:from.shipIdentity.snapshotHead},null,before);
    if (!h || h.anchor!==order.anchor || order.snapshot!==h.originalSnapshot || order.productHead!==h.productHead
        || !h.groups.every(g=>last.steps.some(s=>s.id===g.step && s.status==='ok') && order.groups.some(o=>o.key===g.key))
        || (h.productRepair?.productHead || h.productHead)!==next.shipIdentity.productHead
        || !before(h.machineHead,next.shipIdentity.snapshotHead)) return null;
    const file=path.join(dir,'verified.json'),stat=fs.lstatSync(file),id=last.shipIdentity;
    if (!stat.isFile() || stat.nlink!==1 || stat.size>1024*1024 || !last.ok || !/^\d+$/.test(id.onlineRevision)) return null;
    const proof=JSON.parse(fs.readFileSync(file,'utf8'));
    if (!eq(proof,{originalRun:from.runId,successor:last.runId,consoleRunId:from.consoleRunId,
      handoffDigest:h.digest,taskId:h.taskId,...(h.productRepair?{productRepair:h.productRepair}:{}),
      productHead:id.productHead,repairHead:h.machineHead,snapshotHead:id.snapshotHead,onlineRevision:id.onlineRevision})) return null;
    return {handoff:h.digest,verified:hash(proof),writer:h.productRepair?.childRunId || null};
  } catch { return null; }
}

function collect(opts) {
  const {gitAt}=require('./tenonrail-project-git.cjs');
  const bus=require('./tenonrail-console-bus.cjs');
  const source=gitAt(ROOT,['show','HEAD:'+ARCHIVE]), book=bus.inspect();
  if (source.status!==0 || book.readError || book.damagedLines.length) throw Error('无法核对原发布归档或派发账');
  const archive=source.stdout.trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s));
  const rows=book.rows, readings=require('./tenonrail-task-readings.cjs');
  if (opts.sample==='debug') return debugTask(opts,rows,readings);
  const items=selected(archive,opts).map(([taskId,runId])=>{
    const rounds=archive.filter(a=>a.consoleRunId===runId).sort(byTime);
    const profile=readings.releaseReadings(runId);
    const own=rows.filter(s=>s.runId===runId);
    const pairs=rounds.map((from,i)=>{
      if (from.ok || !rounds[i+1]) return null;
      const order=one(own.filter(s=>s.kind==='release-repair-assigned' && s.roundId===from.runId
        && s.actor==='tenonrail-evolution-machine' && s.project===opts.project && s.taskId===taskId));
      return checkedHandoff(ROOT,from,rounds[i+1],rounds.at(-1),order);
    });
    return score({project:opts.project,taskId,runId},profile,rounds,own,pairs);
  });
  return summarize(items);
}


function started(runId) {
  const match=/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z-\d+$/.exec(runId);
  return match?Date.parse(match[1]+'T'+match[2]+':'+match[3]+':'+match[4]+'.'+match[5]+'Z'):NaN;
}
function union(intervals) {
  let total=0,end=-Infinity;
  for (const [a,b] of [...intervals].sort((a,b)=>a[0]-b[0])) {
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || b<a) throw Error('时间范围不完整');
    total+=Math.max(0,b-Math.max(a,end));
    end=Math.max(end,b);
  }
  return total;
}
// 只从已核对的独立任务与轮次挑样本。并列取输入中首个，出错轮全部保留。
// 全程、步骤累计与一次返工分别比较。末轮失败无下轮凭据，返工时长保留缺证。
function worstSamples(items) {
  const max=(prev,row,key)=>valid(row[key]) && (!prev || row[key]>prev[key]) ? row : prev;
  const errors=[];
  let slowestTask=null,slowestRound=null,slowestRework=null;
  for (const t of items) {
    const id={project:t.project,taskId:t.taskId,runId:t.runId};
    slowestTask=max(slowestTask,{...id,wallMs:t.wallMs},'wallMs');
    const rounds=t.rounds || t.attempts.map(a=>({roundId:a.id,ok:a.ok,stepMs:a.ms,at:t.to,exitCode:t.exitCode}));
    for (const [i,r] of rounds.entries()) {
      const sample={...id,roundId:r.roundId,at:r.at??null,ok:r.ok,stepMs:valid(r.stepMs)?r.stepMs:null};
      slowestRound=max(slowestRound,sample,'stepMs');
      if (r.ok && !r.errors?.length) continue;
      const next=!r.ok && rounds[i+1];
      const gap=next ? started(next.roundId)-Date.parse(r.at) : null;
      const betweenMs=valid(gap)?gap:null;
      const total=valid(r.stepMs) && betweenMs!==null ? r.stepMs+betweenMs : null;
      const failure={...sample,errors:[...(r.errors||[])],exitCode:r.exitCode??null,
        nextRoundId:next?.roundId??null,betweenMs,trackedMs:valid(total)?total:null};
      errors.push(failure);
      slowestRework=max(slowestRework,failure,'trackedMs');
    }
  }
  return {slowestTask,slowestRound,slowestRework,errors};
}

// 失败轮 total_ms 只含步骤运行之和。轮间按两端有凭据的时间计，不能把未归因间隔说成纯等待。
function rework(rounds,stages,repairs,id) {
  const elapsed=rounds.filter(r=>!r.ok).reduce((n,r)=>n+r.stepMs,0);
  const known=stages.filter(s=>s.supervised || s.role).map(s=>[Date.parse(s.from),Date.parse(s.to)]);
  const phases={repair:[],recheck:[],pending:[],gaps:[]};
  const add=(p,a,b)=>{if(b>a) phases[p].push([a,b]);};
  for (const [i,row] of rounds.entries()) {
    if (row.ok || !rounds[i+1]) continue;
    const a=Date.parse(row.at), b=started(rounds[i+1].roundId), item=repairs.find(r=>r.roundId===row.roundId);
    if (!item) {add('gaps',a,b);continue;}
    const issue=Date.parse(item.assignedAt), resume=Date.parse(item.resumeAt), done=Date.parse(item.writerEnd);
    if (!(a<=issue && issue<=done && done<=resume && resume<=b)) {add('gaps',a,b);continue;}
    add('gaps',a,issue);
    const recorded=known.filter(([f,t])=>f<done && t>issue).map(([f,t])=>[Math.max(f,issue),Math.min(t,done)]);
    add('pending',issue,done);
    phases.repair.push(...recorded);
    add('gaps',done,resume);
    add('recheck',resume,b);
  }
  const repairMs=union(phases.repair),pendingMs=union(phases.pending)-repairMs;
  const recheckMs=union(phases.recheck),unattributedMs=union(phases.gaps);
  const betweenMs=union([...phases.recheck,...phases.gaps,...phases.pending]);
  if (betweenMs!==repairMs+pendingMs+recheckMs+unattributedMs) throw Error('轮间取证时间重叠');
  const {slowestRework,errors}=worstSamples([{...id,rounds}]);
  return {failedStepMs:elapsed,betweenMs,repairMs,pendingMs,recheckMs,unattributedMs,worst:{slowestRework,errors},
    trackedMs:elapsed+betweenMs,allSupervisedMs:union(known)};
}

function score(id,p,archive,events,pairs) {
  const {project,taskId,runId}=id;
  const own=r=>r.project===project && r.taskId===taskId && r.runId===runId;
  const plan=one(events.filter(r=>r.kind==='planned' && r.intentId==='release'));
  if (!project || !taskId || !runId || !own(p) || !p.digest || !plan || !own(plan)
      || !archive.length || archive.length!==p.rounds.length || !valid(p.wallToReleaseMs)
      || Date.parse(p.to)-Date.parse(p.from)!==p.wallToReleaseMs
      || events.some(r=>r.runId!==runId || r.project && r.project!==project || r.taskId && r.taskId!==taskId))
    throw Error('原派发与项目、任务、受理时间或发行轮数不符');
  const rounds=archive.map((r,i)=>{
    const recorded=p.rounds[i], start=started(r.runId), end=Date.parse(r.at);
    if (r.project!==project || r.taskId!==taskId || r.consoleRunId!==runId || typeof r.ok!=='boolean'
        || !valid(r.total_ms) || !r.steps?.length || r.steps.some(s=>!valid(s.ms) && !(s.status==='skipped' && s.ms==null))
        || r.total_ms!==r.steps.reduce((n,s)=>n+(s.ms || 0),0)
        || r.runId!==recorded.roundId || !full(recorded.machine) || !full(recorded.product)
        || r.shipIdentity?.snapshotHead!==recorded.machine || r.shipIdentity?.productHead!==recorded.product
        || !Number.isFinite(start) || !(Date.parse(plan.at)<=start && start<=end && end<=Date.parse(p.to))
        || i && (archive[i-1].ok || Date.parse(archive[i-1].at)>start))
      throw Error('失败轮缺记录、时间倒置、跨项目或快照不符');
    return {roundId:r.runId,at:r.at,ok:r.ok,machine:recorded.machine,product:recorded.product,stepMs:r.total_ms,
      errors:r.steps.filter(s=>s.status==='error').map(s=>s.id),
      validation:recorded.coverage?.complete?recorded.coverage.scopeDigest:null};
  });
  // releaseProfile 的任务起点和阶段包括同任务的较早派发，分不清不能重复计费。
  if (p.releaseDispatches!==1) throw Error('同任务多次发版派发，阶段与用量需先拆分');
  const orders=events.filter(s=>s.kind==='release-repair-assigned');
  const errors=rounds.filter(r=>!r.ok), repairs=[];
  if (each(orders.map(o=>o.roundId)).length!==orders.length || each(orders.map(o=>o.anchor)).length!==orders.length
      || orders.some(o=>{
        const failed=one(errors.filter(r=>r.roundId===o.roundId));
        return !failed || !own(o) || o.actor!=='tenonrail-evolution-machine' || !o.anchor
          || o.snapshot && o.snapshot!==failed.machine || o.productHead && o.productHead!==failed.product
          || !(Date.parse(failed.at)<=Date.parse(o.at) && Date.parse(o.at)<=Date.parse(p.to));
      }) || events.some(r=>r.kind==='running' && (r.repairWriter || r.repairOrder)
        && (!own(r) || !r.repairWriter || !orders.some(o=>o.anchor===r.repairOrder && Date.parse(o.at)<=Date.parse(r.at)))))
    throw Error('进化派单或交件缺原失败轮，不能认定首轮成功');
  for (const [i,r] of rounds.entries()) {
    if (r.ok) continue;
    const order=one(events.filter(x=>own(x) && x.kind==='release-repair-assigned' && x.actor==='tenonrail-evolution-machine' && x.roundId===r.roundId));
    const resume=order && one(events.filter(x=>own(x) && x.kind==='running' && x.repairOrder===order.anchor && x.repairWriter));
    const writer=resume && one(p.stages.filter(s=>s.runId===resume.repairWriter && s.supervised && s.state==='completed' && s.exitCode===0));
    if (!writer || !p.supervision.some(s=>s.runId===writer.runId) || !pairs[i]
        || pairs[i].writer && pairs[i].writer!==writer.runId || !order.anchor
        || !(Date.parse(order.at)<=Date.parse(writer.from) && Date.parse(writer.to)<=Date.parse(resume.at))) continue;
    repairs.push({roundId:r.roundId,assignedAt:order.at,order:order.anchor,writer:writer.runId,
      writerEnd:writer.to,resumeAt:resume.at,handoff:pairs[i].handoff,verified:pairs[i].verified});
  }
  const final=p.state==='completed' && rounds.at(-1).ok;
  const host=one(each(events.filter(e=>e.kind==='notification-published' && e.digest===p.digest && e.host).map(e=>e.host)));
  const triggered=p.supervision.filter(s=>s.sourceRunId || repairs.some(r=>r.writer===s.runId));
  const recovered=errors.length && final && p.branch==='verified-successor' && repairs.length===errors.length;
  const actions=measured(id,rounds,events);
  const complete=p.usageCoverage?.complete && valid(p.taskTokens) && p.stages.length>0;
  const sum=field=>complete && p.stages.every(s=>valid(s.usage?.[field]))?p.stages.reduce((n,s)=>n+s.usage[field],0):null;
  const cost=complete && p.stages.every(s=>s.usage?.provider!=='workbuddy' && Number.isFinite(s.usage?.costUsd) && s.usage.costUsd>=0)
    ?p.stages.reduce((n,s)=>n+s.usage.costUsd,0):null;
  return {project,taskId,runId,digest:p.digest,kind:archive[0].steps.some(s=>s.id==='apk_build')?'store':'ota',
    host,hostBasis:host?'notification-published':null,machine:rounds[0].machine,firstOk:rounds[0].ok,final,
    branch:p.branch,rounds,repairs,automatic:!errors.length?'not-needed':actions.manualResume?'manual':recovered?'verified-after-host':!final?'unfinished':'unverified',
    intervention:{machineRequestedHost:triggered.map(s=>s.runId),verifierWork:p.verificationUpgrades.map(s=>s.runId),
      unlinked:p.supervision.filter(s=>!triggered.includes(s)).map(s=>s.runId),supervisorPush:actions.supervisorPush,productDecision:actions.productDecision,
      missingBindings:[...p.usageCoverage.openBindings],unpaired:[...p.unpaired]},
    from:p.from,to:p.to,wallMs:p.wallToReleaseMs,rework:rework(rounds,p.stages,repairs,id),
    usage:{tokens:complete?p.taskTokens:null,costUsd:cost,agentMs:sum('agentMs'),
      expected:p.usageCoverage.expected,observed:p.usageCoverage.observed},
    behavior:actions.behavior,observation:actions.observation};
}

function summarize(items) {
  const dispatch=new Map(), rounds=new Map(), unique=[];
  for (const item of items) {
    if (dispatch.has(item.runId)) {
      if (!eq(item,dispatch.get(item.runId))) throw Error('同派发内容不同，拒绝合账');
      continue;
    }
    if (unique.some(q=>q.project===item.project && q.taskId===item.taskId)) throw Error('同任务多次发版派发，不能重复计费');
    for (const r of item.rounds) {
      if (rounds.has(r.roundId)) throw Error('同一轮发版重复归属');
      rounds.set(r.roundId,item.runId);
    }
    dispatch.set(item.runId,item);unique.push(item);
  }
  if (!unique.length || each(unique.map(t=>t.project)).length!==1) throw Error('项目不唯一或没有实账');
  const failed=unique.flatMap(t=>t.rounds.filter(r=>!r.ok)), retry=unique.filter(t=>!t.firstOk);
  const count=fn=>unique.filter(fn).length;
  const sum=fn=>unique.reduce((n,t)=>n+fn(t),0);
  const interventions=field=>unique.every(t=>valid(t.intervention[field]))?sum(t=>t.intervention[field]):null;
  const quality=field=>{const done=unique.filter(t=>typeof t[field]==='boolean');return rate(done.filter(t=>t[field]).length,done.length,unique.length-done.length);};
  return {project:unique[0].project,tasks:unique.length,rounds:rounds.size,failedRounds:failed.length,
    failedStepMs:failed.reduce((n,r)=>n+r.stepMs,0),first:rate(count(t=>t.firstOk),unique.length),final:count(t=>t.final),
    continuation:{...rate(count(t=>t.automatic==='verified-after-host'),retry.length,count(t=>t.automatic==='unverified')),
      unfinished:count(t=>t.automatic==='unfinished'),manual:count(t=>t.automatic==='manual') || (interventions('supervisorPush')===null?null:0)},
    intervention:{machineRequestedHost:sum(t=>t.intervention.machineRequestedHost.length),
      missingBindings:sum(t=>t.intervention.missingBindings.length),
      unpaired:sum(t=>t.intervention.unpaired.length),verifierWork:sum(t=>t.intervention.verifierWork.length),unlinked:sum(t=>t.intervention.unlinked.length),
      supervisorPush:interventions('supervisorPush'),productDecision:interventions('productDecision')},
    behavior:quality('behavior'),recurrence:quality('observation'),missingUsage:count(t=>t.usage.tokens===null || t.usage.costUsd===null),
    byVersion:[...Map.groupBy(unique,t=>JSON.stringify([t.project,t.kind,t.host,t.machine]))].map(([key,row])=>({
      dimensions:JSON.parse(key),tasks:row.length,first:rate(row.filter(r=>r.firstOk).length,row.length),
      failedStepMs:row.reduce((n,r)=>n+r.rework.failedStepMs,0),
      wallMs:row.reduce((n,r)=>n+r.wallMs,0),missingUsage:row.filter(r=>r.usage.tokens===null || r.usage.costUsd===null).length})),
    worst:worstSamples(unique),items:unique};
}


// 比较前先锁同项目、同题、同宿主、同环境、同验证范围。旧版失败仍然占样本位。
// 对照输入由调用方提供。轮次必须另从派发账取得，不能用样本自己声称的次数作证。
function accounted(v,ledger) {
  if (!Array.isArray(ledger) || !v?.project || !v.taskId || !v.runId || !Array.isArray(v.attempts) || !v.attempts.length) return false;
  const fullList=ledger.filter(r=>r.runId===v.runId);
  if (!fullList.length || fullList.length!==v.attempts.length || fullList.length!==v.expected
      || fullList.some(r=>r.project!==v.project || r.taskId!==v.taskId || !r.id
        || typeof r.ok!=='boolean' || !valid(r.ms) || ledger.filter(x=>x.id===r.id).length!==1)) return false;
  return eq(fullList.map(({id,ok,ms})=>({id,ok,ms})),v.attempts)
    && fullList.filter(r=>!r.ok).length===v.failures && fullList.at(-1).ok===v.ok && valid(v.wallMs) && v.wallMs>0;
}
function compare(a,b,ledger) {
  const missing=[],regressions=[];
  const equalInputs=['project','kind','input','environment','host'].every(k=>a?.[k] && a[k]===b?.[k]);
  const match=equalInputs && a.runId && b.runId && a.runId!==b.runId;
  if (!match) missing.push('任务输入或环境不一致');
  if (![a,b].every(v=>v.scope && v.scope===a.scope && valid(v.checks) && v.checks>0 && v.checks===a.checks && v.scopeVerified===true))
    missing.push('验证范围减少或缺证');
  if (![a,b].every(v=>full(v.machine)) || a.machine===b.machine) missing.push('升级前后机器版本缺证');
  if (![a,b].every(v=>accounted(v,ledger))) missing.push('独立派发账与失败轮、执行号或终态不符');
  if (![a,b].every(v=>typeof v.usage?.sampleId==='string' && v.usage.sampleId.trim()
      && valid(v.usage.tokens) && v.usage.tokens>0 && valid(v.usage.agentMs) && v.usage.agentMs>0
      && Number.isFinite(v.usage.costUsd) && v.usage.costUsd>0)
      || a.usage?.sampleId===b.usage?.sampleId) missing.push('缺独占用量、费用或 Agent 时间');
  const metrics={};
  for (const [k,u,v] of [['wallMs',a.wallMs,b.wallMs],['failures',a.failures,b.failures],
      ...['tokens','costUsd','agentMs'].map(k=>[k,a.usage?.[k],b.usage?.[k]])]) {
    const delta=match && Number.isFinite(u) && Number.isFinite(v) && (k==='failures' || u>0 && v>0)?v-u:null;
    metrics[k]=delta;
    if (delta>0) regressions.push(k);
  }
  if (a.ok && !b.ok) regressions.push('correctness');
  return {sampleSize:match?1:0,correctness:match?[a.ok,b.ok]:null,delta:metrics,regressions,missing,
    gain:!missing.length && !regressions.length && b.ok===true && Object.values(metrics).every(Number.isFinite)
      && Object.values(metrics).some(v=>v<0)};
}

function debugAttempt(id,project,rows,readings) {
  const end=one(rows.filter(r=>r.kind==='skill-dispatched' && r.runId===id && r.project===project && r.intent==='debug'));
  const stage=one(readings.projectRows(rows).filter(r=>r.runId===id));
  const own=r=>r.project===project && r.taskId===end?.taskId;
  // 同中控 skillOrigin 的唯一原任务、原窗口、原动作与同一接管目录绑定。
  const task=rows.filter(own), start=one(task.filter(r=>r.kind==='skill-started'));
  const terminal=one(task.filter(r=>r.runId===id && ['completed','failed'].includes(r.kind)));
  const input=start && require('node:crypto').createHash('sha256').update(start.request).digest('hex');
  const home=require('./tenonrail-project-config.cjs').project(project);
  if (!start || !end || !terminal || !stage || !own(stage) || stage.kind!=='debug'
      || one(task.filter(r=>r.kind==='skill-dispatched'))!==end || !end.version || !end.action
      || !home?.takenOver || home.project!==project || end.projectHome!==fs.realpathSync.native(home.projectHome)
      || end.machineRoot!==fs.realpathSync.native(ROOT) || end.entry!=='scripts/tenonrail-console.cjs --skill-request'
      || ['projectHome','machineRoot','request','intent','version','entry','requestDigest'].some(k=>start[k]!==end[k])
      || input!==end.requestDigest || start.caller?.source!=='environment' || !eq(start.caller,end.caller)
      || !['workbuddy','codex'].includes(end.caller.host) || !/^[a-f0-9]{64}$/.test(end.caller.windowDigest)
      || !(task.indexOf(start)<task.indexOf(terminal) && task.indexOf(terminal)<task.indexOf(end))
      || terminal.machine!==end.action || terminal.intentId!==end.intent || terminal.exitCode!==end.exitCode
      || (terminal.kind==='completed')!==(end.exitCode===0) || stage.exitCode!==end.exitCode
      || (stage.state==='completed' && stage.exitCode===0)!==end.ok
      || !(Date.parse(start.at)<=Date.parse(stage.from) && Date.parse(stage.at)<=Date.parse(end.at)))
    throw Error('排障原派发与受理、技能、宿主或终态不符');
  const usage=stage.host?.status==='observed'?stage.host:null;
  const wallMs=Date.parse(end.at)-Date.parse(start.at);
  const rec=one(rows.filter(r=>r.kind==='debug-recurrence' && r.sourceRunId===id && own(r) && r.actor==='console'
    && Date.parse(r.at)>=Date.parse(stage.from) && Date.parse(r.at)<=Date.parse(stage.at)));
  return {project,kind:'debug',runId:id,taskId:end.taskId,input,environment:hash([end.entry,end.version,end.projectHome,end.machineRoot,end.action,end.caller.windowDigest]),host:start.caller.host,
    skill:end.version,from:start.at,to:end.at,dispatchMs:stage.dispatchMs,wallMs,exitCode:end.exitCode,ok:end.ok,
    failures:end.ok?0:1,attempts:[{id,ok:end.ok,ms:stage.dispatchMs}],expected:1,machine:null,
    usage:usage?{sampleId:usage.sampleId,tokens:usage.inputTokens+usage.outputTokens,costUsd:usage.costUsd??null,agentMs:usage.agentMs??null}:null,
    scope:rec?.current?.key || null,checks:rec?1:null,scopeVerified:!!rec,receiptDigest:hash([start,end]),rec};
}
function debugTask(opts,rows,readings) {
  if (!opts.project || !opts.runId || !opts.before) throw Error('对照需要项目、原派发和升级后派发');
  const {rec:was,...before}=debugAttempt(opts.before,opts.project,rows,readings);
  const {rec,...after}=debugAttempt(opts.runId,opts.project,rows,readings);
  const ledger=rows.filter(r=>[opts.before,opts.runId].includes(r.runId) && ['completed','failed'].includes(r.kind))
    .map(r=>{
      const from=one(rows.filter(s=>s.kind==='dry' && s.runId===r.runId && s.project===r.project && s.taskId===r.taskId
        && s.machine===r.machine && s.intentId===r.intentId));
      if (!from) throw Error('缺对应原始排障派发');
      return {id:r.runId,runId:r.runId,project:r.project,taskId:r.taskId,ok:r.kind==='completed' && r.exitCode===0,
        ms:Date.parse(r.at)-Date.parse(from.at)};
    });
  const delta=compare(before,after,ledger);
  if (!delta.sampleSize || opts.taskId && opts.taskId!==after.taskId) throw Error('对照要求同一输入和宿主');
  const worst=worstSamples([before,after]);
  if (!rec) return {before,after,delta,worst,experiment:null};
  // 取同一次调查中原版、单写入点变体和换回旧写入者三组。只核实此次测到的行为。
  const x=rec.investigation,{digest,...now}=rec.current;
  const original=x.retest,changed=x.experiment?.result,restored=x.comparison?.reversed;
  const first=original?.result?.before;
  const sameStart=[original,changed,restored,now].every(v=>v?.result?.pending && v.result.opened
    && v.result.calls===2 && eq(v.result.before,first));
  const state=v=>({status:v.status,index:v.result.after.index,size:v.result.after.slot.length,track:v.result.after.track});
  if (!sameStart || !first || !now.key || !full(now.head) || digest!==hash(now) || rec.incident!==x.id
      || x.id!==hash([now.key,x.streak.map(s=>s.head)]) || !x.streak.every(s=>s.key===now.key && s.status==='failed')
      || !x.experiment.located || !x.comparison.located || !full(x.comparison.to) || !full(x.comparison.from)
      || x.retest.status!=='failed' || restored.status!=='failed' || changed.status!=='passed' || !eq(first,changed.result.after)
      || !eq(original.result.after,restored.result.after) || eq(first,original.result.after))
    throw Error('同例重放、反向变异或新派发证据不完整');
  return {before,after,delta,worst,experiment:{sampleSize:1,incident:x.id,scope:now.key,initial:state(original),
    changed:state(changed),restored:state(restored),current:state(now),currentProduct:now.head,
    beforeProduct:x.comparison.from,afterProduct:x.comparison.to,change:x.experiment.guarded,
    attempts:x.targetedFailures,observations:x.streak.length,source:hash(rec),priorIncident:was?.incident || null}};
}


// 已归档工程任务没有覆盖全部行为、连续观察期或决策记录时，逐项保留缺证。
// 只读原派发自身带摘要的任务读数，不能按相似标题或相近时间给历史任务补证。
function measured(id,rounds,events) {
  const unknown={behavior:null,observation:null,supervisorPush:null,productDecision:null,manualResume:null};
  const source=one(events.filter(e=>e.kind==='task-readings' && e.actor==='console' && e.project===id.project
    && e.taskId===id.taskId && e.runId===id.runId && e.intentId==='release' && e.readings?.quality));
  if (!source) return unknown;
  const {digest,...body}=source.readings.quality, first=rounds[0],last=rounds.at(-1), now=Date.parse(source.at);
  if (!digest || hash(body)!==digest || body.project!==id.project || body.taskId!==id.taskId || body.runId!==id.runId
      || !eq(body.roundIds,rounds.map(r=>r.roundId)) || !(now>=Date.parse(last.at))) return unknown;
  const result={...unknown};
  const a=body.acceptance;
  if (a?.attempt===1 && a.product===first.product && a.machine===first.machine && Array.isArray(a.required) && a.required.length
      && a.required.every(v=>typeof v==='string' && v) && each(a.required).length===a.required.length
      && Array.isArray(a.observed) && eq(a.required.slice().sort(),a.observed.map(o=>o.id).sort())
      && a.observed.every(o=>typeof o.pass==='boolean' && /^[a-f0-9]{64}$/.test(o.receipt)))
    result.behavior=a.observed.every(o=>o.pass);
  const x=body.followUp, start=Date.parse(last.at),days=7, through=start+days*86400000;
  if (last.ok && x?.product===last.product && x.fault && x.windowDays===days && x.fixedReceipt && x.fixed===true
      && Date.parse(x.from)===start && Date.parse(x.through)>=through && now>=Date.parse(x.through)
      && x.complete===true && Array.isArray(x.observations) && x.observations.length && x.observations.every(v=>
        v.fault===x.fault && v.confirmed===true && typeof v.recurred==='boolean' && v.receipt
        && start<Date.parse(v.at) && Date.parse(v.at)<=Date.parse(x.through)))
  {
    // 固定七个 24 小时段，每段至少一份独立且可核对的观察。窗外成功不能补空白日。
    const covered=x.observations.filter(v=>Date.parse(v.at)<=through);
    const buckets=new Set(covered.map(v=>Math.ceil((Date.parse(v.at)-start)/86400000)));
    if (buckets.size===days && each(covered.map(v=>v.receipt)).length===covered.length)
      result.observation=covered.some(v=>v.recurred);
  }
  const log=body.interventions;
  if (log?.complete && Array.isArray(log.items) && log.items.every(v=>v.id && v.receipt && v.roundId
      && rounds.some(r=>r.roundId===v.roundId) && ['supervisor-push','owner-product-decision'].includes(v.kind))
      && each(log.items.map(v=>v.id)).length===log.items.length) {
    const manual=log.items.filter(v=>v.kind==='supervisor-push');
    result.supervisorPush=manual.length;
    result.productDecision=log.items.length-manual.length;
    result.manualResume=manual.some(v=>v.action==='resume');
  }
  return result;
}


function selfCheck() {
  const tests=[];
  const test=(name,value)=>tests.push({name,ok:!!value});
  const denied=fn=>{try {fn();return false;}catch{return true;}};
  const item={project:'local',taskId:'task',runId:'dispatch',firstOk:false,final:true,automatic:'verified-after-host',
    rounds:[{roundId:'old',ok:false,stepMs:100},{roundId:'new',ok:true,stepMs:50}],
    intervention:{machineRequestedHost:['writer'],verifierWork:[],unlinked:[],missingBindings:[],unpaired:[],supervisorPush:null,productDecision:null},
    usage:{tokens:null,costUsd:null},rework:{failedStepMs:100},wallMs:220,behavior:null,observation:null};
  const report=summarize([item,structuredClone(item)]);
  test('重复导入幂等，保留失败轮和人工施工',report.tasks===1 && report.rounds===2 && report.failedStepMs===100
    && report.first.n===0 && report.final===1 && report.intervention.machineRequestedHost===1
    && report.intervention.supervisorPush===null && report.recurrence.rate===null && report.behavior.missing===1);
  test('跨任务、跨项目和跨派发拒绝合账', ['project','taskId','runId'].every(k=>denied(()=>summarize([item,{...item,[k]:'other'}]))));
  test('嵌套时段只计一次',union([[10,90],[20,30],[85,100],[110,130]])===110);
  const many={...item,rounds:[
    {roundId:'one',at:'2026-01-01T00:00:00.000Z',ok:false,errors:['qa'],stepMs:10},
    {roundId:'2026-01-01T00-00-01-000Z-2',at:'2026-01-01T00:00:02.000Z',ok:false,errors:['build'],stepMs:500},
    {roundId:'2026-01-01T00-00-02-050Z-3',ok:true,stepMs:1200}],wallMs:4000};
  const last={...item,taskId:'tail',runId:'other',wallMs:6000,final:false,
    rounds:[{roundId:'alone',ok:false,stepMs:600}]};
  const combined=summarize([many,last,structuredClone(last)]);
  const w=combined.worst,per=rework(many.rounds,[],[],many);
  test('最慢全程、最慢步骤累计、最长单次返工分别取样，重导不重复',
    w.slowestTask.taskId==='tail' && w.slowestRound.roundId===many.rounds[2].roundId
    && w.slowestRework.roundId==='one' && w.slowestRework.trackedMs===1010
    && w.errors.length===3 && w.errors[1].errors[0]==='build' && w.errors[2].trackedMs===null
    && combined.failedStepMs===1110 && per.trackedMs===1560 && eq(per.worst.slowestRework,w.slowestRework));
  const clean=worstSamples([{...many,rounds:[many.rounds[2]]}]);
  test('全绿无出错轮，不把未完成轮或缺时长写成零耗时返工',
    !clean.errors.length && clean.slowestRework===null && worstSamples([last]).slowestRework===null
    && worstSamples([{...last,wallMs:null}]).slowestTask===null);
  const a={project:'local',taskId:'old',runId:'first',kind:'debug',host:'host',environment:'isolated',input:'same',scope:'complete',checks:2,
    scopeVerified:true,machine:'1'.repeat(40),ok:true,expected:2,attempts:[{id:'a',ok:false,ms:15},{id:'b',ok:true,ms:65}],
    wallMs:100,failures:1,usage:{sampleId:'A',tokens:10,costUsd:1,agentMs:90}};
  const b={...a,taskId:'new',runId:'second',expected:1,machine:'2'.repeat(40),attempts:[{id:'c',ok:true,ms:60}],failures:0,
    wallMs:80,usage:{sampleId:'B',tokens:8,costUsd:0.9,agentMs:70}};
  const ledger=[['old','first','a',false,15],['old','first','b',true,65],['new','second','c',true,60]]
    .map(([taskId,runId,id,ok,ms])=>({taskId,runId,project:'local',id,ok,ms}));
  const pair=(x,y)=>compare(x,y,ledger);
  test('同输入完整读数可比较，验证缩减、漏失败、空值填零均不能计提效',pair(a,b).gain
    && !pair(a,{...b,checks:1}).gain && !pair({...a,attempts:[a.attempts[1]]},b).gain
    && !pair(a,{...b,usage:{...b.usage,tokens:0}}).gain && !pair(a,{...b,usage:null}).gain
    && !pair(a,{...b,host:'other'}).gain && pair(a,{...b,wallMs:110}).regressions.includes('wallMs'));
  test('不能跨派发重用旧成功轮、同步篡改计数、无独立账或用字符串冒充数值',!compare(a,b).gain
    && !pair(a,{...b,attempts:[a.attempts[1]]}).gain
    && !pair({...a,attempts:[a.attempts[1]],failures:0,expected:1},b).gain
    && !compare(a,b,[...ledger.slice(0,2),{...ledger[2],taskId:'other'}]).gain
    && ['tokens','costUsd','agentMs'].every(k=>!pair(a,{...b,usage:{...b.usage,[k]:'1'}}).gain));
  const day=86400000,stamp=i=>new Date(day*i).toISOString();
  const id={project:'local',taskId:'t',runId:'r'},rounds=[{roundId:'round',ok:true,at:stamp(1),machine:'m',product:'p'}];
  const sample={...id,roundIds:['round'],acceptance:{attempt:1,machine:'m',product:'p',required:['show','hide'],
    observed:['show','hide'].map(name=>({id:name,receipt:hash(name),pass:name==='show'}))},
    followUp:{fault:'root',fixed:true,fixedReceipt:'repair',product:'p',windowDays:7,from:stamp(1),through:stamp(8),complete:true,
      observations:Array.from({length:7},(_,i)=>({confirmed:true,receipt:'ref'+i,at:stamp(2+i),fault:'root',recurred:i===1}))},
    interventions:{complete:true,items:['supervisor-push','owner-product-decision'].map(kind=>({kind,id:kind,roundId:'round',receipt:kind}))}};
  function measure(body,receipt=hash(body)) {
    return measured(id,rounds,[{...id,kind:'task-readings',intentId:'release',actor:'console',at:stamp(9),readings:{quality:{...body,digest:receipt}}}]);
  }
  const ok=measure(sample);
  test('首次验收逐行为齐全、同故障满观察期，主动介入分开计',ok.behavior===false && ok.observation===true
    && ok.supervisorPush===1 && ok.productDecision===1 && measure(sample,'edited').behavior===null
    && measure({...sample,acceptance:{...sample.acceptance,observed:[]}}).behavior===null
    && measure({...sample,followUp:{...sample.followUp,through:stamp(6)}}).observation===null
    && measure({...sample,followUp:{...sample.followUp,fault:'other'}}).observation===null);
  test('仅窗外读数、窗内有空白日不能算七天已覆盖',
    measure({...sample,followUp:{...sample.followUp,through:stamp(9),observations:[
      {...sample.followUp.observations[0],at:stamp(9)}]}}).observation===null &&
    measure({...sample,followUp:{...sample.followUp,observations:sample.followUp.observations.slice(1)}}).observation===null);
  return tests;
}
module.exports={collect,score,summarize,debugTask,compare,selfCheck};
