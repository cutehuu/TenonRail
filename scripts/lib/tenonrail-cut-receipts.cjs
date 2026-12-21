'use strict';
/**
 * 鲁班锁 · 落刀回执核对，区分已提交实物、复验结论和可沿原单接续的中断位置。
 */
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');

// 执行器的退出和父进程的退出曾不一致。仅承认当前任务、当前稿、当前派发内的最后一笔终态。
function stoppedCutRun(rows, report, taskId, project, current) {
  if (!current.at || !current.plan || report?.state!=='cut-stopped' || report.draft!==current.plan
      || !report.consoleRunId || (current.runId && current.runId!==report.consoleRunId)) return '';
  const scoped=rows.filter(row=>row.taskId===taskId && row.project===project);
  if (scoped.findLast(row=>row.kind==='draft-accepted')?.plan!==current.plan
    || scoped.some(row=>row.kind==='skill-cancelled')) return '';
  const trail=scoped.filter(row=>row.intentId==='cut' && Date.parse(row.at)>=Date.parse(current.at));
  const last=trail.at(-1);
  return last?.kind==='failed' && last.exitCode>0 && last.runId===report.consoleRunId
    && trail.every(row=>row.runId===last.runId) ? last.runId : '';
}

// 一张原单在同一实物进度只准自动接续一次。更换稿件、撤单、并发窗口或无进展都不自动派发。
function batchResume(st,current,log,stopped,route) {
  if(!st.taskId || !st.project || !current?.plan || current.hop!=='draft->cut' || log.readError ||
      log.damagedLines.length || stopped?.step!=='apply' || stopped.commit)return null;
  const runId=stoppedCutRun(log.rows,stopped,st.taskId,st.project,current);
  if(!runId || log.rows.filter(row=>row.runId===runId && row.intentId==='cut'
    && ['completed','failed'].includes(row.kind)).length!==1)return null;
  let p;
  try { p=route.pendingBatch(current.plan,st.taskId); }
  catch(error) {console.error('[走链机] 保留未结批次 '+error.message);return null;}
  if(!p || !/^[a-f0-9]{32}$/.test(p.id) || ![p.landed,p.total,p.recorded].every(Number.isSafeInteger) ||
     p.total<1 || p.recorded<0 || p.landed<p.recorded || p.landed>p.total)return null;
  const prior=(st.history||[]).filter(r=>r.act==='resume-batch' && r.batch===p.id);
  if(prior.some(r=>r.runId===runId || r.landed>p.landed || r.recorded>p.recorded ||
     r.total!==p.total || r.landed===p.landed && r.recorded===p.recorded))return null;
  return {at:new Date().toISOString(),act:'resume-batch',runId,hop:current.hop,plan:current.plan,
    batch:p.id,landed:p.landed,total:p.total,recorded:p.recorded};
}

function interruptedCut(plan) {
  return require('./tenonrail-work-report.cjs').read({machine:'kickoff'})
    .findLast(row=>row.recovery?.draft===plan)?.recovery;
}

function cutReceiptMatches(row, plan, { runId, since }) {
  const receipt = row.receipt;
  return receipt?.state === 'cut-verified' && receipt.draft === plan && !!receipt.consoleRunId
    && (!runId || receipt.consoleRunId === runId)
    && (since === undefined || Date.parse(row.at) >= Date.parse(since))
    && /^[a-f0-9]{7,64}$/i.test(receipt.commit || '');
}

// 已归档旧轮仍按原记录展示。新交接只认本刀的唯一收工凭据，缺证不能凭一个产品提交号起发版。
function cutProof(row,project,taskId,plan,attempt) {
  if (row?.project!==project || row.taskId!==taskId || !cutReceiptMatches(row,plan,attempt)) return null;
  const {commit,consoleRunId,cutEvidence}=row.receipt;
  if (!require('./tenonrail-kickoff-cut.cjs').validateCutEvidence(cutEvidence,commit)) return null;
  return crypto.createHash('sha256').update(JSON.stringify([project,taskId,consoleRunId,plan,commit,cutEvidence])).digest('hex');
}

function recordedCut(taskId,project,plan,attempt) {
  const work=require('../tenonrail-continue.cjs').checkpointFor({ taskId, project,
    file:process.env.TENONRAIL_CONTINUE_SHADOW || (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK ? process.env.TENONRAIL_CONSOLE_SHADOW_BOOK+'.tasks' : undefined) });
  if (work.readError || work.damagedLines.length || work.reportProblems.length) return null;
  const rows=work.history.filter(row=>row.receipt?.draft===plan && row.receipt.state?.startsWith('cut-')
    && (!attempt.runId || row.receipt.consoleRunId===attempt.runId)
    && (attempt.since===undefined || Date.parse(row.at)>=Date.parse(attempt.since)));
  const verified=rows.at(-1);
  if (!verified || rows.filter(r=>r.receipt.consoleRunId===verified.receipt.consoleRunId).length!==1) return null;
  const digest=cutProof(verified,project,taskId,plan,attempt);
  return digest ? {plan,productHead:verified.receipt.commit,runId:verified.receipt.consoleRunId,cutDigest:digest} : null;
}

function cutArtifact(taskId,project,plan,projectHome,attempt={}) {
  const saved=recordedCut(taskId,project,plan,attempt);
  if (!saved || !completedCut(require('./tenonrail-console-bus.cjs').inspect(),project,taskId,plan,saved.runId)) return null;
  const head=spawnSync('git',['rev-parse','HEAD'],{cwd:projectHome,encoding:'utf8'});
  const productHead=String(head.stdout || '').trim();
  return head.status===0 && /^[a-f0-9]{40,64}$/i.test(productHead) && productHead===saved.productHead ? saved : null;
}

function completedCut(book,project,taskId,plan,runId) {
  if (book.readError || book.damagedLines.length || !runId) return false;
  const rows=book.rows.filter(r=>r.project===project && r.taskId===taskId);
  const terminal=rows.filter(r=>r.intentId==='cut' && r.runId===runId && ['failed','completed'].includes(r.kind));
  return terminal.length===1 && terminal[0].kind==='completed' && terminal[0].exitCode===0
    && !rows.some(r=>r.kind==='skill-cancelled') && rows.findLast(r=>r.kind==='draft-accepted')?.plan===plan;
}

function checkReceipts(push) {
  const cutPlan = 'docs/wip/_drafts/example.md';
  const cut = { at:'2026-12-12T00:05:00Z', receipt:{ state:'cut-verified', draft:cutPlan, commit:'1234567', consoleRunId:'cut' } };
  const attempt = { since:'2026-12-12T00:03:00Z' };
  push('重启只接收本次派发后的验刀回执，明确子派发也须同号',
    !cutReceiptMatches({...cut,at:'2026-12-12T00:01:00Z'},cutPlan,attempt)
    && !cutReceiptMatches(cut,cutPlan,{...attempt,runId:'other'})
    && !cutReceiptMatches(cut,cutPlan,{since:''}) && cutReceiptMatches(cut,cutPlan,attempt));
  const product='a'.repeat(40);
  const proof={version:1,verified:true,productSha:product,machineSha:'b'.repeat(40),
    sync:{version:1,complete:true,productSha:product,files:['content/images/cover.png'],contractInput:false,
      qualityHash:null,versionLists:false,dependencyDomains:[],dependencyFiles:[],contractFiles:[],heartCommits:[]},
    declared:[],hearts:[],suites:[],assertions:{},receiptId:null,emptyReason:'no-affected-suites'};
  const row={...cut,project:'p',taskId:'t',receipt:{...cut.receipt,commit:product,cutEvidence:proof}};
  const check=e=>cutProof({...row,receipt:{...row.receipt,cutEvidence:e}},'p','t',cutPlan,attempt);
  push('发版前只认原项目、原任务和本刀选测凭据，漏验、串单及事后换件均不可用',
    !!check(proof) && !check(null) && !check({...proof,verified:false})
    && !check({...proof,productSha:'f'.repeat(40)}) && !cutProof(row,'p','other',cutPlan,attempt)
    && check(proof)!==check({...proof,machineSha:'c'.repeat(40)}));
  const scoped={project:'p',taskId:'t',at:'2026-12-12T00:04:00Z'};
  const finished={...scoped,kind:'completed',intentId:'cut',runId:'cut',exitCode:0};
  const verified=(...extra)=>completedCut({damagedLines:[],rows:[{...scoped,kind:'draft-accepted',plan:cutPlan},...extra]},'p','t',cutPlan,'cut');
  push('原任务的落刀派发唯一成功才交接，不认取消、串单、重复或失败',verified(finished)
    && !verified({...finished,exitCode:1}) && !verified({...finished,taskId:'other'}) && !verified(finished,finished)
    && !verified(finished,{...scoped,kind:'skill-cancelled'}));
  const failed={...scoped,intentId:'cut',kind:'failed',runId:'cut',exitCode:2};
  const rows=[{...scoped,kind:'draft-accepted',plan:cutPlan},failed];
  const report={state:'cut-stopped',draft:cutPlan,consoleRunId:'cut'};
  const stopped=(records,extra={})=>stoppedCutRun(records,report,'t','p',{plan:cutPlan,at:attempt.since,...extra});
  push('已退出落刀只认原任务原稿同一派发的终态，重入和错号均阻断',
    stopped(rows)==='cut' && !stopped(rows,{runId:'other'}) && !stopped(rows,{at:cut.at})
    && !stopped([...rows,{...failed,kind:'running',runId:'new'}])
    && !stopped([rows[0],{...failed,taskId:'u'}]) && !stopped([rows[0],{...failed,project:'q'}])
    && !stopped([...rows,{...scoped,kind:'skill-cancelled'}]));
  {
    const st={project:'p',taskId:'t',history:[]},cur={hop:'draft->cut',plan:cutPlan,at:attempt.since,runId:'cut'};
    const progress={id:'a'.repeat(32),landed:1,total:2,recorded:0};
    const resume=(runId='cut',phase=progress,overrides={},trail=[],more={})=>batchResume(st,{...cur,runId},
      {damagedLines:[],rows:[rows[0],{...failed,runId},...trail],...more},
      {...report,consoleRunId:runId,step:'apply',...overrides},{pendingBatch:()=>phase});
    const first=resume();
    push('原单已停且实物进度清楚才可续接未结批次',first?.landed===1 && first?.recorded===0 &&
      !resume('cut',null) && !resume('cut',progress,{step:'commit'}) && !resume('cut',progress,{commit:'unverified'})
      && !resume('cut',progress,{},[failed]) && !resume('cut',progress,{},[],{readError:true})
      && !resume('cut',progress,{},[{...scoped,kind:'skill-cancelled'}]));
    if(first)st.history.push(first);
    push('无进展、倒退或同号不重派，出现新进度只补缺项',!resume('next') &&
      !resume('next',{...progress,landed:0}) && !resume('cut',{...progress,landed:2}) &&
      resume('next',{...progress,landed:2,recorded:1})?.recorded===1);
  }
}

function selfCheck() {
  const checks=[];
  checkReceipts((name,ok)=>checks.push({name,ok:!!ok}));
  return {ok:checks.every(c=>c.ok),checks};
}
module.exports={recordedCut,cutArtifact,completedCut,stoppedCutRun,batchResume,interruptedCut,checkReceipts,selfCheck};
if(require.main===module) {
  if(process.argv.indexOf('--self-check')>=0) {
    const result=selfCheck();
    for(const c of result.checks)console.log((c.ok?'[OK] ':'[FAIL] ')+c.name);
    process.exitCode=result.ok?0:1;
  } else console.log('落刀回执核对，仅提供 --self-check。');
}
