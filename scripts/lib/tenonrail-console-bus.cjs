#!/usr/bin/env node
'use strict';
/**
 * 中控台内部总线（二期）：给中控台 L3 派发用的统一通道。
 *
 * 边界（2026-11-29 再论证修正）：
 *   - 本件只服务**中控台自己的派发**——机器内部 spawnSync（判据子进程/性能隔离）
 *     不属于"命令派发"，保持原样，不收编（收编反而增加间接层、制造新 bug）。
 *   - 一期 tenonrail-console.cjs 的 dispatch/record 逻辑迁到这里，单一实现。
 *   - 三件事一次做对：① runId 幂等（重复派发不产生两次副作用）② 派发即入账（原话全文）
 *     ③ 长活只 planned 不假称已起（后台纪律）。
 *
 * 用法：
 *   node scripts/lib/tenonrail-console-bus.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
/* 2026-11-29：自检/测试写影子账，不写真账——真账只留真实派发，
   否则 --status 查出来的状态一半是探针假记录（实测 28 条里 14 条假的）。
   与 tenonrail-test-machine 的沙箱账同一精神。 */
const REAL_BOOK = path.join(ROOT, 'docs', '_机器账本', '册', 'console-dispatch.jsonl');
function BOOK() { return process.env.TENONRAIL_CONSOLE_SHADOW_BOOK || REAL_BOOK; }

function hash(s) { return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 12); }

// 清单故障只带相对入口和系统错误码。外部项目路径、账本内容和异常堆栈不经决定传递。
function coverageFault(error,action,args) {
  // 观察程序的字节也在历史清单内。只认本轮冻结摘要与实读摘要不等，不解析异常文案。
  if(action==='compare' && error.code==='ERR_ASSERTION' && error.operator==='strictEqual' &&
     /^[a-f0-9]{64}$/.test(error.actual) && /^[a-f0-9]{64}$/.test(error.expected)){
    const [rows,runId]=args;
    const start=rows.find(x=>x.runId===runId && x.kind==='dry');
    if(start?.coverageBase?.sha256===error.expected && error.actual!==error.expected)
      return {code:'ERR_SCOPE_DIGEST'};
  }
  const relative=typeof error.path==='string'?path.relative(ROOT,error.path).replace(/\\/g,'/'):'';
  const file=/^(?:scripts|adapters|regression)\//.test(relative)?relative.slice(0,240):undefined;
  const code=/^[A-Z][A-Z_0-9]{1,39}$/.test(error.code)?error.code:'unverified';
  return {code,...(file?{file}:{})};
}
// 观察结论与原动作的退出码分开。试点只覆盖机器件和普通写稿，不能把盘点当成行为验收。
function coverage(action,...args) {
  try {
    const audit=require('../../regression/lib/tenonrail-observation-scope.cjs');
    return audit[action](BOOK(),...args);
  } catch(error) {
    if(action==='preserveClose' || action==='readClose')
      return {state:'unverified',fault:coverageFault(error,action,args),
        reason:error.code==='ENOENT'?'收工原件缺失':error.code==='ERR_ASSERTION'?error.message:'收工原件无法核实'};
    return {state:'unverified',fault:coverageFault(error,action,args),reason:error.code==='ENOENT'?'改前清单或盘点文件缺失':String(error.message).slice(0,200)};
  }
}
function coverageFor(runId,page=inspect()) {
  if(page.readError||page.damagedLines.length)return {state:'unverified',reason:'派发账不完整'};
  return coverage('compare',page.rows,runId);
}
// 入口清单与任务原件分开验。旧派发无原件时仍可查询原动作。
function baseline(method,...args) {
  try {
    return require('./tenonrail-task-baseline.cjs')[method](BOOK(),...args);
  } catch (error) {
    return {state:'unverified',reason:error.code==='ENOENT'?'缺少原任务基线或登记根':String(error.message).slice(0,200)};
  }
}
function baselineFor(runId,page=inspect(),detail=true) {
  if (page.readError || page.damagedLines.length) return {state:'unverified',reason:'派发账不完整'};
  return baseline('review',page.rows,runId,detail);
}
function decisionFailure(error,stage) {
  const result={state:'unavailable',write:false,code:error.decisionCode||'unverified-decision'};
  if(error.scopeIssue)result.scopeIssue={...error.scopeIssue,stage};
  return result;
}
const decisionIO={coverageFor,baselineFor,
  readAnalysis:row=>require('./tenonrail-task-baseline.cjs').readAnalysis(BOOK(),row),
  saveAnalysis:(row,live)=>require('./tenonrail-task-baseline.cjs').saveAnalysis(BOOK(),row,live)
};
function currentDecision(key) {
  return resolveDecision(key,inspect());
}
function resolveDecision(key,page,stage='current',io=decisionIO) {
  try {
    return require('./tenonrail-change-decision.cjs').resolve(key,page,io);
  } catch(error) {return decisionFailure(error,stage);}
}

// 同步研判由同一总线的短进程持系统锁。锁随进程退出，禁止凭目录年龄夺锁。
function decisionLock(book,key,operation) {
  const role=JSON.stringify(['decision',book,key.project,key.taskId]);
  return require('./tenonrail-deploy-state.cjs').withProjectLock(path.dirname(book),role,operation);
}
function draftGrant() {
  const ctx=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
  const grant=require('./tenonrail-console-gate.cjs').verifyAction(ROOT,'tenonrail-draft-machine',ctx.args);
  const key={project:process.env.TENONRAIL_PROJECT,taskId:ctx.taskId};
  if(!grant.ok || !key.project || !key.taskId || ctx.args.filter(x=>x.startsWith('--ask=')).length!==1 ||
    ctx.args.some(x=>['--analyze','--triage','--self-check','--dry-run'].includes(x)))return null;
  return {key,runId:grant.runId,ask:ctx.args.find(x=>x.startsWith('--ask=')).slice(6)};
}
const unavailable=code=>({state:'unavailable',write:false,code});
// 只记录本次签发进程的实际结果。退出 0 仍要有可用回包，不能把标准输出、异常正文或路径写入回执。
function decisionReply(runId,child) {
  const exitCode=Number.isSafeInteger(child.status)?child.status:null;
  const signal=/^SIG[A-Z0-9]{1,16}$/.test(child.signal)?child.signal:null;
  const code=/^[A-Z][A-Z_0-9]{1,39}$/.test(child.error?.code)?child.error.code:null;
  if(!child.error && !child.signal && exitCode===0){
    let value;
    try{value=JSON.parse(child.stdout);}catch{}
    if(value?.write===false && ((value.state==='current' && value.decision?.write===false) ||
       (value.state==='unavailable' && typeof value.code==='string' && !value.decision)))return value;
    return {...unavailable('unverified-decision'),processIssue:{runId,kind:'invalid-reply',exitCode,signal,code}};
  }
  return {...unavailable('interrupted-decision'),processIssue:{runId,kind:'interrupted',exitCode,signal,code}};
}
function recordDecision(proposal) {
  try {
    const active=draftGrant();
    if(!active)return unavailable('not-authorized');
    const child=require('node:child_process').spawnSync(process.execPath,[__filename,'--decision-for-dispatch'],
      {input:JSON.stringify(proposal),encoding:'utf8',timeout:30000,windowsHide:true});
    return decisionReply(active.runId,child);
  } catch(error) {return decisionFailure(error);}
}
async function recordInDispatch() {
  try {
    const active=draftGrant();
    if(!active)return unavailable('not-authorized');
    const {key,runId,ask}=active;
    const proposal=JSON.parse(fs.readFileSync(0,'utf8'));
    const book=fs.realpathSync.native(BOOK());
    return await decisionLock(book,key,()=>{
      const page=inspect();
      if(book!==fs.realpathSync.native(BOOK()) || page.rows.some(r=>r.runId===runId &&
        ['failed','completed','preview','unconfirmed','task-readings'].includes(r.kind)))return unavailable('closed-run');
      const next=require('./tenonrail-change-decision.cjs').prepare(key,page,decisionIO,runId,proposal,ask);
      if(next.unresolved)return {...unavailable(next.analysis?.code||'unverified-analysis'),analysis:next.analysis};
      const event=next.reused?next.review:next.row;
      if(event)fs.appendFileSync(book,'\n'+JSON.stringify(event)+'\n','utf8');
      const saved=inspect(),read=resolveDecision(key,saved,'readback');
      if(event && !saved.rows.some(r=>require('node:util').isDeepStrictEqual(event,r)))
        return unavailable('readback-mismatch');
      if(next.invalidated)return read.code==='decision-invalidated'?{...read,analysis:next.analysis}:unavailable('invalidation-mismatch');
      if(read.state!=='current')return read;
      if(read.decision.decisionDigest!==next.row.decisionDigest)return unavailable('readback-mismatch');
      return {...read,reused:next.reused,analysis:next.analysis};
    });
  } catch(error) {return error.code==='EADDRINUSE'?unavailable('decision-busy'):decisionFailure(error,'prepare');}
}

function draftReceipt(page,start,ending) {
  const review=require('./tenonrail-change-decision.cjs').review(start,page);
  if(!review && !page.rows.some(r=>r.runId===start.runId && r.kind==='draft-first'))return;
  return require('./tenonrail-task-result.cjs').draftStatus(page.rows,start,review,ending,BOOK());
}

// 一次技能查询只取一次当前依据。历史结果仍按各自的派发、复核和原件重建。
function draftHistory(project,taskId,expected) {
  const page=inspect();
  const task=page.rows.filter(r=>r.taskId===taskId && r.project===project);
  if(!project || !taskId || page.readError || page.damagedLines.length ||
     !require('node:util').isDeepStrictEqual(task,expected))return;
  const {state,code,decision}=resolveDecision({project,taskId},page);
  return {current:{state,code,decisionDigest:decision?.decisionDigest,write:false},result(runId){
    const start=task.find(r=>r.kind==='dry' && r.runId===runId);
    if(start?.intentId!=='draft' || task.some(r=>r.runId===runId && r.resultProblem))return;
    return draftReceipt(page,start)?.taskResult;
  }};
}

const receiptAuthority=Symbol('receive');
function record(row,authority) {
  const book = BOOK();
  const dir = path.dirname(book);
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
  const r = Object.assign({ at: new Date().toISOString(), actor: 'console' }, row);
  if (['machine','draft'].includes(r.intentId) && ['completed','preview','failed','unconfirmed'].includes(r.kind)) {
    const page=inspect();
    // 收工快照须核验正在写入的本次持有凭据。原账仍用于决定和任务结果，不提前发布终态。
    r.coverage=coverageFor(r.runId,r.inputHold ? {...page,rows:page.rows.concat(r)} : page);
    r.baseline=baselineFor(r.runId,page,false);
    if(r.intentId==='draft') {
      const start=page.rows.find(x=>x.kind==='dry' && x.runId===r.runId);
      if(start?.decisionFormat===2) {
        try {
          const result=draftReceipt(page,start,r);
          if(result?.draftFailure)Object.assign(r,result);
          else if(result)Object.assign(r,{resultVersion:result.taskResult.format,taskResult:result.taskResult,resultDigest:result.taskResult.sha256});
        } catch {r.resultProblem='写稿复核或实际读数无法核实';}
      }
    }
    r.closeRef=coverage('preserveClose',page,r);
  }
  const line=JSON.stringify(r);
  const kind=JSON.parse(line)?.kind;
  if(kind==='result-received' && authority!==receiptAuthority)throw Error('请按原运行和终态摘要签收');
  if(String(kind).startsWith('decision-'))throw Error('技术决定只能经专用接口写入');
  fs.appendFileSync(book, '\n' + line + '\n', 'utf8');
  return r;
}

function inspect() {
  return require('./tenonrail-machine-books.cjs').inspectRows(BOOK(), row =>
    row && typeof row.at === 'string' && typeof row.kind === 'string');
}

function readRows() {
  return inspect().rows;
}

const releaseArchive = 'docs/plan-exec/发布记录/deploy-runs.jsonl';

function gitArchive(runId, source=releaseArchive) {
  const shown = require('./tenonrail-project-git.cjs').gitAt(ROOT,['show','HEAD:'+source]);
  if (shown.status !== 0) return null;
  const found = new Set();
  for (const line of shown.stdout.split(/\r?\n/)) {
    if (!line.includes(runId)) continue;
    try {
      const row = JSON.parse(line);
      if (row.consoleRunId === runId) found.add(JSON.stringify(row));
    } catch { /* 只有可完整核对的 Git 记录才算入库 */ }
  }
  return found;
}

function isLifecycleRow(row) {
  // 技能只转述本次派发，后到的宿主记录不得替换机器的原始终态和结果摘要。
  if(row.kind?.startsWith('decision-') || row.kind==='skill-dispatched')return false;
  // Late observations retain the original terminal and its signed receipt.
  if (row.kind==='release-admission-failed' && row.source==='interruption') return false;
  return !['task-readings','task-usage','result-received','notification-delivered','notification-published','release-wake','release-repair-resumed'].includes(row.kind);
}

function durableRecovery(row, archive, planned) {
  const identity = archive?.shipIdentity;
  const asserted=row?.shipIdentity?.apkSha256;
  // OTA interruptions precede the verify step. The original must retain its
  // pending marker. Only an independently bound inherited APK may fill it.
  const inherited=archive?.preset==='ota_fast' && /^pending:/.test(asserted || '')
    ? require('./tenonrail-deploy-state.cjs').inheritedApkReceipt(row) : null;
  const apkMatches=asserted===archive?.apkSha256 || (!!inherited && !row.effects.apk_upload
    && inherited.sha256===archive.apkSha256 && inherited.bytes===archive.apkBytes);
  // 纯网页没有 APK。恢复原件省略未定义的包摘要，五值身份用空字符串表示同一事实。
  const webWithoutApk=archive?.preset==='web_fast' && archive.apkSha256===undefined &&
    identity?.apkSha256==='' && archive.apkBytes===undefined && !row.effects?.apk_upload &&
    !row.effects?.publish_ota && row.effects?.upload_fast?.request?.sha256===archive.packageSha256 &&
    row.effects?.upload_fast?.request?.revision===archive.revision;
  if (!planned?.taskId || !planned.project || archive?.status !== 'archived'
      || row.ok!==false || !['store','ota_fast','web_fast'].includes(archive.preset)
      || archive.consoleRunId !== row.consoleRunId || archive.consoleRunId !== planned.runId
      || archive.project !== planned.project || archive.taskId !== planned.taskId
      || archive.runId !== row.runId || archive.productHead !== row.shipIdentity?.productHead
      || archive.originalSnapshot !== row.shipIdentity?.snapshotHead || archive.originalSnapshot !== identity?.snapshotHead
      || !/^[a-f0-9]{40}$/.test(archive.productHead || '') || !/^[a-f0-9]{40}$/.test(archive.originalSnapshot || '')
      || !/^\d{1,16}$/.test(archive.revision || '') || !/^[a-f0-9]{64}$/.test(archive.packageSha256 || '')
      || (!webWithoutApk && archive.apkSha256 !== identity.apkSha256) || identity.onlineRevision !== archive.revision
      || identity.nativeRevision !== archive.revision
      || (archive.preset==='web_fast'
        ? !!identity.otaRevision || !!archive.apkSha256 || row.steps?.some(step=>['publish_ota','apk_upload'].includes(step.id))
        : identity.otaRevision !== archive.revision || !apkMatches)
      || (archive.preset !== 'web_fast' && (!/^[a-f0-9]{64}$/.test(archive.apkSha256 || '') || !(archive.apkBytes > 0)))
      || !Array.isArray(archive.verifiedSteps)
      || !(archive.preset==='web_fast' ? ['qa_local','deploy_pack','upload_fast','verify'] : ['publish_ota','upload_fast','verify']).every(id =>
        archive.verifiedSteps.some(step => step.id === id && step.status === 'ok'))) return null;
  return archive;
}

function recoveryPath() {
  return path.join(ROOT, 'docs/plan-exec/发布记录/deploy-recovered.jsonl');
}

function failureSummary(steps) {
  const bad=steps.filter(step=>step?.status==='error');
  if (!bad.length) return '';
  const {redact}=require('./tenonrail-redact.cjs');
  return bad.map(step=>{
    const reasons=Array.isArray(step.causeSummary) && step.causeSummary.length ? step.causeSummary : [step.error || step.detail];
    const cause=reasons.filter(Boolean).map(text=>redact(text)).join('、');
    const id=redact(step.id || '');
    return !cause ? '' : (!id || cause.startsWith(id+' ') ? cause : id+' '+cause);
  }).filter(Boolean).join(' ｜ ');
}

// A remote receipt and a closed repair are separate facts. A failed handoff
// must not cause a second upload and must not disappear behind an online revision.
function pendingSettlements(planned,runs,files=path.join(ROOT,'.tenonrail/release-repairs'),load) {
  const last=runs.at(-1);
  if(!planned || !last?.onlineRevision || !(last.recovery || last.recordedInGit && last.ok)) return [];
  const priors=runs.slice(0,-1).filter(r=>!r.ok);
  if(!priors.length)return [];
  const transitions=require('../tenonrail-evolution-rhythm.cjs').checkedProductSequence(runs,{
    consoleRunId:planned.runId,project:planned.project,taskId:planned.taskId},files);
  if (!transitions) return priors.map(r=>r.runId);
  let pending,ledger;
  try {
    const inbox=require('./tenonrail-summon-inbox.cjs');
    ledger=load ? load() : inbox.readRows({strict:true});
    pending=inbox.pendingFor(ledger,'release',-Infinity);
  } catch {return priors.map(r=>r.runId);}
  return priors.filter(prior=>{
    if (!prior.productHead) return true;
    if (pending.some(r=>r.source==='release-close' && r.runId===prior.runId && r.consoleRunId===planned.runId))return true;
    if(!/^[\w-]+$/.test(prior.runId || '')) return true;
    const dir=path.join(files,prior.runId);
    try {
      const handoff=require('../tenonrail-evolution-rhythm.cjs').checkedHandoff(dir,{
        runId:prior.runId,consoleRunId:planned.runId,project:planned.project,taskId:planned.taskId,
        originalSnapshot:prior.snapshot,productHead:prior.productHead});
      if (!handoff || (handoff.productRepair?.productHead || prior.productHead)!==runs[runs.indexOf(prior)+1]?.productHead
          || !handoff.groups.every(g=>last.steps?.some(s=>s.id===g.step && s.status==='ok'))) return true;
      const key='round-'+handoff.anchor;
      const paired=row=>row.scope==='release' && row.fingerprint===key && row.runId===prior.runId && row.consoleRunId===planned.runId;
      const source=ledger.findIndex(r=>paired(r) && r.source==='release-close' && r.summon && r.taskId===planned.taskId && r.snapshotHead===prior.snapshot);
      if (source<0 || !ledger.slice(source+1).some(r=>paired(r) && r.action==='ack' && r.source==='verified-successor'
          && r.successor===last.runId && r.snapshot===last.snapshot && r.revision===last.onlineRevision)) return true;
      const verified=JSON.parse(fs.readFileSync(path.join(dir,'verified.json'),'utf8'));
      return JSON.stringify(verified.productRepair)!==JSON.stringify(handoff.productRepair)
        || verified.handoffDigest!==handoff.digest || verified.originalRun!==prior.runId
        || verified.taskId!==planned.taskId || verified.consoleRunId!==planned.runId
        || verified.successor!==last.runId || verified.snapshotHead!==last.snapshot
        || verified.repairHead!==handoff.machineHead || verified.productHead!==last.productHead
        || verified.onlineRevision!==last.onlineRevision;
    } catch {return true;}
  }).map(r=>r.runId);
}

// 发版意图也承载进度、核对和补齐。只有明确启动命令才有资格改变派发归属。
// 新账优先采用入口已解析的执行口令，旧账只认明确原话。
function releaseLaunch(row) {
  return row?.kind==='planned' && row.intentId==='release'
    && ['发版','升号发版','打壳发版','热更发版','热更','交付商店包','商店包发版'].includes(row.releaseAction ?? row.input);
}
function latestReleasePlan(rows, project) {
  return rows.findLast(r=>r.project===project && releaseLaunch(r));
}

// 发版轮失败与原任务结束是两件事。只认当前项目最后一次派发，任何真实终态都不可重开。
// 施工中间提交可以交给原单重验，不能当作完成。失败、缺测和普通退出 3 均不认。
function writerSubmitted(row,rows) {
  if (!row || row.intentId!=='machine') return false;
  if (row.kind==='completed' && row.exitCode===0) return true;
  if (row.kind!=='failed' || row.exitCode!==3 || !row.repairDispatch || !row.repairOrder || !row.repairPath) return false;
  const read=rows.findLast(r=>r.runId===row.runId && r.kind==='task-readings' && r.machine==='tenonrail-machine-edit'
    && r.taskId===row.taskId && r.project===row.project && r.path===row.repairPath);
  const proof=read?.readings;
  return !!(proof?.latestTest==='red' && proof.impactIncomplete!==true &&
    /^[a-f0-9]{7,40}$/.test(proof.sha || '') && proof.directChecks>0 && proof.remaining>0 &&
    proof.impactChecks>=proof.remaining && proof.recheckSuites?.length===proof.remaining &&
    rows.indexOf(read)<rows.indexOf(row));
}

function repairOrder(rows,project,taskId) {
  if (!project || !taskId) return null;
  const plan=latestReleasePlan(rows,project);
  if (!plan?.runId || plan.taskId!==taskId || rows.some(r=>r.project===project && r.taskId===taskId && r.kind==='skill-cancelled')) return null;
  const own=rows.filter(r=>r.runId===plan.runId);
  if (own.some(r=>['failed','completed','unconfirmed','denied'].includes(r.kind))) return null;
  const last=own.findLast(r=>r.kind==='release-repair-assigned' || r.kind==='running' || r.kind==='release-repair-resumed');
  if (last?.kind!=='release-repair-assigned' || last.actor!=='tenonrail-evolution-machine' || last.intentId!=='release'
      || last.taskId!==taskId || last.project!==project || !/^[\w-]+$/.test(last.roundId || '')
      || !/^[a-f0-9]{64}$/.test(last.anchor || '') || !last.groups?.length
      || ![last.snapshot,last.before,last.productHead].every(v=>/^[a-f0-9]{40}$/.test(v || ''))
      || !own.some(r=>r.kind==='running' && r.project===project && r.taskId===taskId && r.intentId==='release')) return null;
  return last;
}

function describeOrder(order) {
  const groups=order.groups.map(g=>g.step+'/'+g.gate+(g.owner?' → '+g.owner:'')).join('、');
  const product=order.groups.some(g=>g.check==='dependency-cycle-growth')
    && order.groups.every(g=>['dependency-cycle-growth','cut-quality-baseline'].includes(g.check));
  return '[进化机派单] '+order.project+' '+order.taskId+' '+order.roundId+' '+groups
    +(order.groups.length===1 && order.groups[0].gate==='suite:accept-req-gate' && order.groups[0].check==='missing-registered-probe'
      ?'。监督按原刀和独立复审交回探针恢复方案，用中控走链 --finish，附 --request、--claim、--target、--fix、--changes，不传 --release'
      :order.groups.some(g=>g.check==='load-mark-cancellation') && require('../tenonrail-evolution-rhythm.cjs').isTimingGroup(order.groups)
        ?'。核对原稿及独立双审，确认是暂停漏换加载记录后，用中控走链 --finish 交回唯一恢复块，附 --request、--claim、--target、--fix、--changes，不传 --release'
      :product?'。监督交回消环方案，用中控走链 --finish，附 --request、--claim、--target、--fix、--changes，不传 --release'
      :'。监督用中控改机器件交回')+' --task-id='+order.taskId+' --repair-order='+order.anchor
    +'。原派发 '+order.runId+' 负责复验、续发和核销。'+(order.why || '');
}

// 已验线上与清理核对分别记账。清理待核不授权重新打包或上传，也不替旧单签收。
function pendingCleanup(row) {
  const step=row?.steps?.find(s=>s?.id==='prune_ota');
  const effect=row?.effects?.prune_ota;
  const receipt=effect?.receipt;
  if (row?.cleanupPending) return true;
  if (!step && !effect && !row?.cleanup) return false;
  if (step?.status==='deferred' || step?.status==='error' || row?.cleanup?.status==='failed') return true;
  if (!effect) return !!row?.cleanup?.schema;
  if (effect.phase!=='confirmed' || !receipt || receipt.status!==step?.status) return true;
  if (row.cleanup && JSON.stringify(row.cleanup)!==JSON.stringify(receipt)) return true;
  if (step.status==='skipped') return false;
  if (step.status!=='ok') return true;
  // 早期归档保留原口径，不能据此宣称取得新版双通道存续证据。
  if (receipt.schema===undefined) return false;
  const ops=receipt.operations;
  if (receipt.schema!==2 || !row.runId || !Array.isArray(ops) || ops.length!==2
      || ops[0]?.file!=='scripts/prune-retired-bundle-files.cjs' || ops[0].ok!==true
      || ops[0].site?.runId!==row.runId || ops[1]?.file!=='scripts/prune-ota-oss.cjs'
      || ops[1].ok!==true || ops[1].protection?.runId!==row.runId) return true;
  const proof=ops[1].protection;
  const verified=row.effects.verify;
  const ota=row.effects.publish_ota;
  return verified?.phase!=='confirmed' || verified.receipt?.checked!==true || ota?.phase!=='confirmed'
    || !verified.receipt.revision || verified.receipt.revision!==ota.request?.revision
    || !Array.isArray(proof.before) || proof.before.length!==2
    || proof.before[0]?.channel!=='latest' || proof.before[0].revision!==verified.receipt.revision
    || proof.before[1]?.channel!=='stable' || JSON.stringify(proof.before)!==JSON.stringify(proof.after);
}

function releaseOutcome(planned, terminal, runs, live, events, needs = [], alive = false, jobAlive = false, unsettled = []) {
  if (!planned) return null;
  const caller = events.filter(row=>row.runId===planned.runId && row.project===planned.project && row.taskId===planned.taskId);
  const cancelled = events.some(row=>row.kind==='skill-cancelled' && row.project===planned.project && row.taskId===planned.taskId);
  const noChanges = caller.findLast(row=>row.kind==='release-no-changes');
  const admittedError = caller.findLast(row=>row.kind==='release-admission-failed');
  const last = runs.at(-1);
  // An older green run cannot settle a later attempt. After the live state rotates,
  // keep the last archived external checkpoint until the matching recovery is proven.
  const newerLive=live && live.runId!==last?.runId && !runs.some(row=>row.runId===live.runId);
  const closed = !newerLive && last?.onlineRevision && (last.recovery || last.ok && last.recordedInGit===true) ? last : null;
  if (!newerLive && !closed && last?.unverifiedEffects?.length) {
    needs=[...new Set([...needs,...last.unverifiedEffects])];
  }
  const steps = closed?.steps || live?.steps || last?.steps || [];
  const current = steps.findLast(step=>step.status==='running' || step.status==='error');
  const lastSuccess = steps.findLast(step=>step.status==='ok');
  const base = {project:planned.project || '',taskId:planned.taskId || '',
    roundId:closed?.runId || live?.runId || last?.runId || admittedError?.failureId || '',snapshot:closed?.snapshot || live?.shipReadHead || last?.snapshot || '',
    productHead:closed?.productHead || live?.shipProductHead || last?.productHead || live?.interruption?.productHead || admittedError?.productHead || '',
    lastSuccessfulStep:lastSuccess?.id || '',currentStep:current?.id || live?.interruption?.stage || admittedError?.stage || '',
    onlineRevision:closed?.onlineRevision || '',needs};
  if (closed?.cleanupPending) return {...base,state:'external-pending',currentStep:'prune_ota',
    needs:Array.from(new Set(['prune_ota',...unsettled])),why:'线上已验证，原轮清理回执待核。不得重复上传或重放清理。'};
  if (closed && unsettled.length) return {...base,state:'settlement-pending',currentStep:'repair-settlement',
    needs:unsettled,why:'线上版本已读回，原轮修复交接尚未核销。仅核对原轮，不再外发。'};
  if (closed) return {...base,state:'completed',evidence:closed.recovery ? 'recovered-archive' : 'committed-archive'};
  if (live?.state==='running' && alive) return {...base,state:'running',cancelRequested:cancelled};
  if (needs.length || live?.state==='ok' || last?.ok) return {...base,state:'external-pending',
    why:!newerLive && last?.unlinkedArchive ? '历史补发有归档，但缺原任务与核验步骤的绑定，禁止重复外发'
      : needs.length ? '外部步骤仍待同轮核对' : '线上结果已回读，等待原轮归档'};
  if (cancelled) return {...base,state:'cancelled'};
  const order=repairOrder(events,planned.project,planned.taskId);
  if (order?.runId===planned.runId && order.roundId===base.roundId && order.productHead===base.productHead
      && order.snapshot===base.snapshot && !['completed','failed'].includes(terminal?.kind)) {
    return {...base,state:'repair-pending',currentStep:'监督按单施工',order:order.anchor,why:describeOrder(order)};
  }
  if (live?.state==='failed' && terminal?.kind==='running' && jobAlive) {
    return {...base,state:'running',currentStep:'自动修红或复核',cancelRequested:false};
  }
  if (noChanges && terminal?.kind==='completed' && !last) return {...base,state:'no-changes',why:noChanges.why};
  if (terminal?.kind==='failed' || last || live) return {...base,state:'blocked',
    why:failureSummary(steps.map(step=>{
      const sources=(live?.reds || []).filter(red=>red.step===step.id);
      if (!sources.length) return step;
      const facts=sources.flatMap(red=>red.gate?.startsWith('suite:') ? [red.gate]
        : red.causeSummary?.length ? red.causeSummary : [red.message].filter(Boolean));
      return facts.length ? {...step,causeSummary:facts} : step;
    })) || require('./tenonrail-redact.cjs').redact(live?.interruption?.why || admittedError?.why || (live?.state==='running' ? '原轮进程已退出' : '本任务尚无可核验的发版终态'))};
  return {...base,state:terminal?.kind==='running'?'running':'planned'};
}

function releaseCancelled(runId) {
  if (!runId) return false;
  const book=inspect();
  if (book.readError || book.damagedLines.length) throw Error('派发账未核实，不能确认发版任务仍有效');
  const planned=book.rows.find(row=>row.kind==='planned' && row.intentId==='release' && row.runId===runId);
  return !!(planned?.taskId && planned.project && book.rows.some(row=>row.kind==='skill-cancelled' && row.taskId===planned.taskId && row.project===planned.project));
}

// 按原派发读控制权。此视图不参与写账、终态摘要和启动授权。新成功不得覆盖早先的阻断。
function releaseControl(plan,rows,runs,outcome,digest) {
  if (!plan?.project || !plan.taskId || !outcome) return null;
  const own=rows.filter(r=>r.project===plan.project && r.taskId===plan.taskId);
  const launches=own.slice(0,own.indexOf(plan)+1).filter(releaseLaunch);
  if (launches.at(-1)?.runId!==plan.runId) return null;
  const previous=launches.slice(0,-1).map(p=>p.runId);
  const current=own.filter(r=>r.runId===plan.runId);
  const orders=current.filter(r=>r.actor==='tenonrail-evolution-machine' && r.kind==='release-repair-assigned');
  const sources=[...new Set(orders.map(r=>r.roundId))];
  const writers=new Set(current.filter(r=>r.kind==='running' && r.repairWriter && r.repairOrder
    && orders.some(o=>o.anchor===r.repairOrder && o.at<=r.at)
    && own.some(t=>t.runId===r.repairWriter && writerSubmitted(t,own)
      && t.repairOrder===r.repairOrder && t.repairDispatch===plan.runId && t.at<=r.at)).map(r=>r.repairWriter));
  const last=runs.at(-1),prior=runs.slice(0,-1);
  const shipped=!!digest && outcome.state==='completed' && last?.recordedInGit===true
    && last.runId===outcome.roundId && !!last.onlineRevision && last.onlineRevision===outcome.onlineRevision;
  const moves=shipped && prior.length && prior.some(row=>row.productHead!==last.productHead)
    ? require('../tenonrail-evolution-rhythm.cjs').checkedProductSequence(runs,{
      consoleRunId:plan.runId,project:plan.project,taskId:plan.taskId}) : [];
  const repaired=shipped && !!moves && prior.length>0 && !!last.productHead && prior.every(row=>row.ok===false
    && row.recordedInGit===true && !!row.productHead && row.runId!==last.runId)
    && new Set(prior.map(r=>r.runId)).size===prior.length;
  const branch=repaired?'verified-successor':shipped && last.recovery?'recovered-archive'
    :shipped && previous.length?'new-dispatch':shipped && prior.length?'unlinked':shipped?'direct':outcome.state;
  return {branch,dispatch:plan.runId,previousDispatches:previous,assignedRounds:sources,
    ...(repaired && moves?.length?{productRepairs:moves}:{}),
    writerRuns:[...writers],verifiedRounds:repaired?prior.map(r=>r.runId):[],
    watcherResumes:current.filter(r=>r.kind==='release-repair-resumed').length};
}

// 唤醒请求记录的是传输结果。接手只认此后原单的交件或同摘要签收，不据此改变发布状态。
function wakeEvidence(wake,plan,rows,digest,received,predecessor) {
  const view={state:wake.state,event:wake.event,at:wake.at};
  const index=rows.indexOf(wake);
  if (!plan?.project || !plan.taskId || !wake.key || wake.runId!==plan.runId || index<0) return view;
  const after=rows.slice(index+1);
  if (wake.event==='result') {
    const linked=wake.key===predecessor?.digest;
    if (received && (wake.key===digest || linked) && after.some(row=>row.runId===plan.runId &&
        ((row.kind==='result-received' && row.receiver && row.digest===digest && (!linked || row.sourceDigest===wake.key)) ||
        (row.kind==='notification-delivered' && row.digest===wake.key && row.actor==='tenonrail-host-notify' && row.by)))) view.received=true;
    return view;
  }
  const own=r=>r.project===plan.project && r.taskId===plan.taskId;
  if (wake.event!=='repair' || !rows.slice(0,index).some(r=>own(r) && r.runId===plan.runId
      && r.kind==='release-repair-assigned' && r.actor==='tenonrail-evolution-machine' && r.anchor===wake.key)) return view;
  const writer=after.find(r=>own(r) && r.repairDispatch===plan.runId && r.repairOrder===wake.key
    && r.runId && writerSubmitted(r,rows));
  if (writer) {
    view.writerRun=writer.runId;
    view.submitted=true;
    view.resumed=after.slice(after.indexOf(writer)+1).some(r=>own(r) && r.runId===plan.runId
      && r.kind==='running' && r.repairOrder===wake.key && r.repairWriter===writer.runId);
  }
  return view;
}

// v2 覆盖项目、任务、派发、轮次、步骤、版本和制品。只回放末轮尚未入库这一种变化。
function archiveNotice(plan,terminal,signature,outcome,events) {
  const [id,,runs]=signature, last=runs.at(-1);
  if (!releaseLaunch(plan) || plan.receiptVersion!==2 || outcome?.state!=='completed' ||
      outcome.evidence!=='committed-archive' || outcome.control?.dispatch!==id ||
      outcome.control.branch==='unlinked' || outcome.needs?.length || !last?.ok ||
      !last.runId || !last.snapshot || !last.productHead || !last.onlineRevision ||
      last.runId!==outcome.roundId || last.recordedInGit!==true || last.recovery ||
      events.some(r=>r.kind==='skill-cancelled' && r.project===plan.project && r.taskId===plan.taskId)) return;
  const before=signature.slice();
  before[2]=[...runs.slice(0,-1),{...last,recordedInGit:false}];
  const digest=terminalDigest(before);
  const sent=events.slice(events.indexOf(terminal)+1).find(r=>r.kind==='notification-published' &&
    r.actor==='tenonrail-host-notify' && r.runId===id && r.digest===digest && r.host && r.channel);
  if (sent) return {digest,roundId:last.runId};
}

function terminalDigest(signature) {
  return crypto.createHash('sha256').update(JSON.stringify(signature)).digest('hex');
}

// 状态展示取用本次决定复核刚读到的原件。历史派发与当前决定可属于不同运行号，不能混用。
function statusInputs(source,page,io=decisionIO,resolve=resolveDecision) {
  let coverage,baseline,current;
  if(source.intentId==='draft' && source.taskId && source.project) {
    const observe=(read,save)=>(id,book,...args)=>{
      const result=read(id,book,...args);
      if(id===source.runId && book===page && !args.length)save(result);
      return result;
    };
    current=resolve(source,page,'current',{...io,
      coverageFor:observe(io.coverageFor,value=>{coverage=value;}),
      baselineFor:observe(io.baselineFor,value=>{baseline=value;})});
  }
  return {current,coverage:coverage??io.coverageFor(source.runId,page),
    baseline:baseline??io.baselineFor(source.runId,page)};
}

function runStatus(runId, releaseFile = path.join(ROOT, releaseArchive), draftInput) {
  const { inspectRows } = require('./tenonrail-machine-books.cjs');
  const dispatch = inspect();
  const rows = dispatch.rows.filter(row => row.runId === runId && isLifecycleRow(row));
  const release = inspectRows(releaseFile);
  const archivedRows = release.rows.filter(row => row.consoleRunId === runId);
  const sealed = archivedRows.length && releaseFile === path.join(ROOT, releaseArchive) ? gitArchive(runId) : null;
  const stateStore = require('./tenonrail-deploy-state.cjs');
  const state = releaseFile === path.join(ROOT, releaseArchive) ? stateStore.readState() : null;
  const planned = dispatch.rows.find(row=>row.runId===runId && row.intentId==='release' && row.kind==='planned');
  const history = state !== null || (archivedRows.length && releaseFile === path.join(ROOT, releaseArchive))
    ? inspectRows(recoveryPath()) : { rows: [], readError: null, damagedLines: [] };
  const candidates=!history.readError && !history.damagedLines.length
    ? history.rows.filter(entry=>entry.consoleRunId===runId && entry.status==='archived') : [];
  const committedRecoveries=candidates.length && sealed ? gitArchive(runId,'docs/plan-exec/发布记录/deploy-recovered.jsonl') : null;
  const runs = archivedRows.map(row => {
    // Local proof can prevent another upload; only the two Git records can finish the task.
    const archived=candidates.findLast(entry=>durableRecovery(row,entry,planned));
    const durable=archived && sealed?.has(JSON.stringify(row)) && committedRecoveries?.has(JSON.stringify(archived)) ? archived : null;
    const recovery=durable ? {at:durable.at,revision:durable.revision,packageSha256:durable.packageSha256} : null;
    const steps=durable ? durable.verifiedSteps : row.steps;
    const unsettled=!recovery && row.ok===false ? stateStore.reconciliationNeed(row) : [];
    if (archived && !durable) unsettled.push('archive');
    const legacy=unsettled.length && history.rows.some(item=>item.status==='archived' && item.runId===row.runId
      && item.originalSnapshot===row.shipIdentity?.snapshotHead && !item.consoleRunId && !item.taskId);
    return {
      ...(pendingCleanup(row) ? {cleanupPending:true} : {}),
      recordedInGit: sealed ? sealed.has(JSON.stringify(row)) : null,
      runId: row.runId || '',
      ok: row.ok === true,
      snapshot: row.shipIdentity?.snapshotHead || row.head || '',
      productHead: row.shipIdentity?.productHead || '',
      steps: Array.isArray(steps) ? steps.filter(Boolean).map(step => ({ id: step.id, status: step.status,
        ...(step.status==='error' ? {error:failureSummary([{...step,id:''}]).trim()} : {}) })) : [],
      onlineRevision: recovery?.revision || (/^\d+$/.test(row.shipIdentity?.onlineRevision || '') ? row.shipIdentity.onlineRevision : ''),
      ...(recovery ? {recovery} : {}),
      ...(unsettled.length ? {unverifiedEffects:unsettled,...(legacy ? {unlinkedArchive:true} : {})} : {}),
      intake: row.autoCommit ? { ok: row.autoCommit.ok === true, sha: row.autoCommit.sha || '',
        committed: Number.isInteger(row.autoCommit.committed) ? row.autoCommit.committed : null } : null,
    };
  });
  const lifecycle = rows.map(row => ({ at: row.at, kind: row.kind, intentId: row.intentId,
    exitCode: Number.isInteger(row.exitCode) ? row.exitCode : null }));

  const shellBumps = dispatch.rows.filter(row=>row.runId===runId && row.kind==='release-shell-bump-verified'
    && row.intentId==='release' && row.taskId===planned?.taskId && row.project===planned?.project
    && row.at>=planned?.at && /^[a-f0-9]{40}$/i.test(row.fromProductHead || '')
    && /^[a-f0-9]{40}$/i.test(row.productHead || '')).map(row=>({fromProductHead:row.fromProductHead,productHead:row.productHead}));
  const terminal = lifecycle.at(-1);
  // 旧轮摘要继续按原协议验证，不回填身份。已有的项目或原任务必须与唯一派发一致。
  // 新派发把范围、版本和实物摘要也纳入签收，不接受删掉归属字段后降回旧协议。
  const scoped=!!(planned?.taskId&&planned.project);
  const sealedScope=planned?.receiptVersion===2;
  const conflict=r=>r.project!==planned.project||r.taskId!==planned.taskId;
  const mismatch=!!planned&&(
    rows.filter(r=>r.kind==='planned'&&r.intentId==='release').length!==1||
    (sealedScope&&!scoped)||
    (scoped&&(archivedRows.some(r=>(sealedScope||r.project!==undefined||r.taskId!==undefined)&&conflict(r))||
      rows.some(r=>r.intentId==='release'&&['running','completed','failed'].includes(r.kind)&&
        (r.project!==undefined||r.taskId!==undefined)&&conflict(r)))));
  const signature=shellBumps.length?[runId,lifecycle,runs,shellBumps]:[runId,lifecycle,runs];
  if(sealedScope)signature.push([2,planned.project,planned.taskId,archivedRows.map(r=>[
    r.runId,r.project,r.taskId,r.shipIdentity?.revision,r.shipIdentity?.nativeRevision,
    r.shipIdentity?.otaRevision,r.shipIdentity?.apkSha256])]);
  if([2,3].includes(rows.at(-1)?.resultVersion) && terminal?.intentId==='draft')
    signature.push([rows.at(-1).resultVersion,rows.at(-1).resultDigest]);
  const digest = !mismatch&&['completed', 'failed'].includes(terminal?.kind) && terminal.exitCode !== null
    ? terminalDigest(signature) : null;
  const sameRun = state?.consoleRunId === runId ? state : null;
  const job=rows.findLast(row=>row.kind==='running' && row.intentId==='release'
    && row.project===planned?.project && row.taskId===planned?.taskId);
  const jobAlive=Number.isSafeInteger(job?.pid) && job.pid>0 && stateStore.pidMayBeAlive(job.pid);
  const outcome = mismatch ? {state:'unconfirmed',why:'发版归档与派发归属不一致'} : releaseOutcome(planned,terminal,runs,sameRun,dispatch.rows,
    stateStore.reconciliationNeed(sameRun),sameRun?.state==='running' && stateStore.pidMayBeAlive(Number(sameRun.pid)), jobAlive,
    releaseFile === path.join(ROOT, releaseArchive) ? pendingSettlements(planned,runs) : []);
  if (!mismatch && outcome && releaseFile===path.join(ROOT,releaseArchive) && !dispatch.readError && !dispatch.damagedLines.length
      && !release.readError && !release.damagedLines.length) {
    const control=releaseControl(planned,dispatch.rows,runs,outcome,digest);
    if (control) outcome.control=control;
  }
  const predecessor=digest && sealedScope && outcome?.control
    ? archiveNotice(planned,terminal,signature,outcome,dispatch.rows) : undefined;
  const receipts = new Map();
  for (const row of dispatch.rows) {
    if (digest && row.kind === 'result-received' && row.runId === runId && row.digest === digest
      && !receipts.has(row.receiver)) receipts.set(row.receiver, { receiver: row.receiver, at: row.at });
  }
  /* 2026-12-02 宿主自适应通知：读 tenonrail-host-notify 落的送达回执，
     不再写死 unknown——通知真送达了就要在 runStatus 里看得见（按通道去重、取最新）。 */
  const notificationChannels = new Map();
  const publications = new Set();
  for (const row of dispatch.rows) {
    if (!digest || row.runId!==runId || (row.digest!==digest && !(predecessor && row.digest===predecessor.digest)) || !row.host || !row.channel) continue;
    const key=JSON.stringify([row.host,row.channel,row.digest]);
    if (row.kind==='notification-published' && row.actor==='tenonrail-host-notify') publications.add(key);
    if (row.kind==='notification-delivered' && row.actor==='tenonrail-host-notify' && row.by && publications.has(key)) {
      notificationChannels.set(row.channel, { channel: row.channel, host: row.host || '', at: row.at, by: row.by || '' });
    }
  }
  const notification = notificationChannels.size ? [...notificationChannels.values()].sort(function (a, b) {
    return String(b.at).localeCompare(String(a.at)); }).map(function (x) { return x.channel; }).join(',') : 'unknown';
  const wake=dispatch.rows.findLast(row=>row.runId===runId && row.actor==='tenonrail-host-notify' && row.kind==='release-wake');
  let detail;
  if (!planned && !dispatch.readError && !dispatch.damagedLines.length && ['completed','failed'].includes(terminal?.kind)) {
    try { detail=require('./tenonrail-task-result.cjs').writerStatus(dispatch.rows,runId); }
    catch { detail={resultProblem:'原派发、读数或分项回执无法核实'}; }
  }
  const source=rows.find(x=>x.kind==='dry'&&['machine','draft'].includes(x.intentId));
  if (source) {
    const closed=coverage('readClose',dispatch,runId);
    const {current,coverage:live,baseline}=statusInputs(source,dispatch);
    detail={...detail,coverage:live,coverageAtClose:closed.coverage??closed,
      baseline,baselineAtClose:closed.baseline??closed};
    if(current) {
      const issued=dispatch.rows.find(r=>r.kind==='decision-issued' && r.runId===runId);
      detail.changeDecision={...current,issuedInRun:issued?.decisionDigest??null};
      const end=rows.at(-1);
      if(['completed','failed'].includes(end?.kind) && (source.decisionFormat===2 || end.resultVersion ||
        end.resultDigest || end.taskResult || end.resultProblem)) {
        try {
          const receipt=draftReceipt(dispatch,source);
          if((end.resultProblem || end.draftFailure) && !receipt?.draftFailure ||
              (!receipt && (end.resultVersion || end.resultDigest || end.taskResult)))
            throw Error('missing-review');
          if(receipt)Object.assign(detail,receipt);
        } catch {detail.resultProblem='写稿决定、执行读数或回执无法核实';}
      }
    }
  }
  const evidence=dispatch.rows.some(r=>r.runId===runId && r.kind?.startsWith('decision-'));
  const boundDraft=terminal?.intentId==='draft' && ([2,3].includes(rows.at(-1)?.resultVersion) ||
    [2,3].includes(rows.at(-1)?.taskResult?.format) || source?.decisionFormat===2);
  if(rows.some(r=>r.kind==='draft-first' || r.draftFailure) && ['completed','failed'].includes(terminal?.kind) &&
      !detail?.taskResult && !detail?.resultProblem)
    detail={...detail,resultProblem:'写稿首件缺本次决定依据，保留原始失败'};
  if((evidence || boundDraft) && !detail?.changeDecision)
    detail={...detail,resultProblem:'缺少写稿决定的原项目或任务'};
  if(source?.intentId==='draft' && source.decisionFormat===2) {
    try {
      const origin=require('./tenonrail-task-baseline.cjs').draftOrigin(dispatch,source,detail,draftInput);
      if(origin)detail.draftOrigin=origin;
    } catch {detail.draftOrigin={kind:'unverified',reason:'unreadable-input'};}
  }
  return { runId, lifecycle, runs, shellBumps, digest, ...(predecessor?{archiveNotice:predecessor}:{}), ...detail, ...(wake?{wake:wakeEvidence(wake,planned,dispatch.rows,digest,notificationChannels.size || receipts.size,predecessor)}:{}), receivers: [...receipts.values()], outcome, notification: notification, notificationState:notificationChannels.size?'delivered':publications.size?'published':'unconfirmed', notificationChannels: [...notificationChannels.values()],
    dispatchProblems: { readError: dispatch.readError, damagedLines: dispatch.damagedLines },
    archiveProblems: { readError: release.readError, damagedLines: release.damagedLines } };
}

function taskReleaseStatus(project, taskId, isRelease, io = { inspect, runStatus }) {
  if (!project || !taskId) return null;
  const dispatch = io.inspect();
  const planned = dispatch.rows.findLast(row => row.project === project && row.taskId === taskId
    && releaseLaunch(row) && isRelease(row.releaseAction ?? row.input));
  if (!planned) return null;
  const status = io.runStatus(planned.runId);
  const verified = status.runId === planned.runId && status.outcome?.project === project && status.outcome?.taskId === taskId
    && [dispatch, status.dispatchProblems, status.archiveProblems].every(book => !book.readError && !book.damagedLines.length);
  const outcome = verified && status.outcome;
  const release = outcome?.state === 'completed' && status.runs.findLast(row => row.runId === outcome.roundId);
  return {
    consoleRunId: planned.runId,
    outcome: outcome || { state: 'unconfirmed', why: '发版派发或归档凭据未读全' },
    at: release?.recovery?.at || status.lifecycle.at(-1)?.at || planned.at,
    receipt: release || null,
    notification: verified ? status.notification : 'unknown',
    ...(status.wake ? {wake:status.wake} : {}),
    notificationState: verified ? status.notificationState : 'unconfirmed',
  };
}

function recoveredTaskRelease(project, taskId) {
  if (!project || !taskId) return null;
  const dispatch = inspect();
  const { inspectRows } = require('./tenonrail-machine-books.cjs');
  const history = inspectRows(recoveryPath());
  if (dispatch.readError || dispatch.damagedLines.length || history.readError || history.damagedLines.length) return null;
  const durableIds = new Set(history.rows.filter(row => row.project === project && row.taskId === taskId
    && row.status === 'archived').map(row => row.consoleRunId));
  const state = require('./tenonrail-deploy-state.cjs').readState();
  if (state?.consoleRunId) durableIds.add(state.consoleRunId);
  const candidates = dispatch.rows.filter(row => row.project === project && row.taskId === taskId
    && row.intentId === 'release' && row.kind === 'planned' && durableIds.has(row.runId));
  for (const candidate of candidates.reverse()) {
    const current = runStatus(candidate.runId);
    if (['settlement-pending','external-pending'].includes(current.outcome?.state) || current.archiveProblems.readError || current.archiveProblems.damagedLines.length) continue;
    const release = current.runs.findLast(row => row.recovery);
    if (release) return { ...release, consoleRunId: candidate.runId };
  }
  return null;
}

// 拉取方读完终态后回传其摘要。系统推送有独立的送达语义。
// 同一个接收方的并发签收受操作系统互斥。只有持锁者能做最后一次读回和追加。
// 竞争方只在账本发生变化时读原回执，不凭“正在处理”宣告签收。进程退出自动释放。
async function acknowledge(runId,digest,receiver,releaseFile){
  if(typeof runId!=='string'||!runId||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)||
      typeof receiver!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(receiver))
    throw Error('结果签收需要终态摘要和接收方名称');
  const book=fs.realpathSync.native(BOOK());
  const lock='result:'+crypto.createHash('sha256').update(JSON.stringify([runId,receiver])).digest('hex');
  function receive(append){
    if(book!==fs.realpathSync.native(BOOK()))throw Error('签收前派发账位置变化');
    const current=runStatus(runId,releaseFile);
    const archived=current.archiveNotice?.digest===digest;
    if((current.digest!==digest && !archived) || !current.digest || [current.dispatchProblems,current.archiveProblems]
      .some(b=>b.readError||b.damagedLines.length))throw Error('终态缺失、已变化或账不完整，请重新读取');
    if(current.resultProblem)throw Error(current.resultProblem);
    const prior=current.receivers.find(r=>r.receiver===receiver);
    const target={receiver,digest:current.digest,...(archived?{sourceDigest:digest,roundId:current.archiveNotice.roundId}:{})};
    if(prior)return {...target,at:prior.at,reused:true};
    if(!append)return null;
    if((current.changeDecision && current.changeDecision.state!=='absent') || [2,3].includes(current.taskResult?.format)) {
      const active=current.changeDecision?.decision,ref=current.taskResult?.scope.decision;
      if(!active || !ref || active.decisionDigest!==ref.decisionDigest ||
        active.intentVersion!==ref.intentVersion || active.decisionVersion!==ref.decisionVersion)
        throw Error('原决定已失效或缺少本次复核凭据，保留历史结果');
      if(active.producer==='machine' && (current.taskResult.format!==3 ||
        current.taskResult.adoption?.status!=='passed' || current.taskResult.exitCode!==0))
        throw Error('机器首件采用未核实，保留历史结果');
    }
    const row=record({kind:'result-received',runId,...target},receiptAuthority);
    return {...target,at:row.at,reused:false};
  }
  const draft=inspect().rows.find(r=>r.kind==='dry' && r.runId===runId && r.intentId==='draft' && r.taskId && r.project);
  if(draft)return decisionLock(book,draft,()=>receive(true));
  const exclusive=()=>require('./tenonrail-deploy-state.cjs').withProjectLock(path.dirname(book),lock,()=>receive(true));
  try{return await exclusive();}catch(e){if(e.code!=='EADDRINUSE')throw e;}
  return await new Promise((resolve,reject)=>{
    let watcher,timer,done=false;
    const finish=(error,result)=>{
      if(done)return;
      done=true;
      clearTimeout(timer);
      watcher?.close();
      if(error)reject(error);else resolve(result);
    };
    const observed=()=>{
      if(done)return;
      try{
        const r=receive(false);
        if(r)finish(null,r);
      }catch(e){finish(e);}
    };
    watcher=fs.watch(book,observed);
    watcher.once('error',finish);
    // 仅在对端异常退出且未留下任何回执时允许再竞争一次。重新持锁仍须重读终态。
    timer=setTimeout(()=>{if(!done)exclusive().then(r=>finish(null,r),e=>finish(e));},60000);
    observed();
  });
}

function pressureRun(intent,args) {
  return intent?.id==='pressure' && Array.isArray(args) && args.length===1 &&
    /^--pressure-(?:calibrate|run|pilot|retest=pressure-[0-9a-f]{24})$/.test(args[0]);
}

function qualitySyncAction(intent,args) {
  return intent.id === 'redfix' && Array.isArray(args) && args.length === 1 && args[0] === '--sync-quality-baseline';
}

/** 派发：同 runId 幂等——账里已有就返回原回执，不重复派发 */
function dispatch(entry) {
  const e = entry || {};
  const input = String(e.input || '');
  const runId = e.runId || ('console-' + Date.now() + '-' + hash(input + (e.intentId || '')));
  const state = inspect();
  const prior = state.rows.filter(function (r) { return r.runId === runId && isLifecycleRow(r); });
  const receipt=()=>({reused:true,runId,kind:prior.at(-1).kind,exitCode:prior.at(-1).exitCode,
    human:'同一 runId 已派发过，直接返回原回执（幂等，不重复执行）'});
  // 单独给出派发号只读状态。重投操作必须有原参数凭据，缺证不能附会为同一操作。
  if (prior.length && Object.keys(e).length===1 && e.runId===runId)return receipt();
  if (state.readError || state.damagedLines.length) {
    throw new Error(state.readError ? '派发账读取失败：' + state.readError
      : '派发账损坏行 ' + state.damagedLines.join('、') + '，无法确认是否已派发，保留账本以供核对');
  }

  const id = e.intentId || e.intent?.id;
  const it = require('../../regression/manifests/console-intents.json').intents.find(intent=>intent.id===id);
  if (!it || [e.machine,e.intent?.machine].some(machine=>machine && machine!==it.machine) ||
      (e.intent?.id && e.intent.id!==id) || (e.intent?.title && e.intent.title!==it.title)) {
    throw Error('派发身份或名称未获意图册确认');
  }
  const argv=e.args===undefined?[]:e.args;
  if(!Array.isArray(argv) || argv.some(arg=>typeof arg!=='string'))throw Error('派发参数不完整');
  const orderHash=crypto.createHash('sha256').update(JSON.stringify([runId,id,input,it.machine,
    e.project||'',e.taskId||'',e.releaseAction||'',e.releaseThread||'',e.command||'',argv])).digest('hex');
  if(prior.length){
    const original=prior.filter(row=>row.kind==='dry'||row.kind==='planned');
    if(original.length!==1 || original[0].orderHash!==orderHash)throw Error('同号派发缺原参数或已变，只能查询原回执');
    return receipt();
  }
  const title = require('./tenonrail-true-name.cjs').intentName(it);
  const proof=pressureRun(it,e.args)&&e.args[0].startsWith('--pressure-retest=')
    ? require('./tenonrail-evolution-pressure.cjs').prepareDispatch(e.args[0].split('=')[1],e) : null;
  const row = {
    runId: runId, input: input, intentId: it.id, orderHash,
    ...(e.taskId ? { taskId:e.taskId, project:e.project,
      ...require('./tenonrail-workbuddy-usage.cjs').requestAnchor(process.env) } : {}),
    ...proof,
    ...(it.id==='release' ? {releaseThread:e.releaseThread || '',...(e.taskId&&e.project?{receiptVersion:2}:{})} : {}),
    ...(it.id==='release' && typeof e.releaseAction==='string' ? {releaseAction:e.releaseAction} : {}),
    machine: it.machine, command: e.command || '',
    why: '中控台派发：' + title,
    expect: e.expect || it.reply || '',
    kind: it.long || pressureRun(it,e.args) || qualitySyncAction(it,e.args) ? 'planned' : 'dry', exitCode: null,
  };
  // 计量缺件只影响可观察范围，不能改变派发或让业务操作失败。
  if(row.project && row.taskId && process.env.CODEX_THREAD_ID) {
    try { Object.assign(row,require('./tenonrail-codex-usage.cjs').anchor(row)); }
    catch { row.codexLaunch={status:'unavailable'}; }
  }
  if (['machine','draft'].includes(it.id) && argv.length) {
    if(it.id==='draft' && row.project && row.taskId) {
      const parent=state.rows.findLast(r=>r.kind==='decision-issued' &&
        r.project===row.project && r.taskId===row.taskId);
      row.decisionParent=parent?.decisionDigest??'';
      if(argv.some(x=>x.startsWith('--ask=')) && !argv.includes('--analyze')) {
        row.decisionFormat=2;
        row.adoptionFormat=1;
      }
      if(parent){
        const invalid=state.rows.findLast(r=>r.kind==='decision-invalidated' &&
          r.taskId===row.taskId && r.project===row.project && r.decisionDigest===row.decisionParent);
        if(invalid)row.invalidationParent=invalid.eventDigest;
      }
    }
    row.coverageBase=coverage('freeze',state.rows,row);
    row.baselineRef=baseline('freeze',state.rows,row,argv);
  }
  record(row);
  return { reused: false, runId: runId, kind: row.kind, row: row, evidence: BOOK() };
}

async function main() {
  if(process.argv.length===3 && process.argv[2]==='--decision-for-dispatch'){
    process.stdout.write(JSON.stringify(await recordInDispatch()));
    return;
  }
  if (process.argv.indexOf('--self-check') < 0) {
    console.error('用法：node scripts/lib/tenonrail-console-bus.cjs --self-check');
    process.exit(2);
  }
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  {
    const source={intentId:'draft',project:'p',taskId:'t',runId:'first'},page={};
    const calls=[];
    const read=(id,book)=>{calls.push(id);return {id,book,n:calls.length};};
    const status=id=>statusInputs(source,page,{coverageFor:read,baselineFor:read},
      (key,book,stage,io)=>({baseline:io.baselineFor(id,book),coverage:io.coverageFor(id,book)}));
    const a=status('first'),b=status('first');
    ck('状态沿用同次决定的两份原读数，再次查询必须重读',
      calls.length===4 && a.coverage===a.current.coverage && a.baseline===a.current.baseline &&
      b.coverage!==a.coverage && b.baseline!==a.baseline);
    const c=status('other');
    ck('重投后查询历史运行，当前决定不能替代原运行的状态',
      calls.length===8 && c.coverage.id==='first' && c.baseline.id==='first' &&
      c.current.coverage.id==='other' && c.current.baseline.id==='other');
  }
  /* 自检夹具用唯一 runId（带时间戳）——否则第二次跑自检就撞上第一次的账，假红 */
  const rid = 'console-selftest-' + Date.now();
  const input = '自检幂等探针 ' + rid;
  /* 自检写影子账：不写真账，避免污染 --status */
  const os = require('os');
  process.env.TENONRAIL_CONSOLE_SHADOW_BOOK = path.join(os.tmpdir(), 'tenonrail-console-selftest-' + process.pid + '.jsonl');
  const wbAnchor=require('./tenonrail-workbuddy-usage.cjs').requestAnchor;
  const hostFixture={CODEBUDDY_SESSION_ID:'test-session',CODEBUDDY_CONVERSATION_REQUEST_ID:'test-request'};
  ck('原生回合只存归属摘要，错宿主、缺请求不认领',
    /^[0-9a-f]{64}$/.test(wbAnchor(hostFixture).hostRequest)
    && !wbAnchor({...hostFixture,CODEX_THREAD_ID:'foreign'}).hostRequest
    && !wbAnchor({...hostFixture,CODEBUDDY_CONVERSATION_REQUEST_ID:''}).hostRequest);
  const before = readRows().length;
  const r1 = dispatch({ input, intentId:'draft', runId:rid });
  ck('派发即入账', r1.reused === false && readRows().length === before + 1);
  const r2 = dispatch({ input, intentId:'draft', runId:rid });
  const conflicts=[{project:'other'},{taskId:'other'},{args:['changed']},{input:'changed'},{intentId:'release'}];
  ck('同号换参数、项目、任务、原话或动作均不得复用首次派发',conflicts.every(change=>{
    try{dispatch({input,intentId:'draft',runId:rid,...change});return false;}catch(error){return /同号派发/.test(error.message);}
  }));
  ck('同 runId 幂等不重复入账', r2.reused === true && readRows().length === before + 1);
  ck('原话原样留存', readRows().some(function (x) { return x.runId === rid && x.input === input; }));
  const count = readRows().length;
  let refusedName = false;
  try { dispatch({input,intentId:'draft',intent:{title:'未登记的工具名'},runId:rid+'-bad-name'}); }
  catch(error) { refusedName = error.message.includes('意图册'); }
  ck('派发时查册并在写入前拒绝自造名称', refusedName && readRows().length === count &&
    r1.row.why === '中控台派发：写稿');
  const draft='docs/wip/_drafts/__selftest_draft.md';
  const accepted={project:'p',taskId:'t',kind:'draft-accepted',plan:draft,at:'2026-12-01'};
  const calls=[];
  const next=(rows,ready=true,extra={})=>afterDraftGreen(draft,{...accepted,book:{rows,damagedLines:[]},
    ready:()=>ready,execute:args=>{calls.push(args);return {ok:true,runId:'next',confirmed:true,...extra};}});
  ck('拒绝跨任务、未绿稿、已取消、已有成功回执和旧版本，均不执行',
    !next([{...accepted,taskId:'other'}]).ok && !next([accepted],false).ok
    && !next([accepted,{...accepted,kind:'skill-cancelled'}]).ok
    && !next([accepted,{...accepted,kind:'completed',intentId:'cut',exitCode:0}]).ok
    && !next([accepted,{...accepted,plan:'new'}]).ok && !calls.length);
  ck('确认真实落刀执行器只收到当前稿和原任务，孤立进程退零不算到达',
    next([accepted]).ok && calls.length===1 && calls[0].join('|')===draft+'|--task-id=t'
    && !next([accepted],true,{confirmed:false}).ok);
  const releaseFile = BOOK() + '.release';
  record({ runId: rid, kind: 'running', intentId: 'release' });
  record({ runId: rid, kind: 'completed', intentId: 'release', exitCode: 0 });
  const archive = [
    { consoleRunId: 'other', runId: 'wrong', ok: true },
    { consoleRunId: rid, runId: 'matched', ok: true, steps: [{ id: 'verify', status: 'ok' }],
      shipIdentity: { onlineRevision: '123' }, autoCommit: { ok: false, committed: 0, sha: '' } },
  ];
  fs.writeFileSync(releaseFile, archive.map(row => JSON.stringify(row)).join('\n') + '\n');
  const outcome = runStatus(rid, releaseFile);
  ck('退出、线上回执、入库和送达分别可读，同一派发仅匹配自己的归档',
    outcome.lifecycle.at(-1).exitCode === 0 && outcome.runs.length === 1 && outcome.runs[0].runId === 'matched'
    && outcome.runs[0].onlineRevision === '123' && outcome.runs[0].intake.ok === false
    && outcome.notification === 'unknown');
  ck('重复查询不会新增回执', JSON.stringify(outcome) === JSON.stringify(runStatus(rid, releaseFile)));
  record({ kind: 'completed', runId: rid, exitCode: 0 });
  const digest = runStatus(rid, releaseFile).digest;
  const first = await acknowledge(rid, digest, 'test-host', releaseFile);
  const second = await acknowledge(rid, digest, 'test-host', releaseFile);
  ck('读取方签收去重且不代替系统通知', !first.reused && second.reused
    && runStatus(rid, releaseFile).receivers.length === 1 && runStatus(rid, releaseFile).notification === 'unknown');
  const storm=await Promise.all(Array.from({length:4},()=>acknowledge(rid,digest,'concurrent',releaseFile)));
  ck('同一摘要四次并发签收只追加一条，全部读回同一签收时间',
    storm.filter(r=>!r.reused).length===1 && new Set(storm.map(r=>r.at)).size===1 &&
    readRows().filter(r=>r.kind==='result-received'&&r.receiver==='concurrent'&&r.runId===rid).length===1);
  const scopeRun=rid+'-scoped',scope={runId:scopeRun,intentId:'release',project:'sample',taskId:'diagnostic'};
  {
    const plan={...scope,kind:'planned',receiptVersion:2,releaseAction:'发版'};
    const end={...scope,kind:'failed',exitCode:7};
    const run={runId:'round',ok:true,snapshot:'snap',productHead:'product',onlineRevision:'55',
      steps:[{id:'verify',status:'ok'}],recordedInGit:false};
    const sig=[scopeRun,[end],[run],[2,scope.project,scope.taskId,[['round','55','apk']]]];
    const old=terminalDigest(sig);
    const pub={kind:'notification-published',actor:'tenonrail-host-notify',runId:scopeRun,
      digest:old,host:'codex',channel:'codex-native'};
    const done={state:'completed',evidence:'committed-archive',control:{dispatch:scopeRun},roundId:run.runId};
    const verify=(change={},state={},events=[end,pub],ids=sig[3])=>archiveNotice(plan,end,
      [scopeRun,[end],[{...run,recordedInGit:true,...change}],ids],{...done,...state},events);
    ck('原轮仅补归档可识别已发出的旧通知，拒绝取消、未发、未验和跨轮',
      verify()?.digest===old && !verify({recordedInGit:false}) && !verify({},{},[pub,end])
      && !verify({},{},[end,pub,{...scope,kind:'skill-cancelled'}]) && !verify({},{state:'external-pending'})
      && !verify({},{roundId:'other'}) && !verify({},{},[end,{...pub,runId:'other'}]));
    ck('实物、版本、步骤及任务变化不能借归档签收',
      ['snapshot','productHead','onlineRevision','steps','runId'].every(key=>!verify({[key]:'other'}))
      && !verify({},{},[end,pub],[2,scope.project,scope.taskId,[['round','55','other']]]));
  }
  const archiveScope=releaseFile+'.scope';
  const declared=dispatch({...scope,input:'影子签收验证',releaseAction:'发版'});
  ck('真实派发给新签收登记版本，不靠夹具补标',declared.kind==='planned'&&declared.row.receiptVersion===2);
  record({...scope,kind:'running'});
  record({...scope,kind:'completed',exitCode:0});
  const matching={consoleRunId:scopeRun,runId:'one',ok:true,taskId:scope.taskId,project:scope.project,
    shipIdentity:{revision:'55',nativeRevision:'55',onlineRevision:'55',apkSha256:'2'.repeat(64)}};
  const probeArchive=row=>fs.writeFileSync(archiveScope,JSON.stringify(row)+'\n');
  probeArchive(matching);
  const original=runStatus(scopeRun,archiveScope).digest;
  const valid=await acknowledge(scopeRun,original,'one',archiveScope);
  let failed=0;
  for(const delta of [{project:'other'},{taskId:'different'},{project:undefined,taskId:undefined},
      {shipIdentity:{...matching.shipIdentity,nativeRevision:'56'}},{shipIdentity:{...matching.shipIdentity,apkSha256:'3'.repeat(64)}}]){
    probeArchive({...matching,...delta});
    const altered=runStatus(scopeRun,archiveScope);
    try{await acknowledge(scopeRun,original,'one',archiveScope);}catch(e){
      if(!altered.receivers.length&&altered.digest!==original)failed++;
    }
  }
  probeArchive(matching);
  ck('项目、任务、缺归属、版本或实物被换时不能复用，恢复原件仍读回同一签收',
    !valid.reused&&failed===5&&(await acknowledge(scopeRun,original,'one',archiveScope)).reused);
  fs.unlinkSync(archiveScope);
  const fixtureChannel={actor:'tenonrail-host-notify',runId:rid,host:'workbuddy',channel:'workbuddy-native'};
  record({...fixtureChannel,kind:'notification-delivered',by:'missing-digest'});
  record({...fixtureChannel,kind:'notification-delivered',digest,by:'before-publication'});
  const ignored=runStatus(rid,releaseFile);
  record({...fixtureChannel,kind:'notification-published',digest});
  record({...fixtureChannel,kind:'notification-delivered',digest:'0'.repeat(64),by:'stale-digest'});
  const emitted=runStatus(rid,releaseFile);
  ck('无摘要、过早和旧摘要回执不算送达，写出单独可查',ignored.notificationState==='unconfirmed'
    && emitted.notification==='unknown' && emitted.notificationState==='published');
  record({...fixtureChannel,kind:'notification-delivered',digest,by:'isolated-fixture'});
  const delivered=runStatus(rid,releaseFile);
  const retained=await acknowledge(rid,digest,'second-fixture',releaseFile);
  ck('宿主通知到达后终态摘要保持可签收',
    delivered.digest===digest && delivered.lifecycle.at(-1).kind==='completed' && !retained.reused
    && delivered.notification==='workbuddy-native' && dispatch({runId:rid}).kind==='completed');
  let refused = false;
  try { await acknowledge(rid, '0'.repeat(64), 'test-host', releaseFile); } catch { refused = true; }
  ck('过期结果摘要不签收', refused);
  fs.appendFileSync(releaseFile, '{\"unfinished\"');
  const planned={runId:'release-four-states',taskId:'t',project:'p'};
  const failure={kind:'failed',exitCode:7};
  const done={kind:'completed',exitCode:0};
  const multiple=[{id:'preflight',status:'error',error:'exit 1',causeSummary:['冻结提交无法核对']},
    {id:'qa_local',status:'error',detail:'套件甲、套件乙'}];
  const combined=failureSummary(multiple);
  const large=failureSummary([{id:'preflight',status:'error',error:'password=private '+'a'.repeat(560)},multiple[1]]);
  ck('跨阶段整组脱敏不会抹掉末组',!large.includes('private') && large.includes('套件乙'));
  if (!combined.includes('冻结提交无法核对') || !combined.includes('套件甲、套件乙')
    || combined.includes('exit 1') || failureSummary([{...multiple[0],status:'ok'}])) throw Error('终态须覆盖全部出错环节');
  const pending={runId:'r',state:'failed',steps:[{id:'qa_local',status:'ok'},{id:'upload_fast',status:'error'}]};
  const cancelled={kind:'skill-cancelled',taskId:'t',project:'p'};
  const closed={runId:'r',ok:true,recordedInGit:true,onlineRevision:'17',steps:[{id:'verify',status:'ok'}]};
  const reports=[{channel:'latest',revision:'17'},{channel:'stable',revision:'13'}];
  const ops=[{file:'scripts/prune-retired-bundle-files.cjs',ok:true,site:{runId:'r'}},
    {file:'scripts/prune-ota-oss.cjs',ok:true,protection:{runId:'r',before:reports,after:reports}}];
  const cleanup={schema:2,status:'ok',operations:ops};
  const observed={...closed,steps:[...closed.steps,{id:'prune_ota',status:'ok'}],cleanup,
    effects:{verify:{phase:'confirmed',receipt:{checked:true,revision:'17'}},publish_ota:{phase:'confirmed',request:{revision:'17'}},
      prune_ota:{phase:'confirmed',receipt:cleanup}}};
  const incomplete={...observed,steps:[...closed.steps,{id:'prune_ota',status:'deferred'}]};
  const cleanupState=releaseOutcome(planned,done,[{...closed,cleanupPending:pendingCleanup(incomplete)}],null,[]);
  ck('已发未核清理不得冒报整链成功，保留版本和原轮，禁止另发',
    !pendingCleanup(observed) && cleanupState.state==='external-pending' && cleanupState.roundId==='r'
    && cleanupState.onlineRevision==='17' && cleanupState.needs.join()==='prune_ota'
    && pendingCleanup({...observed,runId:'foreign'})
    && pendingCleanup({...observed,effects:{...observed.effects,prune_ota:{phase:'uncertain'}}})
    && pendingCleanup({...observed,cleanup:{...cleanup,operations:[]}})
    && pendingCleanup({...observed,effects:{...observed.effects,verify:{phase:'confirmed',receipt:{checked:true,revision:'18'}}}}));
  const unresolvedRepair=pendingSettlements(planned,[{...closed,runId:'earlier',ok:false},closed],path.dirname(BOOK()),()=>[]);
  const notDone=releaseOutcome(planned,done,[closed],null,[],[],false,false,unresolvedRepair);
  ck('失败轮产品头不同仍须核销，不允许仅因后继产品变化而漏单',
    pendingSettlements(planned,[{...closed,runId:'changed',ok:false,productHead:'a'},
      {...closed,productHead:'b'}],path.dirname(BOOK()),()=>[]).join()==='changed');
  ck('同派发后继归档已有线上版本，缺旧轮核销仍禁止报完工',notDone.state==='settlement-pending'
    && notDone.onlineRevision==='17' && notDone.needs.join()==='earlier' && !pendingSettlements(planned,[closed]).length);
  ck('失败轮同任务四态按真实持久凭据区分',
    releaseOutcome(planned,done,[closed],null,[]).state==='completed'
    && releaseOutcome(planned,failure,[],pending,[]).state==='blocked'
    && releaseOutcome(planned,failure,[],pending,[cancelled]).state==='cancelled'
    && releaseOutcome(planned,failure,[],pending,[cancelled],['upload_fast']).state==='external-pending');
  const uncertain={runId:'u',ok:false,steps:pending.steps,unverifiedEffects:['apk_upload','verify'],unlinkedArchive:true};
  ck('事后核对中断不挤掉终态和已签摘要',!isLifecycleRow({kind:'release-admission-failed',source:'interruption'})
    && isLifecycleRow({kind:'release-admission-failed'}));
  const aborted={...pending,state:'failed',steps:[],interruption:{stage:'snapshot',why:'镜像内存不足'}};
  const abortedView=releaseOutcome(planned,failure,[],aborted,[]);
  ck('建树前终止也返回具体阶段与原红，禁止伪造快照',abortedView.state==='blocked'
    && abortedView.currentStep==='snapshot' && abortedView.why==='镜像内存不足' && !abortedView.onlineRevision);
  const later=releaseOutcome(planned,failure,[closed,uncertain],null,[cancelled]);
  ck('切换现场后保留旧轮未核实外写，早一轮成功和取消都不掩盖',
    later.state==='external-pending' && later.roundId==='u' && later.needs.includes('verify')
      && !later.onlineRevision && later.why.includes('历史补发'));
  ck('同一失败轮的完整核对回执可完成，其他新轮不会继承旧成功',
    releaseOutcome(planned,failure,[{...uncertain,recovery:{},onlineRevision:'18'}],null,[]).state==='completed'
      && releaseOutcome(planned,failure,[closed],{...pending,runId:'new'},[],['apk_upload']).state==='external-pending');
  ck('取消不跨接管项目，活动外写中的进程仍显示在途',
    releaseOutcome(planned,failure,[],pending,[{...cancelled,project:'other'}]).state==='blocked'
    && releaseOutcome(planned,failure,[],{...pending,state:'running'},[],['upload_fast'],true).state==='running');
  ck('原后台进程仍在修红时失败轮显示在途，进程退出及外部待核仍分别保留',
    releaseOutcome(planned,{kind:'running'},[],pending,[],[],false,true).state==='running'
    && releaseOutcome(planned,{kind:'running'},[],pending,[]).state==='blocked'
    && releaseOutcome(planned,{kind:'running'},[],pending,[],['upload_fast'],false,true).state==='external-pending'
    && !isLifecycleRow({kind:'release-repair-resumed'}));
  {
    const first={...planned,runId:'once',intentId:'release',kind:'planned',input:'发版'};
    const later={...first,runId:'again'},stopped={...first,kind:'failed',exitCode:3};
    const archive={ok:true,runId:'after',recordedInGit:true,productHead:'product',onlineRevision:'19'};
    const original={...archive,ok:false,runId:'prior',onlineRevision:''};
    const result={state:'completed',roundId:'after',onlineRevision:'19'};
    const other={...first,runId:'other',project:'elsewhere'};
    const order={...first,kind:'release-repair-assigned',actor:'tenonrail-evolution-machine',roundId:'prior',anchor:'proof',at:'1'};
    const done={...first,intentId:'machine',runId:'writer',kind:'completed',repairOrder:'proof',repairDispatch:'once',exitCode:0,at:'2'};
    const pending={...done,kind:'failed',exitCode:3,repairPath:'scripts/helper.cjs'};
    const evidence={...pending,kind:'task-readings',machine:'tenonrail-machine-edit',path:pending.repairPath,
      readings:{sha:'abc1234',latestTest:'red',directChecks:1,remaining:1,impactChecks:1,recheckSuites:['probe']}};
    ck('红提交仅供原派发复验，缺测试、串单与普通退出 3 均拒绝',writerSubmitted(pending,[evidence,pending])
      && !writerSubmitted(pending,[pending]) && !writerSubmitted(pending,[{...evidence,taskId:'other'},pending])
      && !writerSubmitted(pending,[{...evidence,readings:{...evidence.readings,impactIncomplete:true}},pending]));
    const claim={...first,kind:'running',repairWriter:'writer',repairOrder:'proof',at:'3'};
    const wake={runId:first.runId,state:'queued-warning',event:'repair',key:'proof'};
    const repairView=(...next)=>wakeEvidence(wake,first,[first,order,wake,...next]);
    ck('唤醒警告与交件、原派发续接分别取证，拒串单、缺证、逆序和单凭排队',
      !repairView().submitted && !repairView({...done,project:'another'},claim).submitted
      && !repairView({...done,repairOrder:'other'}).submitted && !repairView(pending,claim).submitted
      && !repairView(claim,done).resumed && repairView(done).submitted && !repairView(done).resumed
      && repairView(done,claim).resumed && repairView(done,claim).state==='queued-warning');
    const notice={...wake,event:'result',key:'digest'};
    const receipt={...first,kind:'result-received',receiver:'test',digest:'digest'};
    ck('终态唤醒只采信本次投递之后的同摘要签收',
      wakeEvidence(notice,first,[notice,receipt],'digest',true).received
      && !wakeEvidence(notice,first,[receipt,notice],'digest',true).received
      && !wakeEvidence(notice,first,[notice,receipt],'expired',true).received);
    const change=releaseControl(later,[first,stopped,other,later],[archive],result,'digest');
    const same=releaseControl(first,[first,order,done,claim],[original,archive],result,'digest');
    ck('同任务换派发只报重新派发，异项目不混入，原单交件和后继核销逐项投影',
      change.branch==='new-dispatch' && change.previousDispatches.join()==='once' && !change.verifiedRounds.length
      && same.branch==='verified-successor' && same.writerRuns.join()==='writer' && same.verifiedRounds.join()==='prior'
      && !releaseControl(first,[first,order,claim],[original,archive],result,null).writerRuns.length
      && !releaseControl(first,[first],[original,archive],{...result,state:'settlement-pending'},'digest').verifiedRounds.length
      && !releaseControl(first,[first],[{...original,productHead:'different'},archive],result,'digest').verifiedRounds.length);
  }
  const history = [
    {...planned, intentId: 'release', kind: 'planned', input: '发版'},
    {...planned, runId: 'audit', intentId: 'release', kind: 'planned', input: '核对发版'},
    {...planned, runId: 'foreign', project: 'other', intentId: 'release', kind: 'planned', input: '发版'},
  ];
  const prior = { outcome: releaseOutcome(planned, failure, [closed], null, []),
    runs: [closed], lifecycle: [{at:'2026-12-11T18:00:00Z'}], notification: 'unknown',
    dispatchProblems: { damagedLines: [] }, archiveProblems: { damagedLines: [] } };
  const runIds = [];
  const ledger = { inspect: () => ({ rows: history, damagedLines: [] }),
    runStatus: id => { runIds.push(id); return { ...prior, runId:id }; } };
  const task = () => taskReleaseStatus('p','t', input => input === '发版', ledger);
  const terminal = task();
  ck('原任务查询引用已归档普通发版，不被更晚的核对派发或其他项目顶替',
    terminal.outcome.state === 'completed' && terminal.receipt.onlineRevision === '17'
    && terminal.notification === 'unknown' && runIds.join() === planned.runId);
  history.push({...history[0], runId:'new'});
  prior.outcome = {state:'external-pending',project:'p',taskId:'t'};
  ck('原任务后继轮的外部待核对优先于旧的成功轮', task().outcome.state === 'external-pending' && runIds.at(-1) === 'new');
  prior.outcome.taskId = 'other';
  ck('运行结论与原任务归属不同则保持未确认', task().outcome.state === 'unconfirmed');
  prior.outcome.taskId = 't';
  prior.archiveProblems.damagedLines.push(1);
  ck('归档不完整不映射成任务成功', task().outcome.state === 'unconfirmed' && task().receipt === null);
  const damagedArchive = runStatus(rid, releaseFile);
  ck('归档损坏保留匹配回执及坏行位置',
    damagedArchive.archiveProblems.damagedLines[0] === 3 && damagedArchive.runs[0].runId === 'matched');
  fs.unlinkSync(releaseFile);
  fs.appendFileSync(BOOK(), '{"unfinished"', 'utf8');
  const state = inspect();
  ck('损坏行有位置且可信回执可回读', state.damagedLines.length === 1
    && state.rows.some(row => row.runId === rid) && dispatch({ runId: rid }).reused);
  try {
    dispatch({ input, runId: rid + '-unknown' });
    ck('账损坏时禁止无凭据的重复派发', false);
  } catch (error) {
    ck('账损坏时禁止无凭据的重复派发', /无法确认是否已派发/.test(error.message));
  }
  fs.unlinkSync(BOOK());
  const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
  console.log(lines.join('\n'));
  process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
}

// 上游只能发起一次有凭据的点名开刀。调度、签名和验收留给走链机及中控。
function afterDraftGreen(plan, opts={}) {
  const {taskId,project,execute}=opts;
  const reject=why=>({ok:false,code:7,notStarted:true,confirmed:false,err:why});
  if (!project || !taskId || !/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(plan || '') || typeof execute!=='function')
    return reject('缺原任务、当前稿或中控执行器');
  const book=opts.book || inspect();
  if (book.readError || book.damagedLines.length) return reject('派发账不完整');
  const rows=book.rows.filter(row=>row.project===project && row.taskId===taskId);
  const accepted=rows.findLast(row=>row.kind==='draft-accepted');
  if (!accepted || accepted.plan!==plan || rows.some(row=>row.kind==='skill-cancelled'
      || row.kind==='draft-superseded' && row.previousPlan===plan
      || row.kind==='completed' && row.intentId==='cut' && row.exitCode===0 && row.at>=accepted.at))
    return reject('非当前稿、已完成或已取消，拒绝重复开刀');
  const ready=opts.ready || (file=>require('./tenonrail-knife-route.cjs').checkMove(file,'open').ok);
  if (!ready(plan)) return reject('原稿尚未通过开刀条件');
  const result=execute([plan,'--task-id='+taskId]);
  if (!result?.runId || !result.confirmed)
    return {...result,ok:false,confirmed:false,err:result?.err || '未收到落刀子进程终态，禁止推进'};
  return result;
}

module.exports = { draftHistory, currentDecision, recordDecision, coverageFor, writerSubmitted, pendingCleanup, releaseLaunch, latestReleasePlan, repairOrder, describeOrder, durableRecovery, releaseOutcome, releaseCancelled, pressureRun, qualitySyncAction, dispatch: dispatch, record: record, readRows: readRows, inspect, baselineFor, runStatus, taskReleaseStatus, recoveredTaskRelease, acknowledge, BOOK: BOOK,
  afterDraftGreen: afterDraftGreen };
if (require.main === module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
