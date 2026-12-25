'use strict';
/**
 * 鲁班锁 · 走链机（chain runner，2026-12-06 主人令 P3）
 *
 * 目标：同任务完成写稿、落刀及已授权发版。发版成功结束，失败按所属环节交进化机。
 *
 * 设计纪律（对应 P3 的风险清单）：
 *   ① 只加新意图「走链」，**不改**原来 写稿/落刀/发版/修红 的任何语义；
 *   ② 修复重试有硬上限：整链最多 TENONRAIL_CHAIN_MAX_ROUNDS 轮（默认 2），超了停；
 *   ③ 每一跳都经中控台派发（console 签令牌），本机从不自己签令牌；
 *   ④ 位置必须落盘（docs/wip/_链位.json），重启不靠猜；
 *   ⑤ 任一跳失败即停，不带着红往下跳；
 *   ⑥ 不可逆动作（落刀/发版）在链里也必须过它们自己的闸，本机不跳闸。
 *
 * 用法：
 *   node scripts/tenonrail-chain-run.cjs --status           看链位与下一跳
 *   node scripts/tenonrail-chain-run.cjs --run              走下一跳（经中控台派发）
 *   node scripts/tenonrail-chain-run.cjs --reset            清链位，回到写稿
 *   node scripts/tenonrail-chain-run.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const chain = require('./lib/tenonrail-chain-ir.cjs');

const ROOT = path.resolve(__dirname, '..');
const STATE = path.join(ROOT, 'docs', 'wip', '_链位.json');
const MAX_ROUNDS = Math.max(1, Number(process.env.TENONRAIL_CHAIN_MAX_ROUNDS) || 2);

function taskStateFile(project, taskId) {
  return path.join(ROOT, '.tenonrail', 'chain', crypto.createHash('sha256').update(JSON.stringify([project,taskId])).digest('hex')+'.json');
}

function readState(file = STATE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return { pos: 'draft', chainRound: 0, history: [] }; throw e; }
}
function writeState(o, file = STATE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(tmp, JSON.stringify(o, null, 2) + '\n', {flag:'wx',flush:true});
  fs.renameSync(tmp,file);
}
function resolveRel(rel, mustExist) {
  const base = path.resolve(__dirname, '..');
  const p = path.isAbsolute(rel) ? rel : path.join(base, rel);
  if (path.relative(base, p).startsWith('..')) throw Error('路径越界：' + rel);
  if (mustExist && !fs.existsSync(p)) throw Error('文件不存在：' + rel);
  return p;
}

// 受管隔离试验与日常链位分别存档。每个派发的主行为达标后，下一步只能补验相关实物。
function candidateSession(binding,probes) {
  const proof=require('./lib/tenonrail-candidate-evidence.cjs');
  const owner=proof.identity(binding);
  const file=path.join(ROOT,'.tenonrail','chain','candidates',owner+'.json');
  const prior=()=>{
    if (!fs.existsSync(file)) return;
    const prev=readState(file);
    if(prev.owner!==owner || proof.identity(prev.binding)!==owner) throw Error('候选复验归属不符');
    return prev;
  };
  return {
    file,
    async rebuild(recipe) {
      return proof.rebuild({binding,recipe,previous:prior(),store:state=>writeState(state,file)});
    },
    async verify(candidate) {
      return proof.advance({binding,candidate,probes,previous:prior(),store:state=>writeState(state,file)});
    },
    async propose(apply) {
      const current=prior();
      if (current && !proof.mayReplace(current))
        return {applied:false,stage:current.stage,candidate:current.candidate};
      return {applied:true,result:await apply()};
    }
  };
}

// 只接受进程内登记的阶段。停在保存点的原单与最终完成的原单分开呈现。
async function advanceActions(adapter,until) {
  const action=await require('./lib/tenonrail-dispatch-core.cjs').boundOrder(adapter,until);
  const result=await require('./lib/tenonrail-action-receipt.cjs').advance(action);
  if(result.state==='busy')return result;
  const receipt=readState(result.file);
  if(!require('node:util').isDeepStrictEqual(receipt.completed?.slice(0,result.completed.length),result.completed) ||
      !require('node:util').isDeepStrictEqual(receipt.order,adapter.order) || (receipt.plan[result.completed.length]?.action||null)!==result.next)
    throw Error('动作回执未能按原单读回');
  return {...result,taskResult:require('./lib/tenonrail-task-result.cjs').actions(receipt.order,result)};
}

function nextHop(pos) {
  const cur = chain.CHAIN.find(h=>h.id===pos);
  if (!cur) throw Error('链位无效，拒绝推测下一步 '+pos);
  const next = cur.to ? chain.CHAIN.find(h=>h.id===cur.to) : null;
  if (cur.to && !next) throw Error('下一跳不存在 '+cur.to);
  return {cur,next};
}

/** 交给中控台派发下一跳：唯一入口 + 令牌由中控台签，本机不签。 */
const {sealInput,cutBinding,checkCutBinding}=require('./lib/tenonrail-cut-scope.cjs');
const cutReceipts = require('./lib/tenonrail-cut-receipts.cjs');
const {recordedCut,cutArtifact,completedCut,stoppedCutRun,batchResume,interruptedCut}=cutReceipts;

function continueBatch(st,current,receipt,args,file) {
  st.history=(st.history||[]).concat(receipt);
  delete st.dispatching;
  writeState(st,file);
  console.log('[走链机] 原任务续接多件落刀 '+receipt.runId+'，已换入 '+receipt.landed+'/'+receipt.total+'，已记账 '+receipt.recorded);
  return cmdRun(args.includes('--only-cut') ? args : ['--plan='+current.plan],{taskId:st.taskId,file});
}

function dispatchViaConsole(hop, extraArgs, env = process.env, run = spawnSync) {
  const argv = ['scripts/tenonrail-console.cjs', hop.title, '--exec'].concat(extraArgs || []);
  // 宿主承载同一个作业直到发版机返回终态，含收齐红后由进化机触发的后续轮。
  const releaseJob=['发版','打壳发版'].includes(hop.title)
    || hop.title==='走链' && !!releaseMode(hop.finishMode) && argv.includes('--finish');
  const hostedRelease=releaseJob && require('./lib/tenonrail-host-notify.cjs').hostsReleaseJob(env);
  const r = run(process.execPath, argv, {
    cwd: ROOT, env: hop.title==='写稿' ? {...env,TENONRAIL_NO_AUTO_CUT:'1'} : env, encoding: 'utf8', timeout: hostedRelease ? 0 : 30 * 60 * 1000,
    maxBuffer: 32 * 1024 * 1024,
  });
  const stdout = String(r.stdout || '');
  const stderr = String(r.stderr || '');
  const notices=stderr.split(/\r?\n/).filter(line=>line.startsWith('[进化机] '));
  const finished = [...stdout.matchAll(/^\[中控台\] 执行结束 exit=(\d+) runId=(\S+)$/gm)].at(-1);
  const launched = !finished && [...stdout.matchAll(/^\[中控台\] 后台已启动 runId=(\S+)/gm)].at(-1);
  return { ok:r.status===0, code:r.status, runId:finished?.[2] || launched?.[1], background:!!launched,
    confirmed:!!finished && Number(finished[1])===r.status,
    notice:stdout.split(/\r?\n/).filter(line=>line.startsWith('[发版守望] 任务 ') || line.startsWith('[进化机派单] ')
      || hostedRelease && line.startsWith('[宿主通知] runId='+finished?.[2]+' ')).join('\n'),
    out:stdout.trim().split(/\r?\n/).slice(-6).join('\n'), err:[...notices,stderr.split(/\r?\n/).filter(s=>!s.startsWith('[进化机] ')).join('\n').trim().slice(-1200)].filter(Boolean).join('\n'),
    notStarted:!finished && !launched && writerBlockedBeforeDispatch(r.status,stderr) };
}

function writerBlockedBeforeDispatch(status, stderr) {
  return status === 1 && /执行器未启动。目录权限状态为 drift；请核对 Protect-TenonRail\.ps1 -Action Status/u.test(stderr);
}

function releaseNeverEnteredPipeline(run, dispatchedAt, live) {
  if (!run || run.dispatchProblems?.readError || run.archiveProblems?.readError
      || run.dispatchProblems?.damagedLines?.length || run.archiveProblems?.damagedLines?.length
      || run.runs?.length !== 0 || !live?.consoleRunId || live.consoleRunId === run.runId) return false;
  const finished = Date.parse(live.finishedAt || '');
  return finished < Date.parse(dispatchedAt) && run.lifecycle?.at(-1)?.kind === 'failed'
    && run.lifecycle.at(-1).exitCode === 7 && run.lifecycle.some(row => row.kind === 'running');
}

function sameReleaseAttempt(run, project, taskId, dispatchedAt) {
  const admitted = run?.lifecycle?.find(row => row.kind === 'planned' && row.intentId === 'release');
  return !!(project && taskId && run?.outcome?.project === project && run.outcome.taskId === taskId
    && Date.parse(admitted?.at) >= Date.parse(dispatchedAt));
}

// A failed materialization has no snapshot to seal. Never classify a partial
// publication, a reused pipeline or a different project as an unstarted tree.
function stoppedBeforeSnapshot(run,live,id,project,taskId) {
  return !!(id && live?.consoleRunId===id && live.project===project && live.taskId===taskId
    && live.state==='failed' && live.finishedAt && live.interruption?.stage==='snapshot'
    && live.interruption.why && !live.snapshotIso && !live.shipReadHead && !live.shipReadRoot
    && !live.resumedFrom && /^[0-9a-f]{40}$/.test(live.startHead || '')
    && live.steps?.length && live.steps.every(step=>step.status==='pending')
    && live.effects && !Object.keys(live.effects).length && run.runs?.length===0
    && ![run.dispatchProblems,run.archiveProblems].some(book=>!book || book.readError || book.damagedLines.length)
    && run.lifecycle.at(-1)?.kind==='failed' && run.lifecycle.at(-1).exitCode===3);
}

function pendingRestore(st) {
  return st.history?.at(-1)?.reversal?.parent && require('./lib/tenonrail-cut-restore.cjs').pending(st);
}

// 收口失败的落刀。无论是否恢复成功，都不能以本稿入库或继续发版。
async function restoreFailedCut(st,file) {
  try {
    const done=await require('./lib/tenonrail-cut-restore.cjs').settle(st);
    const last=st.history.at(-1);
    if(last.reversal.state!=='restored') {
      last.reversal=done;
      writeState(st,file);
    }
    console.error('[走链机] 本任务未入库片段已撤回，原落刀失败，须重新排障 '+done.runId);
    return 2;
  } catch(error) {
    console.error('[走链机] 保留原单和现场，恢复未确认 '+error.message);
    return 7;
  }
}

function cmdStatus(taskId) {
  const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  const st = readState(taskId && project ? taskStateFile(project,taskId) : STATE);
  const h = nextHop(st.pos);
  const settled = st.pos === 'release';
  const runId = st.dispatching?.hop === 'cut->release' ? st.dispatching.runId
    : settled && st.history?.findLast(row => row.act === 'completed' && row.hop === 'release')?.runId;
  const observed = runId && require('./lib/tenonrail-console-bus.cjs').runStatus(runId);
  const dispatchedAt = settled
    ? st.history?.findLast(row => row.act === 'dispatch' && row.hop === 'cut->release')?.at
    : st.dispatching?.at;
  const release = sameReleaseAttempt(observed, project, taskId, dispatchedAt) ? observed : null;
  const basisValid=currentIntent(st);
  const confirmed = Boolean(basisValid && release && releaseReceipt(release, st.artifact?.productHead));
  const terminal = settled || confirmed;
  const last = st.history?.at(-1);
  const review = !st.dispatching && st.pos==='draft' && last?.act==='failed' && last.hop==='draft->cut'
    && last.reversal?.runId && require('./lib/tenonrail-cut-reversal.cjs').afterFailure({project,taskId},last.reversal.runId,pendingRestore(st)||undefined);
  const recovering=pendingRestore(st),restored=recovering && review?.state==='restored';
  console.log(JSON.stringify({
    pos: terminal ? 'release' : st.pos, 当前: confirmed ? '发版已确认' : h.cur.title,
    下一跳: recovering ? (restored?'原落刀失败，已撤回，重新排障':'复核原任务恢复依据') : st.pendingReview ? '待独立复审' : terminal ? '' : release?.outcome?.state==='repair-pending' ? release.outcome.why : h.next?.title || '',
    下一跳机器: recovering ? (restored?'tenonrail-daily-debug':'tenonrail-chain-run') : st.pendingReview ? 'tenonrail-review-chain' : terminal ? '' : release?.outcome?.state==='repair-pending' ? 'tenonrail-evolution-machine' : h.next?.machine || '',
    taskId: st.taskId, artifact: st.artifact, 在途: st.dispatching,
    待独立复审:st.pendingReview,
    撤回取证:review ? {...review,与原回执一致:!!review.digest && review.digest===last.reversal.digest} : undefined,
    原话复审:st.intent ? {...st.intent,当前有效:basisValid} : undefined,
    发版回执: release ? {runId, terminal: release.outcome?.state || release.lifecycle.at(-1)?.kind,
      控制记录: release.outcome?.control,
      confirmed, onlineRevision: release.outcome?.onlineRevision || '', notification: release.notification, notificationState:release.notificationState, runs: release.runs} : undefined,
    整链已走轮数: st.chainRound, 整链上限: MAX_ROUNDS,
    交接: h.cur.handoff, at: st.at || '',
  }, null, 2));
}

function advance(st, hop, receipt) {
  if (!receipt?.ok || !receipt.confirmed || !receipt.runId) return false;
  st.pos=hop.id;
  if (['cut','release'].includes(hop.id)) delete st.finishInput;
  if (hop.id==='draft') st.chainRound=(st.chainRound || 0)+1;
  st.history.push({ at:new Date().toISOString(), act:'completed', hop:hop.id, runId:receipt.runId });
  return true;
}

function releaseReceipt(run, productSha) {
  if (run?.outcome?.state!=='completed' || !/^[a-f0-9]{40}$/i.test(productSha || '') || !run?.digest
      || [run.dispatchProblems,run.archiveProblems].some(book=>book.readError || book.damagedLines.length)) return false;
  const final=run.lifecycle.at(-1);
  const row=run.runs.at(-1);
  if (!row?.runId || !row.onlineRevision || row.recordedInGit!==true || row.runId!==run.outcome.roundId
      || run.outcome.onlineRevision!==row.onlineRevision || !/^\d{1,16}$/.test(row.onlineRevision)) return false;
  const moves=run.outcome.control?.productRepairs || [];
  if (moves.length && run.outcome.control.branch!=='verified-successor') return false;
  const first=moves[0]?.fromProductHead || row.productHead;
  if (first!==productSha && !(run.shellBumps?.length===1 && run.shellBumps[0].fromProductHead===productSha
      && run.shellBumps[0].productHead===first)) return false;
  let head=first;
  for (const move of moves) {
    if (!move.childRunId || move.fromProductHead!==head || !move.productHead) return false;
    head=move.productHead;
  }
  if (head!==row.productHead) return false;
  const success=final?.kind==='completed' && final.exitCode===0;
  if (row.recovery) return row.ok===false && run.outcome.evidence==='recovered-archive'
    && (success || final?.kind==='failed') && row.recovery.revision===row.onlineRevision
    && /^[a-f0-9]{64}$/.test(row.recovery.packageSha256 || '');
  return row.ok===true && run.outcome.evidence==='committed-archive'
    && (success || (final?.kind==='failed' && final.exitCode===7));
}

function settleRelease(taskId, project, runId) {
  if (!taskId || !project || !runId) return false;
  const file=taskStateFile(project,taskId);
  const st=readState(file);
  if (st.taskId!==taskId || st.project!==project || st.pos!=='cut' || st.dispatching?.hop!=='cut->release'
    || (st.dispatching.runId && st.dispatching.runId!==runId)) return false;
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const run = bus.runStatus(runId);
  if (!currentIntent(st) || !sameReleaseAttempt(run, project, taskId, st.dispatching.at) || !releaseReceipt(run, st.artifact?.productHead)) return false;
  advance(st,{id:'release'},{ok:true,confirmed:true,runId});
  delete st.dispatching;
  writeState(st,file);
  return true;
}

function authorizedTask(args) {
  const grant=require('./lib/tenonrail-console-gate.cjs').verifyAction(ROOT,'tenonrail-chain-run',args);
  const taskId=grant.ok && JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION).taskId;
  return /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/.test(taskId || '') ? taskId : '';
}

function releaseMode(intent) {
  if (['打壳发版','升号发版','交付商店包'].includes(intent)) return '打壳发版';
  if (['发版','热更发版'].includes(intent)) return '发版';
  return '';
}

// 旧格位经同一落刀入口，只许走到 cut。即使任务已有发版权限也不接受起发或恢复发版。
function onlyCutArgs(args) {
  const plan=argument(args,'plan');
  return args.length===3 && args.includes('--run') && args.includes('--only-cut')
    && args.includes('--plan='+plan) && /^docs\/wip\/_drafts\/[^/\\\r\n\0]+\.md$/.test(plan || '') ? plan : '';
}
function onlyCutState(st,plan) {
  if (st.pos==='draft') return !st.dispatching || (st.dispatching.hop==='draft->cut' && st.dispatching.plan===plan);
  return st.pos==='cut' && !st.dispatching && st.artifact?.plan===plan && !!st.artifact.runId && !!st.artifact.cutDigest;
}
function cmdRun(args = [], { taskId = authorizedTask(args), file } = {}) {
  if (!taskId) { console.error('[走链机] 须由中控点名原任务执行走链。'); return 7; }
  const projectPaths=require('./lib/tenonrail-paths.cjs');
  const project=projectPaths.currentProject()?.project;
  if (!project) { console.error('[走链机] 需要可核对的登记项目。'); return 7; }
  if (!file) {
    return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(projectPaths.projectHome(),'chain-task-'+taskId,
      () => cmdRun(args,{taskId,file:taskStateFile(project,taskId)}));
  }
  const st = readState(file);
  if ((st.taskId && st.taskId!==taskId) || (st.project && st.project!==project)) {
    console.error('[走链机] 原项目或任务与链位不一致。'); return 7;
  }
  if (st.pendingReview) {
    console.error('[走链机] 待审输入仅可沿原任务 --finish 重验');return 7;
  }
  if ((st.pos==='cut' || st.dispatching?.hop==='draft->cut') && !currentIntent(st)) {
    console.error('[走链机] 需求版本或原稿差异已变，原任务不可沿用旧验收');return 7;
  }
  if (args.some(a=>a==='--only-cut' || a.startsWith('--only-cut='))) {
    const target=onlyCutArgs(args);
    if (!target || !onlyCutState(st,target)) return 7;
    if (st.pos==='cut') {
      const a=st.artifact;
      const saved=cutArtifact(taskId,project,target,projectPaths.projectHome(),{runId:a.runId});
      return saved && a.productHead===saved.productHead && a.cutDigest===saved.cutDigest ? 0 : 7;
    }
  }
  if(pendingRestore(st)) {
    const plan=argument(args,'plan');
    if(plan && plan!==st.history.at(-1).plan)return 7;
    return restoreFailedCut(st,file);
  }
  /* 2026-12-06 主人令：--run 必须幂等。重入（上一跳还在派发）直接拒绝，不再推一步。
     否则同一轮误跑两次就跳两跳，链位和实际进度脱节。 */
  if (st.dispatching) {
    const current=st.dispatching;
    if (current.hop==='draft->cut' && current.plan) {
      const artifact=cutArtifact(taskId,project,current.plan,projectPaths.projectHome(),{since:current.at || ''});
      if (artifact) {
        if (!confirmedBehavior(st,artifact)) return 7;
        st.artifact=artifact;
        advance(st,{id:'cut'},{ok:true,confirmed:true,runId:artifact.runId});
        delete st.dispatching;
        writeState(st,file);
        return 0;
      }
      const log=require('./lib/tenonrail-console-bus.cjs').inspect();
      const stopped=interruptedCut(current.plan);
      const restored=batchResume(st,current,log,stopped,require('./lib/tenonrail-knife-route.cjs'));
      if(restored)return continueBatch(st,current,restored,args,file);
      const runId=!log.readError && !log.damagedLines.length && stoppedCutRun(log.rows,stopped,taskId,project,current);
      if (runId && require('./lib/tenonrail-knife-route.cjs').pendingSplitCommit(current.plan)) {
        st.history.push({at:new Date().toISOString(),act:'recover-committed-cut',runId,hop:current.hop});
        delete st.dispatching;
        writeState(st,file);
        console.log('[走链机] 核对已停止的落刀和产品提交，恢复后半程 '+runId);
        return cmdRun(args.includes('--only-cut') ? args : ['--plan='+current.plan],{taskId,file});
      }
      if(current.parent && !log.readError && !log.damagedLines.length) {
        const own=log.rows.filter(row=>row.taskId===taskId && row.project===project);
        const actions=own.filter(row=>row.intentId==='cut' && Date.parse(row.at)>=Date.parse(current.at));
        const failed=actions.at(-1);
        if(own.findLast(row=>row.kind==='draft-accepted')?.plan===current.plan &&
           actions.length===2 && actions[0].kind==='dry' && failed.kind==='failed' &&
           failed.runId===actions[0].runId && (!current.runId || current.runId===failed.runId)) {
          const reversal=require('./lib/tenonrail-cut-reversal.cjs').afterFailure({project,taskId},failed.runId);
          if(reversal?.state==='authorized') {
            st.history.push({at:new Date().toISOString(),act:'failed',hop:current.hop,plan:current.plan,
              code:failed.exitCode,reversal:{...reversal,parent:current.parent}});
            delete st.dispatching;
            writeState(st,file);
            return restoreFailedCut(st,file);
          }
          console.error('[走链机] 落刀已失败，保留现场 '+(reversal?.why || '缺原单恢复授权或完整派发凭据'));
          return 7;
        }
      }
    }
    if (current.hop==='cut->release' && current.runId) {
      const run=require('./lib/tenonrail-console-bus.cjs').runStatus(current.runId);
      if (!sameReleaseAttempt(run, project, taskId, current.at)) {
        console.error('[走链机] 发版回执与原项目、任务或派发时间不一致。');
        return 4;
      }
      if (run.outcome?.state==='repair-pending') {
        console.log(run.outcome.why);
        return 3;
      }
      if (releaseReceipt(run,st.artifact?.productHead)) {
        advance(st,{id:'release'},{ok:true,confirmed:true,runId:current.runId});
        delete st.dispatching;
        writeState(st,file);
        console.log('[走链机] 发版归档和线上读回已确认 '+current.runId);
        return 0;
      }
      const live = require('./lib/tenonrail-deploy-state.cjs').readState({strict:true});
      const clean = require('./lib/tenonrail-release-dirty-guard.cjs').check(ROOT).ok;
      const deployState = require('./lib/tenonrail-deploy-state.cjs');
      const beforeUpload = live?.consoleRunId===current.runId && live.state==='failed'
        && run.lifecycle.at(-1)?.kind==='failed' && run.lifecycle.at(-1).exitCode===3
        && live.steps.some(step=>['preflight','ship_ready','qa_local','assert_oss_apk'].includes(step.id) && step.status==='error')
        && ['apk_upload','publish_ota','upload_fast','prune_ota'].every(id=>
          !live.effects?.[id] && live.steps.every(step=>step.id!==id || step.status==='skipped'))
        && deployState.reconciliationNeed(live).length===0;
      const beforeSnapshot=stoppedBeforeSnapshot(run,live,current.runId,project,taskId);
      if (clean && (beforeSnapshot || releaseNeverEnteredPipeline(run,current.at,live) || (beforeUpload && deployState.sealFailedRuns(live).ok))) {
        if (beforeSnapshot) {
          const bus=require('./lib/tenonrail-console-bus.cjs');
          const exists=()=>bus.inspect().rows.some(row=>row.kind==='release-admission-failed'
            && row.stage==='snapshot' && row.runId===current.runId && row.failureId===live.runId
            && row.project===project && row.taskId===taskId && row.admissionHead===live.startHead);
          // Older builds persisted the interruption only in the mutable status file.
          // Preserve it as an observation, without inventing a product or a repair receipt.
          if (!exists()) bus.record({kind:'release-admission-failed',stage:'snapshot',intentId:'release',
            project,taskId,runId:current.runId,failureId:live.runId,admissionHead:live.startHead,
            observedAt:live.finishedAt,why:live.interruption.why,source:'interruption'});
          if (!exists()) throw Error('建树中断未取得原轮留痕，拒绝覆盖现场');
          st.history.push({at:new Date().toISOString(),act:'snapshot-failed',runId:current.runId,roundId:live.runId});
        }
        delete st.dispatching;
        st.unstartedRelease = current.runId;
        writeState(st,file);
        console.log('[走链机] 原发版在对外上传前已结束并回读，沿原任务重派。');
        return cmdRun(args,{taskId,file});
      }
      console.log('[走链机] 原发版回执 '+current.runId+' 尚未确认同一产品提交的线上结果。');
      return 4;
    }
    console.error('[走链机] 上一跳仍在派发中（' + (st.dispatching.hop || '?') + '），拒绝重复派发；'
      + '确认它结束后再跑 --run。卡死可用 --reset 清链位。');
    return 4;
  }
  if (st.chainRound >= MAX_ROUNDS) {
    console.error('[走链机] 整链已走满 ' + MAX_ROUNDS + ' 轮，停。要再走请 --reset。');
    return 3;
  }
  const h = nextHop(st.pos);
  const plan=args.find(arg=>arg.startsWith('--plan='))?.slice(7);
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const book=bus.inspect();
  if (!project || book.readError || book.damagedLines.length || (st.taskId && st.taskId!==taskId)
    || book.rows.some(row=>row.kind==='skill-cancelled' && row.taskId===taskId && row.project===project)) {
    console.error('[走链机] 原任务、项目或在途链位无法确认。'); return 7;
  }
  const accepted=book.rows.findLast(row=>row.kind==='draft-accepted' && row.taskId===taskId && row.project===project);
  if (st.pos==='release') { console.log('[走链机] 原任务已完成发版。'); return 0; }
  if (!['draft','cut'].includes(st.pos) || !h.next) {
    console.error('[走链机] 当前阶段须经原入口验证交接。'); return 7;
  }
  if (h.next.id==='release') {
    if (/^product-[a-f0-9]{64}$/.test(taskId)) return 7;
    const mode=releaseMode(argument(args,'release'));
    const head=require('node:child_process').spawnSync('git',['rev-parse','HEAD'],{cwd:projectPaths.projectHome(),encoding:'utf8'});
    const current=String(head.stdout || '').trim();
    const original = st.artifact?.productHead;
    const artifact=st.artifact;
    const saved=artifact?.runId && artifact.plan && recordedCut(taskId,project,artifact.plan,{runId:artifact.runId});
    if (!saved || saved.productHead!==original || saved.cutDigest!==artifact.cutDigest
        || !completedCut(book,project,taskId,artifact.plan,saved.runId)) {
      console.error('[走链机] 本刀选测与跟账凭据缺失或变化，保留原任务，未起发版。'); return 7;
    }
    const failedBump = ['发版','打壳发版'].includes(mode) && current!==original && book.rows.findLast(row=>
      row.runId===st.unstartedRelease && (row.kind==='release-admission-failed' && row.stage==='shell-bump'
        || row.kind==='release-shell-bump-verified')
      && row.taskId===taskId && row.productHead===current);
    const carry = failedBump && require('./tenonrail-release-auto.cjs').verifiedCommittedShell(original,current);
    if (!mode || !original || (current!==original && !carry)) {
      console.error('[走链机] 发版须明确内测口令，且产品 HEAD 须与原任务入库回执一致。'); return 7;
    }
    const at=new Date().toISOString();
    st.dispatching={hop:'cut->release',at};
    st.history.push({at,act:'dispatch',hop:'cut->release'});
    writeState(st,file);
    const receipt=dispatchViaConsole({...h.next,title:carry?'打壳发版':mode},['--task-id='+taskId],
      {...process.env,TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD:current,
        TENONRAIL_SHIP_RESUME_SHELL_FROM:carry ? original : '',TENONRAIL_SHIP_RESUME_SHELL_RUNID:carry ? st.unstartedRelease : ''});
    if (receipt.notice) console.log(receipt.notice);
    if (readState(file).pos==='release') return 0;
    if (!receipt.ok || !receipt.background || !receipt.runId) {
      const admitted=bus.inspect().rows.findLast(row=>bus.releaseLaunch(row) && row.taskId===taskId
        && row.project===project && row.at>=at);
      if (admitted) st.dispatching.runId=admitted.runId;
      else delete st.dispatching;
      writeState(st,file);
      const status=admitted && bus.runStatus(admitted.runId);
      if (status?.outcome?.state==='repair-pending') {
        if (!receipt.notice?.includes('[进化机派单] ')) console.log(status.outcome.why);
        return 3;
      }
      const ended=status && status.lifecycle.at(-1);
      if (ended?.kind==='failed' && ended.exitCode===receipt.code && ended.exitCode>0) {
        console.error('[走链机] 原任务发版已阻断，终态回执 '+admitted.runId);
        return ended.exitCode;
      }
      console.error('[走链机] 未取得可确认的发版后台回执；按运行账核对原轮。');
      return 4;
    }
    st.dispatching.runId=receipt.runId;
    writeState(st,file);
    console.log('[走链机] 后台已启动 '+receipt.runId+'，等待发版回执。');
    return 0;
  }
  if (h.next.id!=='cut' || !accepted || accepted.plan!==plan || !/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(plan || '')
      || !require('./lib/tenonrail-knife-route.cjs').checkMove(plan,'open').ok) {
    console.error('[走链机] 当前跳没有同任务的已交付稿和可核验开刀条件。'); return 7;
  }
  const map=require('./tenonrail-intent-map.cjs');
  const key={project,taskId}, basis=map.revisions(key,book).at(-1);
  verifyDebugDraft(st,book.rows,accepted);
  if (basis) {
    const proof=map.assess(fs.readFileSync(resolveRel(plan,true),'utf8'),key,plan);
    if (!proof.ok || proof.version!==basis.version || !proof.review?.ok ||
        st.intent && (st.intent.version!==proof.version || st.intent.identity!==proof.review.identity)) {
      console.error('[走链机] 原任务原话版本或施工差异与独立复审不符');return 7;
    }
    const blocks=require('./lib/tenonrail-draft-route.cjs').draftLiteralBlocks(fs.readFileSync(resolveRel(plan,true),'utf8'));
    const opening=require('./tenonrail-review-chain.cjs').openingEvidence(basis,blocks,proof.review);
    st.intent={...map.identity(basis),identity:proof.review.identity,facts:proof.review.facts,...(opening?{opening}:{})};
  }
  // 首次开刀和已提交后补验共走此处。撤稿也可能发生在全部补字之后。
  if (st.finishInput?.body?.rewrite) {
    const {body,sha256}=st.finishInput;
    if (sealInput(project,taskId,body).sha256!==sha256) throw Error('重写断言依据与原任务不符');
    syncRewrittenHeart({plan,changes:body.changes,rewriteRunId:accepted.runId},body.rewrite,
      book.rows.filter(r=>r.taskId===taskId && r.project===project));
  }
  const tag = h.cur.id + '->' + h.next.id;
  /* 回写「要走下一跳」先落盘：进程若中途死，位置不留假象。 */
  st.history = (st.history || []).concat([{ at: new Date().toISOString(), act: 'dispatch', hop: tag }]);
  st.taskId = taskId;
  st.project = project;
  st.at = new Date().toISOString();
  st.dispatching = { hop: tag, at: st.at, plan, parent: process.env.TENONRAIL_CONSOLE_RUNID };
  writeState(st,file);

  console.log('[走链机] 派发 ' + h.next.title + '（' + h.next.machine + '）');
  const r = bus.afterDraftGreen(plan,{project,taskId,execute:flags=>dispatchViaConsole(h.next,flags)});
  const artifact=r.runId && cutArtifact(taskId,project,plan,projectPaths.projectHome(),{runId:r.runId,since:st.dispatching.at});
  if (artifact && !confirmedBehavior(st,artifact)) return 7;
  const advanced=artifact && advance(st,h.next,r);
  if (advanced) st.artifact=artifact;
  if (!advanced && !artifact && !r.ok && r.confirmed && r.runId) {
    const current={...st.dispatching,runId:r.runId};
    const restored=batchResume(st,current,bus.inspect(),interruptedCut(plan),require('./lib/tenonrail-knife-route.cjs'));
    if(restored)return continueBatch(st,current,restored,args,file);
  }
  if (advanced || r.confirmed || r.notStarted) delete st.dispatching;
  console.log('[走链机] 结果 ' + (advanced ? 'OK' : '未取得同任务落刀验收和入库回执，exit=' + r.code));
  if (r.out) console.log(r.out);
  if (!advanced) {
    if (r.err) console.error(r.err);
    const reversal=!artifact && !r.ok && r.confirmed && r.runId &&
      require('./lib/tenonrail-cut-reversal.cjs').afterFailure({project,taskId},r.runId);
    if(reversal?.state==='authorized')reversal.parent=process.env.TENONRAIL_CONSOLE_RUNID;
    st.history.push({ at: new Date().toISOString(), act: 'failed', hop: tag, code: r.code,
      ...(reversal?{reversal,plan}:{}) });
    writeState(st,file);
    return pendingRestore(st) ? restoreFailedCut(st,file) : 2;
  }
  writeState(st,file);
  return 0;
}

function cmdReset() {
  writeState({ pos: 'draft', chainRound: 0, history: [], at: new Date().toISOString() });
  console.log('[走链机] 链位已重置到写稿');
  return 0;
}

function argument(args, name) {
  return args.find(arg=>arg.startsWith('--'+name+'='))?.slice(name.length+3);
}

function readChanges(file) {
  if (!file) return [];
  let changes;
  try { changes=JSON.parse(fs.readFileSync(file,'utf8')); }
  catch { throw Error('读不到有效的补字 JSON 清单'); }
  if (Array.isArray(changes?.batches)) return validateBatches(changes.batches);
  return validateChanges(changes);
}

// 多个根因同单交付。原清单逐批校验，合并前核总字数和重复原文，合并后仍整单复审、交稿、落刀。
function validateBatches(batches) {
  if (batches.length!==2) throw Error('跨组施工须两批完整清单');
  const items=batches.flatMap(validateChanges);
  const bytes=items.reduce((sum,c)=>sum+Buffer.byteLength(c.before)+Buffer.byteLength(c.after),0);
  if (bytes>24*8000 || new Set(items.map(c=>JSON.stringify([c.file,c.before]))).size!==items.length)
    throw Error('跨组施工超出总容量或原文重复');
  return items;
}

function savedChanges(items) {
  if (items == null || (Array.isArray(items)&&items.length===0)) return [];
  return validatedReplay(items);
}

// 撤稿重写和取证恢复只能复用已签的有效清单。此处不再有空输入的语义。
function validatedReplay(items) {
  return Array.isArray(items) && items.length>24
    ? validateBatches([items.slice(0,24),items.slice(24)]) : validateChanges(items);
}

function validateChanges(changes) {
  if (!Array.isArray(changes) || !changes.length || changes.length>24 || changes.some(change=>
    !change || !/^(?:content|api|includes|mobile|pay|download|share|legal)\/[\w./-]+$/.test(change.file || '')
    || path.posix.normalize(change.file)!==change.file
    || typeof change.before!=='string' || !change.before.trim()
    || typeof change.after!=='string' || !change.after.trim() || change.after.length>8000
    || change.before===change.after || /^\s*```/m.test(change.after)
    || /【待填】|待人确认|目标字面|TODO|FIXME/.test(change.after))) {
    throw Error('目标字面须逐项给出产品路径、原文和实际替换内容');
  }
  return changes.map(({file,before,after})=>({file,before,after}));
}

// --finish 续接只传原任务号。保存本次核过的字面，而非可能消失或被替换的外部清单路径。
// 与链位原子落盘，发版授权仍由 releaseMode 独立判定，输入绝不可携带命令或发版选项。
function checkedClaim(file,target) {
  const stat=fs.lstatSync(file);
  if (!stat.isFile() || stat.size>65536) throw Error('需要原任务的根因取证文本');
  const text=fs.readFileSync(file,'utf8');
  const evidence=require('./lib/tenonrail-debug-handoff.cjs').parseClaim(text);
  if (!evidence.rootCause || !evidence.anchors.some(a=>a.path===target)) throw Error('取证文件没有目标根因和行锚');
  return text;
}
function withClaim(body,send) {
  if (!body.claimText) throw Error('缺少原任务取证正文');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-claim-'));
  const file=path.join(dir,'claim.txt');
  try {
    fs.writeFileSync(file,body.claimText,{flag:'wx',mode:0o600});
    return send(file);
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
}
// 调度结果只说明入口返回。首次诊断和补证接续都由排障机回读同一张原单。
const {verifyDebugDraft,qualifyInvestigation,readDebugBinding}=require('./lib/tenonrail-debug-handoff.cjs');
function productHeadForDebug() {
  const cwd=require('./lib/tenonrail-paths.cjs').projectHome();
  if (!cwd) throw Error('缺已接管的产品目录');
  return require('node:child_process').execFileSync('git',['--no-replace-objects','rev-parse','HEAD'],
    {cwd,env:require('./lib/tenonrail-project-git.cjs').gitTargetEnv(),windowsHide:true,encoding:'utf8'}).trim();
}
function mayResumeEvidence(known,request) {
  const source=known.findLast(row=>row.kind==='skill-started' && row.intent==='draft');
  if (!source) return true;
  if (!request || source.request!==request || known.some(row=>row.kind==='draft-accepted')) return false;
  const submitted=known.findLast(row=>row.kind==='skill-dispatched' && row.intent==='draft');
  return !!submitted?.runId && submitted.request===source.request && submitted.project===source.project
    && submitted.taskId===source.taskId && known.indexOf(submitted)>known.indexOf(source)
    && known.some(row=>row.kind==='draft-needs-evidence' && row.runId===submitted.runId
      && row.taskId===source.taskId && row.project===source.project);
}
function finishInput(st,project,taskId,args) {
  if (st.project && st.project!==project || st.taskId && st.taskId!==taskId) throw Error('走链输入不属于当前任务');
  const seal=body=>sealInput(project,taskId,body).sha256;
  const prev=st.finishInput;
  if (prev && (!prev.body || prev.sha256!==seal(prev.body))) throw Error('走链输入摘要不符，禁止猜测重写');
  const body={};
  for (const key of ['request','target','fix']) {
    const value=argument(args,key) ?? prev?.body[key];
    if (value!==undefined) {
      if (typeof value!=='string' || !value) throw Error('走链输入缺失 '+key);
      body[key]=value;
    }
  }
  const claimFile=argument(args,'claim');
  if (claimFile) body.claimText=checkedClaim(claimFile,body.target);
  else if (prev?.body.claimText) {
    if (body.target!==prev.body.target || body.request!==prev.body.request) throw Error('不可将已保存的根因换到另一目标或需求');
    body.claimText=prev.body.claimText;
  } else if (prev?.body.claim) {
    throw Error('旧任务仅存取证路径，须重交原任务取证以核对');
  }
  const file=argument(args,'changes');
  body.changes=file ? readChanges(file) : savedChanges(prev?.body.changes);
  if (prev?.body.rewrite) {
    body.rewrite=prev.body.rewrite;
    if (seal(body)!==prev.sha256) throw Error('撤稿途中禁止更换请求或改动清单');
  }
  return sealInput(project,taskId,body);
}

// 子任务每次派发都核原单。可公开交给父单的输入不能用来单独运行某一跳。
function productAuthority(project,taskId,kind,args,env=process.env) {
  if (!/^product-[a-f0-9]{64}$/.test(taskId)) return;
  const bus=require('./lib/tenonrail-console-bus.cjs'), log=bus.inspect();
  const claims=log.rows.filter(r=>r.kind==='release-product-assigned' && r.project===project && r.childTaskId===taskId);
  const ticket=claims[0];
  if (claims.length!==1 || !project || log.readError || log.damagedLines.length
      || taskId!=='product-'+ticket.anchor || ticket.actor!=='tenonrail-evolution-machine'
      || log.rows.some(r=>r.taskId===taskId && r.project===project && (r.kind==='skill-cancelled'
        || r.kind==='completed' && r.intentId==='chain' && r.exitCode===0)))
    throw Error('子单未绑定、已结束或已取消');
  const gate=require('./lib/tenonrail-console-gate.cjs');
  const proof=gate.verify({TENONRAIL_CONSOLE_TOKEN:env.TENONRAIL_PRODUCT_REPAIR_GRANT},productGrant(ticket));
  const parent=bus.repairOrder(log.rows,project,ticket.taskId);
  if (!proof.ok || proof.runId!==ticket.runId || !parent || parent.anchor!==ticket.anchor || parent.runId!==ticket.runId
      || !['chain','debug','draft','cut'].includes(kind)) throw Error('产品子任务必须由在途原单派发');
  if (kind==='chain') {
    if (!onlyProductInput(args) || finishInput({},project,taskId,args).sha256!==ticket.inputDigest)
      throw Error('产品子任务只能沿已签收原文走链');
    return;
  }
  if (kind==='debug') {
    if (parent.productHead!==ticket.productHead) throw Error('产品维修原单与子单的产品提交不一致');
    return ticket;
  }
  if (kind!=='cut') return;
  const plan=args[0];
  const accepted=log.rows.findLast(r=>r.kind==='draft-accepted' && r.taskId===taskId && r.project===project);
  if (!accepted || args.length!==1 || accepted.plan!==plan || !/^docs\/wip\/_drafts\/[^/\\:]+\.md$/.test(plan))
    throw Error('子单落刀只接受当前受理稿');
  const home=require('./lib/tenonrail-paths.cjs').projectHome();
  const git=(...argv)=>require('node:child_process').execFileSync('git',['--no-replace-objects',...argv],
    {cwd:home,encoding:'utf8',windowsHide:true}).trim();
  if (!home || git('rev-parse','HEAD')!==ticket.productHead || git('status','--porcelain','--','content'))
    throw Error('子单落刀前产品提交或工作树变化');
  const src=fs.readFileSync(path.join(ROOT,plan),'utf8').replace(/\r\n/g,'\n');
  const blocks=require('./lib/tenonrail-knife-route.cjs').landBlocks(src);
  if (!blocks.length || !ticket.files?.length || blocks.some(b=>!b.oldText || !b.newText
      || !ticket.files.some(item=>item.file===b.file))) throw Error('子单落刀面与原绑定不符');
  for (const {file,sha256} of ticket.files) {
    let text=fs.readFileSync(path.join(home,file),'utf8').replace(/\r\n/g,'\n');
    const edits=blocks.filter(b=>b.file===file);
    if (!edits.length) throw Error('子单遗漏绑定文件');
    for (const b of edits) {
      const parts=text.split(b.oldText);
      if (parts.length!==2) throw Error('子单原文漂移');
      text=parts.join(b.newText);
    }
    if (crypto.createHash('sha256').update(text).digest('hex')!==sha256) throw Error('子单落刀结果与原单绑定不符');
  }
}
// 签名维修的取证来自在途发版单，不另起一次线上查库。原单授权、持久化施工字面和当前产品三者必须一致。
function matchesProductInput(input,ticket,st,head) {
  const {project,taskId,target,claimText,original,fix}=input;
  const saved=st.finishInput, body=saved?.body;
  return !!(ticket?.runId && ticket.project===project && ticket.childTaskId===taskId
    && ticket.productHead===head && /^[a-f0-9]{40}$/.test(head || '')
    && ticket.files?.some(item=>item.file===target)
    && st.project===project && st.taskId===taskId && st.pos==='draft' && !st.dispatching && !st.releaseMode
    && body && saved.sha256===ticket.inputDigest && saved.sha256===sealInput(project,taskId,body).sha256
    && target && claimText && original && fix && body.target===target && body.claimText===claimText
    && body.request===original && body.fix===fix && body.changes?.some(change=>change.file===target));
}
function productDebugEvidence(input) {
  const no=why=>({ok:false,why});
  try {
    const {project,taskId}=input;
    const paths=require('./lib/tenonrail-paths.cjs');
    if (!/^product-[a-f0-9]{64}$/.test(taskId) || !project || paths.currentProject()?.project!==project)
      return no('缺同项目的产品维修子单');
    const ticket=productAuthority(project,taskId,'debug',[]);
    const st=readState(taskStateFile(project,taskId));
    const head=productHeadForDebug();
    if (!matchesProductInput(input,ticket,st,head)) return no('原单施工字面、链位或产品提交变化');
    return {ok:true,sourceRunId:ticket.runId,digest:ticket.inputDigest};
  } catch { return no('产品维修授权失效或原单不可核'); }
}

function productGrant(t) {
  return require('./lib/tenonrail-console-gate.cjs').editRequest(ROOT,['release-product',t.project,t.taskId,t.childTaskId,t.anchor,t.inputDigest]);
}
function onlyProductInput(args) {
  return args.length===6 && args.includes('--finish') && new Set(args.map(v=>v.split('=')[0])).size===args.length
    && args.every(v=>v==='--finish' || /^--(?:request|claim|target|fix|changes)=.+/.test(v));
}

// 产品维修只接已核原单对应的消环、登记探针或暂停计时恢复正文。指纹随原派发持久化，子任务没有发版权限。
function bindProductRepair(project,taskId,anchor,args) {
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const store=require('./lib/tenonrail-deploy-state.cjs');
  const home=require('./lib/tenonrail-paths.cjs').projectHome();
  const childTaskId='product-'+anchor;
  const read=(cwd,...argv)=>require('node:child_process').execFileSync('git',['--no-replace-objects',...argv],
    {cwd,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024}).replace(/\r\n/g,'\n');
  if (!/^[a-f0-9]{64}$/.test(anchor) || !home || !project || !taskId || !onlyProductInput(args)) throw Error('只能交回原施工单的产品维修正文');
  const log=bus.inspect(),state=store.readState({strict:true});
  const order=bus.repairOrder(log.rows,project,taskId);
  const rhythm=require('./tenonrail-evolution-rhythm.cjs');
  const probes=order && rhythm.isProbeGroup(order.groups);
  const timing=order && rhythm.isTimingGroup(order.groups);
  const cycle=order && order.groups.some(g=>g.check==='dependency-cycle-growth')
    && order.groups.every(g=>['dependency-cycle-growth','cut-quality-baseline'].includes(g.check));
  const authorized=order && order.anchor===anchor && (probes || timing || cycle);
  if (log.readError || log.damagedLines.length || !authorized || state?.project!==project
      || state.shipReadHead!==order.snapshot || state.shipProductHead!==order.productHead || state.preset!==order.preset
      || order.roundId!==require('./tenonrail-release-auto.cjs').interruptedRepairRound(state,order.runId,taskId)
      || crypto.createHash('sha256').update(JSON.stringify([order.runId,order.snapshot,order.productHead,state.reds])).digest('hex')!==anchor)
    throw Error('产品维修没有对应的原轮、同任务授权或已外发');
  const prior=log.rows.filter(r=>r.kind==='release-product-assigned' && r.anchor===anchor);
  const input=finishInput({},project,childTaskId,args);
  if (prior.length) {
    if (prior.length!==1 || prior[0].childTaskId!==childTaskId || prior[0].inputDigest!==input.sha256
        || prior[0].runId!==order.runId) throw Error('产品子任务已绑定不同的施工输入');
    return prior[0];
  }
  if (log.rows.some(r=>r.taskId===childTaskId && r.project===project) || fs.existsSync(taskStateFile(project,childTaskId))
      || (!probes && !timing && read(ROOT,'rev-parse','HEAD').trim()!==order.before) || read(home,'rev-parse','HEAD').trim()!==order.productHead
      || read(home,'status','--porcelain','--','content') || read(ROOT,'status','--porcelain','--','regression/domains/dep-baseline.json'))
    throw Error('产品维修前的原提交、产品面或子任务不干净');
  const {target,changes,claimText,request,fix}=input.body;
  if (!changes.length || !claimText || !request || !fix || !changes.some(c=>c.file===target)) throw Error('消环须有原话、根因取证、目标和施工字面');
  if (probes || timing) {
    if (changes.length!==1 || probes && (state.reds.length!==1 || !rhythm.missingProbeNames(state.reds[0]).length))
      throw Error('必须是符合原断言的单一恢复块');
    const map=require('./tenonrail-intent-map.cjs');
    const version=map.digest([project,childTaskId,order.runId,'',request,request]);
    const identity=map.digest([project,childTaskId,version,changes]);
    const base=read(ROOT,'rev-parse','HEAD').trim();
    const meta=timing?{base,reds:state.reds,identity}:{base,red:state.reds[0],identity};
    const checked=(timing?rhythm.checkTimingOrigin:rhythm.checkProbeOrigin)(order,meta,log.rows,home);
    if (target!==checked.file || read(ROOT,'status','--porcelain','--',...checked.receipts.map(x=>x.rel)))
      throw Error('维修目标或独立升级实物变化');
    const original=read(home,'show',order.productHead+':'+target);
    const pieces=original.split(changes[0].before);
    const reviewed=require('./tenonrail-review-chain.cjs').reviewIntent({project,taskId:childTaskId,version,effective:request},changes);
    if (pieces.length!==2 || !reviewed.ok || reviewed.identity!==identity || !reviewed.facts.some(f=>f.identity===identity)
        || crypto.createHash('sha256').update(pieces.join(changes[0].after)).digest('hex')!==checked.sha256
        || read(ROOT,'rev-parse','HEAD').trim()!==base || read(home,'rev-parse','HEAD').trim()!==order.productHead)
      throw Error('交回的产品恢复未与双审实物及两份提交对齐');
    const {at,...binding}=order;
    const proof=crypto.createHash('sha256').update(JSON.stringify(checked)).digest('hex');
    return bus.record({...binding,actor:'tenonrail-evolution-machine',kind:'release-product-assigned',childTaskId,
      inputDigest:input.sha256,files:[{file:target,sha256:checked.sha256}],[timing?'timingRepair':'probeRepair']:{...meta,proof}});
  }
  const origin=require('./tenonrail-evolution-machine.cjs').releaseCutInput(state);
  const graph=require('./tenonrail-dep-graph.cjs');
  const before=graph.previewCut(home,{[origin.productFile]:{dirty:true,text:origin.after}},origin.productFile);
  if (!before || before.ok || !before.violations.some(v=>['sccNodes','maxScc'].includes(v.key))) throw Error('当前原产品不再复现成环');
  const edited={};
  for (const change of changes) {
    const rel=change.file;
    if (!/^content\/(?:[\w-]+\/)*[\w.-]+\.js$/.test(rel) || !before.summary.cycleMembers.includes(rel)
        || !read(home,'ls-tree',order.productHead,'--',rel).startsWith('100644 blob ')) throw Error('只能改原落刀件与成环的直接依赖');
    const text=edited[rel]?.text ?? read(home,'show',order.productHead+':'+rel);
    const parts=text.split(change.before.replace(/\r\n/g,'\n'));
    if (parts.length!==2) throw Error('消环原文必须唯一');
    edited[rel]={dirty:true,text:parts.join(change.after.replace(/\r\n/g,'\n'))};
  }
  const after=graph.previewCut(home,edited,origin.productFile);
  if (!edited[origin.productFile] || !after?.ok || after.summary.cycleMembers.length
      || after.summary.sccNodes>=before.summary.sccNodes) throw Error('产品预演未能解除原环');
  const files=Object.entries(edited).map(([file,{text}])=>({file,sha256:crypto.createHash('sha256').update(text).digest('hex')}));
  const {at,...binding}=order;
  return bus.record({...binding,actor:'tenonrail-evolution-machine',kind:'release-product-assigned',childTaskId,
    inputDigest:input.sha256,files});
}

// 存量稿可能把同文件的「最后写入」取证也拆成了写入块。
// 只在原单已签、整份替换已复审且旁证在前后两版均原样保留时，按原目标恢复施工范围。
function approvedLiteralSource(source,plan,{project,taskId},requested) {
  if (!/^product-[a-f0-9]{64}$/.test(taskId)) return source;
  const route=require('./lib/tenonrail-draft-route.cjs');
  const blocks=route.draftLiteralBlocks(source);
  if (blocks.length<=1) return source;
  const bus=require('./lib/tenonrail-console-bus.cjs'), book=bus.inspect();
  const ticket=book.rows.filter(r=>r.kind==='release-product-assigned'&&r.project===project&&r.childTaskId===taskId);
  const own=book.rows.filter(r=>r.project===project&&r.taskId===taskId);
  const st=readState(taskStateFile(project,taskId)),input=st.finishInput,b=input?.body;
  const order=ticket[0];
  if (!order?.timingRepair || b?.changes?.length!==1) return source;
  const invalid=()=>{throw Error('原稿旁证与获准的施工字面不一致，保留原稿');};
  if (book.readError || book.damagedLines.length || ticket.length!==1 || order.files?.length!==1 ||
      order.actor!=='tenonrail-evolution-machine'|| order.anchor!==taskId.slice(8) ||
      bus.repairOrder(book.rows,project,order.taskId)?.anchor!==order.anchor ||
      own.findLast(r=>r.kind==='draft-accepted')?.plan!==plan || own.some(r=>r.kind==='skill-cancelled') ||
      st.pos!=='draft'||st.dispatching||st.taskId!==taskId||st.project!==project||!currentIntent(st)||
      order.inputDigest!==input.sha256||sealInput(project,taskId,b).sha256!==input.sha256||
      !st.intent?.identity||st.intent.identity!==order.timingRepair.identity) invalid();
  const change=b.changes[0],file=change.file;
  if (file!==order.files[0].file||file!==b.target||!requested||requested.before!==change.before||
      requested.after!==change.after||requested.file!==file) invalid();
  const data=require('./lib/tenonrail-debug-handoff.cjs').parseClaim(b.claimText);
  const home=require('./lib/tenonrail-paths.cjs').projectHome();
  if (!home || productHeadForDebug()!==order.productHead) invalid();
  const live=fs.readFileSync(path.join(home,file),'utf8').replace(/\r\n/g,'\n');
  const parts=live.split(change.before),fixed=parts.join(change.after);
  if (parts.length!==2||crypto.createHash('sha256').update(fixed).digest('hex')!==order.files[0].sha256) invalid();
  const review=require('./tenonrail-review-chain.cjs').reviewIntent({project,taskId,version:st.intent.version,effective:b.request},b.changes);
  if (!review.ok || review.identity!==st.intent.identity || !review.facts.some(f=>f.identity===st.intent.identity)) invalid();
  return splitReadback(source,blocks,data.anchors,b.claimText,change,live,fixed);
}
function splitReadback(source,blocks,anchors,claim,change,live,fixed) {
  const err=()=>{throw Error('只读取证块无法唯一对应，原稿不动');};
  if (blocks.length!==2 || anchors.length!==2 || blocks.some((v,i)=>v.number!==i+1||
      v.file!==change.file||v.pending.length!==1||v.after!=='【待填】'||v.before!==anchors[i].quote||
      anchors[i].path!==v.file||live.split('\n')[anchors[i].line-1]?.trim()!==v.before)) err();
  const [target,context]=anchors, {file,before,after}=change;
  const ref=context.path+':'+context.line+' '+String.fromCharCode(96)+context.quote+String.fromCharCode(96);
  if (!claim.split(/\r?\n/).some(line=>line.startsWith('最后写入：'+ref)) ||
      !require('./lib/tenonrail-draft-route.cjs').draftAnchorIn(target.quote,before) ||
      before.includes(context.quote)||after.includes(context.quote)||live.split(context.quote).length!==2||
      fixed.split(context.quote).length!==2 || live.split(before).length!==2||live.replace(before,()=>after)!==fixed) err();
  const nl=source.includes('\r\n')?'\r\n':'\n', q=String.fromCharCode(96), fence=q.repeat(3);
  const block=['块 2（拍板 2）：'+q+file+q+'。原文：','',fence,context.quote,fence,'','换成：','',fence,'【待填】',fence].join(nl);
  const body=source.split(block);
  if(body.length!==2||body[0].length>=blocks[1].beforeAt||body[0].length+block.length<=blocks[1].pending[0]||
      !body[1].startsWith(nl+nl+'## 步骤 ')) err();
  let projected=body[0].trimEnd()+body[1];
  const ops=anchors.map(a=>({op:'replace',file,oldText:a.quote,newText:'',isNew:false,needle:a.quote,className:''}));
  const ir=fence+'json'+nl+JSON.stringify(ops)+nl+fence;
  if (projected.split(ir).length!==2) err();
  projected=projected.replace(ir,()=>fence+'json'+nl+JSON.stringify([{...ops[0],oldText:before,newText:after,needle:before}])+nl+fence);
  return projected.split(nl).map(line=>{
    if(!line.startsWith('| 2 |')) return line;
    if(line.includes(ref))return line.replace(' | 刀A |',' | 只读对照 |').replace(' | 改 | 待改 |',' | 不改 | 原样复核 |');
    if(line.includes(context.quote))return line.replace(' | 拍板2 |',' | 只读旁证 |')
      .replace(' | '+q+file+q+' | '+q+context.quote+q+' |',' | '+q+file+q+' | 原样保留 '+q+context.quote+q+' |');
    return line;
  }).join(nl);
}

function draftEdits(source, changes) {
  const route=require('./lib/tenonrail-draft-route.cjs');
  const canonical=text=>String(text ?? '').replace(/\r\n/g,'\n');
  const blocks=route.draftLiteralBlocks(source);
  const used=new Set();
  const edits=changes.flatMap(change=>{
    const candidates=blocks.filter(block=>block.file===change.file);
    const exact=candidates.filter(block=>canonical(block.before)===canonical(change.before));
    const matches=exact.length ? exact : candidates.filter(block=>block.pending.length===1 && route.draftAnchorIn(block.before,change.before));
    if (matches.length!==1 || used.has(matches[0].number)) throw Error('补字须命中原稿唯一代码块：'+change.file);
    const block=matches[0];
    used.add(block.number);
    if (!block.pending.length && canonical(block.after)===canonical(change.after)) return [];
    if (block.pending.length!==1) throw Error('原稿已有不同目标字面：第 '+block.number+' 块');
    return [{ block:block.number, text:change.after, ...(exact.length ? {} : {before:change.before}) }];
  });
  if (blocks.some(block=>block.pending.length && !used.has(block.number))) throw Error('仍有目标字面未由监督方给出');
  return edits;
}

function deliveryReady(receipt,plan,scope,move,report) {
  if (!receipt.ok || !receipt.confirmed) return false;
  const next=move(plan,'open');
  if (next.ok) return true;
  const output='[FAIL] 写稿交付后未通过落刀路由 state='+next.state+' allowed='+(next.allowed.join(',') || 'none');
  const issue=report({...scope,stage:'cut',plan,runId:receipt.runId,code:7,output});
  throw Error(output+' '+(issue?.text || '进化机交接凭据缺失，核对原稿'));
}

// --ask 可能只差原话复审，此时稿仍是 seeded。不能重复交付，把等待变成撤稿修机。
function reviewedDraftCommand(source,plan,scope,accepted,edits,route) {
  const wait=accepted?.reviewPending;
  if (!wait) return '--deliver';
  const current=require('./tenonrail-intent-map.cjs').assess(source,scope,plan);
  const review=current.review;
  if (accepted.plan!==plan || accepted.project!==scope.project || accepted.taskId!==scope.taskId ||
      accepted.delivered!==false || edits.length || !current.checked || !review ||
      ![wait.sha256,wait.version,wait.identity].every(x=>/^[a-f0-9]{64}$/.test(x)) ||
      current.sha256!==wait.sha256 || current.version!==wait.version ||
      review.version!==wait.version || review.identity!==wait.identity)
    throw Error('待复审原稿、原话或差异已变，保留原稿');
  if (current.ok===false && review.ok===false && review.needsReview===true &&
      current.missing?.length===1 && review.findings?.length===1) {
    console.error('[走链机] 待独立复审，原稿未交付 '+wait.identity);
    return null;
  }
  if (current.ok!==true || review.ok!==true || review.needsReview || current.missing?.length || review.findings?.length)
    throw Error('原稿另有未通过项，不能按单一待复审续办');
  // 复审已过也必须走原状态允许的入口，填槽成功仍由写稿机交付和入库。
  const move=route.checkMove(plan,'deliver');
  if (move.ok) return '--deliver';
  if (move.state==='seeded' && route.checkMove(plan,'fill').ok) return '--fill';
  throw Error('复审后原稿状态不允许续办');
}

function finishDraft(plan, changes, dispatch, scope, accepted) {
  const ready=()=>require('./lib/tenonrail-knife-route.cjs').checkMove(plan,'open').ok;
  if (!changes.length && ready()) return true;
  const absolute=resolveRel(plan,true);
  const source=fs.readFileSync(absolute,'utf8');
  const scoped=approvedLiteralSource(source,plan,scope,changes[0]);
  const edits=draftEdits(scoped,changes);
  if (!edits.length && ready()) return true;
  const route=require('./lib/tenonrail-draft-route.cjs');
  const command=reviewedDraftCommand(source,plan,scope,accepted,edits,route);
  if (!command) return false;
  let expected=source;
  for (const edit of edits) {
    const updated=route.replaceDraftLiteral(expected===source?scoped:expected,edit.block,edit.text,edit.before);
    if (!updated.ok) throw Error(updated.why);
    const sha=crypto.createHash('sha256').update(expected).digest('hex');
    const flags=['--fill-literal',plan,'--block='+edit.block,'--expect-source='+sha,'--text='+edit.text];
    if (edit.before) flags.push('--before='+edit.before);
    const receipt=dispatch('写稿',flags);
    if (!receipt.ok || !receipt.confirmed || fs.readFileSync(absolute,'utf8')!==updated.source) return false;
    expected=updated.source;
  }
  const receipt=dispatch('写稿',[command,'--plan='+plan]);
  return deliveryReady(receipt,plan,scope,require('./lib/tenonrail-knife-route.cjs').checkMove,
    require('./tenonrail-evolution-machine.cjs').workflowEvent);
}

// 撤销的是施工授权。保留旧稿和回执以便核查，绝不在新稿受理前删除旧稿。
// 分诊误把修复送进取证件时，旧稿没有施工块。只在原 ask 已接单且修机已复验后，
// 从同一任务封存的排障输入恢复。每一处改动都要对应原取证中的唯一现网行。
function recoverEvidenceDraft(source,changes,readProduct,ctx) {
  const {issue,accepted,ask,project,taskId,input}=ctx || {};
  const fail=()=>{ throw Error('空取证稿缺少同任务修复回执、原请求或唯一行锚，保留原稿'); };
  const text=source.replace(/\r\n/g,'\n');
  if (!issue || !accepted || !project || !taskId || !ask || !input?.body
      || sealInput(project,taskId,input.body).sha256!==input.sha256
      || !accepted.runId || !accepted.plan || accepted.delivered!==false
      || accepted.taskId!==taskId || accepted.project!==project || accepted.kind!=='draft-accepted'
      || issue.stage!=='ask' || issue.action!=='takeover' || issue.owner!=='scripts/lib/tenonrail-draft-ask.cjs'
      || issue.sourceRunId!==accepted.runId || issue.plan!==accepted.plan || issue.project!==project || issue.taskId!==taskId
      || !text.startsWith('# '+ask+'\n') || !/^档：取证件[ \t]*$/m.test(text) || !/^写作成稿：未齐[ \t]*$/m.test(text)
      || text.split(/^## 落刀正文[ \t]*$/m).length!==2 || text.split(/^## 落刀正文[ \t]*$/m)[1].trim()) fail();
  const {claimText,target,request,fix}=input.body;
  const debug=require('./lib/tenonrail-debug-handoff.cjs');
  const original=debug.handoff({claimText,target,symptom:request});
  const triage=require('./lib/tenonrail-draft-triage.cjs');
  if (!request || !fix || !original.ok || original.ask+'。修法：'+fix!==ask
      || !triage.confirmedRepairAction(ask) || triage.triage({ask}).tier!==triage.TIER_PRODUCT
      || JSON.stringify(changes)!==JSON.stringify(input.body.changes)) fail();
  const edits=validatedReplay(changes);
  const anchors=debug.parseClaim(claimText).anchors;
  const route=require('./lib/tenonrail-draft-route.cjs');
  const used=new Set();
  const spans=[];
  if (anchors.length!==edits.length) fail();
  for (const edit of edits) {
    const live=readProduct(edit.file).replace(/\r\n/g,'\n');
    const before=edit.before.replace(/\r\n/g,'\n');
    const start=live.indexOf(before), end=start+before.length;
    if (start<0 || live.indexOf(before,start+1)!==-1 || spans.some(s=>s.file===edit.file && s.start<end && start<s.end)) fail();
    spans.push({file:edit.file,start,end});
    const first=live.slice(0,start).split('\n').length;
    const lines=before.split('\n');
    const hits=anchors.filter(a=>a.path===edit.file && lines[a.line-first]?.trim()===a.quote.trim()
      && live.split('\n')[a.line-1]?.trim()===a.quote.trim() && route.draftAnchorIn(a.quote,before));
    if (hits.length!==1 || used.has(hits[0])) fail();
    used.add(hits[0]);
  }
  return edits;
}

function rewriteChanges(source,changes,readProduct,ctx) {
  const route=require('./lib/tenonrail-draft-route.cjs');
  if (require('./lib/tenonrail-draft-check.cjs').headOpened(source)) throw Error('已开刀只能核查原提交');
  if (ctx && !route.draftLiteralBlocks(source).length) return recoverEvidenceDraft(source,changes,readProduct,ctx);
  let expected=source;
  for (const edit of draftEdits(source,changes)) {
    const result=route.replaceDraftLiteral(expected,edit.block,edit.text,edit.before);
    if (!result.ok) throw Error(result.why);
    expected=result.source;
  }
  const blocks=route.draftLiteralBlocks(expected);
  if (!blocks.length) throw Error('无可复核的旧稿代码块，保留原任务');
  return blocks.map(({file,before,after,pending})=>{
    if (!/^(?:content|api|includes|mobile|pay|download|share|legal)\/[\w./-]+$/.test(file)
        || path.posix.normalize(file)!==file || pending.length || !before.trim() || !after.trim() || before===after
        || readProduct(file).replace(/\r\n/g,'\n').split(before.replace(/\r\n/g,'\n')).length!==2)
      throw Error('撤稿前原文不唯一、已变更或未填齐，保留现场 '+file);
    return {file,before,after};
  });
}

// 旧稿已登记的预修改套件仍受质检。保留其来源和全部断言，仅让被替换的原文按新稿开刀相位核验。
function rewrittenHeart(source,oldPlan,plan,edits,body,committed=source) {
  const marker='// 源稿：'+oldPlan;
  if (!source.split(/\r?\n/).includes(marker) || !source.includes('@forge-generated level=4'))
    throw Error('未确认旧套件来源，禁止接续');
  const {steps,problems}=require('./lib/tenonrail-knife-machine.cjs').parseLand(body,[]);
  const norm=s=>String(s || '').replace(/\r\n/g,'\n').replace(/\n$/,'');
  if (problems.length || !edits.length || steps.length!==edits.length || edits.some(e=>
    steps.filter(s=>s.op==='replace' && s.count===1 && s.file===e.file
      && norm(s.oldText)===norm(e.before) && norm(s.newText)===norm(e.after)).length!==1))
    throw Error('重写稿的替换内容与原任务不一致，保留旧套件');
  const heart=require('./lib/tenonrail-draft-fill-heart.cjs');
  // 交付失败时旧稿的相位断言可能已生成但还未入库。只接纳能从原提交逐字重建的改动。
  if (norm(source)!==norm(committed)) {
    if (norm(heart.renderLateReplacementSuite(committed,oldPlan,steps))!==norm(source)) throw Error('旧套件有其他改动，保留现场');
    source=committed;
  }
  const next=heart.renderLateReplacementSuite(source,oldPlan,steps);
  // 交付后开刀受阻时，相位断言已在库里。新旧两种断言都只迁移本单的相位稿号，不动来源、锚和期望。
  const lines=source.split('\n');
  const modulePath=path.relative(path.join(ROOT,'regression/local'),require.resolve('./lib/tenonrail-draft-fill-heart.cjs')).split(path.sep).join('/');
  const oldCall='lateReplacementMatches(ROOT, '+JSON.stringify(oldPlan)+', ';
  return next.split('\n').map((line,i)=>{
    if (line===lines[i] && !(line.startsWith('  pass(') && line.includes("require('"+modulePath+"')."+oldCall))) return line;
    if (!line.includes(oldCall)) throw Error('旧套件出现计划外变化');
    return line.replace(oldCall,()=> 'lateReplacementMatches(ROOT, '+JSON.stringify(plan)+', ');
  }).join('\n');
}

function syncRewrittenHeart(draft,saved,rows) {
  const oldPlan=saved?.plan;
  if (!oldPlan || saved.stage==='restore') return;
  const heart=require('./lib/tenonrail-draft-fill-heart.cjs');
  const slug=heart.ownSuiteForPlan(ROOT,oldPlan);
  if (!slug) return;
  const old=fs.readFileSync(resolveRel(oldPlan,true),'utf8');
  const receipt=rows.findLast(r=>r.kind==='draft-superseded' && r.previousPlan===oldPlan);
  const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
  if (!receipt || receipt.plan!==draft.plan || receipt.runId!==draft.rewriteRunId
      || receipt.sourceRunId!==saved.source || receipt.repair?.runId!==saved.repair
      || receipt.previousSha!==saved.sha || hash(old)!==saved.sha || !receipt.repair?.sha)
    throw Error('撤稿凭据或原稿不符，保留旧套件');
  const rel='regression/local/'+slug+'.cjs';
  const text=fs.readFileSync(resolveRel(rel,true),'utf8');
  const body=fs.readFileSync(resolveRel(draft.plan,true),'utf8');
  const base=require('node:child_process').execFileSync('git',['--no-replace-objects','show','HEAD:'+rel],{cwd:ROOT,encoding:'utf8',windowsHide:true});
  const content=rewrittenHeart(text,oldPlan,draft.plan,draft.changes,body,base);
  if (text===content) return;
  const result=require('./lib/tenonrail-machine-edit.cjs').machineEdit({
    root:ROOT,path:rel,content,expectSource:hash(text),why:'同任务撤稿后以原交付片段核对替换相位 '+receipt.runId});
  if (!result.ok || !result.seal?.sha) throw Error('旧稿断言未同步入库：'+(result.why || rel));
  console.log('[进化机] 同任务重写，原套件转交新稿核验 '+result.seal.sha);
}

// Save the verified old blocks before --ask can make a new acceptance
// visible. A stopped process may leave either side of draft-superseded.
function pendingSwap(saved,accepted,own) {
  if (!saved || saved.accepted===accepted.runId) return null;
  const old=own.find(r=>r.kind==='draft-accepted' && r.runId===saved.accepted && r.plan===saved.plan);
  const issue=own.find(r=>r.kind==='workflow-evolution' && r.action==='takeover'
    && r.plan===saved.plan && r.sourceRunId===saved.source && r.stage===saved.stage);
  const next=own.slice(own.indexOf(old)+1).filter(r=>r.kind==='draft-accepted');
  if (!old || !issue || next.length!==1 || next[0].runId!==accepted.runId || next[0].plan!==accepted.plan
      || old.plan===accepted.plan) throw Error('撤稿前后的受理凭据不唯一，保留现场');
  const swap=own.findLast(r=>r.kind==='draft-superseded' && r.previousPlan===old.plan);
  if (!swap) return {old};
  if (swap.runId!==accepted.runId || swap.plan!==accepted.plan || swap.previousSha!==saved.sha
      || swap.sourceRunId!==issue.sourceRunId || swap.repair?.runId!==saved.repair || !swap.repair.sha)
    throw Error('撤稿与原修复凭据不一致，禁止继续');
  return {issue};
}
// 新版排障交接中，断点保存主人原话，--ask 另含目标、取证和修法。重写须复用两者。
// 只从原任务封存输入重建。旧断点直接存完整交接句，继续按原句派发。
// 签发与落盘读取同一份交付意图。开工只会翻状态和重钉引文，不能改动授权字面。
function cutInput(root,args,taskId) {
  const plans=args.filter(a=>!a.startsWith('-') || a.startsWith('--plan=')).map(a=>a.replace(/^--plan=/,''));
  if(plans.length!==1)return;
  const plan=path.relative(root,path.resolve(root,plans[0])).replace(/\\/g,'/');
  if(!/^docs\/.+\.md$/.test(plan))return;
  const file=path.resolve(root,plan);
  if(!fs.existsSync(file))return;
  const safe=require('./lib/tenonrail-draft-anchor-scope.cjs').localTarget(root,plan);
  const md=fs.readFileSync(safe,'utf8').replace(/\r\n/g,'\n');
  if(!require('./lib/tenonrail-knife-machine.cjs').productFiles(md).length)return;
  const ctx=require('./lib/tenonrail-paths.cjs').currentProject();
  if(!ctx?.project || !ctx.projectHome)throw Error('原任务缺当前接管项目');
  const {project}=ctx;
  const home=require('./lib/tenonrail-intent-boundary.cjs').registered(project);
  const git=require('./lib/tenonrail-project-git.cjs').gitAt(home,['--no-replace-objects','rev-parse','HEAD']);
  if(git.status!==0)throw Error('落刀基准提交不可读');
  return {project,taskId,plan,home,md,head:git.stdout.trim(),
    book:require('./lib/tenonrail-console-bus.cjs').inspect(),st:readState(taskStateFile(project,taskId))};
}
function signedCutScope(root,args,taskId) {
  const input=cutInput(root,args,taskId);
  return input && cutBinding(input);
}

// 只续验已落提交。写入口仍按当前 HEAD 签发，不接受父提交或这份续验摘要。
function signedCutReview(root,args,taskId,expected) {
  const input=cutInput(root,args,taskId);
  if(!input || input.head!==expected)throw Error('续验产品提交已变化');
  const {project,plan,home,head,st}=input;
  const chainOk=st.project===project && st.taskId===taskId && st.dispatching?.hop==='draft->cut' && st.dispatching.plan===plan;
  let rec=interruptedCut(plan);
  let verified=chainOk && !!rec?.consoleRunId &&
    require('./lib/tenonrail-kickoff-cut.cjs').sameAppliedReceipt(plan,home,taskId,rec,head);
  if(!verified){
    const log=require('./lib/tenonrail-console-bus.cjs').inspect();
    if(!log.readError && !log.damagedLines.length && Array.isArray(log.rows)){
      const accepted=log.rows.findLast(r=>r.kind==='draft-accepted' && r.project===project && r.taskId===taskId);
      const history=require('./lib/tenonrail-work-report.cjs').read({machine:'kickoff'})
        .filter(row=>row.recovery?.draft===plan).slice().reverse();
      for(const row of history){
        const candidate=row.recovery, proof=candidate?.cutEvidence;
        const recheck=candidate?.step==='cut-evidence' && proof?.verified===false && proof.sync?.complete===true
          && /^[a-f0-9]{40,64}$/.test(candidate.commit || '') && candidate.commit===proof.productSha
          && proof.sync.productSha===candidate.commit;
        if(row.ok || candidate?.state!=='cut-stopped' || (!recheck && !['commit','cut-guard'].includes(candidate.step))
          || !candidate.consoleRunId || accepted?.plan!==plan) continue;
        if(!log.rows.some(r=>r.runId===candidate.consoleRunId && r.intentId==='cut' && r.kind==='failed'
          && r.project===project && r.taskId===taskId)) continue;
        if(require('./lib/tenonrail-kickoff-cut.cjs').sameAppliedReceipt(plan,home,taskId,candidate,head)){
          rec=candidate;verified=true;break;
        }
      }
    }
  }
  if(!verified) throw Error('未核实原派发与已落提交全文');
  const parent=require('./tenonrail-intent-map.cjs').draftBasis(input.md,{project,taskId},plan).order.base;
  const scope=cutBinding({...input,head:parent},head);
  return require('./tenonrail-intent-map.cjs').digest(['cut-review',head,rec.consoleRunId,input.md,scope]);
}

function boundDraftAnchors({project,taskId},ask) {
  const paths=require('./lib/tenonrail-paths.cjs');
  if (!project || paths.currentProject()?.project!==project || !taskId) throw Error('写稿项目或任务不符');
  const st=readState(taskStateFile(project,taskId));
  const saved=st.finishInput, body=saved?.body;
  const child=/^product-[a-f0-9]{64}$/.test(taskId);
  if (!child && !saved) return null;
  if (st.project!==project || st.taskId!==taskId || !body || sealInput(project,taskId,body).sha256!==saved.sha256)
    throw Error('封存的写稿输入与原任务不符');
  if (!child && (!body.claimText || Array.isArray(body.changes) && !body.changes.length)) return null;
  if (st.pos!=='draft' || st.dispatching || !st.finishRunId || st.pendingReview || !body.claimText || !body.target ||
      replayDraftAsk(ask,saved,project,taskId)!==ask) throw Error('当前交接与原单不符');
  const changes=validatedReplay(body.changes);
  const map=require('./tenonrail-intent-map.cjs');
  const original=map.revisions({project,taskId}).at(-1);
  if (st.intent || original) {
    if (original) {
      require('./lib/tenonrail-intent-boundary.cjs').beforeCut(original,changes);
      require('./lib/tenonrail-intent-policy.cjs').evaluate(original,changes.map(c=>c.file));
    }
    if (!original || !st.intent || !currentIntent(st) || (body.request && original.effective!==body.request) ||
        st.intent.identity!==map.digest([project,taskId,original.version,changes])) throw Error('写稿版本或差异已变更');
  }
  if (child) {
    const granted=productDebugEvidence({project,taskId,target:body.target,claimText:body.claimText,original:body.request,fix:body.fix});
    if (!granted.ok || granted.digest!==saved.sha256) throw Error('产品子单授权与施工不符');
  } else if (!original || !st.debugBinding?.sourceRunId || !st.debugBinding?.digest) {
    throw Error('当前走链缺原话版本或取证来源');
  }
  const lib=require('./lib/tenonrail-draft-anchor-scope.cjs');
  const refs=require('./lib/tenonrail-debug-handoff.cjs').parseClaim(body.claimText).anchors;
  return lib.projectAnchors({target:body.target,changes,anchors:refs},lib.projectReader(paths.projectHome()),
    require('./lib/tenonrail-draft-route.cjs').draftAnchorIn);
}

function replayDraftAsk(recorded,input,project,taskId,readIntent) {
  const b=input?.body;
  if (!b?.claimText || !b.target) return recorded;
  if (sealInput(project,taskId,b).sha256!==input.sha256) throw Error('重写依据与原任务不符');
  // 续办既有排障时，首次交接从本任务原话账取值，封存输入可没有 request。重放必须同源。
  const original=b.request || (readIntent ? readIntent() : require('./tenonrail-intent-map.cjs').revisions({project,taskId}).at(-1)?.effective);
  if (!original) throw Error('排障重写缺任务原话，不得只将断点文字当作施工交接');
  const draft=require('./lib/tenonrail-debug-handoff.cjs').handoff({claimText:b.claimText,target:b.target,symptom:original});
  const fix=String(b.fix || '').trim();
  const ask=draft.ask+(fix ? '。修法：'+fix : '');
  if (!draft.ok || (recorded!==original && recorded!==ask)) throw Error('原派发与封存的写稿交接不一致');
  return ask;
}

function resumeDraft({accepted,changes,project,taskId,projectHome,dispatch,bus,known,runId,saved,prepare,input}) {
  const current=accepted;
  const pending=pendingSwap(saved,current,known);
  if (pending?.old) accepted=pending.old;
  const plan=accepted.plan;
  const evo=require('./tenonrail-evolution-machine.cjs');
  const absolute=resolveRel(plan,false);
  const arch=fs.existsSync(absolute) ? null : require('./tenonrail-drafts-archiver.cjs').archivedUncut(plan);
  let issue=evo.pendingWorkflow(known,project,taskId,plan);
  if (!issue && arch) {
    issue=evo.workflowEvent({stage:'restore',taskId,project,plan,runId,code:1,output:'未落刀的受理稿被提前归档'});
    if (!issue) throw Error('无法核实提前归档的进化回执');
    console.error('[进化机] '+taskId+' '+runId+' '+issue.text);
  }
  if (!issue && pending?.old) throw Error('找不到撤稿前的进化接单，保留两稿');
  if (!issue && pending?.issue) {
    const prior=evo.pendingWorkflow(known,project,taskId,pending.issue.plan);
    if (prior?.sourceRunId===pending.issue.sourceRunId)
      return {plan,changes,issue:pending.issue,rewriteRunId:current.runId};
  }
  if (!issue) return {plan,changes};
  const route=require('./lib/tenonrail-knife-route.cjs');
  if (route.pendingSplitCommit(plan)) return {plan,changes:[]};
  if (issue.stage==='cut' && !pending && !changes.length && route.appliedOf(plan) &&
      require('./lib/tenonrail-kickoff-cut.cjs').canResumeReceipt(plan,taskId,issue.sourceRunId) &&
      route.checkMove(plan,'open').ok) return {plan,changes:[]};
  if (route.appliedOf(plan) || require('./lib/tenonrail-draft-route.cjs').stateFromLedger(plan)==='landed')
    throw Error('已有落刀实物，禁止撤稿重写，请核查原刀回执');
  const book=bus.inspect();
  if (book.readError || book.damagedLines.length) throw Error('无法核对直写者修复回执');
  const proof=evo.workflowRepair(arch && issue.stage==='restore' ? {...issue,at:arch.at} : issue,book.rows);
  if (!proof) throw Error('进化机待核验 '+issue.owner+' 的修复提交和自证，原稿保留 '+issue.sourceRunId);
  const checkpoint=require('./tenonrail-continue.cjs').checkpointFor({project,taskId,
    file:process.env.TENONRAIL_CONTINUE_SHADOW || (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK ? process.env.TENONRAIL_CONSOLE_SHADOW_BOOK+'.tasks' : undefined)});
  const recorded=checkpoint.history.findLast(row=>row.eventId===accepted.runId && row.kind==='request')?.text;
  const ask=recorded && replayDraftAsk(recorded,input,project,taskId);
  if (checkpoint.readError || checkpoint.damagedLines.length || !ask || /^(撤原稿|删稿|撤稿)/.test(recorded))
    throw Error('未找到原写稿派发的完整请求，禁止猜测重写');
  const src=arch ? arch.source : fs.readFileSync(resolveRel(plan,true),'utf8');
  const edits=rewriteChanges(src,changes,file=>{
    const target=path.join(projectHome,file);
    const stat=spawnSync('git',['status','--porcelain','--',file],{cwd:projectHome,encoding:'utf8',windowsHide:true});
    if (stat.status!==0 || stat.stdout || !fs.lstatSync(target).isFile()
        || path.relative(path.join(fs.realpathSync(projectHome),file),fs.realpathSync(target)))
      throw Error('产品原件已变更，保留原稿 '+file);
    return fs.readFileSync(target,'utf8');
  },{issue,accepted,ask,project,taskId,input});
  const prior={plan,accepted:accepted.runId,stage:issue.stage,source:issue.sourceRunId,
    repair:proof.runId,sha:crypto.createHash('sha256').update(src).digest('hex')};
  let sent;
  if (pending?.old) {
    const request=checkpoint.history.findLast(r=>r.kind==='request' && r.eventId===current.runId);
    const done=known.findLast(r=>r.runId===current.runId && r.intentId==='draft');
    if (JSON.stringify(saved)!==JSON.stringify(prior) || request?.text!==recorded
        || !(done?.kind==='completed' && done.exitCode===0 || done?.kind==='failed' && done.exitCode===3 && current.waitingLiteral))
      throw Error('新稿的原请求或交付状态无法核实，不重复起稿');
    sent={confirmed:true,code:done.exitCode,runId:current.runId};
  } else {
    prepare(prior,validatedReplay(edits));
    sent=dispatch('写稿',[...(recorded===ask ? [] : ['--task-request='+recorded]),'--ask='+ask]);
  }
  const newBook=bus.inspect();
  const next=newBook.rows.findLast(row=>row.kind==='draft-accepted' && row.project===project && row.taskId===taskId);
  if (!sent.confirmed || ![0,3].includes(sent.code) || !next || !next.plan || next.plan===plan
      || next.runId!==sent.runId || newBook.damagedLines.length || newBook.readError
      || !/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(next.plan)) throw Error('重写未获得同任务新稿，禁止落刀');
  if (sent.code===3 && (!next.waitingLiteral || evo.pendingWorkflow(newBook.rows,project,taskId,next.plan)))
    throw Error('新稿仍有技术红，保留原稿和新稿的诊断，不撤销原稿');
  draftEdits(fs.readFileSync(resolveRel(next.plan,true),'utf8'),edits);
  bus.record({kind:'draft-superseded',actor:'tenonrail-evolution-machine',taskId,project,
    previousPlan:plan,plan:next.plan,runId:next.runId,sourceRunId:issue.sourceRunId,repair:proof,
    previousSha:prior.sha});
  console.log('[进化机] 已核实修复 '+proof.sha+'，原稿撤销施工，按同一需求重写 '+next.plan);
  return {plan:next.plan,changes:edits,issue,rewriteRunId:next.runId};
}

// 只有同一任务明确发起过 --finish 才能恢复该链。独立写稿或一次修机绝不能扩大为产品发版授权。
function continueAfterRepair({project,taskId,runId},io={}) {
  if (!project || !taskId || !runId) return null;
  const st=io.state || readState(taskStateFile(project,taskId));
  if (st.taskId!==taskId || st.project!==project || st.pos!=='draft' || !st.finishRunId || st.dispatching) return null;
  const book=io.book || require('./lib/tenonrail-console-bus.cjs').inspect();
  if (book.readError || book.damagedLines.length) throw Error('派发账不完整，不能自动续接');
  const own=book.rows.filter(r=>r.project===project && r.taskId===taskId);
  if (own.some(r=>r.kind==='skill-cancelled') || !own.some(r=>r.runId===st.finishRunId
      && r.intentId==='chain' && r.kind==='failed' && r.exitCode>0)) return null;
  const accepted=own.findLast(r=>r.kind==='draft-accepted');
  const evo=io.evo || require('./tenonrail-evolution-machine.cjs');
  const issue=evo.pendingWorkflow(own,project,taskId,accepted?.plan || '');
  if (!issue || evo.workflowRepair(issue,book.rows)?.runId!==runId) return null;
  if (own.some(r=>r.kind==='workflow-resume' && r.repairRunId===runId)) return null;
  const record=io.record || require('./lib/tenonrail-console-bus.cjs').record;
  record({kind:'workflow-resume',actor:'tenonrail-evolution-machine',taskId,project,repairRunId:runId,
    sourceRunId:issue.sourceRunId,runId:'resume-'+runId});
  // 原任务的发版方式已经固定在链位中；此处不得追加模式或修改产品目标。
  const replay=(io.dispatch || dispatchViaConsole)({title:'走链',finishMode:st.releaseMode},['--finish','--task-id='+taskId]);
  if (!replay || typeof replay!=='object') return replay;
  const after=io.after || require('./lib/tenonrail-console-bus.cjs').inspect();
  return summarizeWorkflow(replay,after,issue);
}

function summarizeWorkflow(replay,after,issue) {
  if (after.readError || after.damagedLines.length || !issue.sourceRunId) return replay;
  const matched=after.rows.findLast(r=>r.kind==='workflow-evolution' && r.action==='replayed'
    && r.project===issue.project && r.taskId===issue.taskId && r.stage===issue.stage && r.previous===issue.sourceRunId
    && r.previousPlan===issue.plan && r.sourceRunId && r.sourceRunId!==issue.sourceRunId);
  if (!matched) return replay;
  const before='[进化机待办] '+issue.taskId+' '+issue.stage+' '+issue.sourceRunId+'，';
  const annotate=text=>String(text||'').split('\n').map(line=>line.startsWith(before)?'[复验开始时] '+line:line).join('\n');
  return {...replay,out:annotate(replay.out),err:annotate(replay.err),verified:issue.sourceRunId+' → '+matched.sourceRunId};
}

// 原任务只提交已通过的候选。技术纠错不换用户要求，不为旧任务追认来源。
// 等待独立复审时只保存受理依据。原派发、候选、版本、授权及产品基线绑定在同一份链位。
function reviewTicket(st,input,current,runId,mode,base) {
  const prior=st.pendingReview;
  if (!current?.version || !current.messageId || !runId || !/^[a-f0-9]{40}$/.test(base))
    throw Error('独立复审缺当前需求或产品提交');
  const {project,taskId,version,messageId}=current;
  const identity=require('./tenonrail-intent-map.cjs').digest([project,taskId,version,input.body.changes]);
  const ticket={project,taskId,version,messageId,identity,base,input:input.sha256,mode:mode||'',origin:prior?.origin||runId};
  if (prior && (prior.origin!==st.finishRunId || !st.finishInput || input.sha256!==st.finishInput.sha256 ||
      JSON.stringify(prior)!==JSON.stringify(ticket))) throw Error('待审任务的需求、候选、授权或产品基线已变化');
  return ticket;
}

function prepareReviewedInput(st,input,key,runId,mode,file,bus) {
  const map=require('./tenonrail-intent-map.cjs');
  const current=map.revisions(key).at(-1);
  let ticket;
  const bind=()=>ticket || (ticket=reviewTicket(st,input,current,runId,mode,
    require('node:child_process').execFileSync('git',['--no-replace-objects','rev-parse','HEAD'],
      {cwd:require('./lib/tenonrail-paths.cjs').projectHome(),env:require('./lib/tenonrail-project-git.cjs').gitTargetEnv(),
       windowsHide:true,encoding:'utf8'}).trim()));
  if (st.pendingReview) bind();
  return checkCandidate(st,input,key,runId,bus,(review,restored)=>{
    if (restored) {
      if (st.pendingReview) throw Error('待审差异已冻结，不能覆盖');
      input=sealInput(key.project,key.taskId,{...input.body,changes:restored.changes});
    }
    const pending=bind();
    if (pending.identity!==review.identity) throw Error('待审差异不匹配');
    const book=bus.inspect();
    if (book.readError || book.damagedLines.length || book.rows.some(r=>r.taskId===key.taskId &&
        r.project===key.project && ['draft-accepted','skill-cancelled'].includes(r.kind))) throw Error('原任务已受理或已取消，禁止覆盖');
    if (restored && !book.rows.some(r=>r.kind==='intent-preserved' && r.project===key.project &&
        r.taskId===key.taskId && r.identity===pending.identity && r.rejected?.identity===restored.rejected.identity))
      bus.record({...key,kind:'intent-preserved',runId,identity:pending.identity,rejected:restored.rejected,version:current.version});
    Object.assign(st,key,{releaseMode:mode,finishRunId:pending.origin,finishInput:input,pendingReview:pending});
    writeState(st,file);
    if (!book.rows.some(r=>r.kind==='intent-review-pending' && r.runId===pending.origin && r.identity===pending.identity))
      bus.record({...pending,kind:'intent-review-pending',runId:pending.origin});
  });
}

function checkCandidate(st,input,key,runId,bus,park) {
  const map=require('./tenonrail-intent-map.cjs');
  const current=map.revisions(key).at(-1);
  const original=input.body.request;
  if (current && original && current.effective!==original) throw Error('当前要求与原任务版本不符');
  if (st.intent && st.intent.version!==current?.version) throw Error('旧候选已失效，须按新版本重新取证');
  if (!current || !input.body.changes.length) return input;
  require('./lib/tenonrail-intent-boundary.cjs').beforeCut(current,input.body.changes);
  const {review,changes,rejected}=require('./tenonrail-review-chain.cjs').reconcileIntent(current,input.body.changes);
  const id=map.identity(current);
  if (!review.ok) {
    if (review.needsReview && park) {
      park(review,rejected?{changes,rejected}:null);
      throw Error('待独立复审，原任务已保存。按同版同差异复审后仅带原任务号续接 '+review.identity);
    }
    const output='[FAIL] 原话差异复审 '+review.findings.join('、');
    bus.record({...id,kind:'intent-review-blocked',runId,identity:review.identity,findings:review.findings});
    const event=require('./tenonrail-evolution-machine.cjs').workflowEvent({...key,stage:'literal',runId,code:7,output});
    throw Error(output+' '+(event?.text || '待进化复核'));
  }
  if (rejected) {
    const prior=bus.inspect().rows.some(r=>r.kind==='intent-rewritten' && r.version===id.version &&
      r.rejected?.identity===rejected.identity && r.identity===review.identity);
    if (!prior) bus.record({...id,kind:'intent-rewritten',runId,rejected,identity:review.identity,facts:review.facts});
    console.log('[原话复核] 已撤回错误候选，按原任务重写并重验 '+rejected.findings.join('、'));
  }
  if (st.pendingReview && (current.version!==st.pendingReview.version || review.identity!==st.pendingReview.identity ||
      !review.facts.some(f=>f.identity===review.identity && f.base===st.pendingReview.base)))
    throw Error('独立复审尚未覆盖原基线及差异');
  if (st.pendingReview) {
    const pending=st.pendingReview;
    if (!bus.inspect().rows.some(r=>r.kind==='intent-review-resumed' && r.origin===pending.origin && r.identity===review.identity))
      bus.record({...id,kind:'intent-review-resumed',origin:pending.origin,runId,identity:review.identity,base:pending.base});
    delete st.pendingReview;
  }
  st.intent={...id,identity:review.identity,facts:review.facts};
  return rejected ? sealInput(key.project,key.taskId,{...input.body,changes}) : input;
}
// 用落刀父与实际落刀提交核刚才双审的字节。不能拿同一任务的别次改动替代。
// 正常落刀、落刀后进程中断和复用原刀共用一次实物验收。
// 实物已经入库时不重复施工，也不能仅凭刀测绿推进。
function observationPlan(origin,registration) {
  return require('./lib/tenonrail-requirement-landing.cjs').observations(origin,registration);
}

function confirmObservations(origin,registration,readers,effects) {
  return observedTask(origin,registration,readers,effects).report;
}

function observedTask(origin,registration,readers,effects) {
  const plan=observationPlan(origin,registration);
  const report=require('./lib/tenonrail-output-review.cjs').observed(plan,readers,effects);
  return {report,taskResult:require('./lib/tenonrail-task-result.cjs').observed(plan,report)};
}

function confirmedBehavior(st,artifact) {
  if (!st.intent?.facts?.some(f=>f.behavior || replayFact(f))) return true;
  if (currentIntent({...st,artifact})) return true;
  const output='[FAIL] 写稿交付后未通过落刀路由 原行为与实物不符 '+artifact.productHead;
  const event=require('./tenonrail-evolution-machine.cjs').workflowEvent({
    stage:'cut',code:7,output,project:st.project,taskId:st.taskId,runId:artifact.runId,plan:artifact.plan});
  console.error(output+' '+(event?.text || '缺原行为复验'));
  return false;
}

// 回放由原话复审按当前实物重算，不产生双审临时提交。再核原刀、父提交、文件集合和每一处差异。
function replayFact(fact) {
  return fact?.method==='first-replay' || fact?.method==='module-export' ||
    fact?.method==='behavior' && fact.behavior==='android-dialog-status';
}
function landedReplay(st,review,artifact,base,blocks,git) {
  const fact=review.facts[0];
  if (!artifact || !require('node:util').isDeepStrictEqual(artifact,st.artifact) ||
      review.facts.length!==1 || !replayFact(fact) || fact.identity!==review.identity ||
      fact.version!==st.intent.version || !require('node:util').isDeepStrictEqual(review.facts,st.intent.facts) ||
      !/^[a-f0-9]{40,64}$/.test(base)) return false;
  const head=artifact.productHead,names=blocks.map(c=>c.file).sort();
  if (fact.method==='behavior') {
    if (!/^[a-f0-9]{64}$/.test(fact.input) || !Array.isArray(fact.trace) ||
        names.length<2 || fact.trace.length!==2*(names.length-1) ||
        names.filter(n=>n.endsWith('/styles.xml')).length!==names.length-1 ||
        !names.some(n=>n.endsWith('.java')))return false;
  } else if (blocks.length!==1) return false;
  if (new Set(names).size!==names.length || git('show','-s','--format=%P',head).trim()!==base ||
      git('diff','--no-renames','--name-only','-z',base,head,'--')!==names.join('\0')+'\0')return false;
  return blocks.every(({file,before,after})=>{
    if(!before || !after || before===after)return false;
    const original=git('show',base+':'+file),actual=git('show',head+':'+file);
    if(original.split(before).length!==2 || original.replace(before,()=>after)!==actual)return false;
    if(fact.method!=='module-export')return true;
    const hash=text=>crypto.createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex');
    return /^content\/[\w./-]+\.js$/.test(file) && hash(original)===fact.original && hash(actual)===fact.candidate;
  }) && (fact.method!=='first-replay' || !!fact.runId &&
    [fact.archive,fact.replay,fact.decisionDigest].every(x=>/^[a-f0-9]{64}$/.test(x)));
}

function landedIntent(st,proof,source,basis) {
  const fact=proof.review?.facts?.find(f=>f.identity===proof.review.identity);
  const replay=replayFact(fact) || st.intent?.facts?.some(replayFact);
  if (!fact || !st.artifact?.productHead) return !replay && !st.intent?.facts?.some(f=>f.receipt || f.behavior);
  const old=st.intent?.facts?.find(f=>f.identity===fact.identity);
  const head=st.artifact.productHead;
  const root=require('./lib/tenonrail-paths.cjs').projectHome();
  const git=(...args)=>{
    const r=require('./lib/tenonrail-project-git.cjs').gitAt(root,['--no-replace-objects',...args]);
    if (r.status!==0) throw Error('实物提交不可读');
    return r.stdout;
  };
  const blocks=require('./lib/tenonrail-draft-route.cjs').draftLiteralBlocks(source);
  if (replay) {
    const {plan,runId}=st.artifact;
    const saved=runId && cutArtifact(st.taskId,st.project,plan,root,{runId});
    return landedReplay(st,proof.review,saved,basis?.order?.base,blocks,git);
  }
  if (!old || old.head!==fact.head || old.receipt && old.receipt!==fact.receipt ||
      ![head,fact.base,fact.head].every(x=>/^[a-f0-9]{40}$/.test(x))) return false;
  const names=[...new Set(blocks.map(c=>c.file))].sort();
  const behavior=require('../regression/lib/probe-behavior.cjs');
  const watched=behavior.subjects(st.project,names);
  if (watched.length || st.intent.facts.some(f=>f.behavior)) {
    const fetch=ref=>file=>git('show',ref+':'+file);
    const result=behavior.compare(st.project,blocks,fetch(head+'^'),fetch(head));
    const prior=(st.intent.facts || []).filter(f=>f.behavior);
    if (!result.ok || !watched.length || result.facts.length!==watched.length ||
        JSON.stringify(result.facts)!==JSON.stringify(prior)) return false;
  }
  const paths=git('diff','--no-renames','--name-only','-z',head+'^',head,'--').split('\0').filter(Boolean).sort();
  return names.length>0 && JSON.stringify(paths)===JSON.stringify(names)
    && git('ls-tree','-z',head+'^','--',...names)===git('ls-tree','-z',fact.base,'--',...names)
    && git('ls-tree','-z',head,'--',...names)===git('ls-tree','-z',fact.head,'--',...names);
}

// 已交付任务的只读复验。只回读原任务和产品提交，不切换主仓、不派发、不重发。
function verifyIntentTask(taskId) {
  const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  if (!project || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/.test(taskId||'')) throw Error('缺原项目或任务');
  const st=readState(taskStateFile(project,taskId));
  if (st.taskId!==taskId || st.project!==project || !st.intent || !st.artifact?.plan ||
      !['cut','release'].includes(st.pos) || st.pendingReview || !currentIntent(st)) throw Error('缺有效落刀实物或当前复审');
  const {plan,runId,productHead,cutDigest}=st.artifact;
  const cut=recordedCut(taskId,project,plan,{runId});
  if (!cut || cut.cutDigest!==cutDigest || cut.productHead!==productHead) throw Error('未核实原刀回执');
  const map=require('./tenonrail-intent-map.cjs'), bus=require('./lib/tenonrail-console-bus.cjs');
  const book=bus.inspect(), basis=map.revisions(st,book).at(-1);
  if (!completedCut(book,project,taskId,plan,runId) ||
      book.rows.some(r=>r.kind==='skill-cancelled' && r.project===project && r.taskId===taskId))
    throw Error('原任务已取消或缺落刀终态');
  const source=fs.readFileSync(resolveRel(plan,true),'utf8'),proof=map.assess(source,st,plan);
  if (!proof.ok || proof.version!==basis.version || proof.review?.identity!==st.intent.identity ||
      !landedIntent(st,proof,source,basis)) throw Error('原稿、复审差异与实物不一致');
  const result={...map.identity(basis),identity:proof.review.identity,plan,runId,productHead,cutDigest,facts:proof.review.facts};
  if (st.pos==='release') {
    const row=st.history.findLast(h=>h.act==='completed' && h.hop==='release');
    const run=row?.runId && bus.runStatus(row.runId);
    if (!run || run.outcome?.project!==project || run.outcome.taskId!==taskId || !releaseReceipt(run,productHead))
      throw Error('发版回执无法对回原提交');
    result.release={runId:row.runId,digest:run.digest,revision:run.outcome.onlineRevision,product:run.runs.at(-1).productHead};
  }
  const blocks=require('./lib/tenonrail-draft-route.cjs').draftLiteralBlocks(source);
  result.opening=require('./tenonrail-review-chain.cjs').openingEvidence(basis,blocks,proof.review,productHead);
  return result;
}

function currentIntent(st) {
  if (st.pendingReview) return false;
  if (!st.taskId || !st.project) return !st.intent;
  const map=require('./tenonrail-intent-map.cjs');
  const current=map.revisions(st).at(-1);
  if (!current && !st.intent) return true;
  if (!current || current.version!==st.intent?.version || st.intent.taskId!==st.taskId ||
      st.intent.project!==st.project || !st.intent.identity) return false;
  try {
    const changes=st.finishInput?.body?.changes || [];
    if (current.order) require('./lib/tenonrail-intent-boundary.cjs').sameProject(current,changes);
    if (changes.length) require('./lib/tenonrail-intent-policy.cjs').evaluate(current,changes.map(c=>c.file));
  } catch { return false; }
  const plan=st.artifact?.plan || st.dispatching?.plan;
  if (!plan) return st.pos==='draft';
  try {
    const body=fs.readFileSync(resolveRel(plan,true),'utf8');
    const proof=map.assess(body,st,plan);
    return proof.ok && proof.version===current.version && proof.review?.identity===st.intent.identity
      && (st.artifact?.productHead ? landedIntent(st,proof,body,current) :
        st.pos==='draft' || !st.intent.facts?.some(replayFact));
  } catch { return false; }
}

function cmdFinish(args) {
  const blocked=why=>{ console.error('[走链机] '+why); return 7; };
  const taskId=authorizedTask(args);
  const paths=require('./lib/tenonrail-paths.cjs');
  const project=paths.currentProject()?.project;
  const fields=['request','target','claim','fix','changes','release'];
  const keys=args.map(arg=>arg.split('=',1)[0]);
  const requested=argument(args,'release');
  const requestedMode=releaseMode(requested);
  if (!taskId || !project || new Set(keys).size!==keys.length || args.some(arg=>arg!=='--finish'
    && !fields.some(field=>arg.startsWith('--'+field+'=') && argument([arg],field)))
    || (requested && !requestedMode)) return blocked('须点名原项目任务与已授权的走链参数');
  const file=taskStateFile(project,taskId);
  const scope={taskId,file};
  const bus=require('./lib/tenonrail-console-bus.cjs');
  return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(paths.projectHome(),'chain-task-'+taskId,()=>{
    function rows() {
      const book=bus.inspect();
      if (book.readError || book.damagedLines.length) throw Error('派发账损坏，不能核对原任务');
      if (book.rows.some(row=>row.kind==='skill-cancelled' && row.taskId===taskId && row.project===project)) {
        throw Error('原任务已取消');
      }
      return book.rows.filter(row=>row.taskId===taskId && row.project===project);
    }
    const dispatch=(title,flags)=>{
      rows();
      const receipt=dispatchViaConsole({title},[...flags,'--task-id='+taskId]);
      if (receipt.out) console.log(receipt.out);
      if (!receipt.ok && receipt.err) console.error(receipt.err);
      return receipt;
    };
    const known=rows();
    const st=readState(file);
    if(pendingRestore(st))return restoreFailedCut(st,file);
    if (st.pos==='release') return currentIntent(st)?0:blocked('历史发版依据已失效');
    if (st.pos==='cut' && !currentIntent(st)) return blocked('本刀原话版本或复审凭据已变化');
    const savedMode=releaseMode(st.releaseMode);
    if ((st.releaseMode && !savedMode) || (savedMode && requestedMode && savedMode!==requestedMode)) return blocked('本任务已绑定另一种发版方式');
    const mode=savedMode || requestedMode;
    if (st.pos==='draft' && !st.dispatching) {
      if (argument(args,'claim') && !mayResumeEvidence(known,argument(args,'request') ?? st.finishInput?.body?.request))
        return blocked('已有写稿任务须沿原稿继续，待取证须用原请求');
      let savedInput=finishInput(st,project,taskId,args);
      if (/^product-[a-f0-9]{64}$/.test(taskId)) {
        const log=bus.inspect();
        const binding=log.rows.find(r=>r.kind==='release-product-assigned' && r.childTaskId===taskId && r.project===project);
        if (mode || !binding || log.readError || log.damagedLines.length || binding.inputDigest!==savedInput.sha256
            || bus.repairOrder(log.rows,project,binding.taskId)?.anchor!==binding.anchor) return blocked('产品子任务只按原单字面落刀');
        if (binding.probeRepair||binding.timingRepair) {
          const key={taskId,project};
          require('./tenonrail-intent-map.cjs').capture(key,savedInput.body.request,binding.runId);
          savedInput=checkCandidate(st,savedInput,key,process.env.TENONRAIL_CONSOLE_RUNID,bus);
          if (st.intent?.identity!==(binding.probeRepair||binding.timingRepair).identity || savedInput.sha256!==binding.inputDigest)
            return blocked('产品原单、原话和独立复审身份不一致');
        }
      }
      if (!/^product-[a-f0-9]{64}$/.test(taskId)) {
        const key={taskId,project},map=require('./tenonrail-intent-map.cjs');
        const origin=map.revisions(key).at(-1);
        if (!origin && savedInput.body.request && !st.finishInput && !known.some(x=>x.kind==='draft-accepted'))
          map.capture(key,savedInput.body.request,process.env.TENONRAIL_CONSOLE_RUNID);
        savedInput=prepareReviewedInput(st,savedInput,key,process.env.TENONRAIL_CONSOLE_RUNID,mode,file,bus);
      }
      if (st.finishInput?.body?.changes?.length && st.finishInput.body.claimText && savedInput.sha256!==st.finishInput.sha256
          && known.some(r=>r.kind==='draft-accepted'))
        return blocked('已有排障受理稿，不可换掉原取证、修法或施工字面');
      Object.assign(st,{taskId,project,releaseMode:mode,finishRunId:process.env.TENONRAIL_CONSOLE_RUNID,finishInput:savedInput});
      writeState(st,file);
    }
    if (st.dispatching?.hop==='cut->release' && !st.dispatching.runId) {
      const release=known.findLast(row=>bus.releaseLaunch(row) && row.at>=st.dispatching.at);
      if (release) {
        st.dispatching.runId=release.runId;
        writeState(st,file);
      }
    }
    if (st.dispatching || st.pos==='cut') {
      if (!st.dispatching && !mode) return 0;
      const recoveringCut=st.dispatching?.hop==='draft->cut';
      const code=cmdRun(mode ? ['--release='+mode] : [],scope);
      return !code && recoveringCut && mode ? cmdRun(['--release='+mode],scope) : code;
    }
    if (st.pos!=='draft' || !st.finishInput) return blocked('缺同任务写稿链位');
    const {request,claimText,target,fix,changes}=st.finishInput.body;
    const signedProduct=/^product-[a-f0-9]{64}$/.test(taskId);
    const source=()=>({project,taskId,target,claimText,original:request ||
      require('./tenonrail-intent-map.cjs').revisions({project,taskId}).at(-1)?.effective});
    let accepted=known.findLast(row=>row.kind==='draft-accepted');
    if (!accepted) {
      if (!claimText || !target || !mayResumeEvidence(known,request)) return blocked('缺已确认根因和现网锚，保留原任务待取证');
      if (!signedProduct) {
        const eligibility=qualifyInvestigation(source(),rows(),dispatch,st.debugBinding);
        if (!eligibility.ok) { console.error('[走链机] '+eligibility.why); return 3; }
        st.debugBinding=eligibility.binding;
        writeState(st,file);
      }
      const flags=['--to-draft','--dispatch-draft','--target='+target];
      if (request) flags.push('--symptom='+request);
      if (fix) flags.push('--fix='+fix);
      const handoff=withClaim(st.finishInput.body,file=>dispatch('排障',[...flags,'--claim='+file]));
      accepted=rows().findLast(row=>row.kind==='draft-accepted');
      if (!accepted || !handoff.confirmed || !handoff.ok) return 3;
    }
    const plan=accepted.plan;
    if (!/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(plan || '')) return blocked('原任务没有可核验的受理稿');
    const savedCut=cutArtifact(taskId,project,plan,paths.projectHome());
    if (savedCut && bus.inspect().rows.some(row=>row.intentId==='cut' && row.kind==='completed'
      && row.taskId===taskId && row.project===project && row.runId===savedCut.runId && row.exitCode===0)) {
      if (!confirmedBehavior(st,savedCut)) return 7;
      st.artifact=savedCut;
      advance(st,{id:'cut'},{ok:true,confirmed:true,runId:savedCut.runId});
      writeState(st,file);
      console.log('[走链机] 已核对原任务落刀、刀测和现有产品提交，复用原回执 '+savedCut.runId);
      return mode ? cmdRun(['--release='+mode],scope) : 0;
    }
    const currentRows=rows();
    const currentDraft=currentRows.findLast(r=>r.kind==='draft-accepted');
    if (!currentDraft || currentDraft.runId!==accepted.runId || currentDraft.plan!==plan) return blocked('原受理稿已变化');
    verifyDebugDraft(st,currentRows,currentDraft);
    const runId=process.env.TENONRAIL_CONSOLE_RUNID;
    const draft=resumeDraft({accepted,changes,project,taskId,input:st.finishInput,
      projectHome:paths.projectHome(),dispatch,bus,known:rows(),runId,saved:st.finishInput.body.rewrite,
      prepare(rewrite,changes) {
        st.finishInput=sealInput(project,taskId,{...st.finishInput.body,changes,rewrite});
        writeState(st,file);
      }});
    const receipt=rows().findLast(r=>r.kind==='draft-accepted');
    if (!receipt || receipt.plan!==draft.plan) return blocked('交付前受理稿已变化');
    if (!finishDraft(draft.plan,draft.changes,dispatch,{taskId,project},receipt)) return 3;
    if (draft.issue && ['restore','ask'].includes(draft.issue.stage)) {
      const verified=require('./tenonrail-evolution-machine.cjs').workflowEvent({
        stage:draft.issue.stage,project,taskId,plan:draft.plan,runId:draft.rewriteRunId,code:0});
      if (verified?.action!=='replayed') return blocked('重写交付已完成，未取得进化复验凭据');
      console.log('[进化机] '+verified.text);
    }
    const cut=cmdRun(['--plan='+draft.plan],scope);
    if (cut || !mode) return cut;
    return cmdRun(['--release='+mode],scope);
  }).catch(error=>blocked(error.code==='EADDRINUSE'?'原任务正在走链，按原任务号读取进度':error.message));
}

function checkInvestigationBridge(push) {
  const key={project:'p',taskId:'t'};
  const input={...key,original:'原症状',target:'content/js/a.js',claimText:'已核原稿'};
  const valid={ok:true,sourceRunId:'d',digest:'1'.repeat(64)};
  const prior={...key,kind:'debug-evidence',sourceRunId:'d'};
  const complete={...key,kind:'completed',intentId:'debug',runId:'d',exitCode:0};
  let calls=0, checks=0;
  const start=(title,args)=>{
    ++calls;
    return {confirmed:title==='排障' && args.join('|')==='--text=原症状|--task-request=原症状',runId:'d',code:3,ok:false};
  };
  const lookup=o=>{ ++checks; return o===input ? valid : {ok:false}; };
  const first=qualifyInvestigation(input,[{...prior,project:'other'}],start,null,lookup);
  push('原单已备 claim，首次诊断只派一次，退出3必须回读资格',first.ok && first.binding.digest===valid.digest && calls===1 && checks===1);
  const resumed=qualifyInvestigation(input,[prior],start,null,lookup);
  push('已补证沿原轮接续，不重派；旧成功、失败、取消不能代替资格',
    resumed.ok && !qualifyInvestigation(input,[complete],start,null,()=>({ok:false})).ok
    && !qualifyInvestigation(input,[{...complete,kind:'failed',exitCode:2}],start,null,()=>({ok:false})).ok
    && !qualifyInvestigation(input,[{...key,kind:'skill-cancelled'}],start,null,lookup).ok && calls===1);
  const original=first.binding;
  push('恢复已受理稿核原排障来源和摘要，拒绝串单、换件、缺回执',
    qualifyInvestigation(input,[prior],null,original,lookup).ok
    && !qualifyInvestigation(input,[prior],null,original,()=>({...valid,digest:'2'.repeat(64)})).ok
    && !qualifyInvestigation(input,[prior],null,original,()=>({...valid,sourceRunId:'other'})).ok
    && !qualifyInvestigation(input,[],null,null,lookup).ok);
  push('首轮取数失败、别轮回执或补证未过，均不到写稿',
    !qualifyInvestigation(input,[],()=>({confirmed:true,runId:'d',code:2}),null,lookup).ok
    && !qualifyInvestigation(input,[],()=>({confirmed:true,runId:'other',code:0}),null,lookup).ok
    && !qualifyInvestigation(input,[],start,null,()=>({ok:false})).ok);
  const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
  const facts={...prior,report:{project:key.project,head:'a'.repeat(40)}};
  const hand={...key,handoffRunId:'x'}, dr={...key,kind:'draft-accepted',runId:'draft',plan:'a.md'};
  const reportDigest=sha(JSON.stringify(facts.report)),claimDigest=sha(input.claimText);
  const link={...hand,...dr,kind:'debug-handoff',sourceRunId:'d',reportDigest,claimDigest,target:input.target,
    digest:sha(JSON.stringify([reportDigest,input.target,claimDigest]))};
  const trace=[facts,{...complete,runId:'x',kind:'dry'},{...hand,kind:'debug-transfer'},dr,link,{...complete,runId:'x'}];
  const live={ok:true,row:facts};
  const bound=(rows,query=key,proof=live)=>readDebugBinding(rows,dr,query,null,proof)?.digest===link.digest;
  push('走链承接直交稿须核原报告、原稿和唯一成功交接，拒绝无来源、旧报告、缺终态、串稿及重复回执',
    bound(trace) && bound(trace,input,{...valid,digest:link.digest}) && !bound(trace,input,{...valid,digest:'f'.repeat(64)})
    && !bound(trace,key,{ok:false}) && !bound(trace,key,{ok:true,row:{...facts,report:{}}}) && !bound(trace.slice(1))
    && !bound(trace.slice(0,-1)) && !bound([...trace,link]) && !bound([...trace,{...facts,sourceRunId:'other'}])
    && !bound(trace.map(r=>r===link?{...link,runId:'elsewhere'}:r)) && !bound(trace.map(r=>r===link?{...link,claimDigest:'0'.repeat(64)}:r)));
  const sub={...input,taskId:'product-'+'a'.repeat(64),fix:'修复'};
  const {fix,target,claimText}=sub;
  const st={...key,taskId:sub.taskId,pos:'draft',
    finishInput:sealInput(sub.project,sub.taskId,{request:sub.original,target,fix,claimText,changes:[{file:target}]})};
  const head='b'.repeat(40);
  const ticket={...key,runId:'parent',childTaskId:sub.taskId,files:[{file:target}],productHead:head,inputDigest:st.finishInput.sha256};
  const matches=(change={},state=st,order=ticket,commit=head)=>matchesProductInput({...sub,...change},order,state,commit);
  push('产品签单须原话、修法、取证、目标、输入摘要和产品提交全等',
    matches() && ['original','fix','claimText','target','taskId','project'].every(k=>!matches({[k]:'changed'}))
    && !matches({},{...st,pos:'cut'}) && !matches({},st,{...ticket,inputDigest:'c'.repeat(64)})
    && !matches({},st,ticket,'d'.repeat(40))
    && !matches({},{...st,finishInput:{...st.finishInput,body:{...st.finishInput.body,changes:[{file:target,after:'changed'}]}}}));
}

function selfCheck() {
  const fails = [];
  const push = function (n, c) { if (!c) fails.push(n); };
  checkInvestigationBridge(push);
  checkCutBinding(push);
  push('链 IR 自检', chain.selfCheck().ok !== false);
  {
    const basis={project:'p',taskId:'review-bound',version:'a'.repeat(64),messageId:'m'};
    const body={request:'修改两处显示',changes:[{file:'content/a.js',before:'a',after:'b'}]};
    const input=sealInput('p','review-bound',body),base='b'.repeat(40);
    const pendingReview=reviewTicket({},input,basis,'first','',base);
    const prev={pendingReview,finishInput:input,finishRunId:'first',project:'p',taskId:'review-bound'};
    const replay=finishInput(prev,'p','review-bound',['--finish']);
    const rejects=(source,task,mode='',commit=base)=>{
      try {reviewTicket(prev,source,task,'second',mode,commit);return false;}catch{return true;}
    };
    {
      const digest='a'.repeat(64), file='content/example.js';
      const fact={method:'first-replay',runId:'draft',version:'v',identity:'i',archive:digest,replay:digest,decisionDigest:digest};
      const review={identity:'i',facts:[fact]}, artifact={productHead:'c'.repeat(40),cutDigest:digest};
      const st={intent:{version:'v',facts:[fact]},artifact}, changes=[{file,before:'old',after:'new'}];
      const check=(r=review,a=artifact,text='new!',paths=file+'\0')=>landedReplay(st,r,a,base,changes,
        (cmd,ref)=>cmd==='diff'?paths:ref==='-s'?base:ref===base+':'+file?'old!':text);
      push('首件回放按原刀提交核验，拒绝串回放、换刀、缺凭据、额外文件和多改一字',
        check() && !check({...review,facts:[{...fact,runId:'foreign'}]}) && !check(review,{...artifact,cutDigest:'wrong'})
        && !check(review,null) && !check(review,artifact,'new!','other\0'+file+'\0') && !check(review,artifact,'new?'));
    }
    push('涉及登记行为，缺双审或落刀提交均不能复用原回执',
      !landedIntent({intent:{facts:[{behavior:'content/js/tenonrailAudioStandby.js'}]}},{review:{facts:[]}},''));
    push('待审期间保留原始输入，原号续接不能换稿、串单、升权或漂移',
      reviewTicket(prev,replay,basis,'second','',base).origin==='first'
      && rejects(sealInput('p','review-bound',{...body,fix:'new'}),basis)
      && rejects(input,{...basis,taskId:'other'}) && rejects(input,{...basis,version:'changed'})
      && rejects(input,basis,'发版') && rejects(input,basis,'','c'.repeat(40)));
  }
  const childInput=['--finish','--target=content/js/a.js','--changes=c','--request=r','--claim=c','--fix=f'];
  push('产品恢复单不可附加发版动作或替换原请求', onlyProductInput(childInput)
    && !onlyProductInput([...childInput,'--release=发版']) && !onlyProductInput([...childInput.slice(0,5),'--request=other']));
  const validBook={damagedLines:[]};
  const failedStart={runs:[],dispatchProblems:validBook,archiveProblems:validBook,lifecycle:[{kind:'failed',exitCode:3}]};
  const beforeTree={project:'p',taskId:'t',consoleRunId:'c',startHead:'a'.repeat(40),state:'failed',finishedAt:'done',
    interruption:{stage:'snapshot',why:'allocation failed'},effects:{},steps:[{id:'preflight',status:'pending'}]};
  const canRetry=(patch,run=failedStart)=>stoppedBeforeSnapshot(run,{...beforeTree,...patch},'c','p','t');
  push('建树早停只接原派发的未启动轮。错任务、外发、已动步骤、已有归档均保留',
    canRetry({}) && !canRetry({taskId:'other'}) && !canRetry({project:'q'}) && !canRetry({effects:{publish_ota:{}}})
    && !canRetry({steps:[{id:'qa_local',status:'error'}]}) && !canRetry({shipReadHead:'a'.repeat(40)})
    && !canRetry({},{...failedStart,runs:[{}]}) && !canRetry({},{...failedStart,archiveProblems:{damagedLines:[2]}}));
  push('历史热更任务可用日常发版续接，交付商店包仍单独绑定',
    releaseMode('发版')==='发版' && releaseMode('热更发版')==='发版'
    && releaseMode('交付商店包')==='打壳发版' && !releaseMode('未知发版'));
  push('发版终点不能自动回写稿，失败按职责交接', !nextHop('release').next && nextHop('release').cur.onFailure==='redfix'
    && nextHop('redfix').next.id==='release' && !nextHop('evolve').next
    && nextHop('draft').next.id==='cut' && nextHop('cut').next.id==='release');
  try { nextHop('missing'); push('未知链位禁止回到首站',false); }
  catch (error) { push('未知链位有明确原因',/链位无效/.test(error.message)); }
  push('每跳机器存在', chain.CHAIN.every(function (h) { return chain.machineExists(ROOT, h.machine); }));
  push('上限是正数', MAX_ROUNDS >= 1);
  const saved = readState();
  push('状态可读写', !!(saved && saved.pos));
  const handoff={runId:'delivery',confirmed:true,ok:true};
  const defects=[];
  const deliver=(receipt,ok)=>deliveryReady(receipt,'a.md',{taskId:'t',project:'p'},
    ()=>({ok,state:ok?'draft-delivered':'opened',allowed:ok?['open']:['test','derive']}),
    data=>{defects.push(data);return {text:'reported'};});
  let handoffStopped=false;
  try {deliver(handoff,false);}catch(e){handoffStopped=e.message.includes('state=opened allowed=test,derive');}
  push('交付成功但路由拒绝只交接一次。正常许可和缺确认不造工单',
    handoffStopped && deliver(handoff,true) && !deliver({...handoff,confirmed:false},false)
    && defects.length===1 && defects[0].runId==='delivery' && defects[0].plan==='a.md'
    && defects[0].taskId==='t' && defects[0].project==='p' && defects[0].stage==='cut' && defects[0].code===7);
  const fixture={pos:'draft',chainRound:0,history:[]};
  push('派发失败、只有退出零或只有后台启动均不得前移',
    !advance(fixture,{id:'cut'},{ok:false,confirmed:true,runId:'known'})
    && !advance(fixture,{id:'cut'},{ok:true,runId:'known',background:true})
    && !advance(fixture,{id:'cut'},{ok:true,confirmed:true}) && fixture.pos==='draft');
  cutReceipts.checkReceipts(push);
  const cutPlan = 'docs/wip/_drafts/example.md';
  const only=['--run','--only-cut','--plan='+cutPlan];
  const done={pos:'cut',artifact:{plan:cutPlan,runId:'cut',cutDigest:'abc'}};
  push('只落刀不能混发版、重置、错稿和越界，重入到落刀即止',onlyCutArgs(only)===cutPlan
    && ['--release=发版','--reset','--plan='+cutPlan,'--finish','--only-cut'].every(v=>!onlyCutArgs([...only,v]))
    && !onlyCutArgs([...only.slice(0,2),'--plan=docs/wip/_drafts/../x.md']) && onlyCutState(done,cutPlan)
    && !onlyCutState({...done,dispatching:{hop:'cut->release'}},cutPlan) && !onlyCutState(done,'other')
    && onlyCutState({pos:'draft'},cutPlan) && !onlyCutState({pos:'release'},cutPlan));
  const writerDrift='执行器未启动。目录权限状态为 drift；请核对 Protect-TenonRail.ps1 -Action Status';
  push('写者明确拒绝启动可在修复权限后重投，未知失败保留在途状态',
    writerBlockedBeforeDispatch(1,writerDrift) && !writerBlockedBeforeDispatch(null,writerDrift)
    && !writerBlockedBeforeDispatch(1,'写者执行后输出失败'));
  const timeouts=[];
  const completed=(_exe,_args,opts)=>{
    timeouts.push(opts.timeout);
    return {status:0,stdout:'[宿主通知] runId=other digest=miss\n[宿主通知] runId=host-job digest=ok\n[中控台] 执行结束 exit=0 runId=host-job\n'};
  };
  const host={TENONRAIL_RELEASE_HOST_JOB:'1'};
  const hosted=dispatchViaConsole({title:'发版'},[],host,completed);
  dispatchViaConsole({title:'打壳发版'},[],host,completed);
  dispatchViaConsole({title:'发版'},[],{},completed);
  dispatchViaConsole({title:'落刀'},[],host,completed);
  push('宿主保留两轮以上发版的终态回执，普通派发仍有三十分钟上限',
    hosted.confirmed && hosted.notice==='[宿主通知] runId=host-job digest=ok' && hosted.runId==='host-job' && timeouts.join()==='0,0,1800000,1800000');
  dispatchViaConsole({title:'走链',finishMode:'发版'},['--finish','--task-id=t'],host,completed);
  dispatchViaConsole({title:'走链'},['--finish','--task-id=t'],host,completed);
  dispatchViaConsole({title:'走链',finishMode:'发版'},['--status'],host,completed);
  dispatchViaConsole({title:'走链',finishMode:'发版'},['--finish','--task-id=t'],{},completed);
  push('已授权自动续接的外层随宿主等待后继，查询及非发版仍限时',
    timeouts.slice(4).join()==='0,1800000,1800000,1800000');
  const replayIssue={project:'p',taskId:'t',stage:'ask',plan:'old.md',sourceRunId:'x'};
  const pendingMsg='[进化机待办] t ask x，待复验';
  const view=(fields={},problems=[])=>summarizeWorkflow({err:pendingMsg,code:3},{
    rows:[{...replayIssue,previous:'x',previousPlan:'old.md',sourceRunId:'y',kind:'workflow-evolution',action:'replayed',...fields}],
    damagedLines:problems},replayIssue);
  push('重写已绿与后续发版阻断可同时呈现，未验证、错任务、错稿仍待办',
    view().err==='[复验开始时] '+pendingMsg && view().code===3 && view().verified==='x → y'
    && !view({action:'takeover'}).verified && !view({taskId:'u'}).verified && !view({previousPlan:'wrong'}).verified
    && view({},[1]).err===pendingMsg);
  const original={project:'p',taskId:'t',runId:'repair'};
  const active={...original,pos:'draft',finishRunId:'chain'};
  const attemptRows=[{...original,intentId:'chain',kind:'failed',exitCode:3,runId:'chain'}];
  const recorder=[];
  const testRepair=state=>continueAfterRepair(original,{state,book:{rows:[...attemptRows,...recorder],damagedLines:[]},
    record:r=>recorder.push(r),evo:{pendingWorkflow:()=>({sourceRunId:'bad'}),workflowRepair:()=>({runId:'repair'})},
    dispatch:(hop,flags)=>[hop.title,...flags].join(' ')});
  push('进化机只续同任务已授权且停止的整链，不能重复触发或升级发版授权',
    !testRepair({...active,taskId:'wrong'}) && !testRepair({...active,finishRunId:''})
    && !testRepair({...active,pos:'cut'}) && !testRepair({...active,dispatching:{}})
    && testRepair(active)==='走链 --finish --task-id=t' && !testRepair(active));
  const origin = '2026-12-12T00:00:00Z';
  const admittedRelease = { outcome:{project:'p',taskId:'t'},
    lifecycle:[{kind:'planned',intentId:'release',at:'2026-12-12T00:01:00Z'}] };
  push('发版回执已归档也须属于原项目与本次原任务派发',
    sameReleaseAttempt(admittedRelease,'p','t',origin)
    && !sameReleaseAttempt(admittedRelease,'other','t',origin)
    && !sameReleaseAttempt(admittedRelease,'p','other',origin)
    && !sameReleaseAttempt(admittedRelease,'p','t','2026-12-12T00:02:00Z'));
  const productHead='a'.repeat(40);
  const release={digest:'signed',dispatchProblems:{damagedLines:[]},archiveProblems:{damagedLines:[]},
    outcome:{state:'completed',roundId:'same-round',evidence:'committed-archive',onlineRevision:'1'},
    lifecycle:[{kind:'completed',exitCode:0}],runs:[{runId:'same-round',recordedInGit:true,ok:true,productHead,onlineRevision:'1'}]};
  push('发版只认同一产品提交的入库归档和线上读回',
    releaseReceipt(release,productHead) && !releaseReceipt(release,'b'.repeat(40))
    && !releaseReceipt({...release,runs:[{...release.runs[0],onlineRevision:''}]},productHead));
  const archivedAfterExit={...release,lifecycle:[{kind:'failed',exitCode:7}],
    runs:[{...release.runs[0],runId:'same-round'}],
    outcome:{state:'completed',evidence:'committed-archive',roundId:'same-round',onlineRevision:'1'}};
  push('线上成功而本地归档一度阻断，补齐原轮 Git 回执后同任务可前移',
    releaseReceipt(archivedAfterExit,productHead)
    && !releaseReceipt({...archivedAfterExit,outcome:{...archivedAfterExit.outcome,roundId:'other-round'}},productHead)
    && !releaseReceipt({...archivedAfterExit,runs:[{...archivedAfterExit.runs[0],recordedInGit:false}]},productHead));
  const versionedHead='b'.repeat(40);
  const versioned={...release,runs:[{...release.runs[0],productHead:versionedHead}]};
  const bumpProof={fromProductHead:productHead,productHead:versionedHead};
  push('只认同轮从原刀提交升壳的归档实物',!releaseReceipt(versioned,productHead)
    && releaseReceipt({...versioned,shellBumps:[bumpProof]},productHead)
    && !releaseReceipt({...versioned,shellBumps:[{...bumpProof,fromProductHead:'c'.repeat(40)}]},productHead));
  const blockedRelease={...release,runId:'current',runs:[],lifecycle:[{kind:'running'},{kind:'failed',exitCode:7}]};
  const previousShip={consoleRunId:'previous',finishedAt:'2026-12-10T00:00:00Z'};
  push('只准安全重派未进执行且先前部署已结束的发版',
    releaseNeverEnteredPipeline(blockedRelease,'2026-12-11T00:00:00Z',previousShip)
    && !releaseNeverEnteredPipeline(blockedRelease,'2026-12-11T00:00:00Z',{...previousShip,consoleRunId:'current'})
    && !releaseNeverEnteredPipeline({...blockedRelease,runs:[{}]},'2026-12-11T00:00:00Z',previousShip));
  const recoveredRow={...release.runs[0],recordedInGit:true,ok:false,
    recovery:{revision:'1',packageSha256:'c'.repeat(64)}};
  const recovered={...release,lifecycle:[{kind:'failed',exitCode:7}],runs:[recoveredRow],
    outcome:{...release.outcome,evidence:'recovered-archive'}};
  push('拒收工作区恢复、错轮、旧绿之后新红与待核销状态',
    !releaseReceipt({...recovered,runs:[{...recoveredRow,recordedInGit:false}]},productHead)
    && !releaseReceipt({...recovered,outcome:{...recovered.outcome,roundId:'foreign'}},productHead)
    && !releaseReceipt({...recovered,runs:[recoveredRow,{...recoveredRow,runId:'later',ok:false,recovery:null}]},productHead)
    && ['settlement-pending','external-pending','blocked','cancelled'].every(state=>
      !releaseReceipt({...recovered,outcome:{...recovered.outcome,state}},productHead)));
  push('原轮失败后只凭同一产品的已验证恢复归档前移',
    releaseReceipt(recovered,productHead) && !releaseReceipt(recovered,'b'.repeat(40))
    && !releaseReceipt({...recovered,runs:[{...recoveredRow,recovery:null}]},productHead)
    && !releaseReceipt({...recovered,runs:[{...recoveredRow,onlineRevision:'2'}]},productHead));
  const source=['## 落刀正文 <!-- sdy:fill -->','块 1（拍板 1）：`content/a.js`。原文：','```','var a = 0;','```',
    '换成：','```','【待填】','```','块 2（拍板 2）：`content/a.js`。原文：','```','var b = 0;','```',
    '换成：','```','【待填】','```'].join('\n');
  const changes=[{file:'content/a.js',before:'var b = 0;',after:'var b = 2;'},
    {file:'content/a.js',before:'var a = 0;',after:'var a = 1;'}];
  {
    const old='docs/wip/_drafts/old.md',next='docs/wip/_drafts/new.md';
    const pre=['/* @forge-generated level=4 */','// 源稿：'+old,
      "  const s0 = fs.readFileSync(path.join(PROJ, 'content/a.js'), 'utf8');",
      '  pass("旧锚", s0.includes("var a = 0;"), lines);',
      '  pass("旁证", s0.includes("旁证"), lines);'].join('\n');
    const edit=changes[1];
    const code=['## 落刀正文','块 1（拍板 1）：`content/a.js`。原文：','```',
      edit.before,'```','换成：','```',edit.after,'```'].join('\n');
    const render=(text,body)=>rewrittenHeart(text,old,next,[edit],body);
    const landed=render(pre,code);
    const prior=landed.replace(JSON.stringify(next),JSON.stringify(old));
    let blocked=false;
    try { rewrittenHeart(prior+'other',old,next,[edit],code,pre); } catch { blocked=true; }
    push('交付前已生成的相位断言可逐字接回，拒绝夹带其他改动',blocked && rewrittenHeart(prior,old,next,[edit],code,pre)===landed
      && render(prior,code)===landed && render(landed,code)===landed);
    const refused=(text,body)=>{try{render(text,body);return false;}catch{return true;}};
    push('旧稿已登记断言随同单重写核验，拒绝错源、错片段和哨兵',landed.includes('// 源稿：'+old)
      && landed.includes('lateReplacementMatches(ROOT, '+JSON.stringify(next))
      && landed.includes('s0.includes("旁证")') && render(landed,code)===landed
      && refused(pre.replace(old,next),code) && refused(pre,code.replace(edit.after,'other();'))
      && refused(pre,code.replace(edit.after,'【待填】')));
  }
  const inputDir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-chain-input-'));
  try {
    const inputFile=path.join(inputDir,'edits.json'), state=path.join(inputDir,'chain.json');
    fs.writeFileSync(inputFile,JSON.stringify(changes));
    const claimFile=path.join(inputDir,'claim.txt');
    const claimText='深层根因：原判定\n错走法：content/a.js:1 `const hello=1;`';
    fs.writeFileSync(claimFile,claimText);
    const finish=finishInput({},'p','t',['--changes='+inputFile,'--claim='+claimFile,'--fix=原改法','--target=content/a.js','--request=原症状']);
    writeState({finishInput:finish,taskId:'t',project:'p',pos:'draft',history:[]},state);
    fs.unlinkSync(inputFile);
    fs.unlinkSync(claimFile);
    const src={project:'p',taskId:'t',intent:'draft',request:'req'};
    const req=[{...src,kind:'skill-started'},{...src,kind:'draft-needs-evidence',runId:'r'},{...src,kind:'skill-dispatched',runId:'r'}];
    push('只有已请求定位且无受理稿的原需求能续取证',mayResumeEvidence(req,'req') && !mayResumeEvidence(req,'req2')
      && !mayResumeEvidence([...req,{kind:'draft-accepted'}],'req')
      && !mayResumeEvidence([req[0],{...req[1],taskId:'u'},req[2]],'req')
      && !mayResumeEvidence([req[0],req[2]],'req'));
    let echoFile='';
    const text=withClaim(finish.body,f=>{echoFile=f;return fs.readFileSync(f,'utf8');});
    push('排障接续用原取证正文，交接临时件不残留',text===claimText && !fs.existsSync(echoFile) && !JSON.stringify(finish).includes('claim.txt'));
    const read=readState(state), repeated=finishInput(read,'p','t',['--finish']);
    push('修机接续不再依赖外部补字文件，重建完整请求和两个原块，不能升级发版权限',
      repeated.sha256===finish.sha256 && repeated.body.claimText===claimText && repeated.body.target==='content/a.js'
      && repeated.body.fix==='原改法' && repeated.body.request==='原症状' && !repeated.body.release
      && !JSON.stringify(finish).includes('edits.json')
      && rewriteChanges(source,repeated.body.changes,()=>changes.map(c=>c.before).join('\n')).length===2);
    const old={kind:'draft-accepted',runId:'a',plan:'old.md'};
    const next={kind:'draft-accepted',runId:'b',plan:'new.md'};
    const tech={kind:'workflow-evolution',action:'takeover',plan:old.plan,sourceRunId:'failure',stage:'restore'};
    const receipt={kind:'draft-superseded',previousPlan:old.plan,plan:next.plan,runId:next.runId,
      sourceRunId:'failure',previousSha:'hash',repair:{sha:'commit',runId:'proof'}};
    const rewrite={plan:old.plan,accepted:old.runId,stage:tech.stage,source:'failure',repair:'proof',sha:'hash'};
    const savedInput=sealInput('p','t',{...finish.body,rewrite});
    const afterSwap=finishInput({finishInput:savedInput},'p','t',[]);
    const sequence=[old,tech,next];
    const refused=list=>{try{pendingSwap(rewrite,next,list);return false;}catch{return true;}};
    push('重写两端任意中断均可恢复原决定，拒绝错改、串稿和重复受理',
      afterSwap.sha256===savedInput.sha256 && afterSwap.body.changes.length===2
      && pendingSwap(rewrite,next,sequence).old===old && pendingSwap(rewrite,next,[...sequence,receipt]).issue===tech
      && refused([...sequence,{...receipt,previousSha:'different'}])
      && refused([...sequence,{...receipt,runId:'unrelated'}]) && refused([...sequence,next]));
    const refuse=(project,task)=>{try {finishInput({finishInput:read.finishInput},project,task,[]);return false;} catch {return true;}};
    push('不可跨任务或跨项目复用补字内容',refuse('p','u') && refuse('q','t'));
    read.finishInput.body.changes[0].after='wrong';
    push('被改过的保存内容不得触发重写',refuse('p','t'));
    advance(read,{id:'cut'},{ok:true,confirmed:true,runId:'done'});
    push('落刀验收后不留可重放的字面',!read.finishInput);
  } finally { fs.rmSync(inputDir,{recursive:true,force:true}); }
  {
    const project='p',taskId='t',target='content/css/x.css';
    const edit={file:target,before:'  opacity: 1;\n  z-index: 2;',after:'  opacity: 0;\n  z-index: 2;'};
    const body={request:'实测为什么没有实现',target,fix:'快稿小改。只改 '+target,
      claimText:'层：样式\n深层根因：旧初始状态显示全页。\n错走法：'+target+':2 `opacity: 1;`',changes:[edit]};
    const ask=require('./lib/tenonrail-debug-handoff.cjs').handoff({...body,symptom:body.request}).ask+'。修法：'+body.fix;
    const empty='# '+ask+'\n档：取证件  \n写作成稿：未齐  \n状态：未开刀\n## 落刀正文\n';
    const base={project,taskId,plan:'original.md'};
    const accepted={...base,kind:'draft-accepted',runId:'original',delivered:false};
    const issue={...base,stage:'ask',action:'takeover',owner:'scripts/lib/tenonrail-draft-ask.cjs',sourceRunId:accepted.runId};
    const ctx={project,taskId,accepted,issue,ask,input:sealInput(project,taskId,body)};
    const replayText=(text,original=ctx.input)=>{try{return replayDraftAsk(text,original,project,taskId);}catch{return null;}};
    push('断点记录原话时仍重建技术交接，兼容整句，拒绝串单及改写取证',
      replayText(body.request)===ask && replayText(ask)===ask && !replayText('另一笔要求')
      && !replayText(body.request,{...ctx.input,body:{...body,fix:'换修法'}})
      && replayText('独立稿',sealInput(project,taskId,{}))==='独立稿');
    const {request,...continued}=body;
    const resume=(text,latest)=>{try{return replayDraftAsk(text,sealInput(project,taskId,continued),project,taskId,()=>latest);}catch{return null;}};
    push('续办排障未重传原话时用本任务原话账还原技术交接，拒绝无原件或异单文字',
      resume(request,request)===ask && resume(ask,request)===ask && !resume(request,'其他要求') && !resume(request,''));
    const live='.sheet {\n'+edit.before+'\n}';
    const allow=(opts={},src=empty,now=live,changes=body.changes)=>{
      try { return rewriteChanges(src,changes,()=>now,{...ctx,...opts})[0]?.after===edit.after; } catch { return false; }
    };
    push('修机复验后可用原任务封存的排障行锚重写错分的空取证稿',
      allow() && allow({},empty.replace(/\n/g,'\r\n'),live.replace(/\n/g,'\r\n')));
    push('已开刀、异稿、串任务、换字面、锚漂移、空或重复原文都不续写',
      !allow({issue:null}) && !allow({taskId:'other'}) && !allow({issue:{...issue,owner:'other'}})
      && !allow({issue:{...issue,sourceRunId:'wrong'}}) && !allow({accepted:{...accepted,delivered:true}})
      && !allow({},empty+'旧正文') && !allow({},empty.replace('未开刀','已开刀')) && !allow({},empty.replace('为什么','无'))
      && !allow({},empty,'') && !allow({},empty,live+live) && !allow({},empty,'\n'+live)
      && !allow({},empty,live,[]) && !allow({},empty,live,[{...edit,after:'bad'}])
      && !allow({input:sealInput(project,taskId,{...body,claimText:''})}));
  }
  {
    const list=Array.from({length:24},(_,i)=>({file:'content/js/a.js',before:'old('+i+')',after:'new('+i+')'}));
    const extra=[{file:'content/js/b.js',before:'old()',after:'new()'}];
    const both=validateBatches([list,extra]);
    const refuses=fn=>{try {fn();return false;}catch{return true;}};
    push('原单分组保留每批限制、整单顺序和容量，重复或越权原文不能混入或续接',
      both.length===25 && JSON.stringify(savedChanges(both))===JSON.stringify(both)
      && JSON.stringify(validatedReplay(both))===JSON.stringify(both)
      && refuses(()=>validatedReplay([])) && refuses(()=>validatedReplay(null))
      && refuses(()=>validatedReplay([...both,...list])) && refuses(()=>validatedReplay([...list,...list]))
      && refuses(()=>validateChanges(both)) && refuses(()=>validateBatches([list,extra,extra]))
      && refuses(()=>validateBatches([list,list])) && refuses(()=>validateBatches([list,[]]))
      && refuses(()=>savedChanges([...list,{...extra[0],file:'../b.js'}]))
      && refuses(()=>validateBatches([list.map(x=>({...x,after:'x'.repeat(8000)})),extra])));
  }
  {
    const file='content/js/example.js', anchors=['cancel();','record();'].map((quote,i)=>({path:file,line:i+1,quote}));
    const old=anchors.map(a=>a.quote).join('\n'), change={file,before:'cancel();',after:'stop();'};
    const q=String.fromCharCode(96),f=q.repeat(3);
    const blocks=anchors.map((a,i)=>['块 '+(i+1)+'（拍板 '+(i+1)+'）：'+q+file+q+'。原文：','',f,a.quote,f,'','换成：','',f,'【待填】',f].join('\n'));
    const ir=anchors.map(a=>({op:'replace',file,oldText:a.quote,newText:'',isNew:false,needle:a.quote,className:''}));
    const md=['## 落刀正文','',...blocks.flatMap(b=>[b,'']),'## 步骤 <!-- sdy:ir -->','',f+'json',JSON.stringify(ir),f].join('\n');
    const claim='最后写入：'+file+':2 '+q+'record();'+q;
    const run=(c,m=md,out=old.replace('cancel','stop'))=>{
      try{return splitReadback(m,require('./lib/tenonrail-draft-route.cjs').draftLiteralBlocks(m),anchors,c,change,old,out);}
      catch{return null;}
    };
    const pr=run(claim);
    push('原稿旁证只在可复原且前后不变时转为只读，不吞掉普通多块和歧义块',
      pr && draftEdits(pr,[change]).length===1 && run(claim,md.replace(/\n/g,'\r\n')) &&
      !run('') && !run(claim,md,old) && !run(claim,md.replace('块 2','块 1')) &&
      !run(claim,md.replace('## 步骤',blocks[1]+'\n\n## 步骤')) && !run(claim,md.replace('record();','changed();')));
  }
  const drafted=draftEdits(source,changes);
  const before=changes.map(c=>c.before).join('\n');
  const guardRewrite=live=>{try{return rewriteChanges(source,changes,()=>live);}catch{return null;}};
  push('撤稿重写只继承核过原文的完整补字，已落刀或原文重复必须拒绝',
    guardRewrite(before)?.length===2 && !guardRewrite(before+before) && !guardRewrite('var a = 1;'));
  const resumed=require('./lib/tenonrail-draft-route.cjs').replaceDraftLiteral(source,2,changes[0].after);
  push('同文件按原文绑定原块号，重启后只补尚未完成的块', drafted.map(edit=>edit.block).join()==='2,1'
    && draftEdits(resumed.source,changes).map(edit=>edit.block).join()==='1');
  const extended='function close() {\n  var a = 0;\n}';
  const wider=draftEdits(source,[{...changes[1],before:extended},changes[0]]);
  const widerDraft=require('./lib/tenonrail-draft-route.cjs').replaceDraftLiteral(source,wider[0].block,wider[0].text,wider[0].before);
  push('同一个原块的行锚可拓宽为原文块，其他哨兵保持原位',
    widerDraft.ok && widerDraft.remaining===1 && widerDraft.source.includes(extended)
    && !require('./lib/tenonrail-draft-route.cjs').replaceDraftLiteral(source,1,'var a = 1;','var x = 0;').ok);
  let missing=false;
  try { draftEdits(source,changes.slice(0,1)); } catch (error) { missing=/仍有目标字面/.test(error.message); }
  push('补字计划缺一块先拒绝，避免半份稿被当成已闭环',missing);
  push('原任务与项目共同决定链位，互不覆盖', taskStateFile('app','a')!==taskStateFile('app','b')
    && taskStateFile('app','a')!==taskStateFile('other','a'));
  return { ok: fails.length === 0, fails: fails };
}

function main() {
  const a = process.argv.slice(2);
  if (a.some(v=>v==='--only-cut' || v.startsWith('--only-cut=')) && !onlyCutArgs(a)) return 7;
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    console.log(r.ok ? 'SELF-CHECK GREEN' : 'SELF-CHECK RED: ' + r.fails.join('；'));
    return r.ok ? 0 : 1;
  }
  if (a.includes('--verify-intent')) {
    if (a.length!==2) return 7;
    try {console.log(JSON.stringify(verifyIntentTask(argument(a,'task'))));return 0;}
    catch (e) {console.error('[走链机] '+e.message);return 7;}
  }
  if (a.indexOf('--reset') >= 0) return cmdReset();
  if (a.indexOf('--status') >= 0) { cmdStatus(argument(a,'task')); return 0; }
  if (a.indexOf('--run') >= 0) return cmdRun(a);
  if (a.indexOf('--finish') >= 0) return cmdFinish(a);
  console.log('走链机：--status [--task=<任务号>] | --verify-intent --task=<已交付任务号> | --run [--only-cut --plan=<原稿>] | --reset | --self-check\n'
    + '中控走链 --exec --finish --task-id=<原任务号> [--request=<原话> --target=<产品路径> --claim=<取证文件> --fix=<修法>] [--changes=<原文与替换 JSON>] [--release=<发版或交付商店包>]');
  return 2;
}

module.exports = { finishDraft, observationPlan, confirmObservations, observedTask, advanceActions, candidateSession, signedCutScope, signedCutReview, boundDraftAnchors, approvedLiteralSource, verifyIntentTask, prepareReviewedInput, finishInput, checkCandidate, currentIntent, cutArtifact, productGrant, productAuthority, productDebugEvidence, bindProductRepair, continueAfterRepair, resumeDraft, rewriteChanges, readState, writeState, nextHop, cmdStatus, cmdRun, cmdReset, selfCheck, settleRelease, MAX_ROUNDS };
if (require.main === module) Promise.resolve(main()).then(code=>{ process.exitCode=code; },error=>{
  console.error('[走链机] '+error.message);
  process.exitCode=1;
});
