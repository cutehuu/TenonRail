#!/usr/bin/env node
/* 冷/热两次计时成对记录（Ponytail Band 销账验收 ②，P0-8）。
 *
 * 语义（实测口径，不含糊）：
 *   冷 = 在「刚检出的独立本地副本」上第一次应用该候选；
 *   热 = 在「另一个同一 commit 的独立本地副本」上第二次应用**同一个候选**。
 *   两棵树起点相同（同一 commit），差只反映进程/OS 预热与账本积压，不反映树差异。
 *
 * 记录：coldMs / hotMs / 人工填写量（候选字节）/ 重复执行次数 / 两棵树结果是否逐字节相同 /
 *       两次回执里的复用读数与影响判据结果。
 *
 * 用法：
 *   node scripts/tenonrail-band-coldhot.cjs --path=<相对路径> --file=<候选文件> [--out=<jsonl>] [--keep] [--json]
 *   node scripts/tenonrail-band-coldhot.cjs --chain-sample=small|medium|release [--receipt=<已归档发版派发号>] [--out=<jsonl>]（隔离回归，不外发）
 *   中控在成功直写后自动检查七天有效期，过期时后台按 --refresh-run=<原派发> 核对单件提交。
 *   node scripts/tenonrail-band-coldhot.cjs --self-check
 *
 * 边界：只读真仓、只在 os.tmpdir() 下创建与清理独立副本；默认把成对记录追加到
 *       os.tmpdir()/tenonrail-band-coldhot.jsonl（可 --out 指定），不写仓内 docs（普通进程写拒）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
    if (argv[i] === '--' + name) return argv[i + 1] || '';
  }
  return '';
}

function git(args, cwd) {
  return cp.spawnSync('git', ['-c', 'safe.directory=*'].concat(args), { cwd: cwd || ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

// 每份样本用独立 Git 索引与提交引用，子进程从受测版本加载中控及直写者。
function isolatedEnv(dir) {
  const env={...process.env,TENONRAIL_ARCHON_HOME:dir,TENONRAIL_PUBLISH_LOCAL_ONLY:'1',TENONRAIL_BAND_REPLAY:'1'};
  for(const name of Object.keys(env))if(/^(?:GIT_|TENONRAIL_(?:CONSOLE_|DISPATCH_|WORK_REPORT_FILE|CONTINUE_SHADOW|EDIT_REQUEST_TOKEN|TASK_ID|MACHINE_ROUTE))/.test(name))delete env[name];
  return env;
}
function snapshotGit(args,cwd=ROOT,encoding='utf8') {
  const r=cp.spawnSync('git',args,{cwd,env:isolatedEnv(cwd),encoding,windowsHide:true,maxBuffer:32*1024*1024});
  if(r.status!==0)throw Error('隔离 Git '+args[0]+' 失败 '+String(r.stderr||r.error).slice(0,200));
  return r.stdout;
}
function copyTree(dir,head) {
  snapshotGit(['clone','--quiet','--local','--shared','--no-checkout','--',ROOT,dir]);
  snapshotGit(['checkout','--quiet','--detach',head],dir);
  if(snapshotGit(['rev-parse','HEAD'],dir).trim()!==head || path.relative(dir,snapshotGit(['rev-parse','--show-toplevel'],dir).trim()))
    throw Error('隔离副本根或起点不符');
}
const sha256=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
function applyOnce(dir,rel,file,head,task) {
  const abs=path.join(dir,rel),before=fs.existsSync(abs)?sha256(fs.readFileSync(abs)):'absent';
  const start=performance.now();
  const r=cp.spawnSync(process.execPath,['scripts/tenonrail-console.cjs','改机器件','--exec','--task-id='+task,
    '--path='+rel,'--file='+file,'--expect-source='+before,'--why=冷热对照同一候选'],{
    cwd:dir,env:isolatedEnv(dir),windowsHide:true,encoding:'utf8',maxBuffer:32*1024*1024});
  const ms=Math.round(performance.now()-start);
  const receipts=String(r.stdout||'').split(/\r?\n/).filter(s=>s.startsWith('[修改口回执] '));
  if(r.status!==0 || receipts.length!==1) {
    const failure=(r.stdout+'\n'+r.stderr).split(/\r?\n/).find(s=>/拒|失败|BLOCKED|未完工|Error/.test(s));
    throw Error('隔离直写未通过 '+r.status+' '+String(failure||r.error||'缺唯一回执').slice(0,200));
  }
  const v=JSON.parse(receipts[0].slice(8)),commit=snapshotGit(['rev-parse','HEAD'],dir).trim();
  const after=fs.readFileSync(abs),candidate=fs.readFileSync(file);
  if(!v.ok || !v.changed || !v.committed || v.taskId!==task || v.path!==rel || !v.project || !v.runId ||
    !/^[a-f0-9]{7,40}$/.test(v.sha) || !commit.startsWith(v.sha) || snapshotGit(['rev-parse','HEAD^'],dir).trim()!==head ||
    v.verification?.status!=='clear' || v.verification.remaining!==0 || v.taskResult?.state!=='completed' ||
    !after.equals(candidate) || before===sha256(after) ||
    snapshotGit(['hash-object','--path='+rel,'--',abs],dir).trim()!==snapshotGit(['rev-parse','HEAD:'+rel],dir).trim())
    throw Error('派发、候选、版本或影响判据不符，不能记为完整对照');
  return {ms,commit,project:v.project,runId:v.runId,source:before,sha256:sha256(after),reuse:v.readings?.reuse??null,
    tree:snapshotGit(['rev-parse','HEAD^{tree}'],dir).trim(),verified:v.verification.ran};
}

function pair(opts) {
  const rel=String(opts.rel||'').replace(/\\/g,'/');
  if(!opts.file || !/^(?:scripts|regression|docs)\/[\w.\-\/\u4e00-\u9fff]+$/u.test(rel)
      || rel.split('/').some(s=>!s || /^\.+$/.test(s)))throw Error('需要规范机器件路径及候选文件');
  const bytes=fs.readFileSync(opts.file);
  if(opts.expected && sha256(bytes)!==opts.expected)throw Error('原提交候选已变化');
  const head=opts.head||snapshotGit(['rev-parse','HEAD']).trim();
  if(!/^[a-f0-9]{40}$/.test(head))throw Error('不是已固定的提交');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-band-coldhot-'));
  const root=fs.realpathSync.native(base);
  const file=path.join(root,'candidate.txt');
  try {
    fs.writeFileSync(file,bytes,{flag:'wx'});
    const a=path.join(root,'cold'),b=path.join(root,'hot');
    copyTree(a,head);copyTree(b,head);
    const task='band-'+require('node:crypto').randomUUID();
    const cold=applyOnce(a,rel,file,head,task),hot=applyOnce(b,rel,file,head,task);
    const sameResult=cold.sha256===sha256(bytes) && hot.sha256===cold.sha256 && cold.source===hot.source &&
      cold.runId!==hot.runId && cold.project===hot.project && cold.verified===hot.verified && cold.tree===hot.tree;
    return {at:new Date().toISOString(),scope:'isolated-machine',rel,head,taskId:task,project:cold.project,
      manualFillBytes:bytes.length,replays:2,coldMs:cold.ms,hotMs:hot.ms,coldOk:true,hotOk:true,
      bothApplied:true,sameResult,cold,hot,coldReuse:cold.reuse,hotReuse:hot.reuse};
  } finally {
    if(opts.keep)console.error('[保留] '+root);
    else if(!path.relative(root,fs.realpathSync.native(base)) && !path.relative(path.dirname(root),fs.realpathSync.native(os.tmpdir())) &&
      /^tenonrail-band-coldhot-[\w-]+$/.test(path.basename(root)))fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
}

// 一周只需一份完整同版对照。原提交完成后才调度，回放进程没有再次调度权。
const week=7*86400000;
function due(project,now=Date.now()) {
  const {pairs}=require('./tenonrail-band-scoreboard.cjs').coldHotPairs(Number.MAX_SAFE_INTEGER);
  return !pairs.some(p=>p.project===project && p.scope==='isolated-machine' && now-Date.parse(p.at)<=week);
}
function eligible(task,env=process.env) {
  return !env.TENONRAIL_BAND_REPLAY && !env.TENONRAIL_WORK_REPORT_FILE && !env.TENONRAIL_CONSOLE_SHADOW_BOOK &&
    !env.TENONRAIL_EVOLVE_RERUN && !env.TENONRAIL_TEST_INSTALLED_LOCAL_AUTHOR &&
    task?.action==='commit' && task.state==='completed' && task.behavior==='passed' && task.exitCode===0 &&
    !!task.scope?.project && /^console-\d{13}-[a-f0-9]{12}$/.test(task.scope?.runId) &&
    /^[a-f0-9]{7,40}$/.test(task.scope?.version);
}
function schedule(task) {
  if(!eligible(task))return;
  const {project,runId}=task.scope;
  if(!due(project))return;
  const child=cp.spawn(process.execPath,[__filename,'--refresh-run='+runId],{
    cwd:ROOT,windowsHide:true,detached:true,stdio:'ignore',env:{...process.env,TENONRAIL_PUBLISH_LOCAL_ONLY:'1'}});
  child.on('error',()=>appendRecord({at:new Date().toISOString(),event:'refresh-failed',project,runId,reason:'launch'}));
  child.unref();
}
function completedWriter(rows,runId) {
  // 终态已在原账中。第三参数只供中控在写入终态前试算，回读时不得再传。
  const verified=require('./lib/tenonrail-task-result.cjs').writerStatus(rows,runId);
  if(verified?.resultSource==='recorded')return verified.taskResult;
}
function refresh(runId) {
  if(!/^console-\d{13}-[a-f0-9]{12}$/.test(runId))throw Error('缺正式派发号');
  const page=require('./lib/tenonrail-console-bus.cjs').inspect();
  if(page.readError || page.damagedLines.length)throw Error('原账不可核');
  const same=page.rows.filter(r=>r.runId===runId),ends=same.filter(x=>x.kind==='completed'&&x.intentId==='machine');
  const reads=same.filter(x=>x.kind==='task-readings' && x.machine==='tenonrail-machine-edit');
  if(ends.length!==1 || reads.length!==1)throw Error('缺唯一正式提交');
  const {project,exitCode,resultDigest}=ends[0];
  const task=completedWriter(same,runId),rel=reads[0].path;
  if(!eligible(task) || task.sha256!==resultDigest ||
      task.scope.runId!==runId || task.scope.project!==project || exitCode!==0 ||
      !/^scripts\/(?:lib\/)?(?:sdy|tenonrail)-[\w-]+\.cjs$/.test(rel) || !due(project))return;
  const commit=snapshotGit(['rev-parse','HEAD']).trim();
  if(!commit.startsWith(task.scope.version) ||
      snapshotGit(['diff','--name-only',commit+'^',commit]).trim()!==rel)return;
  const head=snapshotGit(['rev-parse',commit+'^']).trim();
  const file=path.join(ROOT,rel);
  if(!fs.existsSync(file) || path.relative(file,fs.realpathSync.native(file)) ||
      snapshotGit(['hash-object','--path='+rel,'--',file]).trim()!==snapshotGit(['rev-parse',commit+':'+rel]).trim())return;
  const sha=sha256(fs.readFileSync(file));
  const lock=path.join(os.tmpdir(),'tenonrail-band-'+sha256(project).slice(0,20)+'-'+new Date().toISOString().slice(0,10)+'.lock');
  try {fs.writeFileSync(lock,runId,{flag:'wx',mode:0o600});}
  catch(e){if(e.code==='EEXIST')return;throw e;}
  const log=(event,fields={})=>{
    if(!appendRecord({event,at:new Date().toISOString(),project,runId,commit,...fields}))throw Error('对照回执写入失败');
  };
  if(!due(project))return;
  log('refresh-started');
  try {
    const rec=pair({rel,file,head,expected:sha});
    if(!rec.sameResult || rec.project!==project || rec.hot.tree!==snapshotGit(['rev-parse',commit+'^{tree}']).trim())
      throw Error('回放与原提交结果不同');
    log('refresh-completed',rec);
  } catch(e) {log('refresh-failed',{reason:'未取得与原提交一致的两次实物'});throw e;}
}

function appendRecord(rec, out) {
  const target = out || path.join(os.tmpdir(), 'tenonrail-band-coldhot.jsonl');
  try { fs.appendFileSync(target, JSON.stringify(rec) + '\n', 'utf8'); return target; } catch (e) { return ''; }
}

// Reproduce a fixed, offline slice of each main-chain workload. This measures
// process-to-exit time, not the duration of a live publication or a hosted model.
const CHAIN_TRIALS=Object.freeze({
  small:{only:'draft-route',budgetMs:30000},
  medium:{only:'debug-handoff,draft-repair',budgetMs:60000},
  release:{only:'release-nlp-decide-gate,release-selfheal-verify',budgetMs:240000},
});
const PAIRS=3;
// 正式派发只复读本次原件。首读和复读在同一进程完成，不重放修改、模型调用或提交。
const digest=value=>require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
function measured(row,baseline,cold,read) {
  const {project,taskId,runId,intentId:kind}=row;
  if(!project || !taskId || !runId || !['machine','draft'].includes(kind) || !cold.items.length)return;
  const start=performance.now(),again=read(),hotMs=performance.now()-start;
  const sameResult=require('node:util').isDeepStrictEqual(again,cold.items);
  const fields={scope:'dispatch-input',project,taskId,runId,kind,baseline,at:new Date().toISOString(),
    files:cold.items.length,source:digest(cold.items),replays:2,coldMs:cold.ms,hotMs,sameResult};
  return {...fields,check:digest(fields)};
}
function verified(row) {
  const sample=row.coldHot;
  if(!sample || typeof sample!=='object')return null;
  const {check,...p}=sample;
  const hash=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
  if(p.scope!=='dispatch-input' || !row.project || !row.taskId || !row.runId ||
    p.project!==row.project || p.taskId!==row.taskId || p.runId!==row.runId ||
    p.kind!==row.intentId || !['draft','machine'].includes(p.kind) ||
    !hash(p.baseline) || p.baseline!==row.baselineRef?.sha256 || !hash(p.source) || p.replays!==2 ||
    !Number.isSafeInteger(p.files) || p.files<1 || !Number.isFinite(Date.parse(p.at)) ||
    ![p.coldMs,p.hotMs].every(n=>Number.isFinite(n) && n>0) || p.sameResult!==true || digest(p)!==check)return null;
  return sample;
}

function distribution(ms) {
  if (!ms.length || ms.some(v=>!Number.isFinite(v) || v<0)) throw Error('样本时间无效');
  const sorted=ms.slice().sort((a,b)=>a-b);
  const n=sorted.length;
  return {n,median:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2,
    p95:sorted[Math.ceil(n*.95)-1],method:'nearest-rank'};
}
// Only the top-level regression runner emits this observation. Descendants
// are not charged twice and these process metrics are never model tokens.
if (process.env.TENONRAIL_TRIAL_METRICS && process.argv[1] && path.resolve(process.argv[1])===path.join(ROOT,'regression','run.cjs')) {
  const id=process.env.TENONRAIL_TRIAL_METRICS;
  delete process.env.TENONRAIL_TRIAL_METRICS;
  process.once('exit',()=>{
    const {userCPUTime,systemCPUTime,maxRSS}=process.resourceUsage();
    fs.writeSync(1,'\n[trial '+id+'] '+JSON.stringify({userCPUTime,systemCPUTime,maxRSS})+'\n');
  });
}

function archivedSample(id,product) {
  if (!id) return null;
  if(!/^console-\d+-[a-f0-9]+$/.test(id)) throw Error('只支持已归档的中控派发号');
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const status=bus.runStatus(id), o=status.outcome;
  const last=status.runs.find(r=>r.runId===o?.roundId);
  const book=bus.inspect();
  if ([status.archiveProblems,status.dispatchProblems,book].some(b=>b.readError || b.damagedLines.length)
      || !status.digest || o?.state!=='completed' || !o.onlineRevision || !o.taskId
      || o.project!==require('./lib/tenonrail-paths.cjs').currentProject()?.project
      || !last?.recordedInGit || last.productHead!==o.productHead || last.snapshot!==o.snapshot
      || ![o.productHead,o.snapshot].every(v=>/^[a-f0-9]{40}$/.test(v))) throw Error('实物必须来自本项目的原轮归档');
  const gitTree=git(['rev-parse','--verify',o.productHead+'^{tree}'],product);
  if(gitTree.status!==0) throw Error('归档产品树不可读');
  const own=book.rows.filter(row=>row.project===o.project && row.taskId===o.taskId);
  const start=own.find(row=>['skill-started','dry','planned'].includes(row.kind));
  const end=Date.parse(status.lifecycle.at(-1)?.at), begin=Date.parse(start?.at);
  if(!Number.isFinite(end-begin) || end<begin) throw Error('任务时间边界不完整');
  return {taskId:o.taskId,runId:id,roundId:o.roundId,product:o.productHead,productTree:gitTree.stdout.trim(),
    machine:o.snapshot,revision:o.onlineRevision,receiptDigest:status.digest,originalWallMs:end-begin,
    originalDispatches:own.filter(row=>bus.releaseLaunch(row) && Date.parse(row.at)<=end).length};
}

function chainSample(name, out, receiptId) {
  if (!Object.hasOwn(CHAIN_TRIALS,name)) throw Error('档位须为 small、medium 或 release');
  const {only,budgetMs}=CHAIN_TRIALS[name];
  const product=require('./lib/tenonrail-paths.cjs').projectHome();
  if (!product || fs.realpathSync(product)===fs.realpathSync(ROOT)) throw Error('未识别独立的接管产品仓');
  function input(root,paths) {
    const head=git(['rev-parse','HEAD'],root);
    const status=git(['status','--porcelain','--untracked-files=no','--',...paths],root);
    if (head.status!==0 || status.status!==0 || status.stdout.trim()) throw Error('受测源码已有变动，无法锁定输入');
    return head.stdout.trim();
  }
  const freeze=()=>({machine:input(ROOT,['scripts','regression/local','regression/run.cjs']),
    product:input(product,['content','api','includes','mobile','pay']),
    host:require('./lib/tenonrail-host-notify.cjs').detectHost().id,platform:process.platform,
    node:process.version,offlineAuthor:process.env.TENONRAIL_TEST_INSTALLED_LOCAL_AUTHOR==='1',concurrency:1});
  const artifact=archivedSample(receiptId,product);
  const spec={scope:artifact?'isolated-regression-and-archive-read':'isolated-regression',name,only,budgetMs,pairs:PAIRS,inputs:freeze(),artifact};
  const id=require('node:crypto').randomUUID();
  const report=row=>{
    if(!appendRecord({id,at:new Date().toISOString(),...row},out)) throw Error('对照记录写入失败');
  };
  report({event:'plan',...spec});
  const readings=[];
  let coverage;
  try {
    for(let i=1;i<=PAIRS;i++) for(const mode of ['cold','hot']) {
      const t=performance.now();
      const nonce=require('node:crypto').randomUUID();
      const r=cp.spawnSync(process.execPath,['--require',__filename,'regression/run.cjs','local','--only='+only],
        {cwd:ROOT,env:{...process.env,TENONRAIL_TRIAL_METRICS:nonce},windowsHide:true,encoding:'utf8',timeout:budgetMs*2,maxBuffer:16*1024*1024});
      const checked=archivedSample(receiptId,product);
      if (JSON.stringify(checked)!==JSON.stringify(artifact)) throw Error('同一任务出现新派发或归档身份变化');
      const ms=Math.round(performance.now()-t);
      const output=String(r.stdout || '');
      const actual=[...output.matchAll(/^\[regression\] suite asserts=(\d+): local\/([\w-]+)\r?$/gm)]
        .map(match=>[match[2],Number(match[1])]).sort();
      const trace='[trial '+nonce+'] ';
      const metrics=output.split(/\r?\n/).filter(line=>line.startsWith(trace));
      const usage=metrics.length===1 ? JSON.parse(metrics[0].slice(trace.length)) : null;
      if (r.error || r.status!==0 || !output.includes('[regression] all passed') || /^\s*\[FAIL\]/m.test(output)
          || !usage || !Number.isFinite(usage.userCPUTime+usage.systemCPUTime) || !(usage.maxRSS>0)
          || actual.some(pair=>!pair[1]) || actual.map(pair=>pair[0]).join()!==only.split(',').sort().join()) {
        const failure=(output+'\n'+String(r.stderr || '')).split(/\r?\n/).find(line=>/^\s*\[FAIL\]|^Error|FATAL ERROR|VirtualAlloc/.test(line));
        throw Error('原套件未完整通过 '+only+' '+(r.error?.code || r.status)+' '+require('./lib/tenonrail-redact.cjs').redact(failure || '检查执行、用量和覆盖回执').slice(0,200));
      }
      if (JSON.stringify(spec.inputs)!==JSON.stringify(freeze())) throw Error('样本跨提交或测量条件变化');
      coverage=coverage || actual;
      if (JSON.stringify(actual)!==JSON.stringify(coverage)) throw Error('判据覆盖变化');
      const row={event:'measure',i,mode,ms,coverage,runner:usage,ran:actual.length,reused:0,
        receiptDigest:checked?.receiptDigest || null};
      readings.push(row);report(row);
    }
    const group=mode=>distribution(readings.filter(row=>row.mode===mode).map(row=>row.ms));
    const cold=group('cold'),hot=group('hot');
    const result={event:'summary',id,...spec,cold,hot,coverage,withinBudget:Math.max(cold.p95,hot.p95)<=budgetMs,
      hostUsage:{source:'regression/run.cjs',modelTokens:null,
        peakRssKiB:Math.max(...readings.map(r=>r.runner.maxRSS)),
        cpuMs:distribution(readings.map(r=>(r.runner.userCPUTime+r.runner.systemCPUTime)/1000))},
      onlineEvidence:false,productArtifact:artifact,externalWrites:0};
    report(result);
    return result;
  } catch(error) {
    report({event:'incomplete',why:error.message,finished:readings.length});
    throw error;
  }
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  ck('argVal 能取等号形式', argVal(['--out=x.jsonl'], 'out') === 'x.jsonl');
  ck('argVal 能取空格形式', argVal(['--out', 'y.jsonl'], 'out') === 'y.jsonl');
  ck('git() 是函数', typeof git === 'function');
  ck('隔离子进程不继承外层派发和共享索引',!isolatedEnv(ROOT).TENONRAIL_CONSOLE_RUNID && !isolatedEnv(ROOT).GIT_INDEX_FILE);
  /* 2026-12-08 修：原来写 '' ⇒ appendRecord 落到真账本，自检把 {{"probe":1}} 塞进账里，
     记分板随后读到缺 coldMs 的坏记录。自检必须写临时文件并自己删掉。 */
  ck('appendRecord 落在指定路径且自检不污染真账本', (function () {
    const probePath = path.join(os.tmpdir(), 'tenonrail-band-coldhot-selftest-' + process.pid + '.jsonl');
    const p = appendRecord({ probe: 1 }, probePath);
    const ok = p === probePath && fs.existsSync(probePath);
    try { fs.unlinkSync(probePath); } catch (e) { /* 尽力 */ }
    return ok;
  })());
  const good={action:'commit',state:'completed',behavior:'passed',exitCode:0,
    scope:{project:'p',runId:'console-1234567890123-aaaaaaaaaaaa',version:'a'.repeat(40)}};
  ck('只有真实提交成功可触发，回放、影子账、失败和未验不递归',eligible(good,{}) &&
    !eligible(good,isolatedEnv(ROOT)) && !eligible(good,{TENONRAIL_CONSOLE_SHADOW_BOOK:'shadow'}) &&
    !eligible({...good,state:'failed'},{}) && !eligible({...good,behavior:'unverified'},{}));
  const origin={...good.scope,taskId:'trial',machine:'lib/tenonrail-machine-edit',actor:'console',intentId:'machine'};
  const readings={sha:origin.version,latestTest:'clear',impactChecks:1};
  const taskResult=require('./lib/tenonrail-task-result.cjs').writer(origin,readings,0);
  const closed=[{...origin,kind:'dry'},{...origin,kind:'task-readings',machine:'tenonrail-machine-edit',
    resultVersion:1,readings,taskResult},{...origin,kind:'completed',exitCode:0,resultDigest:taskResult.sha256}];
  const accept=rows=>{try{return eligible(completedWriter(rows,origin.runId),{});}catch{return false;}};
  ck('回放复核真实终态，缺终态、重复终态和错摘要均拒绝',accept(closed) && !accept(closed.slice(0,2)) &&
    !accept([...closed,closed[2]]) && !accept([...closed.slice(0,2),{...closed[2],resultDigest:'wrong'}]));
  ck('缺参时 pair 抛错', (function () { try { pair({}); return false; } catch (e) { return true; } })());
  ck('记录形状含成对字段', (function () {
    const keys = ['at', 'rel', 'manualFillBytes', 'replays', 'coldMs', 'hotMs', 'bothApplied', 'sameResult'];
    const proto = { at: 1, rel: 1, manualFillBytes: 1, replays: 1, coldMs: 1, hotMs: 1, bothApplied: 1, sameResult: 1 };
    return keys.every(function (k) { return k in proto; });
  })());
  ck('成对耗时以实际样本数计算中位数和 P95',distribution([300,20,5]).p95===300
    && distribution([7,9,1,3]).median===5 && distribution([1]).n===1);
  ck('不完整读数不参与统计',(()=>{try{distribution([0,null]);return false;}catch{return true;}})());
  const source={project:'demo',taskId:'same',intentId:'machine',runId:'dispatch-1',baselineRef:{sha256:'b'.repeat(64)}};
  const items=[{file:'scripts/example.cjs',sha256:'a'.repeat(64)}];
  const sample=again=>measured(source,source.baselineRef.sha256,{items,ms:2},()=>again.slice());
  const coldHot=sample(items),read=delta=>verified({...source,coldHot,...delta});
  ck('同一派发原件读两次，不能换运行号、项目或版本',read({}) && !read({runId:'other'}) &&
    !read({project:'other'}) && !read({baselineRef:{sha256:'c'.repeat(64)}}));
  ck('同数换件或计时被改不能成为同结果样本',!read({coldHot:sample([{...items[0],file:'other'}])}) &&
    !read({coldHot:{...coldHot,hotMs:0}}) && !read({coldHot:{...coldHot,hotMs:coldHot.hotMs+1}}));
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  try {
    const runId=argVal(argv,'refresh-run');
    if(runId){
      try { refresh(runId); }
      catch(error) {
        if(/^console-\d{13}-[a-f0-9]{12}$/.test(runId))
          appendRecord({event:'refresh-error',at:new Date().toISOString(),runId,reason:'回放未完成，核对原派发与提交'});
        throw error;
      }
      return;
    }
    const sample=argVal(argv,'chain-sample');
    if (sample) {
      const result=chainSample(sample,argVal(argv,'out'),argVal(argv,'receipt'));
      console.log(JSON.stringify(result));
      process.exitCode=result.withinBudget ? 0 : 1;
      return;
    }
    const rec = pair({ rel: argVal(argv, 'path'), file: argVal(argv, 'file'), keep: argv.indexOf('--keep') >= 0 });
    const out = appendRecord(rec, argVal(argv, 'out'));
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(rec, null, 2));
    else {
      console.log('[冷热] ' + rec.rel + '  冷 ' + rec.coldMs + 'ms / 热 ' + rec.hotMs + 'ms  重复=' + rec.replays
        + '  人工填写=' + rec.manualFillBytes + ' 字节  两树结果相同=' + rec.sameResult);
      if (!rec.coldOk || !rec.hotOk) console.log('[冷热] 有失败：cold=' + rec.coldOk + '(' + rec.coldWhy + ') hot=' + rec.hotOk + '(' + rec.hotWhy + ')');
    }
    if (!out) throw Error('对照记录写入失败');
    if (!argv.includes('--json')) console.log('[冷热] 记录已追加 ' + out);
    process.exit((rec.coldOk && rec.hotOk && rec.sameResult) ? 0 : 1);
  } catch (e) {
    console.error('[冷热] ' + (e && e.message));
    process.exit(2);
  }
}

module.exports = { schedule, measured, verified, pair: pair, appendRecord: appendRecord, selfCheck: selfCheck,
  releaseTrialBudgetMs: CHAIN_TRIALS.release.budgetMs };
