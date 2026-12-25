#!/usr/bin/env node
'use strict';
// 导入离线核验函数时无需站点。真正启动仍核对接管项目及服务器。
if (require.main === module) require('./lib/tenonrail-project-config.cjs').host();
if (require.main === module && require('./lib/tenonrail-first-thought-guide.cjs').directEntry('release')) process.exit(0);
/**
 * 鲁班锁 · 发版自动跟跑（2026-11-23 主人令「做成机器化，以后不需要你参与」；2026-11-29 主人裁决修正：废止停修旧流程）
 *
 * ★ 当前正路（与 deploy-orchestrator qa_local「记齐 N 处红，一次改完再发版，勿卡一处重打」一致）：独立质检一次收齐红点，随后停发并交进化机根因修复；复验入库且外部结果可核对后起后继轮。
 * ❌ 已废止：红了就停／写工单等会话修／HEAD 一变就 resume——那是旧流程，不要再提不要再实现。工单写入只作发版失败留痕，不是停下等人的指令。
 * 非阻塞：本件自己是后台作业，任何一步都不等人。
 *
 * 写入由中控发版意图签发，中文口令决定打壳或热更。
 * 收工通知带本轮身份及红点。程序只在本轮机械修复入库后起新轮。
 */
const cp = require('child_process');
const EXIT = require('./lib/tenonrail-exit-codes.cjs');
const deployState = require('./lib/tenonrail-deploy-state.cjs');
const consoleGate = require('./lib/tenonrail-console-gate.cjs');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STATE_REL = 'docs/plan-exec/发布记录/.deploy-state.json';

function run(cmd, args, env = process.env, timeout = 60000) {
  const r = cp.spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', timeout, env });
  const stdout = String(r.stdout || ''), stderr = String(r.stderr || '');
  return { code: r.status == null ? 124 : r.status, stdout, stderr, out: stdout + stderr };
}

/**
 * 2026-11-23（P1-5 收敛）：提交只走**唯一内核** `scripts/tenonrail-commit.cjs`。
 * 本件以前自己拼 `git commit -m … --only`，那是第 5 个直连点——内核的语义（点名校验、
 * CR 检查、`--only` 后按 HEAD 文件表复核）全被绕过了。现在写临时消息文件再交给内核。
 * 失败时返回 {code,out}，与 run() 同形，调用方可照旧判断。
 */
function commitVia(paths, msg) {
  const list = (paths || []).filter(Boolean);
  if (!list.length) return { code: 2, out: 'commitVia: 没有点名件' };
  const msgFile = path.join(ROOT, '.cache', 'tmp', 'autoheal-commit-' + process.pid + '.txt');
  try {
    fs.mkdirSync(path.dirname(msgFile), { recursive: true });
    fs.writeFileSync(msgFile, msg + '\n', 'utf8');
  } catch (eM) { return { code: 2, out: 'commitVia: 写消息文件失败 ' + String(eM && eM.message) }; }
  const args = ['scripts/tenonrail-commit.cjs', '--apply', '--message-file=' + msgFile];
  list.forEach(function (p) { args.push('--file=' + p.replace(/\\/g, '/')); });
  const r = run(process.execPath, args);
  try { fs.unlinkSync(msgFile); } catch (eU) { /* 留残件无害 */ }
  return { code: r.code, out: r.out };
}
function shellBumpHeads() {
  const paths = require('./lib/tenonrail-paths.cjs');
  const project = paths.currentProject()?.project;
  const home = paths.projectHome();
  const {gitAt} = require('./lib/tenonrail-project-git.cjs');
  const head = root => {
    const result = gitAt(root,['rev-parse','HEAD']);
    const sha = String(result.stdout || '').trim();
    if (result.status !== 0 || !/^[a-f0-9]{40}$/i.test(sha)) throw Error('升号前无法确认仓库提交');
    return sha;
  };
  if (!project || !home) throw Error('升号缺登记项目');
  return {project,home:fs.realpathSync(home),machineHead:head(ROOT),productHead:head(home)};
}

function verifiedCommittedShell(previous, productHead) {
  if (![previous,productHead].every(sha=>/^[0-9a-f]{40}$/i.test(sha || ''))) return null;
  const {gitAt} = require('./lib/tenonrail-project-git.cjs');
  const fp = require('./lib/tenonrail-shell-fingerprint.cjs');
  const product = require('./lib/tenonrail-paths.cjs').projectHome();
  const base = fp.readBase(ROOT);
  if (base?.version!==2 || !/^[a-f0-9]{64}$/.test(base.fingerprint || '')
      || base.productHead!==productHead || base.fingerprint!==fp.revisionFingerprint(product,productHead)) return null;
  const parent = gitAt(product,['show','-s','--format=%P',productHead]);
  const delta = gitAt(product,['diff-tree','--no-commit-id','--name-only','-r','-z',productHead]);
  const members = String(delta.stdout || '').split('\0').filter(Boolean).sort();
  if (parent.status!==0 || parent.stdout.trim()!==previous || delta.status!==0
      || members.join(',')!=='includes/tenonrail_app_version.php,mobile/android/app/build.gradle') return null;
  const both = [previous,productHead].map(sha=>gitAt(product,['show',sha+':mobile/android/app/build.gradle']));
  const codes = both.map(file=>file.status===0 && /^\s*versionCode\s+(\d+)/m.exec(file.stdout)?.[1]);
  if (!codes.every(code=>/^\d+$/.test(code || '')) || Number(codes[1])!==Number(codes[0])+1) return null;
  return {code:codes[1],fromProductHead:previous,productHead};
}


function shellBumpJob(id) {
  if (!/^[a-f0-9]{32}$/u.test(id || '')) throw Error('升号写者凭据格式错误');
  return path.join(ROOT,'.tenonrail','release-shell-jobs',id+'.json');
}

function shellBumpAdmission(job) {
  const now = Date.now();
  if (!job || now - job.at > 120000 || now < job.at
      || !Number.isSafeInteger(job.pid) || job.pid < 1 || !deployState.pidMayBeAlive(job.pid)) {
    throw Error('升号写者凭据已过期或原发版已离开');
  }
  const book = require('./lib/tenonrail-console-bus.cjs').inspect();
  if (book.readError || book.damagedLines.length) throw Error('发版派发账不可核验');
  const rows = book.rows.filter(row => row.runId===job.runId && row.intentId==='release');
  if (!rows.some(row=>row.kind==='running' && (row.project || job.project)===job.project && (row.taskId || job.runId)===job.taskId)
      || rows.some(row=>['completed','failed'].includes(row.kind))) throw Error('升号须属于在途发版');
  const current = shellBumpHeads();
  if (['project','home','machineHead','productHead'].some(key=>job[key]!==current[key])) {
    throw Error('升号写者读到的原项目或冻结前提交已经变化');
  }
}

function runShellBumpWorker(id) {
  if (!require('./lib/tenonrail-writer.cjs').isWriter()) throw Error('仅登记写者可执行升号写入');
  const file = shellBumpJob(id);
  const claimed = file+'.working';
  fs.renameSync(file,claimed);
  try {
    const job = JSON.parse(fs.readFileSync(claimed,'utf8'));
    shellBumpAdmission(job);
    return bumpBeforeShip();
  } finally {
    fs.rmSync(claimed,{force:true});
  }
}

function bumpWithProjectWriter(consoleRunId, taskId, expectedProductHead) {
  const writer = require('./lib/tenonrail-writer.cjs');
  if (writer.isWriter() || !writer.launcherAvailable()) return bumpBeforeShip();
  let file;
  try {
    const job = {...shellBumpHeads(),at:Date.now(),pid:process.pid,runId:consoleRunId,taskId};
    if (expectedProductHead && job.productHead !== expectedProductHead) throw Error('升号前产品提交偏离原任务');
    shellBumpAdmission(job);
    const id = require('node:crypto').randomBytes(16).toString('hex');
    file = shellBumpJob(id);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify(job),{flag:'wx',flush:true});
    const child = cp.spawnSync(writer.findPwsh(),['-NoProfile','-Command',
      writer.relaunchCommand(['--release-shell-worker='+id])],{
        cwd:ROOT,encoding:'utf8',windowsHide:true,timeout:240000,maxBuffer:8*1024*1024,
      });
    const marker = 'TENONRAIL_SHELL_BUMP ';
    const line = String(child.stdout || '').split(/\r?\n/).find(value=>value.startsWith(marker));
    if (!line) throw Error('登记写者未交回升号凭据：'+String(child.stderr || child.error?.message || child.status).trim().slice(-650));
    const result = JSON.parse(Buffer.from(line.slice(marker.length),'base64url').toString('utf8'));
    if (child.status !== 0 || !result.ok) throw Error(result.why || '登记写者升号返回失败');
    const {machineHead,productHead} = shellBumpHeads();
    const fp = require('./lib/tenonrail-shell-fingerprint.cjs');
    const stamp = fp.readBase(ROOT);
    const {gitAt} = require('./lib/tenonrail-project-git.cjs');
    const parent = gitAt(ROOT,['rev-parse','HEAD^']);
    const paths = gitAt(ROOT,['diff-tree','--no-commit-id','--name-only','-r',machineHead]);
    const fingerprintCommitted = stamp?.head===result.versionCommit && stamp?.productHead===productHead
      && parent.status===0 && parent.stdout.trim()===result.versionCommit
      && paths.status===0 && paths.stdout.trim()==='regression/manifests/shell-built-fingerprint.json';
    if (!fingerprintCommitted || productHead!==result.productVersionCommit) {
      throw Error('登记写者的升号与指纹提交和实读 HEAD 不一致');
    }
    return result;
  } catch (error) {
    return {ok:false,why:error.message};
  } finally {
    if (file) fs.rmSync(file,{force:true});
  }
}


function readState() { return deployState.readState({ strict: true }); }
/**
 * 2026-11-27（主人令：先修，确保下次对）：打壳升号必须在**发版链启动之前**完成。
 * 否则发版链启动瞬间就钉快照（startHead），preflight 之后升的号进不了快照 ⇒
 * APK 打的是旧号（实测主树715、APK却714，版本错配）。
 * 本件用 tenonrail-seal-commit --intent=ship 合法提交产品件（preflight 已证明这条通道能提产品件），
 * 提交后 HEAD 含新号，startRound 钉的快照自然含新号。
 * 幂等：升完号 markBuilt 记基准 + 清 FORCE，preflight 读到指纹一致就不重复升。
 */
function bumpBeforeShip(root = ROOT) {
  const sv = require('./lib/tenonrail-shell-version.cjs');
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const fp = require('./lib/tenonrail-shell-fingerprint.cjs');
  let versionCommit = '';
  let productVersionCommit = '';
  const result = sv.bumpShell(root,{finishRelease(scope,context) {
    for (const [side, work] of Object.entries(scope.sides)) {
      if (work.commit) continue;
      const target = side === 'product' ? sv.shellProductRoot(root) : root;
      for (const rel of work.members) {
        const hash = ledger.hashOfFile(target,rel);
        if (!hash) throw Error('升号件缺真实字节：'+rel);
        // 产品仓提供实物摘要，发版产生端的写账统一归机器仓。
        const receipt = ledger.record(root,'apply',rel,{hash,machine:'tenonrail-shell-version',why:'shell-version-release',
          targetVersion:context.next.code,transactionId:scope.transactionId,repository:side});
        if (!receipt || receipt.hash!==hash || receipt.repository!==side) throw Error('升号件缺产生端凭据：'+rel);
      }
      const sealed = cp.spawnSync(process.execPath,['scripts/tenonrail-seal-commit.cjs','--intent=ship','--preset=shell-bump','--apply'],
        {cwd:root,env:{...process.env,TENONRAIL_SHELL_RELEASE_SIDE:side},encoding:'utf8',maxBuffer:16*1024*1024,timeout:180000,windowsHide:true});
      scope = sv.releaseShellScope(root,context);
      if (!scope.sides[side].commit) {
        const output = [sealed.stdout,sealed.stderr,sealed.error?.message].filter(Boolean).join('\n');
        const evidence = output.split(/\r?\n/).find(line=>line.startsWith('[release-commit] 施工口自证未绿'));
        throw Error('升号提交未回读（'+side+'）：'+(evidence || output.slice(-600)));
      }
    }
    versionCommit = scope.commit;
    productVersionCommit = scope.productCommit;
    fp.sealBuilt(root,versionCommit,productVersionCommit);
  }});
  if (!result.ok) return {ok:false,why:result.error};
  delete process.env.TENONRAIL_RELEASE_FORCE_SHELL;
  return {ok:true,from:result.from.code,to:result.to.code,headCode:result.to.code,versionCommit,productVersionCommit};
}

const VIRUS_STAMP = 'regression/local/virus-stamp.txt';
function knownVirusStamp() {
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const last = ledger.readLedger(ROOT).filter(row => row.path === VIRUS_STAMP).at(-1);
  return !!last && last.machine === 'tenonrail-virus-clock' && last.hash === ledger.hashOfFile(ROOT, VIRUS_STAMP);
}

function verifiedClockHead(io = { run, commitVia, knownStamp:knownVirusStamp }, expected = '') {
  const fail = why => ({ ok: false, why });
  function currentHead() {
    const r = io.run('git', ['rev-parse', '--verify', 'HEAD']);
    const sha = String(r.stdout || '').trim();
    return r.code === 0 && /^[a-f0-9]{40}$/i.test(sha) ? sha : '';
  }
  const check = (head, args = []) => io.run(process.execPath, ['scripts/tenonrail-virus-clock.cjs', ...args],
    { ...process.env, TENONRAIL_SHIP_SNAP_HEAD: head });
  const before = currentHead();
  if (!before) return fail('缺可校验的发版父提交');
  if (expected && before!==expected) return fail('冻结前机器提交与已验证的修复提交不一致');
  const tested = check(before);
  if (tested.code === 0) return { ok: true, head: before, updated: false };
  if (tested.code !== 1 || !/产品提交不得晚于病毒库/.test(tested.out)) {
    return fail('冻结前时钟读取失败：' + tested.out.trim().slice(-240));
  }
  const dirty = io.run('git', ['status', '--porcelain', '--', VIRUS_STAMP]);
  if (dirty.code !== 0) return fail('病毒戳工作区读取失败');
  if (dirty.stdout.trim()) {
    if (!io.knownStamp()) return fail('已存在缺产生端凭据的病毒戳，保留现场');
    const committed = io.commitVia([VIRUS_STAMP], 'release: 冻结前提交并复验本轮病毒戳');
    if (committed.code !== 0) return fail('冻结前提交病毒戳失败：' + committed.out.trim().slice(-240));
  } else {
    const made = check(before, ['--bump']);
    if (made.code !== 0) return fail('冻结前病毒戳生成失败：' + made.out.trim().slice(-240));
  }
  const head = currentHead();
  const parent = head && io.run('git',['rev-parse','--verify',head+'^']);
  const delta = head && io.run('git',['diff','--name-only','-z',before,head,'--']);
  if (!head || head===before || parent.code!==0 || parent.stdout.trim()!==before
    || delta.code!==0 || delta.stdout.split('\0').filter(Boolean).join('\n')!==VIRUS_STAMP) {
    return fail('未取得只含病毒戳的产生端提交');
  }
  if (check(head).code!==0 || currentHead()!==head) return fail('新提交未通过冻结前时钟复验');
  return { ok: true, head, updated: before !== head };
}

// 旧入口可能已提交升号，却因没有任务身份在 begin 前退出。续发必须点名原派发并核原件，不能据当前版本猜。
function unopenedShell(runId,previous,lastApkProductHead) {
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const view=bus.runStatus(runId);
  if (!/^console-\d+-[a-f0-9]+$/.test(runId) || previous?.state!=='ok' || previous.consoleRunId===runId ||
      previous.shipProductHead!==lastApkProductHead || !/^[a-f0-9]{40}$/.test(lastApkProductHead || '') ||
      view.runs.length || view.shellBumps.length || view.lifecycle.map(r=>r.kind).join()!=='planned,running,failed' ||
      view.lifecycle.at(-1).exitCode!==3 || [view.dispatchProblems,view.archiveProblems].some(b=>b.readError||b.damagedLines.length)) return null;
  const {home,productHead}=shellBumpHeads();
  const book=bus.inspect();
  const [start,active,end]=book.rows.filter(r=>r.runId===runId && ['planned','running','failed'].includes(r.kind));
  const file=path.join(home,'.tmp','tenonrail-console-jobs',runId+'.log');
  if (book.readError || book.damagedLines.length || start?.releaseAction!=='升号发版' ||
      [start,active,end].some(r=>!r || r.intentId!=='release' || r.taskId || r.project) ||
      active.log!==file || end.log!==file || active.pid!==end.pid || fs.realpathSync.native(file)!==file) return null;
  const logText=fs.readFileSync(file,'utf8');
  if (!logText.includes('原发版任务与项目未通过派发核对，不能开轮') || !logText.includes('TENONRAIL_RELEASE_STATE')) return null;
  const git=(...args)=>require('./lib/tenonrail-project-git.cjs').gitAt(home,['--no-replace-objects',...args]);
  const parent=git('show','-s','--format=%P',productHead).stdout.trim();
  const proof=verifiedCommittedShell(parent,productHead);
  const shipped=git('show',lastApkProductHead+':mobile/android/app/build.gradle');
  const code=Number(proof?.code);
  const at=Date.parse(require('./lib/tenonrail-shell-fingerprint.cjs').readBase(ROOT)?.at);
  if (!proof || !(Date.parse(active.at)<=at && at<=Date.parse(end.at)) ||
      git('merge-base','--is-ancestor',lastApkProductHead,parent).status!==0 || shipped.status!==0 ||
      Number(/^\s*versionCode\s+(\d+)/m.exec(shipped.stdout)?.[1])!==code-1 ||
      !logText.includes('起链前已升壳号：'+(code-1)+' → '+code+'（快照将钉新号）')) return null;
  return proof;
}

function unshippedShellCode(st, baseline, io = run) {
  // 双仓的 build.gradle 只在产品仓读取，基线必须指向上一次已上传 APK 的产品提交。
  const lastOkHead = typeof baseline === 'string' ? baseline
    : st?.shipProductHead && st.shipProductHead !== st.shipReadHead
      ? baseline?.lastApkProductHead : baseline?.lastOkHead;
  if (!st || st.state !== 'failed' || st.preset !== 'store' || !lastOkHead
      || !/^[0-9a-f]{7,40}$/i.test(lastOkHead)
      || ['apk_upload', 'publish_ota', 'upload_fast'].some(id => st.effects && st.effects[id])) return '';
  // 起轮账只在中控核准提交后开。快照中断时，始终未开的步骤和相同的起轮提交可证明壳号仅已入库。
  const admitted = st.consoleRunId && st.startHead === st.head && st.steps?.length
    && st.steps.every(step => step.status === 'pending') ? st.startHead : '';
  const source = st.shipProductHead || st.shipReadHead || admitted;
  if (!/^[0-9a-f]{40}$/i.test(source || '')) return '';
  const split = st.shipProductHead && st.shipProductHead !== (st.shipReadHead || admitted);
  const git = split ? ['-C', require('./lib/tenonrail-shell-version.cjs').shellProductRoot(ROOT)] : [];
  if (split) {
    const liveHead = io('git', [...git, 'rev-parse', '--verify', 'HEAD']);
    if (liveHead.code !== 0 || liveHead.stdout.trim() !== source) return '';
  }
  function at(ref) {
    const r = io('git', [...git, 'show', ref + ':mobile/android/app/build.gradle']);
    return r.code === 0 ? (/\bversionCode\s+(\d+)/.exec(r.stdout || '') || [])[1] : '';
  }
  const frozen = at(source);
  const live = at('HEAD');
  const shipped = at(lastOkHead);
  return frozen && live === frozen && shipped && Number(frozen) > Number(shipped) ? frozen : '';
}

// 守望恢复只继承最初的产品头。升号和子刀各有自己的凭据，不能拿当前 HEAD 反推授权。
function verifiedRetryPin(proof, pinned) {
  if (!['store','ota_fast','web_fast'].includes(proof.preset) || !proof.taskId || !proof.project
      || proof.project!==require('./lib/tenonrail-paths.cjs').currentProject()?.project) return false;
  const view=require('./lib/tenonrail-console-bus.cjs').runStatus(proof.consoleRunId);
  const failed=view.runs.at(-1);
  const bump=view.shellBumps[0];
  const stages=view.lifecycle.map(row=>row.kind);
  if ([view.dispatchProblems,view.archiveProblems].some(book=>book.readError || book.damagedLines.length)
      || view.runId!==proof.consoleRunId || view.digest || stages[0]!=='planned'
      || stages.some(k=>['failed','completed','denied','unconfirmed'].includes(k))
      || stages.indexOf('running')<1
      || view.outcome?.taskId!==proof.taskId || view.outcome.project!==proof.project
      || view.outcome.roundId!==proof.runId || view.outcome.state==='cancelled'
      || !failed?.recordedInGit || failed.ok!==false || failed.runId!==proof.runId
      || failed.snapshot!==proof.originalSnapshot || failed.productHead!==proof.productHead) return false;
  const first=view.runs[0];
  if (first.productHead!==failed.productHead) {
    // 三轮上限。只有第三轮可能需要认回第一轮的产品子刀，且必须逐跳核实。
    if (view.runs.length!==2 || first.productHead!==pinned || !first.recordedInGit || first.ok!==false
        || view.runs.some(r=>r.recovery || r.onlineRevision || r.unverifiedEffects?.length
          || !r.steps?.some(s=>s.status==='error') || r.steps.some(s=>
            ['apk_upload','publish_ota','upload_fast','prune_ota'].includes(s.id) && !['pending','skipped'].includes(s.status)))) return false;
    const moves=require('./tenonrail-evolution-rhythm.cjs').checkedProductSequence(view.runs,{
      consoleRunId:proof.consoleRunId,project:proof.project,taskId:proof.taskId,preset:proof.preset});
    return moves?.length===1 && moves[0].runId===first.runId && moves[0].successor===failed.runId
      && moves[0].fromProductHead===pinned && moves[0].productHead===failed.productHead;
  }
  return proof.preset==='store' && stages.indexOf('release-shell-bump-verified')>stages.indexOf('running')
    && view.shellBumps.length===1 && bump.fromProductHead===pinned && bump.productHead===proof.productHead
    && !!verifiedCommittedShell(pinned,proof.productHead);
}

function startRound(presetName, runId, admittedHead, retry = {}) {
    const token = consoleGate.issueEnv(runId, 'release-pipeline');
    return new Promise(function (resolve, reject) {
      const child = cp.spawn(process.execPath, ['scripts/deploy-orchestrator.cjs', presetName], {
        cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...token, ...retry, TENONRAIL_DEPLOY_DAEMON:'1', TENONRAIL_RELEASE_ADMITTED_HEAD:admittedHead },
      });
      child.once('exit', resolve);
      child.once('error', reject);
    });
  }

// 写入和回读须使用同一发行版的交接目录。
function repairRoot(root) {
  return path.join(root, '.tenonrail', 'release-repairs');
}

async function startRepairRound(proof, previousRun, consoleRunId, preset, admitted, io = {}) {
  const git=io.git || ((root,...args)=>cp.spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true}));
  const read=(root,...args)=>{
    const value=git(root,...args);
    return value.status===0 ? value.stdout.trim() : '';
  };
  const root=io.root || ROOT;
  const product=io.product || require('./lib/tenonrail-paths.cjs').projectHome();
  const pinned=io.expectedProductHead ?? process.env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD;
  if (!product || !proof || ![proof.machineHead,proof.productHead,admitted.head].every(sha=>/^[a-f0-9]{40}$/.test(sha || ''))
    || proof.runId!==previousRun || proof.consoleRunId!==consoleRunId || !admitted.ok
    || read(root,'rev-parse','--verify','HEAD')!==admitted.head
    || (admitted.head!==proof.machineHead && (!admitted.updated || read(root,'rev-parse','--verify',admitted.head+'^')!==proof.machineHead))
    || read(product,'rev-parse','--verify','HEAD')!==(proof.productRepair?.productHead || proof.productHead)) {
    return {ok:false,why:'重跑前的原轮、修复提交或产品提交已变，保留红账'};
  }
  if (!/^[\w-]+$/.test(previousRun || '') || !proof.originalSnapshot
      || (proof.preset && proof.preset!==preset)) return {ok:false,why:'原修复交接轮次和发版方式不一致'};
  const dir=path.join(io.repairDir || repairRoot(root),previousRun);
  const disk=require('./tenonrail-evolution-rhythm.cjs').checkedHandoff(dir,{
    runId:previousRun,consoleRunId,productHead:proof.productHead,originalSnapshot:proof.originalSnapshot
  },proof,(a,b)=>git(root,'merge-base','--is-ancestor',a,b).status===0);
  if (!disk) return {ok:false,why:'交接文件、原失败分组或修复提交已变化'};
  {
    const current=io.state ? io.state() : deployState.readState({strict:true});
    const bus=require('./lib/tenonrail-console-bus.cjs');
    const cancelled=io.cancelled || bus.releaseCancelled;
    const fingerprint=current && require('node:crypto').createHash('sha256').update(JSON.stringify([
      current.consoleRunId,current.shipReadHead,current.shipProductHead,current.reds])).digest('hex');
    if (!current || current.runId!==previousRun || fingerprint!==disk.anchor
        || !current.finishedAt || !current.reds?.length
        || (current.taskId || '')!==disk.taskId || (current.project || '')!==disk.project
        || current.consoleRunId!==consoleRunId || current.shipReadHead!==disk.originalSnapshot
        || current.shipProductHead!==disk.productHead || current.preset!==preset || current.state!=='failed'
        || cancelled(consoleRunId) || deployState.reconciliationNeed(current).length
        || ['apk_upload','upload_fast','publish_ota','prune_ota'].some(k=>current.effects?.[k]
          || current.steps?.some(step=>step.id===k && !['pending','skipped'].includes(step.status)))) {
      return {ok:false,why:'原失败身份、取消或外发状态变化，禁止续发'};
    }
  }
  if (pinned && pinned!==disk.productHead && (disk.preset!==preset || !verifiedRetryPin(disk,pinned))) {
    return {ok:false,why:'产品提交与原任务不符，未核实本派发的升号或子刀交接'};
  }
  const exitCode=await (io.start || startRound)(preset,consoleRunId,admitted.head,{
    TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD:disk.productRepair?.productHead || disk.productHead,TENONRAIL_RELEASE_T0:String(Date.now()),
  });
  return {ok:true,exitCode};
}
// Restore only a failed pre-publication round that the same authenticated job began repairing.
function interruptedRepairRound(st, dispatch, task, root = ROOT, committedOnly = false) {
  if (!st || st.state!=='failed' || !st.finishedAt || st.consoleRunId!==dispatch || st.taskId!==task
      || !/^[\w-]+$/.test(st.runId || '') || !['store','ota_fast','web_fast'].includes(st.preset)
      || ![st.shipReadHead,st.shipProductHead].every(sha=>/^[a-f0-9]{40}$/.test(sha || ''))
      || !st.reds?.length || deployState.reconciliationNeed(st).length
      || ['apk_upload','publish_ota','upload_fast','prune_ota'].some(step=>st.effects?.[step]
        || st.steps?.some(item=>item.id===step && !['pending','skipped'].includes(item.status)))
      || st.reds.some(red=>red.ownerStop)) return '';
  // A process can disappear between writing the failed release and its first repair intent.
  // Re-admit only a matching failed run, subject to sealFailedRuns again under the release lock.
  const beforeHandoff=()=>{
    if (committedOnly || !dispatch || !task || !Array.isArray(st.steps) || !st.steps.some(step=>step.status==='error')) return '';
    const book=require('./lib/tenonrail-machine-books.cjs').inspectRows(path.join(root,'docs/plan-exec/发布记录/deploy-runs.jsonl'));
    if (book.readError || book.damagedLines.length) return '';
    const history=book.rows.filter(r=>r.consoleRunId===dispatch);
    const row=history.at(-1);
    if (history.length>1) {
      const sequence=history.map(r=>({runId:r.runId,ok:r.ok,snapshot:r.shipIdentity?.snapshotHead,
        productHead:r.shipIdentity?.productHead}));
      if (history.length>=3 || !require('./tenonrail-evolution-rhythm.cjs').checkedProductSequence(sequence,
          {consoleRunId:dispatch,project:st.project,taskId:task,preset:st.preset},repairRoot(root))
          || history.slice(0,-1).some(prior=>prior.ok!==false || prior.runId===st.runId
          || !/^[\w-]+$/.test(prior.runId || '') || !prior.shipIdentity?.productHead
          || !require('./tenonrail-evolution-rhythm.cjs').checkedHandoff(path.join(repairRoot(root),prior.runId),{
            runId:prior.runId,consoleRunId:dispatch,project:st.project,taskId:task,productHead:prior.shipIdentity.productHead,
            preset:st.preset,originalSnapshot:prior.shipIdentity?.snapshotHead}))) return '';
    }
    if (!history.length || row?.ok!==false || row.runId!==st.runId ||
        row.shipIdentity?.snapshotHead!==st.shipReadHead || row.shipIdentity?.productHead!==st.shipProductHead ||
        !Array.isArray(row.steps) || !row.steps.some(step=>step.status==='error' &&
          st.reds.some(red=>red.step===step.id)) || deployState.reconciliationNeed(row).length ||
        ['apk_upload','publish_ota','upload_fast','prune_ota'].some(id=>row.effects?.[id]
          || row.steps.some(step=>step.id===id && !['pending','skipped'].includes(step.status)))) return '';
    return st.runId;
  };
  const dir=path.join(repairRoot(root),st.runId);
  try {
    const entries=fs.readdirSync(dir,{withFileTypes:true});
    const files=new Set(entries.filter(entry=>entry.isFile()).map(entry=>entry.name));
    const intents=[...files].filter(file=>/^(?:source|generated|group-[a-f0-9]{64})-intent\.json$/.test(file));
    if (!committedOnly) return files.has('handoff.json') || intents.length ? st.runId : beforeHandoff();
    const head=cp.spawnSync('git',['rev-parse','--verify','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true});
    if (head.status!==0) return '';
    return intents.some(name=>{
      if (files.has(name.replace('-intent.json','-proof.json'))) return false;
      const before=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8')).before;
      return /^[a-f0-9]{40}$/.test(before || '') && before!==head.stdout.trim();
    }) ? st.runId : '';
  } catch(error) { if(error.code==='ENOENT') return beforeHandoff(); throw error; }
}

// This branch can only reconcile a completed external verification. It can
// never call a builder, an uploader, the repair author, or start a new round.
function interruptedCloseout(st,dispatch,task,project) {
  const proof=st?.effects?.verify;
  if (!task || !project || !dispatch || !st?.runId || !/^[\w-]+$/.test(st.runId)
      || st.consoleRunId!==dispatch || st.taskId!==task || st.project!==project
      || !['store','ota_fast','web_fast'].includes(st.preset) || !['ok','failed','running'].includes(st.state)
      || ![st.shipReadHead,st.shipProductHead].every(sha=>/^[0-9a-f]{40}$/.test(sha || ''))
      || proof?.phase!=='confirmed' || proof.receipt?.checked!==true
      || !/^\d{1,16}$/.test(proof.receipt.revision || '')
      || !st.steps?.some(s=>s.id==='verify' && s.status==='ok')
      || (st.state==='failed' && !recoveredStoreProof(st,st.runId))) return '';
  return st.runId;
}

async function resumeCloseout(expected,dispatch,task,project) {
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const stop=why=>({ok:false,why});
  const unlock=await deployState.claimRelease(ROOT,'pipeline');
  try {
    let st=readState();
    const initial=bus.runStatus(dispatch);
    if (!expected || interruptedCloseout(st,dispatch,task,project)!==expected || bus.releaseCancelled(dispatch)
        || initial.dispatchProblems.readError || initial.dispatchProblems.damagedLines.length
        || initial.archiveProblems.readError || initial.archiveProblems.damagedLines.length
        || initial.outcome?.project!==project || initial.outcome.taskId!==task
        || initial.runs.at(-1)?.runId!==expected || initial.runs.at(-1).snapshot!==st.shipReadHead
        || initial.runs.at(-1).productHead!==st.shipProductHead) return stop('缺原轮归档身份，保留原始检查点');
    if (st.state==='running') {
      const matched=deployState.reconcileTerminal();
      if (!matched.ok) return matched;
      st=readState();
      if (interruptedCloseout(st,dispatch,task,project)!==expected || st.state!=='ok') return stop('原轮终态未确认');
    }
    if (st.state==='failed') {
      const saved=await archiveRecoveredStore(st,expected,path.dirname(path.join(ROOT,STATE_REL)));
      if (!saved.ok) return saved;
    } else {
      const saved=deployState.sealTerminalRun(st);
      if (!saved.ok) return saved;
      require('./tenonrail-evolution-rhythm.cjs').settleVerifiedRounds(st);
    }
    const final=bus.runStatus(dispatch).outcome;
    return final?.state==='completed' && final.roundId===expected && final.onlineRevision===st.effects.verify.receipt.revision
      ? {ok:true,why:'原轮双仓和线上凭据已归档，未重新外发'} : stop(final?.why || '交接核销尚未确认，保留原轮');
  } finally { await unlock(); }
}

async function resumeInterruptedRepair(expected, dispatch, task, repair, options = {}) {
  const state=options.state || readState;
  const bus=options.bus || require('./lib/tenonrail-console-bus.cjs');
  const archive=options.archive || deployState;
  const valid=options.valid || interruptedRepairRound;
  const prepare=options.prepare || verifiedClockHead;
  const start=options.start || startRepairRound;
  const reconcile=options.reconcile || recoverOwnFailedRelease;
  const settle=options.settle || require('./tenonrail-evolution-rhythm.cjs').settleVerifiedRounds;
  let st=state();
  const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  if (expected && interruptedCloseout(st,dispatch,task,project)===expected) {
    return resumeCloseout(expected,dispatch,task,project);
  }
  if (valid(st,dispatch,task)!==expected || bus.releaseCancelled(dispatch)) return {ok:false,why:'原派发没有可恢复的未外发修红任务'};
  const stop={ok:false,why:'原轮仍缺修复或后继发版凭据'};
  const previous=bus.runStatus(dispatch).runs?.length || 1;
  for (let round=previous; round<3; round++) {
    const failure=archive.sealFailedRuns(st);
    if (!failure.ok) return failure;
    const handoff=repair(st);
    if (!handoff.ready) return handoff;
    if (bus.releaseCancelled(dispatch) || state()?.runId!==st.runId) return stop;
    const admitted=prepare(undefined,handoff.retry.machineHead);
    if (!admitted.ok) return admitted;
    if (bus.releaseCancelled(dispatch) || state()?.runId!==st.runId) return stop;
    const result=await start(handoff.retry,st.runId,dispatch,st.preset,admitted);
    if (!result.ok) return result;
    const next=state();
    if (next?.consoleRunId!==dispatch || next.taskId!==task || next.runId===st.runId) return stop;
    if (handoff.retry.productRepair && next.shipProductHead!==handoff.retry.productRepair.productHead) return stop;
    if (next.state==='ok' && result.exitCode===0) {
      const saved=archive.sealTerminalRun(next);
      if (!saved.ok) return saved;
      const closed=settle(next);
      const observed=bus.runStatus(dispatch).outcome;
      if (!Array.isArray(closed) || !closed.includes(st.runId) || observed?.state==='settlement-pending') {
        return {ok:false,why:'后继轮已归档，原修复交接尚未核销，禁止重发',pendingSettlement:st.runId};
      }
      return {ok:true,why:'原任务的后继轮已验证和归档'};
    }
    if (next.state!=='failed' || bus.releaseCancelled(dispatch)) return stop;
    const recovered=await reconcile(next,dispatch);
    if (recovered) return recovered;
    if (deployState.reconciliationNeed(next).length) return {ok:false,why:'后继轮存在外部结果，保留待核对'};
    st=next;
  }
  return {ok:false,why:'已到原任务三个发版轮的上限'};
}

function retainedReleaseRoot(st, runGit = cp.spawnSync) {
  const fail = why => ({ ok: false, why });
  if (!st.snapshotIso || !/^[a-f0-9]{40}$/i.test(st.shipReadHead || '') || !st.shipReadRoot) return fail('同轮快照或服务端凭据不完整');
  let frozen;
  try { frozen = fs.realpathSync(st.shipReadRoot); }
  catch (_) { return fail('同轮快照已不可读'); }
  const worktrees = runGit('git', ['worktree', 'list', '--porcelain', '-z'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (worktrees.status !== 0) return fail('无法核实本仓快照归属');
  const listed = String(worktrees.stdout || '').split('\0').some(function (entry, index, all) {
    if (!entry.startsWith('worktree ') || all[index + 1] !== 'HEAD ' + st.shipReadHead) return false;
    try { return fs.realpathSync(entry.slice('worktree '.length)) === frozen; } catch (_) { return false; }
  });
  if (!listed || frozen === fs.realpathSync(ROOT)) return fail('可用目录不属于本轮冻结提交');
  return { ok: true, frozen };
}

async function retryPendingCleanup(st) {
  const retained = retainedReleaseRoot(st);
  if (!retained.ok) return { schema: 2, status: 'failed', operations: [], why: retained.why };
  require('./lib/tenonrail-oss-env.cjs').fillEnv(process.env);
  const invoke = (args, revision) => new Promise((resolve, reject) => {
    const env = { ...process.env, TENONRAIL_LIVE_ROOT: ROOT };
    if (revision) env.TENONRAIL_PRUNE_EXPECT_LATEST = revision;
    const child = cp.spawn(process.execPath, args, { cwd: retained.frozen, env, windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => {
      const lines = (stdout + stderr).split(/\r?\n/);
      if (code !== 0) reject(new Error('清理命令失败 exit=' + code + '：' + lines.slice(-3).join(' ')));
      else resolve({ status: code, lines, stdout, stderr });
    });
  });
  return require('./prune-ota-oss.cjs').retryCleanup(st, invoke);
}

/* 清理重试成功后才把本轮运行账末行的 prune_ota 从 deferred 改成确认回执；
   未入库的末行可原位收口，已提交历史不改写。 */
function patchCleanupConfirmedRow(st, root = ROOT) {
  const rel = 'docs/plan-exec/发布记录/deploy-runs.jsonl';
  const file = path.join(root, rel);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const head = cp.spawnSync('git', ['show', 'HEAD:' + rel], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (head.status === 0 && head.stdout === raw) {
      return { ok: false, why: '运行账已入库，清理确认需另走入账，不改写已提交历史' };
    }
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const lines = raw.split(eol);
    let index = lines.length - 1;
    while (index >= 0 && lines[index] === '') index--;
    if (index < 0) return { ok: false, why: '运行账为空' };
    const row = JSON.parse(lines[index]);
    if (row.runId !== st.runId || row.ok !== true) return { ok: false, why: '运行账末行不是本轮已发布记录' };
    const step = (row.steps || []).find(item => item.id === 'prune_ota');
    const need = step?.status === 'deferred' || row.cleanup?.status === 'failed'
      || row.effects?.prune_ota?.phase !== 'confirmed';
    if (!need) return { ok: true, changed: false };
    const receipt = st.effects.prune_ota.receipt;
    const updated = {
      ...row,
      steps: (row.steps || []).map(item => item.id === 'prune_ota'
        ? { id: 'prune_ota', ms: item.ms || 0, status: 'ok' } : item),
      cleanup: receipt,
      effects: { ...(row.effects || {}), prune_ota: st.effects.prune_ota },
    };
    lines[index] = JSON.stringify(updated);
    fs.writeFileSync(file, lines.join(eol), 'utf8');
    return { ok: true, changed: true };
  } catch (error) {
    return { ok: false, why: '清理确认运行账收口失败：' + error.message };
  }
}

function makeReadbackSmokeTree(sha) {
  const snapshots = require('./lib/tenonrail-ship-read-snapshot.cjs');
  const slot = 'recover-smoke-' + process.pid + '-' + require('node:crypto').randomBytes(4).toString('hex');
  const made = snapshots.materialize({ root: ROOT, sha, runId: slot });
  if (!made.ok) return made;
  return { ok: true, wt: made.wt, close: () => snapshots.teardown({ root: ROOT, wt: made.wt }) };
}

function verifyRecoveredRelease(st, expected, runGit = cp.spawnSync, runNode = cp.spawnSync, makeSmokeTree = makeReadbackSmokeTree) {
  const fail = why => ({ ok: false, why });
  const checkedRoot = retainedReleaseRoot(st, runGit);
  if (!checkedRoot.ok) return checkedRoot;
  if (!expected || !/^\d{1,16}$/.test(expected.revision || '') || !/^[a-f0-9]{64}$/i.test(expected.packageSha256 || '')) {
    return fail('服务端凭据不完整');
  }
  const { frozen } = checkedRoot;
  const env = { ...process.env, TENONRAIL_LIVE_ROOT: ROOT, TENONRAIL_EXPECT_LATEST_REVISION: expected.revision };
  require('./lib/tenonrail-oss-env.cjs').fillEnv(env);
  const apk = st.effects?.apk_upload?.receipt || deployState.inheritedApkReceipt(st);
  if (st.steps?.some(step => step.id === 'apk_upload') || st.requireInheritedApk) {
    if (!apk || !/^[a-f0-9]{64}$/.test(apk.sha256 || '') || !(apk.bytes > 0)) return fail('本轮缺 APK 上传回执');
    env.TENONRAIL_EXPECT_APK_SHA256 = apk.sha256;
    env.TENONRAIL_EXPECT_APK_BYTES = String(apk.bytes);
  }
  const opt = { cwd: frozen, env, encoding: 'utf8', timeout: 600000, maxBuffer: 16 * 1024 * 1024 };
  const primary = runNode(process.execPath, ['scripts/verify-native-app-server.cjs'], opt);
  function detail(result) {
    const redact = require('./lib/tenonrail-redact.cjs').redact;
    const errors = (String(result.stdout || '') + '\n' + String(result.stderr || '')).split(/\r?\n/)
      .filter(line => /\[FAIL\]|Error:|suite FAIL/.test(line));
    return errors.length ? redact(errors.slice(0, 3).join(' | ')).slice(0, 500)
      : String(result.error || '退码 ' + result.status);
  }
  if (primary.status !== 0) return fail('原快照线上校验失败：' + detail(primary));
  const line = /^\[OK\] latest 腿已上线 rev=(\d+) sha256-match=true\b/m.exec(String(primary.stdout || ''));
  if (!line || line[1] !== expected.revision) return fail('缺本轮实际线上逐文件摘要回执');
  const apkLine = /^\[OK\] 本轮官方 APK 两路读回 sha256=([a-f0-9]{64}) bytes=(\d+)\s*$/m.exec(String(primary.stdout || ''));
  if (apk && (!apkLine || apkLine[1] !== apk.sha256 || Number(apkLine[2]) !== apk.bytes)) return fail('本轮两条 APK 下载通道缺相符字节凭据');
  // 新版本的引用集必须重新读取。只把本轮派生账写入一次性同 SHA 验证树，保留原冻结与 ZIP。
  const smokeTree = makeSmokeTree(st.shipReadHead);
  if (!smokeTree.ok) return fail('无法准备同轮远端烟测树：' + smokeTree.why);
  try {
    const smokeOpts = { ...opt, cwd: smokeTree.wt };
    const refresh = runNode(process.execPath, ['scripts/tenonrail-ota-keepset-refresh.cjs', '--write'], smokeOpts);
    if (refresh.status !== 0) return fail('同轮 OSS 引用集无法取证：' + detail(refresh));
    const smoke = runNode(process.execPath, ['regression/run.cjs', 'remote', '--timeout=120000'], smokeOpts);
    if (smoke.status !== 0) return fail('原快照远端烟测失败：' + detail(smoke));
  } finally {
    const clean = smokeTree.close();
    if (!clean.ok) log('一次性验收树待清理：' + clean.why);
  }
  return { ok: true, checked: true, revision: line[1], packageSha256: expected.packageSha256,
    snapshotHead: st.shipReadHead, ...(apk ? { apkSha256: apk.sha256, apkBytes: apk.bytes } : {}) };
}

function retainedUploadIntent(st, runId) {
  const fail = why => ({ ok: false, why });
  const effect = st?.effects?.upload_fast;
  const request = effect?.request;
  if (!st || st.runId !== runId || !['failed', 'running'].includes(st.state)
      || (st.state === 'running' && deployState.pidMayBeAlive(Number(st.pid || 0)))
      || !['store', 'ota_fast', 'web_fast'].includes(st.preset) || !['started', 'uncertain', 'confirmed'].includes(effect?.phase)
      || !request || !/^[a-f0-9]{64}$/.test(request.sha256) || !/^\d{1,16}$/.test(request.revision)) {
    return fail('当前没有可核的同轮待补站点发布');
  }
  const web = st.preset === 'web_fast';
  if (web && (st.effects.apk_upload || st.effects.publish_ota)) return fail('纯站点轮含 APK 或热更效果，须先核对');
  const needed = web ? ['preflight','qa_local','deploy_pack']
    : ['preflight', 'ship_ready', 'qa_local', 'assert_oss_apk', 'publish_ota', 'deploy_pack'];
  if (st.preset === 'store') needed.push('apk_build', 'apk_upload');
  if (!needed.every(id => st.steps.some(step => step.id === id && step.status === 'ok'))
      || (!web && (st.effects?.publish_ota?.phase !== 'confirmed'
        || st.effects.publish_ota.receipt?.revision !== request.revision))) return fail('前序发布步骤尚未确证');
  if (effect.phase === 'confirmed' && (effect.receipt?.packageSha256 !== request.sha256
      || effect.receipt?.revision !== request.revision)) return fail('站点写入回执与原轮身份不符');
  return { ok: true, request };
}

function backupSiteRevision(st, history, recoveries) {
  const before = Date.parse(st.startedAt);
  if (!Number.isFinite(before)) return '';
  const rows = history.filter(row => row.ok).map(row => ({ at: row.at, revision: row.shipIdentity?.onlineRevision }))
    .concat(recoveries.filter(row => row.status === 'archived').map(row => ({ at: row.at, revision: row.revision })));
  return rows.filter(row => Date.parse(row.at) < before && /^\d{1,16}$/.test(row.revision || ''))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).at(0)?.revision || '';
}

async function recoverSiteTransport(request, baseline, io) {
  let observed;
  try { observed = await io.inspect(request); }
  catch (error) {
    if (!io.legacyPreSend) return { ok: false, why: '站点读回不可用，保留原轮：' + error.message };
    observed = { phase: 'unconfirmed' };
  }
  const matches = item => item?.phase === 'active' && item.success === true
    && item.package_sha256 === request.sha256 && String(item.revision) === request.revision;
  if (matches(observed)) return { ok: true, observed, sent: false };
  const originalPending = observed?.phase === 'pending' && observed.package_sha256 === request.sha256
    && String(observed.revision) === request.revision;
  if (observed?.phase !== 'unconfirmed' && !originalPending) {
    return { ok: false, why: '站点返回需核对状态：' + (observed?.phase || '缺凭据') };
  }
  if (io.requirePackageIdentity && !originalPending) {
    return {ok:false,why:'纯站点发布须核对原包身份，同修订号不能证明站点包仍相同'};
  }
  if (io.retryByIdentity!==true) {
    return {ok:false,why:'未确认原包且目标未登记按包恢复能力，只保留原轮待核'};
  }
  if (!originalPending && (!/^\d{1,16}$/.test(baseline) || await io.current() !== baseline)) {
    return { ok: false, why: '当前线上已离开原轮之前最后成功修订，保留已生效版本' };
  }
  let sendingError;
  try { await io.send(request); } catch (error) { sendingError = error; }
  try { observed = await io.inspect(request); }
  catch (error) {
    return { ok: false, why: '发送后无法读回同轮站点实物：' + (sendingError || error).message };
  }
  if (matches(observed)) return { ok: true, observed, sent: true };
  if (sendingError?.code === 'SITE_DEPLOY_IDENTITY') return { ok: false, why: sendingError.message };
  return { ok: false, why: '发送后站点尚未确认本轮包：' + (observed?.phase || '缺凭据') };
}

function readRunRows(file) {
  try {
    return fs.readFileSync(file, 'utf8').trim().split(/\r?\n/)
      .map(line => { try { return JSON.parse(line); } catch (_) { return null; } }).filter(Boolean);
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

function recoveredShipIdentity(state, proof) {
  const revision = id => {
    const effect = state?.effects?.[id];
    return effect?.phase === 'confirmed' && effect.receipt?.revision != null
      ? String(effect.receipt.revision) : '';
  };
  return {
    snapshotHead: String(proof?.snapshotHead || ''),
    revision: String(state?.rev || proof?.revision || ''),
    apkSha256: state.preset==='web_fast' ? '' : String(proof?.apkSha256 || 'pending:线上 APK 读回缺证'),
    otaRevision: state.preset==='web_fast' ? '' : revision('publish_ota') || 'pending:OTA 回执缺证',
    nativeRevision: revision('upload_fast') || 'pending:服务端回执缺证',
    onlineRevision: revision('verify') || 'pending:线上读回缺证',
    source: 'recovery-phase-receipts',
  };
}

function recoveryIdentityDisposition(existing, identity) {
  if (!existing) return 'new';
  if (!existing.shipIdentity) return 'amend';
  const fields = ['snapshotHead', 'apkSha256', 'otaRevision', 'nativeRevision', 'onlineRevision'];
  return fields.every(key => existing.shipIdentity[key] === identity[key]) ? 'reuse' : 'conflict';
}

function recoveredStoreProof(state, runId) {
  if (!state || state.runId !== runId || state.state !== 'failed'
      || !['store', 'ota_fast', 'web_fast'].includes(state.preset)) return null;
  const web = state.preset === 'web_fast';
  if (web && !retainedUploadIntent(state,runId).ok) return null;
  const upload = state.effects?.upload_fast;
  const verify = state.effects?.verify;
  const base = upload?.receipt;
  const proof = verify?.receipt;
  const apk = state.effects?.apk_upload?.receipt || deployState.inheritedApkReceipt(state);
  const ota = state.effects?.publish_ota;
  const samePackage = base?.recovered === true
    || (upload?.request?.sha256 === base?.packageSha256 && upload?.request?.revision === base?.revision);
  if (upload?.phase !== 'confirmed' || !samePackage || verify?.phase !== 'confirmed'
      || (!web && (ota?.phase !== 'confirmed' || String(ota.receipt?.revision || '') !== String(proof?.revision || '')))
      || proof?.checked !== true || proof?.snapshotHead !== state.shipReadHead || proof?.revision !== base.revision
      || !/^\d{1,16}$/.test(proof.revision || '') || proof?.packageSha256 !== base.packageSha256
      || !/^[a-f0-9]{64}$/.test(base.packageSha256 || '')) return null;
  if ((state.preset === 'store' || state.requireInheritedApk) && (!apk || proof.apkSha256 !== apk.sha256 || !/^[a-f0-9]{64}$/.test(apk.sha256 || '')
      || proof.apkBytes !== apk.bytes || !(apk.bytes > 0))) return null;
  return proof;
}

// A failed external step is appended by recordRun but cannot enter the
// no-external-failure intake. Persist its exact row with the verified recovery.
function sealRecoveredBook(current) {
  const dir='docs/plan-exec/发布记录/', rel=dir+'deploy-recovered.jsonl', runs=dir+'deploy-runs.jsonl';
  const producer=require('./tenonrail-island-onboard.cjs');
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const reject=why=>({ok:false,why});
  const parse=text=>text.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
  const git=(...args)=>producer.gitAt(ROOT,args,null,'utf8');
  try {
    const file=path.join(ROOT,rel);
    if (!fs.existsSync(file)) return current ? reject('本轮恢复账缺失') : {ok:true};
    if (!current && producer.atHead(ROOT,file,fs.readFileSync(file,'utf8'))) return {ok:true};
    const state=current || deployState.readState({strict:true});
    const proof=state && recoveredStoreProof(state,state.runId);
    const archived=proof && deployState.archivedRecovery(state);
    if (!archived) return reject('原轮外部读回或归档未完成，仅可继续同轮核验');
    const bytes=name=>{
      const pathName=path.join(ROOT,name), raw=fs.readFileSync(pathName,'utf8');
      const old=git('show','HEAD:'+name), body=raw.replace(/\r\n/g,'\n');
      if (old.status!==0 || (old.stdout && !old.stdout.endsWith('\n')) || !body.startsWith(old.stdout)
          || !body.endsWith('\n') || git('diff','--cached','--quiet','HEAD','--',name).status!==0) {
        throw Error('已有账行或暂存面改变 '+name);
      }
      return {name,pathName,raw,original:old.stdout,rows:parse(body),added:parse(body.slice(old.stdout.length))};
    };
    const original=bytes(runs), back=bytes(rel);
    const sameRound=row=>row.runId===state.runId;
    const matches=original.rows.filter(sameRound);
    if (matches.length!==1 || original.added.some(row=>!sameRound(row))
        || original.rows.at(-1)?.runId!==state.runId) return reject('外发失败原轮非唯一末行或混入其他轮');
    const origin=matches[0], dispatch=bus.inspect();
    const plans=dispatch.rows.filter(r=>r.kind==='planned' && r.intentId==='release' && r.runId===state.consoleRunId);
    const plan=plans[0];
    if (dispatch.readError || dispatch.damagedLines.length || plans.length!==1 || !plan?.taskId
        || plan.project!==require('./lib/tenonrail-project-config.cjs').project().project
        || (state.taskId && plan.taskId!==state.taskId) || (state.project && plan.project!==state.project)
        || state.consoleRunId!==origin.consoleRunId || state.shipProductHead!==archived.productHead
        || origin.ok!==false || !Array.isArray(origin.steps) || !origin.steps.some(s=>s.id==='qa_local' && s.status==='ok')
        || !Array.isArray(state.steps) || archived.preset!==state.preset || !bus.durableRecovery(origin,archived,plan)
        || JSON.stringify(state.steps.map(s=>({id:s.id,status:s.status})))!==JSON.stringify(archived.verifiedSteps)
        || recoveryIdentityDisposition(archived,recoveredShipIdentity(state,proof))!=='reuse') {
      return reject('恢复账与原派发、双仓、步骤或实物不符');
    }
    const fx=origin.effects || {}, upload=fx.upload_fast;
    const bound=receipt=>receipt?.sha256===proof.apkSha256 && receipt.bytes===proof.apkBytes && receipt.bytes>0;
    const ota=fx.publish_ota?.receipt;
    if ((upload?.request && (upload.request.sha256!==proof.packageSha256 || upload.request.revision!==proof.revision))
        || (upload?.receipt && (upload.receipt.packageSha256!==proof.packageSha256 || upload.receipt.revision!==proof.revision))
        || (ota?.revision && String(ota.revision)!==proof.revision)
        || (!upload?.request && !upload?.receipt && !fx.publish_ota?.request && !fx.apk_upload?.request)) {
      return reject('原轮传输请求或回执与恢复包不一致');
    }
    if (state.preset==='web_fast') {
      if (!upload?.request || fx.publish_ota || fx.apk_upload || archived.apkSha256) return reject('网页恢复混入客户端制品');
    } else if (!/^[a-f0-9]{64}$/.test(proof.apkSha256 || '') || !Number.isSafeInteger(proof.apkBytes)
        || (state.preset==='store'
          ? !(bound(fx.apk_upload?.receipt) || fx.apk_upload?.request?.targets?.some(t=>t.key==='oss:official' && bound(t)))
          : (!!fx.apk_upload || !bound(deployState.inheritedApkReceipt(origin))))) {
      return reject('本轮 APK 实物与恢复读回不一致');
    }
    const added=back.added;
    const sameProof=row=>sameRound(row) && row.originalSnapshot===state.shipReadHead && row.revision===proof.revision
      && row.packageSha256===proof.packageSha256 && row.apkSha256===proof.apkSha256 && row.apkBytes===proof.apkBytes
      && row.shipIdentity?.snapshotHead===state.shipReadHead && row.shipIdentity.revision===proof.revision;
    if (!sameProof(archived) || (added.length && (added.length>2 || JSON.stringify(added.at(-1))!==JSON.stringify(archived)
        || !added.every(sameProof) || (added.length===2 && added[0].status!=='externally-verified')))) {
      return reject('恢复账追加段不是本轮的核对和归档');
    }
    const pending=[original,back].filter(x=>x.added.length);
    const unchanged=x=>fs.readFileSync(x.pathName,'utf8')===x.raw && producer.atHead(ROOT,x.pathName,x.original);
    if (![original,back].every(unchanged)) return reject('核对期间双账已变化');
    const ledger=require('./lib/tenonrail-machine-ledger.cjs');
    for (const x of pending) {
      const note=ledger.record(ROOT,'apply',x.name,{machine:'deploy-orchestrator',why:'deploy-orchestrator',runId:state.runId});
      if (note?.hash!==ledger.hashOfText(x.raw)) return reject('双账的产生端凭据与字节不符');
    }
    if (pending.length) {
      if (![original,back].every(unchanged) || git('diff','--cached','--quiet','HEAD','--',runs,rel).status!==0) {
        return reject('入库前双账或暂存面已变化');
      }
      producer.runProducerIntake(ROOT,pending.map(x=>x.name));
    }
    return [original,back].every(x=>producer.atHead(ROOT,x.pathName,x.raw) && fs.readFileSync(x.pathName,'utf8')===x.raw)
      ? {ok:true} : reject('本轮原账与恢复账尚未同时入库');
  } catch (error) { return reject('双账核验中止 '+error.message); }
}

async function archiveRecoveredStore(state, runId, dir) {
  const proof = recoveredStoreProof(state, runId);
  if (!proof) return { ok: false, why: '缺同轮完整线上恢复凭据' };
  const book = path.join(dir, 'deploy-recovered.jsonl');
  const commit = entry=>{
    const sealed=sealRecoveredBook(state);
    if (!sealed.ok) return sealed;
    const result={ok:true,state:state.state,recovery:entry};
    const bus=require('./lib/tenonrail-console-bus.cjs');
    const current=bus.runStatus(state.consoleRunId);
    if (current.outcome?.state!=='settlement-pending') {
      return current.outcome?.state==='completed' && current.outcome.roundId===runId && current.outcome.onlineRevision===entry.revision
        ? result : {...result,ok:false,why:'双账读回未能确认本轮结果，保留现场'};
    }
    // The successor reached the remote before interruption. Settle against
    // the committed recovery book without launching the external job again.
    result.closedRepairs=require('./tenonrail-evolution-rhythm.cjs').settleVerifiedRounds(state);
    const after=bus.runStatus(state.consoleRunId).outcome;
    if (after?.state!=='completed' || after.roundId!==runId || after.onlineRevision!==entry.revision) {
      return {...result,ok:false,why:after?.why || '外部回执已核对，修复交接待核销',unsettled:after?.needs};
    }
    return result;
  };
  const archived = readRunRows(book).findLast(row => row.runId === runId && row.status === 'archived'
    && row.originalSnapshot === proof.snapshotHead && row.packageSha256 === proof.packageSha256);
  const shipIdentity = recoveredShipIdentity(state, proof);
  const identityDisposition = recoveryIdentityDisposition(archived, shipIdentity);
  const dispatch = require('./lib/tenonrail-console-bus.cjs').inspect();
  const admitted = dispatch.rows.find(row => row.kind === 'planned' && row.intentId === 'release'
    && row.runId === state.consoleRunId && row.project === require('./lib/tenonrail-project-config.cjs').project().project);
  if (dispatch.readError || dispatch.damagedLines.length || !admitted?.taskId
      || !/^[a-f0-9]{40}$/.test(state.shipProductHead || '')) {
    return { ok: false, why: '缺原项目、原任务和产品冻结身份，保留线上恢复凭据' };
  }
  const binding = { consoleRunId: state.consoleRunId, project: admitted.project, taskId: admitted.taskId,
    productHead: state.shipProductHead, verifiedSteps: state.steps.map(step => ({ id: step.id, status: step.status })) };
  if (identityDisposition === 'reuse') {
    const persisted = ['consoleRunId', 'project', 'taskId', 'productHead', 'verifiedSteps']
      .every(key => JSON.stringify(archived[key]) === JSON.stringify(binding[key]));
    if (persisted) return commit(archived);
    const oldBinding = ['consoleRunId', 'project', 'taskId', 'productHead']
      .some(key => archived[key] && archived[key] !== binding[key]);
    if (oldBinding) return { ok: false, why: '恢复归档已有冲突的项目或任务身份' };
    const entry = { ...archived, ...binding };
    fs.appendFileSync(book, JSON.stringify(entry) + '\n', { encoding: 'utf8', flush: true });
    return commit(entry);
  }
  if (identityDisposition === 'conflict') return { ok: false, why: '恢复归档已有冲突的五值身份，保留原账' };
  if ((await currentLatestRevision()) !== proof.revision) {
    return { ok: false, why: '当前站点已变化，保留原轮恢复凭据并维持现有主仓基准' };
  }
  const source = retainedReleaseRoot(state);
  if (!source.ok) return source;
  const web = state.preset === 'web_fast';
  const outputs = [];
  if (web) {
    const req = state.effects.upload_fast.request;
    const site = await require('./upload-native-deploy-fast.cjs').inspectDeployedPackage(req);
    if (site?.phase !== 'active' || site.success !== true || site.package_sha256 !== req.sha256 ||
        String(site.revision) !== req.revision) return {ok:false,why:'原轮站点包身份已变化，保留线上回执'};
  } else {
  const verifyTree = path.join(source.frozen, 'app/mobile/native');
  const manifest = JSON.parse(fs.readFileSync(path.join(verifyTree, 'manifest.json'), 'utf8'));
  if (String(manifest.revision) !== proof.revision
      || !require('./mobile-native-ota-index.cjs').verifyManifestAgainstDisk(verifyTree, manifest).ok) {
    return { ok: false, why: '原轮 native 镜像已漂移，保留线上回执' };
  }
    outputs.push('app/mobile/native');
  }
  if (state.preset === 'store') {
    const localApk = path.join(source.frozen, 'dist/app-release.apk');
    const bytes = fs.readFileSync(localApk);
    const apkSha = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== proof.apkBytes || apkSha !== proof.apkSha256
        || !fs.readFileSync(localApk + '.sha256', 'utf8').trim().startsWith(apkSha)) {
      return { ok: false, why: '原轮 APK 归档实物已变，保留线上回执' };
    }
    outputs.push('dist/app-release.apk', 'dist/app-release.apk.sha256');
  }
  const back = outputs.length ? require('./lib/tenonrail-ship-read-snapshot.cjs').syncBack(ROOT,source.frozen,outputs,{runId,head:proof.snapshotHead}) : [];
  if (back.length !== outputs.length || back.some(item => !outputs.includes(item))) {
    return { ok: false, why: '同轮产物回写未完成', outputs: back };
  }
  require('./deploy-orchestrator.cjs').writeShipBase({ ok: true, archiveHead: proof.snapshotHead,
    steps: [{ id: 'verify', status: 'ok' }] }, log, { file: path.join(ROOT, 'regression', 'ship-base.txt') });
  const baseRel = 'regression/ship-base.txt';
  const baseFile = path.join(ROOT,baseRel);
  const producer = require('./tenonrail-island-onboard.cjs');
  const writtenBase = proof.snapshotHead + '\n';
  if (!producer.atHead(ROOT,baseFile,writtenBase)) {
    const intake = producer.runProducerIntake(ROOT,[baseRel]);
    if (!producer.atHead(ROOT,baseFile,writtenBase)) {
      return {ok:false,why:'线上已核验，本轮发版基准待入库：'+(intake.stderr || intake.stdout).trim().slice(-400)};
    }
  }
  const entry = { ...binding, at: new Date().toISOString(), runId, preset:state.preset, originalSnapshot: proof.snapshotHead,
    revision: proof.revision, packageSha256: proof.packageSha256, apkSha256: proof.apkSha256,
    apkBytes: proof.apkBytes, status: 'archived', copied: back, shipIdentity, identityAmendment: identityDisposition === 'amend' };
  fs.appendFileSync(book, JSON.stringify(entry) + '\n', { encoding: 'utf8', flush: true });
  return commit(entry);
}

function releaseBase() {
  return (require('./deploy-local-env.cjs').loadDeployLocalEnv().TENONRAIL_VERIFY_BASE
    || require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase')).replace(/\/+$/, '');
}

async function currentLatestManifest() {
  const observed = await fetch(releaseBase() + '/app/mobile/native/manifest.json', {
    headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20000),
  });
  return observed.status === 200 ? observed.json() : {};
}

async function currentLatestRevision() {
  return String((await currentLatestManifest()).revision || '');
}

async function verifyReleaseSite(state, io = {
  connect: require('./deploy-sftp.cjs').verifySiteSftpAccess,
  inspect: require('./upload-native-deploy-fast.cjs').inspectDeployedPackage,
}) {
  await io.connect();
  const request = state?.effects?.upload_fast?.request;
  if (!request) return;
  try {
    await io.inspect(request, {timeoutMs:15000, attempts:1});
  } catch (cause) {
    const error = new Error('站点解包认证核对失败：' + cause.message, {cause});
    error.code = 'SITE_DEPLOY_IDENTITY';
    throw error;
  }
}

async function resumeRetainedOta(state, runId, baseline) {
  const retained = retainedReleaseRoot(state);
  if (!retained.ok) return retained;
  const request = state.effects.publish_ota.request;
  if (!baseline || Number(request.revision) <= Number(baseline) || await currentLatestRevision() !== baseline) {
    return { ok: false, why: '线上基准已变化或待续修订未前进，保留原轮' };
  }
  require('./lib/tenonrail-oss-env.cjs').fillEnv(process.env);
  const frozen = retained.frozen;
  const ota = await require('./ota-oss-pack.cjs').restoreOtaManifest(path.join(frozen, 'app/mobile/native'), request);
  if (!ota.ok) return { ...ota, why: ota.why || '原轮 OSS 实物仍不完整' };
  if (state.effects.publish_ota.phase !== 'confirmed') {
    const accepted = deployState.acceptOtaReadback(ota, { runId, strict: true });
    if (!accepted.ok) return accepted;
  }
  const options = { cwd: frozen, env: { ...process.env, TENONRAIL_LIVE_ROOT: ROOT, TENONRAIL_FULL_ZIP: '1' },
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 600000 };
  for (const script of ['scripts/deploy-native-app-server.cjs', 'scripts/deploy-pack-zip.cjs']) {
    const built = cp.spawnSync(process.execPath, [script], options);
    if (built.status !== 0) return { ok: false, why: '原轮服务端打包失败：' + script + ' / ' + (built.error?.code || built.status) };
  }
  const file = require('./deploy-paths.cjs').getDeployZipPath(frozen);
  const content = require('./lib/tenonrail-zip.cjs').readZipEntry(file, 'app/mobile/native/manifest.json');
  const bundled = content && JSON.parse(content.toString('utf8'));
  if (!bundled || bundled.revision !== request.revision || bundled.zip_sha256 !== request.zip.sha256
      || bundled.oss_object_prefix !== request.prefix) return { ok: false, why: '本轮站点包缺同轮热更身份' };
  const identity = await require('./upload-native-deploy-fast.cjs').identifyPackage(file, request.revision);
  return deployState.prepareRecoveredSite(identity, { runId, strict: true });
}

function failedBeforeSiteApk(original, dir) {
  const file = path.basename(original?.stdoutFile || '');
  if (!/^deploy-[0-9TZ.-]+\.stdout\.txt$/.test(file)) return false;
  try {
    return /apk upload failed.*mktemp: failed to create directory.*\/\.tenonrail-apk-input\.X{8}.*Permission denied/
      .test(fs.readFileSync(path.join(dir, file), 'utf8'));
  } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function previousSiteApks(request, observations, baseline, archive, readers) {
  const live = await currentLatestManifest();
  const code = Number(live.min_shell_code);
  const oldSha = archive?.shipIdentity?.apkSha256;
  if (String(live.revision) !== baseline || !Number.isSafeInteger(code) || code <= 0 || code >= request.code ||
      !/^[a-f0-9]{64}$/.test(oldSha || '')) throw Error('线上旧包缺已归档身份或原轮线上基准已变化');
  const phases = new Map(observations.map(item => [item.key, item.phase]));
  const oldOss = new Map();
  const base = releaseBase();
  const previous = await Promise.all(request.targets.map(async item => {
    if (item.key.startsWith('oss:')) {
      if (phases.get(item.key) !== 'match') throw Error('原轮 OSS 实物未读回：' + item.key);
      return null;
    }
    const platform = readers.platformSiteApk(item.key);
    const url = item.key === 'site:compat' ? readers.compatApkUrl(base)
      : item.key === 'brand:official' ? readers.brandApkUrl(base)
      : base + '/' + (platform?.file || 'tenonrail.apk');
    if (platform && phases.get(item.key) === 'match') return [item.key, item];
    const head = await fetch(url, {method:'HEAD', headers:{'Cache-Control':'no-cache'}, signal:AbortSignal.timeout(20000)});
    if (head.status !== 200) throw Error('旧包不可读：' + item.key);
    const bytes = Number(head.headers.get('content-length'));
    if (!Number.isSafeInteger(bytes) || bytes <= 0) throw Error('旧包长度无效：' + item.key);
    const actual = await readers.readApkBytes(url, bytes);
    const vendor = platform?.oss.split(':')[1];
    if (vendor && vendor !== 'official' && !oldOss.has(vendor)) {
      oldOss.set(vendor, readers.readOssApkBytes(bytes, code, vendor));
    }
    const expected = vendor && vendor !== 'official' ? await oldOss.get(vendor) : {sha256:oldSha, bytes};
    if (actual.sha256 !== expected.sha256 || actual.bytes !== expected.bytes) throw Error('旧包与上次已发实物不同：' + item.key);
    return [item.key, {...actual, code}];
  }));
  return new Map(previous.filter(Boolean));
}

async function finishRetainedApk(state, runId, baseline, original, dir, lastPublished) {
  const apk = state?.effects?.apk_upload;
  const request = apk?.request;
  if (state?.runId !== runId || !['failed','running'].includes(state.state) ||
      (state.state === 'running' && deployState.pidMayBeAlive(Number(state.pid || 0))) ||
      !['started','uncertain'].includes(apk?.phase) ||
      !request?.targets?.some(item => item.key === 'site:compat')) return null;
  const retained = retainedReleaseRoot(state);
  if (!retained.ok) return retained;
  const base = require('./deploy-local-env.cjs').loadDeployLocalEnv().TENONRAIL_VERIFY_BASE;
  require('./lib/tenonrail-oss-env.cjs').fillEnv(process.env);
  const readers = require('./upload-tenonrail-apk-oss.cjs');
  const inspect = original => readers.inspectUploadIdentity(original, {base});
  const checkBaseline = async () => {
    if (!baseline || await currentLatestRevision() !== baseline) {
      throw Error('线上已离开原轮之前的修订，保留现有 APK 下载地址');
    }
  };
  let recovered = await readers.recoverMissingSiteApks(request,{
    inspect,
    fill: async target => {
      await checkBaseline();
      const script='scripts/upload-tenonrail-apk-ftp.cjs';
      const scope=[target.key,String(request.code),target.sha256];
      const grant=require('./lib/tenonrail-deploy-entry-guard.cjs').artifactEnv(script,retained.frozen,runId,'retained',scope);
      return require('./upload-tenonrail-apk-ftp.cjs').restoreRetainedSiteApk(retained.frozen,request,target.key,grant);
    },
  });
  if (!recovered.ok && recovered.observations && failedBeforeSiteApk(original, dir)) {
    try {
      const previous = await previousSiteApks(request, recovered.observations, baseline, lastPublished, readers);
      const target = request.targets.find(item => item.key === 'site:official');
      const scope = ['site:release', String(request.code), target.sha256, previous.get(target.key).sha256];
      const script = 'scripts/upload-tenonrail-apk-ftp.cjs';
      const grant = require('./lib/tenonrail-deploy-entry-guard.cjs').artifactEnv(script, retained.frozen, runId, 'retained', scope);
      await require('./upload-tenonrail-apk-ftp.cjs').restoreRetainedSiteRelease(retained.frozen, request, previous, grant, checkBaseline);
      recovered = await readers.recoverMissingSiteApks(request, {inspect, fill: () => {
        throw Error('站点续传后仍缺 APK，保留原轮');
      }});
    } catch (error) { return {...recovered, why:'原轮站点续传失败：' + error.message}; }
  }
  return recovered.ok ? deployState.acceptApkReadback(recovered.observations,{runId,strict:true}) : recovered;
}

async function prepareRetainedOtaInputs(frozen, request, published) {
  const apk = request?.targets?.find(item => item.key === 'oss:official');
  if (!apk || !/^[a-f0-9]{64}$/.test(apk.sha256 || '') ||
      !Number.isSafeInteger(apk.bytes) || apk.bytes <= 0 || !Number.isSafeInteger(request.code)) {
    throw Error('原轮缺已核对的官方 APK 身份');
  }
  const apkFile = path.join(frozen,'dist','app-release.apk');
  const hash = require('node:crypto').createHash('sha256');
  let bytes = 0;
  for await (const data of fs.createReadStream(apkFile)) { hash.update(data); bytes += data.length; }
  if (bytes !== apk.bytes || hash.digest('hex') !== apk.sha256) throw Error('冻结 APK 与原轮已核实的摘要不同');
  const zip = require('./lib/tenonrail-zip.cjs');
  const apkIndex = zip.readZipEntry(apkFile,'assets/public/app/tenonrail/asset-index.json');
  const folder = path.join(frozen,'app','mobile','native');
  const file = path.join(folder,'manifest.json');
  if (!apkIndex || !apkIndex.equals(fs.readFileSync(path.join(folder,'asset-index.json')))) {
    throw Error('APK 与冻结 OTA 的页面索引不同');
  }
  const index = JSON.parse(apkIndex.toString('utf8'));
  const manifest = JSON.parse(fs.readFileSync(file,'utf8'));
  const paths = Array.isArray(manifest.files) ? manifest.files.map(item=>item?.path) : [];
  if (!/^[a-f0-9]{16,64}$/.test(manifest.build_id || '') || manifest.build_id !== index.build_id ||
      !/^\d{10}$/.test(String(manifest.revision || '')) || String(manifest.revision) !== String(index.revision) ||
      !/^\d{1,16}$/.test(published || '') || Number(manifest.revision) <= Number(published) ||
      Number(manifest.min_shell_code) !== request.code ||
      !paths.includes('asset-index.json') || manifest.file_count !== paths.length || new Set(paths).size !== paths.length ||
      paths.some(rel=>typeof rel !== 'string' || !rel || zip.normalizeEntryName(rel)!==rel)) {
    throw Error('原轮 APK 与冻结 OTA 缺相同构建身份，或原轮修订没有领先线上基准');
  }
  require('./mobile-native-ota-index.cjs').assertManifestMatchesDisk(folder,manifest,'原轮 APK 恢复');
  // ZIP 包含原始清单。移去上次准备的外部地址和 ZIP 自身摘要，重试保持原包哈希。
  for (const key of ['zip_url','zip_sha256','zip_bytes','oss_object_prefix','bundle_base_oss','zip_url_oss']) delete manifest[key];
  deployState.writeState(manifest,{file});
  const ota = require('./ota-oss-pack.cjs');
  ota.prepareOtaPackage(folder,manifest,'latest');
  deployState.writeState(manifest,{file});
  return ota.uploadIntent(manifest);
}

function retainedOtaGuardRefused(original, dir) {
  const name = path.basename(original?.stdoutFile || '');
  if (!/^deploy-[0-9TZ.-]+\.stdout\.txt$/.test(name)) return false;
  if (!original.steps?.some(step=>step.id==='publish_ota' && step.status==='error')) return false;
  try {
    const body = fs.readFileSync(path.join(dir,name),'utf8');
    const children = [...body.matchAll(/^\[tenonrail\] > node .*[\\/]publish-mobile-native-ota\.cjs[^\r\n]*$/gm)];
    if (children.length!==1) return false;
    const start = children[0].index + children[0][0].length;
    // Old runs ended the child trace with an operator hint. New runs use a stable line.
    // A duplicate or misplaced boundary cannot prove that the upload was never attempted.
    const markers=[...body.matchAll(/^\[tenonrail\] (?:step-error=publish_ota|下一步（定位）：node scripts\/publish-mobile-native-ota\.cjs --skip-export)\r?$/gm)];
    if (markers.length!==1) return false;
    const end=markers[0].index;
    const execution = end>start && body.slice(start,end);
    return !!execution && /\[发版守卫\] 工作区有 \d+ 件\*\*未提交的产品改动\*\*，禁止发版/u.test(execution)
      && !/^\[tenonrail\] publish-mobile-native-ota\r?$/m.test(body.slice(start));
  } catch (error) { if (error.code==='ENOENT') return false; throw error; }
}
async function prepareFirstRetainedOta(state, runId, baseline, otaGuardRefused) {
  const retained = retainedReleaseRoot(state);
  if (!retained.ok) return retained;
  if (!baseline || await currentLatestRevision() !== baseline) {
    return {ok:false,why:'线上已经离开原轮之前的修订，保留 APK 与冻结实物'};
  }
  const request = await prepareRetainedOtaInputs(retained.frozen,state.effects.apk_upload.request,baseline);
  return deployState.prepareRecoveredOta(request,{runId,strict:true,otaGuardRefused});
}

// 旧网页轮会携带新 native 清单但没有 publish_ota。仅原派发补齐同号、缺失的站点副本。
// 不覆盖已有包。只补当前清单缺少的包引用，不动 OSS、稳定通道或 APK，仍走原复验。
async function completeWebZip(state,original,frozen) {
  const request = state.effects.upload_fast.request;
  if (state.preset!=='web_fast' || state.effects.upload_fast.phase!=='confirmed' ||
      !state.steps.some(step=>step.id==='verify' && step.status==='error')) return;
  const revision = request.revision;
  const folder = path.join(frozen,'app/mobile/native');
  const manifest = JSON.parse(fs.readFileSync(path.join(folder,'manifest.json'),'utf8'));
  if (manifest.zip_sha256 || manifest.zip_url || manifest.zip_url_oss) return;
  if (!original || original.runId!==state.runId || original.consoleRunId!==state.consoleRunId ||
      original.taskId!==state.taskId || original.project!==state.project || state.project!=='tenonrail' ||
      original.shipIdentity?.snapshotHead!==state.shipReadHead || original.shipIdentity.productHead!==state.shipProductHead ||
      original.effects?.upload_fast?.receipt?.packageSha256!==request.sha256 || String(manifest.revision)!==revision)
    throw Error('原轮网页包与快照不一致');
  const base = releaseBase();
  if (base!==require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase').replace(/\/+$/,'')) throw Error('站点地址不符');
  const rel = 'app/mobile/native/'+revision+'.zip';
  const inspect = await fetch(base+'/'+rel,{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(20000)});
  if (![200,404].includes(inspect.status)) throw Error('站点同号包状态未知，保留原件');
  const receipt = await require('./upload-native-deploy-fast.cjs').inspectDeployedPackage(request);
  if (receipt?.phase!=='active' || receipt.success!==true || receipt.package_sha256!==request.sha256 ||
      String(receipt.revision)!==revision) throw Error('站点未确认本轮部署包，拒绝补件');
  const equal = require('node:util').isDeepStrictEqual;
  const checkActive = async ()=>{
    if (require('./lib/tenonrail-console-bus.cjs').releaseCancelled(state.consoleRunId) ||
        !equal(manifest,await currentLatestManifest()))
      throw Error('原任务取消或公开清单已变化，停止补件');
  };
  require('./mobile-native-ota-index.cjs').assertManifestMatchesDisk(folder,manifest,'原轮网页副本');
  const site = require('./deploy-sftp.cjs');
  const env = site.loadSiteDeployEnv();
  const remote = site.remoteForFtpRel(env,rel);
  const nonce = require('node:crypto').randomUUID();
  const tmp = remote+'.'+nonce+'.tmp';
  const local = path.join(require('node:os').tmpdir(),'web-archive-'+nonce+'.zip');
  try {
    const packed = require('./ota-oss-pack.cjs').writeOtaZip(folder,manifest,local);
    const updated = {...manifest,zip_url:base+'/'+rel,zip_sha256:packed.sha256,zip_bytes:packed.bytes};
    if (inspect.status===200 && equal(updated,await currentLatestManifest())) return;
    await checkActive();
    await site.withSftp(env,async sftp=>{
      const op = key=>require('node:util').promisify(sftp[key].bind(sftp));
      if (inspect.status===404) {
        try {
          await op('lstat')(remote);
          throw Error('站点已有同号文件，拒绝覆盖');
        } catch (error) { if (error.code!==2) throw error; }
        await site.sftpPut(sftp,local,tmp);
        try {
          const bytes = await op('readFile')(tmp);
          if (bytes.length!==packed.bytes || require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==packed.sha256)
            throw Error('暂存的同号包与冻结产物不一致');
          await checkActive();
          await op('ext_openssh_hardlink')(tmp,remote);
        } finally { await op('unlink')(tmp); }
      }
      const readback = await fetch(updated.zip_url,{redirect:'error',signal:AbortSignal.timeout(90000)});
      if (readback.status!==200 || Number(readback.headers.get('content-length'))!==packed.bytes ||
          require('node:crypto').createHash('sha256').update(Buffer.from(await readback.arrayBuffer())).digest('hex')!==packed.sha256)
        throw Error('同号包实际下载与原轮冻结产物不符，不更新清单');
      const target = site.remoteForFtpRel(env,'app/mobile/native/manifest.json');
      const staged = target+'.'+nonce+'.tmp';
      const next = Buffer.from(JSON.stringify(updated,null,2)+'\n');
      await op('writeFile')(staged,next,{flag:'wx',mode:0o644});
      try {
        if (!(await op('readFile')(staged)).equals(next)) throw Error('清单暂存不符');
        await checkActive();
        if (!(await op('lstat')(target)).isFile() || !equal(JSON.parse(await op('readFile')(target)),manifest))
          throw Error('远端清单已变化，保留原件');
        await op('ext_openssh_rename')(staged,target);
      } catch (error) {
        await op('unlink')(staged).catch(()=>{});
        throw error;
      }
    });
    if (!equal(updated,await currentLatestManifest())) throw Error('清单更新后公开地址待核对');
    log('原轮补齐站点 '+rel+' bytes='+packed.bytes+' sha256='+packed.sha256);
  } finally { if (fs.existsSync(local)) fs.unlinkSync(local); }
}

async function finishRetainedStore(runId) {
  let state = deployState.readState({ strict: true });
  const dir = path.join(ROOT, 'docs', 'plan-exec', '发布记录');
  if (recoveredStoreProof(state, runId)) return archiveRecoveredStore(state, runId, dir);
  const rows = readRunRows(path.join(dir, 'deploy-runs.jsonl'));
  const original = rows.findLast(row => row.runId === runId && row.consoleRunId === state?.consoleRunId);
  const archives = readRunRows(path.join(dir, 'deploy-recovered.jsonl'));
  const baseline = state ? backupSiteRevision(state, rows, archives) : '';
  const site = state?.effects?.upload_fast;
  if (state?.runId === runId && state.state === 'failed' && !site?.request && site?.phase !== 'confirmed'
      && (state.effects?.apk_upload?.request || state.effects?.publish_ota?.request)) {
    try { await require('./deploy-sftp.cjs').verifySiteSftpAccess(); }
    catch (error) {
      if (error.code !== 'SITE_DEPLOY_IDENTITY') throw error;
      return { ok: false, why: error.message };
    }
  }
  const lastPublished = rows.findLast(row => row.ok && row.shipIdentity?.onlineRevision === baseline)
    || archives.findLast(row => row.status === 'archived' && row.revision === baseline);
  const apkRecovered = await finishRetainedApk(state, runId, baseline, original, dir, lastPublished);
  if (apkRecovered && !apkRecovered.ok) return apkRecovered;
  if (apkRecovered?.ok) state = deployState.readState({strict:true});
  const otaGuardRefused = retainedOtaGuardRefused(original,dir);
  if (deployState.canPrepareRecoveredOta(state,runId,otaGuardRefused)) {
    const prepared = await prepareFirstRetainedOta(state,runId,baseline,otaGuardRefused);
    if (!prepared.ok) return prepared;
    state = deployState.readState({strict:true});
  }
  if (deployState.canPrepareRecoveredSite(state, runId)) {
    const resumed = await resumeRetainedOta(state, runId, baseline);
    if (!resumed.ok) return resumed;
    state = deployState.readState({ strict: true });
  }
  const need = retainedUploadIntent(state, runId);
  if (!need.ok) return apkRecovered?.ok ? {...need, apkRecovered:true} : need;
  const retained = retainedReleaseRoot(state);
  if (!retained.ok) return retained;
  const sourceLog = original && path.basename(original.stdoutFile || '');
  let legacyPreSend = false;
  if (/^deploy-[0-9TZ.-]+\.stdout\.txt$/.test(sourceLog || '')) {
    try {
      const logText = fs.readFileSync(path.join(dir, sourceLog), 'utf8');
      legacyPreSend = /发布暂存可能被公开读取，拒绝上传实际 ZIP（HTTP 200）/.test(logText)
        && !/upload zip ->|unpack ok files=/.test(logText);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (state.effects.upload_fast.phase !== 'confirmed') {
    const transport = require('./upload-native-deploy-fast.cjs');
    const recovered = await recoverSiteTransport(need.request, baseline, {
      // 原站点先查同修订与摘要，同包复用原回执。其他适配器不得继承此能力。
      retryByIdentity:true, legacyPreSend, requirePackageIdentity:state.preset==='web_fast',
      inspect: transport.inspectDeployedPackage,
      current: currentLatestRevision,
      send: request => {
        const script='scripts/upload-native-deploy-fast.cjs';
        const scope=[request.revision,request.sha256];
        const grant=require('./lib/tenonrail-deploy-entry-guard.cjs').artifactEnv(script,retained.frozen,runId,'retained',scope);
        return transport.sendRetainedPackage(retained.frozen,request,grant);
      },
    });
    if (!recovered.ok) return recovered;
    const applied = deployState.acceptInspectedUpload(recovered.observed, { runId, strict: true });
    if (!applied.ok) return applied;
  }
  const latest = deployState.readState({ strict: true });
  await completeWebZip(latest,original,retained.frozen);
  const verified = verifyRecoveredRelease(latest, latest.effects.upload_fast.receipt);
  if (!verified.ok) return verified;
  const closed = deployState.acceptOnlineReadback(verified, { runId, strict: true });
  if (!closed.ok) return closed;
  const entry = { at: new Date().toISOString(), runId, originalSnapshot: state.shipReadHead,
    revision: verified.revision, packageSha256: verified.packageSha256,
    apkSha256: verified.apkSha256, apkBytes: verified.apkBytes, status: 'externally-verified',
    shipIdentity: recoveredShipIdentity(latest, verified) };
  /* 2026-12-20 主人令：账走机器账本馆唯一正路 append，不自己 appendFileSync。 */
  require('./lib/tenonrail-machine-books.cjs').append('deploy-recovered', entry, { file: path.join(dir, 'deploy-recovered.jsonl') });
  return archiveRecoveredStore(deployState.readState({ strict: true }), runId, dir);
}

async function recoverOwnFailedRelease(state, consoleRunId, io = {}) {
  if (state?.state !== 'failed' || state.consoleRunId !== consoleRunId
      || !['store', 'ota_fast', 'web_fast'].includes(state.preset)) return null;
  const hasExternalProof = ['apk_upload', 'publish_ota', 'upload_fast'].some(id => {
    const effect = state.effects?.[id];
    return effect?.request || effect?.phase === 'confirmed';
  });
  if (!hasExternalProof) return null;
  const claim = io.claim || deployState.claimRelease;
  const finish = io.finish || finishRetainedStore;
  const leave = await claim(ROOT, 'pipeline');
  try { return await finish(state.runId); }
  finally { await leave(); }
}


function log(msg) { console.log('[release-auto] ' + msg); }

/* 2026-11-23（实证：两个 watcher 同时在跑 ⇒ 两条链抢 git ⇒ `Another git process seems to be
   running` ⇒ preflight seal-commit 红、整轮白跑）。发版链是**全机唯一资源**，所以本件必须有
   单飞锁：锁文件存在且 pid 还活着 ⇒ 后起的直接退出（INTERRUPTED，不是坏）。 */
const LOCK_REL = 'docs/plan-exec/发布记录/.release-auto.lock';
function markAdmission() {
  const abs = path.join(ROOT, LOCK_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, String(process.pid), 'utf8');
}
function releaseLock() {
  try {
    const abs = path.join(ROOT, LOCK_REL);
    if (String(fs.readFileSync(abs, 'utf8')).trim() === String(process.pid)) fs.unlinkSync(abs);
  } catch (eRel) { /* 不是我的锁，不动 */ }
}
// Publish only observed actions. A diagnostic, a verified commit and an online receipt are distinct.
function repairSummary(state,tried,extra) {
  const {diagnoseReleaseRed}=require('./tenonrail-evolution-machine.cjs');
  const reds=state?.reds || [];
  const lines=['[发版阻断] '+(state?.runId || '未建轮')+'，共 '+reds.length+' 组'];
  for (const red of reds) {
    const diagnosis=diagnoseReleaseRed(red);
    const reasons=[...new Set((red.causes || []).map(c=>typeof c==='string'?c:c?.text).filter(Boolean))];
    const cause=reasons.join('、') || red.message || '缺失败读数';
    lines.push('  · '+red.step+' / '+red.gate+' → '+cause);
    if (diagnosis.owner) lines.push('    核对 '+[diagnosis.owner,...(diagnosis.also || [])].join('、'));
    if (diagnosis.verify.length) {
      const args=diagnosis.verify.slice(1);
      const scope=args.includes('--verify-frozen-shell') || args.includes('--verify-apk-inputs')
        ? '仅在原任务冻结双树中复验' : '点名复验';
      lines.push('    '+scope+'  node '+args.join(' '));
    } else lines.push('    缺少可核对的原例复验入口，保留本组故障');
  }
  if (reds.length) lines.push('按运行号核对 docs/plan-exec/发布记录/deploy-runs.jsonl，当前轮摘要见 regression/manifests/ship-chain-reds.json');
  if (tried?.length) lines.push('已取得的操作记录  '+tried.join('；'));
  if (extra) lines.push(String(extra));
  const {redact}=require('./lib/tenonrail-redact.cjs');
  return lines.map(line=>redact(line)).join('\n');
}
function summon(state,tried,extra) {
  console.log(repairSummary(state,tried,extra));
}
function die(state, tried, extra) {
  summon(state, tried, extra);
  /* 2026-11-23（主人令：只有真坏才用 1）：红/超时/被挡各有各的码，并打一行类型说明。 */
  const code = /超时|等不到|未变|上限/.test(String(extra || '')) ? EXIT.CODES.RED_DELIVERY_TIMEOUT
    : (/被拦|缺防红|未 --ack/.test(String(extra || '')) ? EXIT.CODES.BLOCKED : EXIT.CODES.RED_NEEDS_SESSION);
  process.exit(EXIT.emit(code, String(extra || '').slice(0, 120)));
}

// 准入尚无冻结轮身份。失败回执由中控原派发号归属，继续运行要重新核对修复提交和产品父提交。
function repairAdmission(phase, action, io) {
  const attempt = () => {
    try { return action(); }
    catch (error) { return {ok:false,why:error.message}; }
  };
  const initial = attempt();
  if (initial.ok) return initial;
  const first = io.handoff(phase,initial.why,false);
  if (!first.ready) return {ok:false,why:[initial.why,first.why].filter(Boolean).join('；')};
  if (!io.valid(first.retry)) return {ok:false,why:initial.why+'；修复后机器提交或产品身份已变化'};
  const retried = attempt();
  if (retried.ok) return retried;
  const last = io.handoff(phase,retried.why,true);
  return {ok:false,why:[retried.why,last.why].filter(Boolean).join('；')};
}

function admissionRepairIo(consoleRunId, taskId) {
  const { gitAt } = require('./lib/tenonrail-project-git.cjs');
  const product = require('./lib/tenonrail-paths.cjs').projectHome();
  const head = root => {
    if (!root) return '';
    const result = gitAt(root,['rev-parse','--verify','HEAD']);
    return result.status===0 ? result.stdout.trim() : '';
  };
  return {
    valid(retry) {
      return !!product && retry?.consoleRunId===consoleRunId && !!retry.admissionHead &&
        retry.machineHead===head(ROOT) && retry.productHead===head(product);
    },
    handoff(phase,reason,repeated,attempt) {
      const machineHead = attempt?.startHead || head(ROOT);
      const productHead = attempt?.interruption?.productHead || head(product);
      const why = require('./lib/tenonrail-redact.cjs').redact(String(reason || '发版准入失败')).slice(0,500);
      const runId = attempt?.runId || consoleRunId+'-'+phase+(repeated?'-retry':'');
      const task = taskId || consoleRunId;
      const red = {step:phase,gate:phase,message:why,causes:[{text:why}]};
      require('./lib/tenonrail-console-bus.cjs').record({kind:'release-admission-failed',intentId:'release',runId:consoleRunId,
        taskId:task,project:require('./lib/tenonrail-paths.cjs').currentProject()?.project,
        stage:phase,failureId:runId,admissionHead:machineHead,productHead,why});
      const repair = require('./lib/tenonrail-arch-stop-repair.cjs');
      const report = repair.fromDeployStop({phase,runId,head:machineHead,reds:[red],
        needsEvolution:false,resumeCmd:'按原中控任务号查看发版准入、修红与复验凭据'});
      repair.closeStopRepair(ROOT,{...report,taskId:task});
      return require('./tenonrail-evolution-rhythm.cjs').dispatchFailedRound({
        state:'failed',phase:'admission',consoleRunId,taskId:task,runId,admissionHead:machineHead,
        shipProductHead:productHead,reds:[red],steps:[],effects:{},
      });
    },
  };
}

// 认领只在中控签名仍有效时发生。长质检后从同一进程续接原任务，临时凭据仅在进化机调用期间存在。
function bindReleaseRepair(args) {
  const grant=consoleGate.verify(process.env,'release-auto');
  const action=consoleGate.verifyAction(ROOT,'tenonrail-release-auto',args);
  const denied=()=>({ready:false,actions:[],why:'发版修复执行需要原中控派发凭据'});
  if (!grant.ok || !action.ok || grant.runId!==action.runId) return denied;
  const request=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION);
  return st=>{
    if (st?.consoleRunId!==grant.runId || (st.taskId && st.taskId!==(request.taskId || grant.runId))) {
      return denied();
    }
    const renewed={
      ...consoleGate.issueEnv(grant.runId,'release-auto'),
      ...consoleGate.actionEnv(ROOT,grant.runId,request.machine,request.args,request.taskId),
    };
    const previous=Object.fromEntries(Object.keys(renewed).map(key=>[key,process.env[key]]));
    Object.assign(process.env,renewed);
    try { return require('./tenonrail-evolution-machine.cjs').repairGeneratedRelease(st); }
    finally {
      for (const [key,value] of Object.entries(previous)) {
        if (value===undefined) delete process.env[key];
        else process.env[key]=value;
      }
    }
  };
}

async function main() {
  /* 2026-11-30 主人令：发版机只认中控台调配（令牌门）——发版是不可逆操作，
     必须经 tenonrail-console.cjs "升号发版" --exec 派发（签令牌），外部直接调 → BLOCKED(7)。
     豁免："进度/先不要部署"是只读查询，不启动发版链。 */
  const _intent0 = process.argv.slice(2).join(' ').trim();
  let consoleRunId = '';
  let admissionTask = '';
  if (_intent0 !== '进度' && _intent0 !== '先不要部署') {
    const source = require('./lib/tenonrail-console-gate.cjs').releaseSource(ROOT);
    if (!source.ok) { log(source.why); process.exit(7); }
    const _v = consoleGate.verify(process.env, 'release-auto');
    const action = consoleGate.enterAction(ROOT,'tenonrail-release-auto',process.argv.slice(2));
    if (!_v.ok || !action.ok || action.runId!==_v.runId) {
      log('[发版机·令牌门] ' + (!_v.ok?_v.why:action.why) + '　正路：node scripts/tenonrail-console.cjs "升号发版" --exec');
      process.exit(7);
    }
    consoleRunId = _v.runId;
    admissionTask = JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION).taskId || consoleRunId;
  }
  /* 2026-11-27 主人令：只认中文口令，别的写法一概不看。
     唯一入口＝位置参数那句中文（「发版」「打壳发版」「热更发版」「先不要部署」），不给＝「发版」。 */
  const admissionIo = admissionRepairIo(consoleRunId,admissionTask);
  const repairOwnRound = bindReleaseRepair(process.argv.slice(2));
  const decideLib = require('./lib/tenonrail-release-decide.cjs');
  const intent = process.argv.slice(2).join(' ').trim() || '发版';
  if (['发版','打壳发版','热更发版','升号发版'].includes(intent)) {
    const bus=require('./lib/tenonrail-console-bus.cjs');
    const bound=deployState.releaseBinding(consoleRunId,bus.inspect(),require('./lib/tenonrail-paths.cjs').currentProject()?.project);
    if (!bound || bound.taskId!==admissionTask) {
      log('发版任务或接管项目缺少一致派发，未升号'); process.exitCode=7; return;
    }
  }
  /* 2026-11-29 产生端根治：旧版把任何参数（--dry/--help/乱输）都 join 成 intent 交给
     decide()，而 decide 对未知文本 fail-open 当"发版"——实测连踩三次误起发版（预读命令
     变成真发版）。正路：白名单严格校验，未知口令拒绝（exit 2），绝不启动发版。
     这也符合"唯一入口＝中文口令，只认这几句"——文档说只认，代码以前没真拦。 */
  const resumeRepair = /^继续自动修红 --run=([\w-]+)(?: --writer=(console-\d+-[a-f0-9]{12}))?$/.exec(intent);
  if (resumeRepair?.[2]) {
    const rows=require('./lib/tenonrail-console-bus.cjs').inspect();
    const own=rows.rows.filter(r=>r.runId===consoleRunId);
    const claim=own.findLast(r=>r.kind==='running');
    const order=own.findLast(r=>r.kind==='release-repair-assigned');
    if (rows.readError || rows.damagedLines.length || !order?.anchor || order.actor!=='tenonrail-evolution-machine'
        || order.taskId!==admissionTask || claim?.taskId!==admissionTask || order.roundId!==resumeRepair[1]
        || claim.repairOrder!==order.anchor || claim.repairWriter!==resumeRepair[2] || claim.project!==order.project
        || own.some(r=>['completed','failed'].includes(r.kind))) {
      log('未确认原监督施工单及交件认领，未启动发版'); process.exitCode=7; return;
    }
  }
  if (resumeRepair) {
    const leave=await deployState.claimRelease(ROOT,'admission');
    try {
      if (require('./rollback-native-ota.cjs').rollbackCheckpoint().pending()) {
        log('上轮回滚尚待核对，保留原发版检查点');process.exitCode=7;return;
      }
      const outcome=await resumeInterruptedRepair(resumeRepair[1],consoleRunId,admissionTask,repairOwnRound);
      log(outcome.why);
      process.exitCode=outcome.ok?0:7;
    } finally { await leave(); }
    return;
  }
  const rollback = /^回滚发版 --from=(\d{1,16})$/.exec(intent);
  if (rollback) {
    const token = consoleGate.issueEnv(consoleRunId, 'release-rollback');
    const outcome = cp.spawnSync(process.execPath,
      ['scripts/rollback-native-ota.cjs', '--apply', '--from=' + rollback[1]], {
        cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...token },
      });
    process.exitCode = outcome.status == null ? 1 : outcome.status;
    return;
  }
  const KNOWN = ['发版', '打壳发版', '升号发版', '热更发版', '进度', '先不要部署', '核对发版'];
  const recoverMatch = /^补齐本轮发版 --run=(\d{4}-\d{2}-\d{2}T[\d-]+Z-\d+)$/.exec(intent);
  if (recoverMatch) {
    const leave = await deployState.claimRelease(ROOT, 'admission');
    try {
      const free = await deployState.claimRelease(ROOT, 'pipeline');
      try {
        if (require('./rollback-native-ota.cjs').rollbackCheckpoint().pending()) {
          log('本轮回滚尚待核对，保留原轮实物'); process.exitCode = 7; return;
        }
        const outcome = await finishRetainedStore(recoverMatch[1]);
        log(JSON.stringify(outcome));
        process.exitCode = outcome.ok ? 0 : 7;
      } finally { await free(); }
    } finally { await leave(); }
    return;
  }
  if (KNOWN.indexOf(intent) < 0) {
    log('未知口令「' + intent + '」——只认：' + KNOWN.join('／') + '；不启动发版');
    process.exit(2);
  }
  if (intent === '核对发版') {
    const leave = await deployState.claimRelease(ROOT, 'admission');
    try {
      const freeWorker = await deployState.claimRelease(ROOT, 'pipeline');
      try {
        const rollback = require('./rollback-native-ota.cjs');
        const store = rollback.rollbackCheckpoint();
        if (store.pending()) {
          try { log(JSON.stringify(await rollback.reconcileRollback({checkpoint:store}))); }
          catch (error) { log('回滚归档待核：' + error.message); process.exitCode = 7; }
          return;
        }
        const retained=deployState.readState({strict:true});
        if (retained && recoveredStoreProof(retained,retained.runId)) {
          const saved=await archiveRecoveredStore(retained,retained.runId,path.dirname(path.join(ROOT,STATE_REL)));
          if (!saved.ok) { log(saved.why); process.exitCode=7; return; }
          const receipt=require('./lib/tenonrail-console-bus.cjs').runStatus(retained.consoleRunId).outcome;
          if (receipt?.state==='completed' && receipt.taskId && receipt.project) {
            require('./tenonrail-chain-run.cjs').settleRelease(receipt.taskId,receipt.project,retained.consoleRunId);
          }
        }
        const recoveredBook=sealRecoveredBook();
        if (!recoveredBook.ok) { log(recoveredBook.why); process.exitCode=7; return; }
        let cleanupRetry = null;
        const beforeCleanup = deployState.readState({ strict: true });
        if (beforeCleanup && deployState.cleanupDeferred(beforeCleanup)) {
          cleanupRetry = await retryPendingCleanup(beforeCleanup);
          if (cleanupRetry.status === 'ok') {
            const patched = patchCleanupConfirmedRow(deployState.readState({ strict: true }));
            if (!patched.ok) cleanupRetry = { ...cleanupRetry, status: 'failed', why: patched.why };
            else log('原轮清理已确认：' + beforeCleanup.runId + (cleanupRetry.snapshotReclaimed ? '；原轮冻结快照已回收' : ''));
          } else {
            log('原轮清理仍未完成：' + (cleanupRetry.why || '缺同轮回执') + '；保留原轮冻结快照与待清理台账');
          }
        }
        const disposition = deployState.reconcileTerminal();
        if (cleanupRetry) disposition.cleanupRetry = cleanupRetry;
        if (!disposition.ok && !disposition.cleanupPending) {
          const st = deployState.readState({ strict: true });
          const apk = st?.effects?.apk_upload;
          if (apk?.request && ['started', 'uncertain'].includes(apk.phase)) {
            try {
              const env = { ...process.env };
              require('./lib/tenonrail-oss-env.cjs').fillEnv(env);
              Object.assign(process.env, env);
              const base = require('./deploy-local-env.cjs').loadDeployLocalEnv().TENONRAIL_VERIFY_BASE;
              const observations = await require('./upload-tenonrail-apk-oss.cjs').inspectUploadIdentity(apk.request, { base });
              disposition.apk = { ...deployState.acceptApkReadback(observations, { runId: st.runId, strict: true }), observations };
              if (disposition.apk.ok) disposition.uncertain = disposition.apk.pending;
            } catch (error) { disposition.apk = { ok: false, why: '本轮 APK 读回失败：' + error.message }; }
          }
          const ota = st?.effects?.publish_ota;
          if (ota?.request && ['started', 'uncertain'].includes(ota.phase)) {
            try {
              const retained = retainedReleaseRoot(st);
              if (!retained.ok) disposition.ota = retained;
              else {
                require('./lib/tenonrail-oss-env.cjs').fillEnv(process.env);
                const observed = await require('./ota-oss-pack.cjs').inspectOtaUpload(
                  path.join(retained.frozen, 'app/mobile/native'), ota.request);
                disposition.ota = observed.ok ? deployState.acceptOtaReadback(observed,
                  { runId: st.runId, strict: true }) : observed;
                if (disposition.ota.ok) disposition.uncertain = disposition.ota.pending;
              }
            } catch (error) { disposition.ota = { ok: false, why: '本轮热更读回失败：' + error.message }; }
          }
          const upload = st && st.effects && st.effects.upload_fast;
          if (upload && upload.request && upload.phase !== 'confirmed') {
            try {
              const observed = await require('./upload-native-deploy-fast.cjs').inspectDeployedPackage(upload.request);
              const recovered = deployState.acceptInspectedUpload(observed, { runId: st.runId, strict: true });
              disposition.server = { phase: observed.phase, ...recovered };
              if (recovered.ok) disposition.uncertain = recovered.pending;
            } catch (error) {
              disposition.server = { ok: false, why: '本轮服务端读回失败：' + error.message };
            }
          }
        }
        if (!disposition.ok && !disposition.cleanupPending) {
          const latest = deployState.readState({ strict: true });
          if (latest && deployState.canVerifyRecovered(latest)) {
            const checked = verifyRecoveredRelease(latest, latest.effects.upload_fast.receipt);
            disposition.online = checked.ok
              ? deployState.acceptOnlineReadback(checked, { runId: latest.runId, strict: true }) : checked;
            if (disposition.online.ok) {
              disposition.ok = true;
              disposition.state = disposition.online.state;
              disposition.uncertain = [];
              delete disposition.why;
              const after = deployState.readState({ strict: true });
              if (recoveredStoreProof(after, latest.runId)) {
                disposition.archive = await archiveRecoveredStore(after, latest.runId, path.dirname(path.join(ROOT, STATE_REL)));
                disposition.ok = disposition.archive.ok;
              }
            }
          }
        }
        const terminal = deployState.readState({ strict: true });
        if (disposition.ok && terminal?.state === 'failed' && terminal.reds?.length
            && !terminal.effects?.upload_fast && !terminal.effects?.publish_ota && !terminal.effects?.apk_upload) {
          disposition.archive=deployState.sealFailedRuns(terminal);
          disposition.ok=disposition.archive.ok;
          if (disposition.ok) disposition.repairs=require('./tenonrail-evolution-rhythm.cjs').dispatchFailedRound(terminal);
        }
        if (disposition.ok && terminal?.state === 'ok') {
          disposition.archive = deployState.sealTerminalRun(terminal);
          disposition.ok = disposition.archive.ok;
          if (disposition.ok) {
            disposition.closedRepairs=require('./tenonrail-evolution-rhythm.cjs').settleVerifiedRounds(terminal);
            const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
            const origin=require('./lib/tenonrail-console-bus.cjs').readRows().find(row=>row.kind==='planned'
              && row.intentId==='release' && row.runId===terminal.consoleRunId && row.project===project);
            const outcome=require('./lib/tenonrail-console-bus.cjs').runStatus(terminal.consoleRunId).outcome;
            if (outcome?.state==='settlement-pending') {
              disposition.ok=false;
              disposition.why=outcome.why;
              disposition.unsettled=outcome.needs;
            } else if (origin?.taskId) disposition.settledChain=require('./tenonrail-chain-run.cjs').settleRelease(origin.taskId,project,origin.runId);
          }
        }
        log(JSON.stringify(disposition));
        process.exitCode = disposition.ok ? 0 : 7;
      } finally { await freeWorker(); }
    } finally { await leave(); }
    return;
  }
  console.log('[stage] S1-after-guide');
  const dir = path.dirname(path.join(ROOT, STATE_REL));
  // Selection must never use a working-copy recovery as the shipping baseline.
  // Only the original, authenticated recovery path may commit either log.
  const previous=readState();
  const recoveredFile=path.join(dir,'deploy-recovered.jsonl');
  const previousOk=previous && recoveredStoreProof(previous,previous.runId);
  const pending=previousOk && require('./lib/tenonrail-console-bus.cjs').runStatus(previous.consoleRunId).outcome;
  if ((previousOk && (pending?.state!=='completed' || pending.roundId!==previous.runId))
      || (fs.existsSync(recoveredFile) && !require('./tenonrail-island-onboard.cjs').atHead(ROOT,recoveredFile,fs.readFileSync(recoveredFile,'utf8')))) {
    log('原轮恢复账尚待核对，不能据此分流或开启发版');
    process.exitCode=EXIT.CODES.BLOCKED;
    return;
  }
  const baselines = decideLib.releaseBaselines(
    readRunRows(path.join(dir, 'deploy-runs.jsonl')), readRunRows(path.join(dir, 'deploy-recovered.jsonl')));
  console.log('[stage] S2-after-decide');
  const {lastOkHead,lastApkHead} = baselines;
  const decision = decideLib.decide(ROOT,intent,lastOkHead,lastApkHead,
    {...baselines,projectHome:require('./lib/tenonrail-paths.cjs').projectHome()});
  if (decision.emptyRun) {
    if (deployState.blocksNewRound(readState()) || require('./rollback-native-ota.cjs').rollbackCheckpoint().pending()) {
      log('本轮无新增，但原轮外部结果仍待核对');
      process.exitCode = EXIT.CODES.BLOCKED;
      return;
    }
    require('./lib/tenonrail-console-bus.cjs').record({kind:'release-no-changes',intentId:'release',
      runId:consoleRunId,taskId:admissionTask,project:require('./lib/tenonrail-paths.cjs').currentProject()?.project,
      why:decision.why});
    log(decision.why);
    return;
  }
  /* 2026-12-03 主人最高令：第一念即路径——发版链一开始就钉死"整条链、期间零改码"，
     与改件口共用同一份灌输，不是各写一份。这是思考起点，不是事后检查。 */
  try { require('./lib/tenonrail-first-thought-guide.cjs').linesFor('release').forEach(function (l) { log(l); }); }
  catch (eFirst) { /* 灌输不挡发版 */ }
  /* 2026-12-05 主人令：发版机自检到脏件先自动清台（只清垃圾/临时根/未交付归档；在途/产品/人文件不动）。
     2026-12-07 修正：原参数 --no-seal --if-dirty 让自动清台实际什么也不做——
       ① 归档臂/入库机都在 if(!noSeal) 内 ⇒ 永远不归档；
       ② --if-dirty 只看 delete/move，无这两类就整支跳过（曾把几十件该归档的稿一直绕过）。
     此处位于 T0 冻结与发版前护栏之前，「避免发版中改动稿」的理由不成立，故改为完整 --apply。
     失败仍不挡发版，但会点名（不静默）。 */
  try {
    const desk = require('child_process').spawnSync(process.execPath,
      /* 2026-12-10 主人令（发版链不能被清扫机的入库拖死）：clean-desk --apply 默认末尾跑
         `seal-machine --text=入库`（先入库后清扫）；发版期间那条入库会与 release-commit 抢
         git index，实测把 git commit 挂死 30+ 分钟（0 CPU、index.lock 不释放），整条发版链冻死。
         正路：发版链里的清扫只清脏件、不入库（入库由发版自己收口）⇒ 传 --no-seal。 */
      [path.join(ROOT, 'scripts', 'tenonrail-clean-desk.cjs'), '--apply', '--no-seal', '--no-sweep', '--no-draft'],
      { cwd: ROOT, timeout: 600000, encoding: 'utf8' });
    if (desk.status !== 0) {
      const tail = String(desk.stderr || desk.stdout || '').trim().split(/\r?\n/).slice(-3).join(' | ');
      log('[清台] 自动清脏件 exit=' + desk.status + '（继续发版护栏）' + (tail ? '：' + tail : ''));
    }
    // 只报告清台机确认需后续处理的件，具体归属由清台机给出。
    const residual = /\[残差\]\s*(\d+)\s*件/.exec(String(desk.stdout || ''));
    if (residual) log('[清台] 需后续处理 ' + residual[1] + ' 件，逐项归属以清台清单为准');
  } catch (eDesk) { log('[清台] 自动清脏件异常（继续发版护栏）：' + ((eDesk && eDesk.message) || eDesk)); }
  console.log('[stage] S4-after-clean');
  /* 2026-12-03 主人令：发版前护栏——工作树里影响快照判据的路径若有未提交改动，
     快照读 HEAD 会读到旧判据（第2轮实证：工作树绿但 HEAD 旧 → qa_local 红）。先入库再发。 */
  try {
    const dg = require('./lib/tenonrail-release-dirty-guard.cjs').check();
    if (!dg.ok) {
      log('[发版护栏] ' + (dg.hard ? dg.why : dg.hint));
      process.exit(7);
    }
  } catch (eGuard) { /* 护栏不可用不硬挡发版，快照自证仍是兜底 */ }
  console.log('[stage] S5-after-dirtyguard');
  if (decision.action === 'release') {
    for (const baseline of new Set([lastOkHead, lastApkHead].filter(Boolean))) {
      /* 2026-12-10 主人令（发版不能被「不存在的旧基线」永久挡死）：发版账里的 lastOkHead/lastApkHead
         可能来自历史改写前的旧库（实测 4c9bb077…/fc972704… 在当前库均不存在）⇒ --is-ancestor
         必然失败、每轮都拒发。正路：先证明基线在本库存在；不存在就明确说明「起点不可证明」
         并放行本轮（按全新一轮发版，之后由本轮账重新钉基线）。存在但不是祖先才真拒。 */
      const exists = run('git', ['cat-file', '-e', baseline + '^{commit}']).code === 0;
      if (!exists) {
        log('已发基线 ' + baseline + ' 在当前库不存在（历史改写/迁移）⇒ 起点不可证明，按全新一轮放行');
        continue;
      }
      if (run('git', ['merge-base', '--is-ancestor', baseline, 'HEAD']).code !== 0) {
        log('当前 HEAD 未能证明包含已发内容或 APK 提交 ' + baseline + '，拒绝升号和发版');
        process.exit(7);
      }
    }
  }
  if (decision.action === 'none') {
    log('按指令不改部署：' + decision.why);
    process.exit(EXIT.emit(EXIT.CODES.OK, decision.why));
  }
  if (decision.action === 'progress') {
    /* 「进度」口令：出全环节清单（每步一行、过了打勾），不启动发版、不轮询。 */
    require('./lib/tenonrail-release-progress.cjs').progress(ROOT).forEach(function (l) { console.log(l); });
    process.exit(EXIT.emit(EXIT.CODES.OK, '进度查询完成'));
  }
  /* preset 只由自判决定，外部不可指定。 */
  let preset = decision.preset;
  let carryShell = '';
  let admittedProductHead = process.env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD || '';
  if (process.env.TENONRAIL_SHIP_RESUME_SHELL_FROM) {
    const original = process.env.TENONRAIL_SHIP_RESUME_SHELL_RUNID;
    const proof = verifiedCommittedShell(process.env.TENONRAIL_SHIP_RESUME_SHELL_FROM,admittedProductHead);
    const bus = require('./lib/tenonrail-console-bus.cjs');
    const book = bus.inspect();
    const old = book.rows.findLast(row=>row.runId===original && (row.kind==='release-admission-failed' && row.stage==='shell-bump' || row.kind==='release-shell-bump-verified')
      && row.taskId===admissionTask && row.productHead===admittedProductHead);
    if (!proof || !old || intent!=='打壳发版' || book.readError || book.damagedLines.length) {
      process.exit(EXIT.emit(EXIT.CODES.BLOCKED,'原任务的未发布升号凭据不完整'));
    }
    carryShell = proof.code;
    bus.record({kind:'release-shell-bump-verified',intentId:'release',runId:consoleRunId,taskId:admissionTask,
      project:require('./lib/tenonrail-paths.cjs').currentProject()?.project,fromProductHead:proof.fromProductHead,productHead:proof.productHead});
    log('原任务沿用已核准的壳号 '+carryShell);
  }
  const forceBump = decision.bumpShell;
  log('自判结果：' + decision.why + ' ⇒ preset=' + preset + (forceBump ? '（升号打壳）' : '（不升号）')
    + (decision.emptyRun ? '　⚠ 空跑：本轮零新内容，仅校验链路' : ''));
  const max = 3;
  console.log('[stage] S6-before-admission');
  try { await deployState.claimRelease(ROOT, 'admission'); }
  catch (e) {
    if (e.code !== 'EADDRINUSE') throw e;
    process.exit(EXIT.emit(EXIT.CODES.INTERRUPTED, '已有发版入口持有本机单飞'));
  }
  console.log('[stage] S7-after-admission');
  markAdmission();
  /* 2026-12-03 P0-3 自收口：退出时先标中断（未正常 finish 的 running 才动），再清锁。
     防进程被杀后 .deploy-state.json 留假 running，挡住后续入库机。 */
  process.on('exit', function () {
    try { deployState.markInterruptedOnExit(); } catch (eExitState) { /* 标失败不挡退出 */ }
    releaseLock();
  });
  process.on('SIGINT', function () { process.exit(EXIT.CODES.INTERRUPTED); });
  /* 父进程意外退出时，仍存活的旧编排器保持自己的单飞锁。 */
  try {
    const release = await deployState.claimRelease(ROOT, 'pipeline');
    await release();
  } catch (e) {
    if (e.code !== 'EADDRINUSE') throw e;
    process.exit(EXIT.emit(EXIT.CODES.INTERRUPTED, '前一发版编排仍在执行'));
  }
  /* 2026-11-29 快照漏洞根治：T0 = **发版那一瞬间**，在主流程入口钉死，贯穿整条进程树。
     放在这里（不在 bumpBeforeShip 里）才覆盖所有档位：打壳升号 / 热更不升号 / 重起轮。
     语义：mtime 晚于 T0 的外部改动 = 发版期间在飞 ⇒ 收口不提、快照不进、qa_local 读不到。 */
  console.log('[stage] S8-at-loop');
  if (!process.env.TENONRAIL_RELEASE_T0) process.env.TENONRAIL_RELEASE_T0 = String(Date.now());
  const seenReds = {};
  let retryProof;
  const requiredSettlements=new Set();
  const taskCancelled = () => require('./lib/tenonrail-console-bus.cjs').releaseCancelled(consoleRunId);
  for (let round = 1; round <= max; round += 1) {
    if (taskCancelled()) { log('原任务已取消，保留原轮状态'); process.exitCode=6; return; }
    if (require('./rollback-native-ota.cjs').rollbackCheckpoint().pending()) {
      log('上轮回滚待“核对发版”，不能覆盖本轮检查点');
      process.exit(EXIT.emit(EXIT.CODES.BLOCKED, '回滚归档待核'));
    }
    let st = readState();
    /* 2026-12-06 根治：与发版卫士同一把尺——failed 且已收口（finishedAt 有值）是历史事实、放行；
       running 或未收口 failed 才挡。原 reconciliationNeed(st).length 会把已收盘的历史失败误判成
       待核，把卫士短路成死循环（修好的上传脚本要等新轮补站点实物，老闸却不让起新轮）。 */
    if (deployState.blocksNewRound(st)) {
      die(st, [], '上轮外部结果待核对：node scripts/tenonrail-console.cjs "发版" --exec "核对发版"');
    }
    if (st?.localOutputs) {
      const archive = deployState.sealTerminalRun(st);
      if (!archive.ok) die(st, [], '上一轮本地归档待恢复：' + archive.why);
      st = readState();
    }
    try { await verifyReleaseSite(st); }
    catch (error) {
      if (error.code !== 'SITE_DEPLOY_IDENTITY') throw error;
      process.exit(EXIT.emit(EXIT.CODES.BLOCKED, error.message));
    }
    /* 2026-12-06 主人令：红灯是信号灯不是闸——诊断出情况就机器化治疗、变绿、继续发版。
       发版卫士=扫清发版前一切阻碍。治疗闭环：诊断 → 红灯带 treat 就执行 → 复检 → 绿继续；
       每盏最多治 1 次、最多 2 轮复检（防自激死循环 ⓪b）；治完仍红且 need=human 才停。
       auto 红灯无 treat（等在途/配置缺）不由这里挡，交本链既有闸——不制造死锁。 */
    function guardianDiagnose() {
      const g = cp.spawnSync(process.execPath, ['scripts/tenonrail-release-guardian.cjs', '--json'],
        { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
      if (g.status !== 0) return null;
      try { return JSON.parse(g.stdout || ''); } catch (e) { return null; }
    }
    function guardianHeal(report, treated) {
      const red = (report.lamps || []).filter(function (l) { return !l.ok; });
      red.forEach(function (l) {
        log('  [红] ' + l.label + '：' + (l.why || '') + (l.treat ? '　治疗：' + l.treat : '　（无可自动治疗）'));
      });
      /* 优先治疗带 treat 的红灯；每盏只治一次 */
      const toHeal = red.filter(function (l) { return l.treat && !treated[l.id]; });
      if (!toHeal.length) return red;
      toHeal.forEach(function (l) {
        treated[l.id] = 1;
        log('[发版卫士·治疗] ' + l.label + ' → ' + l.treat);
        const parts = String(l.treat).split(/\s+/);
        const h = cp.spawnSync(parts[0], parts.slice(1), { cwd: ROOT, encoding: 'utf8', timeout: 180000, stdio: 'pipe' });
        log('[发版卫士·治疗结果] ' + l.label + ' exit=' + h.status
          + (h.status !== 0 ? '　' + String(h.stderr || h.stdout || '').trim().slice(0, 160) : ''));
      });
      return red;
    }
    try {
      let greport = guardianDiagnose();
      const treated = {};
      for (let pass = 0; pass < 2 && greport && greport.redCount > 0; pass++) {
        log('[发版卫士] 第 ' + (pass + 1) + ' 次诊断：'
          + (greport.lamps.filter(function (l) { return l.ok; }).length) + ' 绿 / ' + greport.redCount + ' 红');
        guardianHeal(greport, treated);
        greport = guardianDiagnose();
      }
      if (greport && greport.redCount > 0) {
        const humans = greport.lamps.filter(function (l) { return !l.ok && l.need === 'human'; });
        if (humans.length) {
          log('发版卫士：治疗后仍红且需人：' + humans.map(function (l) { return l.label; }).join('、') + '——诊断器不自行改');
          process.exit(EXIT.emit(EXIT.CODES.BLOCKED, '发版卫士：需人红灯治疗后未收口'));
        }
        log('[发版卫士] 仍有 auto 红灯（交本链既有闸处理，不在此挡）：'
          + greport.lamps.filter(function (l) { return !l.ok; }).map(function (l) { return l.label; }).join('、'));
      } else if (greport) {
        log('[发版卫士] 全绿，继续起发版');
      } else {
        log('[发版卫士] 诊断器不可读，本轮按既有闸继续');
      }
    } catch (eGuard) {
      log('[发版卫士] 预检跳过（' + String(eGuard && eGuard.message || eGuard) + '），本轮按既有闸继续');
    }
    const previousRun = st && st.runId;
    if (round === 1 && intent === '发版') {
      if (admissionTask!==consoleRunId && /^console-\d+-[a-f0-9]+$/.test(admissionTask)) {
        const proof=unopenedShell(admissionTask,st,baselines.lastApkProductHead);
        if (!proof || (admittedProductHead && admittedProductHead!==proof.productHead) ||
            require('./lib/tenonrail-shell-version.cjs').hasReleaseShell(ROOT)) {
          log('未开轮的原提交无法核对，保留现场，不再升号'); process.exitCode=7; return;
        }
        carryShell=proof.code;
        preset='store';
        admittedProductHead=proof.productHead;
        require('./lib/tenonrail-console-bus.cjs').record({kind:'release-shell-bump-verified',intentId:'release',
          taskId:admissionTask,project:require('./lib/tenonrail-paths.cjs').currentProject().project,
          runId:consoleRunId,fromProductHead:proof.fromProductHead,productHead:proof.productHead,original:admissionTask});
        log('按未开轮派发和版本提交复验通过，沿用 '+carryShell);
      } else {
        carryShell = unshippedShellCode(st, baselines);
        if (carryShell) {
          preset = 'store';
          admittedProductHead = st.shipProductHead && st.shipProductHead !== st.shipReadHead
            ? st.shipProductHead : '';
          log('沿用已入库但未开始上传的壳号 ' + carryShell + '，本轮完整打包发版');
        }
      }
    }
    {
      /* 2026-11-27 时序根治：升号在**起链前**做（本件 bumpBeforeShip），让快照钉到新号。
         FORCE 不再传给 preflight——号已升好、指纹基准已记，preflight 只按指纹不重复升。
         重起轮（round>1）一律不升号：沿用首轮已升的号。 */
      delete process.env.TENONRAIL_RELEASE_FORCE_SHELL;
      /* 升号判定用 decision.needShellBump（FORCE 或落刀字条都会置 true）——
         两条打壳路径都在起链前升号，快照才能钉到新号。 */
      const pendingShell = round === 1 && require('./lib/tenonrail-shell-version.cjs').hasReleaseShell(ROOT);
      if (pendingShell && intent === '热更发版') {
        log('已有尚未归档的升号检查点，热更不能接管壳号。请经中控按原轮发版收口。');
        process.exit(EXIT.emit(EXIT.CODES.BLOCKED,'壳号归档待恢复'));
      }
      if (pendingShell) preset = 'store';
      const shouldBump = pendingShell || !carryShell && (forceBump || decision.needShellBump === true) && preset === 'store';
      if (shouldBump && round === 1) {
        const bump = repairAdmission('shell-bump',
          () => bumpWithProjectWriter(consoleRunId,admissionTask,admittedProductHead),admissionIo);
        if (!bump.ok) {
          log('起链前升号失败，拒绝发版（新号进不了快照）：' + bump.why);
          process.exit(EXIT.emit(EXIT.CODES.BLOCKED, '起链前升号失败'));
        }
        const productBeforeBump = admittedProductHead;
        admittedProductHead = bump.productVersionCommit === bump.versionCommit ? '' : bump.productVersionCommit;
        if (productBeforeBump && admittedProductHead && productBeforeBump!==admittedProductHead) {
          require('./lib/tenonrail-console-bus.cjs').record({kind:'release-shell-bump-verified',intentId:'release',runId:consoleRunId,
            taskId:admissionTask,project:require('./lib/tenonrail-paths.cjs').currentProject()?.project,
            fromProductHead:productBeforeBump,productHead:admittedProductHead});
        }
        log('起链前已升壳号：' + bump.from + ' → ' + bump.to + '（快照将钉新号）');
      }
      log('起第 ' + round + ' 轮：' + preset
        + (shouldBump ? (round === 1 ? '（打壳档，已升号）' : '（重起轮，沿用已升号不再升）') : ''));
      if (round===1 && !retryProof) {
        const keepset = run(process.execPath,['scripts/tenonrail-ota-keepset-refresh.cjs','--check'],120000);
        if (keepset.code!==0 && !/缺\s*<rev>\.zip/.test(String(keepset.out || ''))) {
          const refresh = run(process.execPath,['scripts/tenonrail-ota-keepset-refresh.cjs','--write'],120000);
          if (refresh.code!==0) {
            log('冻结前 OTA 保留集刷新失败：'+String(refresh.out || '').slice(-450));
            process.exit(EXIT.emit(EXIT.CODES.BLOCKED,'冻结前 OTA 保留集未就绪'));
          }
        }
      }
      const admitted = retryProof ? verifiedClockHead(undefined,retryProof.machineHead)
        : repairAdmission('virus-clock',verifiedClockHead,admissionIo);
      if (!admitted.ok) {
        log(admitted.why);
        process.exit(EXIT.emit(EXIT.CODES.BLOCKED, '冻结前时钟与 Git 身份未就绪'));
      }
      log('冻结前时钟已核准 ' + admitted.head.slice(0, 12) + (admitted.updated ? '（新戳已入库）' : ''));
      const next = retryProof ? await startRepairRound(retryProof,previousRun,consoleRunId,preset,admitted)
        : {ok:true,exitCode:await startRound(preset,consoleRunId,admitted.head,
          admittedProductHead ? {TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD:admittedProductHead} : {})};
      if (!next.ok) die(st || {},[],next.why);
      if (retryProof) requiredSettlements.add(retryProof.runId);
      retryProof=undefined;
      const exitCode=next.exitCode;
      st = readState();
      if (!st || st.runId === previousRun || st.consoleRunId !== consoleRunId || st.state === 'running') {
        die(st || {}, [], '本轮未提交完整终态（编排器退码 ' + exitCode + '）');
      }
      if (st.state === 'ok' && exitCode !== 0) die(st, [], '本轮终态与编排器退码不一致');
    }
    if (st.state === 'cleanup-pending') {
      const detail = deployState.cleanupPendingDetail(st) || {};
      log('线上已验证，原轮清理待核：' + st.runId + '。待清理对象：' + (detail.objects || []).join('；')
        + '；原因：' + (detail.why || '旧件清理待恢复') + '。保留原轮冻结快照与退役清单，不重新上传、不自动回滚；'
        + '使用中控“核对发版”重试清理。');
      process.exitCode = 7;
      return;
    }
    if (st.state === 'ok') {
      if (process.env.TENONRAIL_NO_AUTO_COMMIT !== '1') {
        const archive = deployState.sealTerminalRun(st);
        if (!archive.ok) {
          log('线上发布已验证，运行账待入库：' + archive.why + '。使用中控“核对发版”续交本地凭据。');
          process.exitCode = 7;
          return;
        }
      }
      if (require('./lib/tenonrail-console-bus.cjs').pendingCleanup(st)) {
        log('线上已验，原轮清理回执待核：'+st.runId+'。保留线上版本与原始归档，不重新上传或重放清理。');
        process.exitCode=7;
        return;
      }
      if (process.env.TENONRAIL_NO_AUTO_COMMIT !== '1') {
        const closed=require('./tenonrail-evolution-rhythm.cjs').settleVerifiedRounds(st);
        if(closed.length) log('复验通过，已对照线上回执关闭旧轮：'+closed.join('、'));
        for (const id of closed) requiredSettlements.delete(id);
        const outcome=require('./lib/tenonrail-console-bus.cjs').runStatus(st.consoleRunId).outcome;
        if (outcome?.state==='external-pending' && outcome.currentStep==='prune_ota') {
          log(outcome.why);
          process.exitCode=7;
          return;
        }
        if (outcome?.state==='settlement-pending') for (const id of outcome.needs) requiredSettlements.add(id);
      }
      if (requiredSettlements.size) {
        log('已外发，原轮交接未核销，仅核对发版、不再上传：'+[...requiredSettlements].join('、'));
        process.exitCode=7;
        return;
      }
      log('发版链绿：head=' + String(st.shipReadHead || st.head || '').slice(0, 9) + ' rev=' + (st.rev || ''));
      return;
    }
    /* 红签名＝门名＋首条红因文本（2026-11-23 主人问「同一组红为什么会出两次」后收紧）：
       原来只按门名算签名，于是「同一个门、换了原因」也会被当成同一组红，两次就停——太粗。
       现在只有**门和红因都相同**才算同一组：那才是「修了没管用」，才该停。
       同一组红会出第二次的三种真实成因（本会话都撞过）：
         ① 修在主树、快照建于修复之前 ⇒ 没进 HEAD 就等于没修（AGENTS ⑤d 原话）；
         ② 改的是症状（把断言改绿），判据另一处仍红；
         ③ 一个根因被两个门各报一次（如 quality-scan 与 regression-local 展开的同一把套件）。
       所以上限是 2 次、不是 1 次：第 1 次是机器自己重跑，第 2 次才认定「同一原因白跑」。 */
    const redList = (st.reds || []).map(function (r) {
      const causes = (r.causes || []).map(function (c) { return String(c.text || c.causeSummary || '') }).join('|').slice(0, 160);
      return String(r.gate || r.step || '') + '::' + causes;
    }).sort();
    const sig = redList.join(' || ') || (st.fails ? Object.keys(st.fails).sort().join(',') : '');
    log('本轮红：' + (sig ? sig.slice(0, 160) : '(未记名)') + ' head=' + String(st.head || '').slice(0, 9));
    seenReds[sig] = (seenReds[sig] || 0) + 1;
    const repeated = sig && seenReds[sig] >= 2;
    // Seal the whole failed round, then accept only evolution's verified repair chain.
    if (taskCancelled()) {
      log('原任务已取消，保留原轮和外部检查点');
      if (st.consoleRunId===consoleRunId && !deployState.reconciliationNeed(st).length) {
        const archive=deployState.sealFailedRuns(st);
        if (!archive.ok) log('取消轮归档待核：'+archive.why);
      }
      process.exitCode=6;
      return;
    }
    const recovery = await recoverOwnFailedRelease(st, consoleRunId);
    if (recovery) {
      log(recovery.ok ? '发版机已沿原轮核对线上并归档：' + recovery.recovery?.revision
        : '本轮外部效果待核对：' + recovery.why);
      process.exitCode = recovery.ok ? 0 : 7;
      return;
    }

    if (deployState.reconciliationNeed(st).length) die(st, [], '本轮外部结果待核对，保留检查点');
    if (st.interruption?.stage==='snapshot' && st.state==='failed' && st.finishedAt
        && st.consoleRunId===consoleRunId && st.taskId===admissionTask
        && !st.shipReadHead && !st.snapshotIso && !Object.keys(st.effects || {}).length
        && st.steps?.length && st.steps.every(step=>step.status==='pending')) {
      // No built tree exists to archive. Hand the admission failure to the
      // same receiver without manufacturing a release snapshot or a step.
      const accepted=admissionIo.handoff('snapshot',st.interruption.why,false,st);
      die(st,accepted.actions || [],accepted.why);
    }
    const failedArchive=deployState.sealFailedRuns(st);
    if (!failedArchive.ok) log('失败轮归档待核：'+failedArchive.why);
    const handoff = failedArchive.ok && !repeated
      ? repairOwnRound(st)
      : require('./tenonrail-evolution-rhythm.cjs').dispatchFailedRound(st);
    const healed = handoff.actions;
    if (healed.length) log('机器自修：' + healed.join('；'));
    if (handoff.ready && !repeated) {
      if (!failedArchive.ok) die(st,healed,failedArchive.why);
      retryProof=handoff.retry;
      log('修红复验已入库，沿原任务自动起新轮：'+retryProof.machineHead.slice(0,12));
      continue;
    }
    die(st, healed, handoff.why);
  }
  die(readState(), [], '已到自动重起上限 ' + max + ' 轮，停');
}

/* 未捕获异常才是真坏（1）。红、超时、被挡都有自己的码，见 scripts/lib/tenonrail-exit-codes.cjs。 */
module.exports = { unopenedShell, repairSummary, retainedOtaGuardRefused, interruptedCloseout, interruptedRepairRound, resumeInterruptedRepair, bindReleaseRepair, repairAdmission, bumpBeforeShip, runShellBumpWorker, verifiedCommittedShell, verifiedClockHead, startRepairRound, unshippedShellCode, retainedUploadIntent, recoveredStoreProof, recoveredShipIdentity, recoveryIdentityDisposition, backupSiteRevision, recoverSiteTransport, prepareRetainedOtaInputs, verifyReleaseSite, recoverOwnFailedRelease };
if (require.main === module) main().catch(function (e) {
  console.error('[release-auto] ' + ((e && e.message) || e));
  if (e && e.stack) console.error(String(e.stack).split(/\r?\n/).slice(1, 4).join('\n'));
  process.exit(EXIT.emit(EXIT.CODES.BROKEN, '未捕获异常：' + String((e && e.message) || e).slice(0, 100)));
});
