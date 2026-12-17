'use strict';
// 同号逐套取证。子进程只写专用 fd，父进程在拆组或复跑前封存本次结果。
// 一次性日志不做恢复依据，正式归档保留有问题的首跑及其后续尝试。
const {createHash}=require('node:crypto');
const {isDeepStrictEqual:same}=require('node:util');
const {redactEvidence}=require('./tenonrail-redact.cjs');
const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const key=s=>s.replace(/^local\//,'').replace(/\.cjs$/,'');
const validDigest=v=>/^[a-f0-9]{64}$/.test(v);
const validTime=v=>Number.isSafeInteger(v) && v>0;
const limit=16384;
const unknown=why=>({known:false,rootCause:'未知',why});

function writer(id) {
  const write=row=>require('node:fs').writeFileSync(3,JSON.stringify({id,...row})+'\n');
  return {
    begin(name,timeoutMs) { write({name,timeoutMs,kind:'begin'}); },
    end(name,timeoutMs,raw,result) {
      // 异常取未裁剪的原栈。断言取这一把的失败与续行，成功正文不跨进程记录。
      const text=raw.ok?'':raw.exceptionText || raw.lines.filter(s=>!/^\[(?:OK|PASS)\]/.test(s)).concat(raw.extraDetail || []).join('\n');
      const detail=redactEvidence(text);
      write({name,timeoutMs,kind:'end',result,rawDigest:hash(text),detail:detail.slice(0,limit),truncated:detail.length>limit});
    }
  };
}

function identity(owner,receiptId,head,productCommit) {
  const {project,taskId,consoleRunId,runId}=owner || {};
  if (![project,taskId,consoleRunId,runId].every(v=>typeof v==='string' && v && v.length<=200 && !/[\r\n\0]/.test(v))
      || !/^[a-f0-9]{32}$/.test(receiptId) || ![head,productCommit].every(v=>/^[a-f0-9]{40}$/.test(v))) return null;
  return {project,taskId,consoleRunId,runId,receiptId,head,productCommit};
}

// 不从混合 stdout 猜失败范围。专用流始末严格配对，进程被杀时仅确认最后确实开始的一把。
function decode(id,text,listed,proof) {
  const complete=[], wanted=new Set(listed), seen=new Set();
  let active=null;
  for (const line of String(text || '').split(/\r?\n/).filter(Boolean)) {
    const row=JSON.parse(line);
    if (row.id!==id || !wanted.has(row.name) || !validTime(row.timeoutMs)) throw Error('串组');
    if (row.kind==='begin' && !active && !seen.has(row.name)) {
      active={name:row.name,timeoutMs:row.timeoutMs};
      seen.add(row.name);
    } else if (row.kind==='end' && active && row.name===active.name && row.timeoutMs===active.timeoutMs
        && row.result?.name===row.name && typeof row.result.ok==='boolean' && validDigest(row.rawDigest)
        && typeof row.truncated==='boolean' && typeof row.detail==='string' && row.detail.length<=limit
        && row.detail===redactEvidence(row.detail)
        && (!proof || same(row.result,proof.suites[complete.length]))) {
      if (!Array.isArray(row.result.failures) || row.result.failures.some(s=>typeof s!=='string' || redactEvidence(s)!==s))
        throw Error('失败明细未脱敏');
      complete.push(row);
      active=null;
    } else throw Error('逐套凭据错位');
  }
  if (proof && (active || complete.length!==listed.length || seen.size!==listed.length)) throw Error('逐套凭据不齐');
  return {complete,active};
}

// 组完成就写，早于拆组和点名诊断。只在机器运行目录建独占新件，拒链接和覆写。
// 待报告交接后可独立从入库 qaCoverage 复核，不依赖会被下一轮替换的快照报告。
function journal(root,scope,rows) {
  const fs=require('node:fs'),path=require('node:path');
  let dir=fs.realpathSync(root);
  for (const part of ['.tenonrail','qa-evidence',hash(scope)]) {
    dir=path.join(dir,part);
    if (!fs.existsSync(dir) && rows) {
      try { fs.mkdirSync(dir,{mode:0o700}); } catch (e) { if (e.code!=='EEXIST') throw e; }
    }
    if (!fs.lstatSync(dir).isDirectory() || path.relative(dir,fs.realpathSync(dir))) throw Error('首跑证据目录异常');
  }
  if (rows) {
    const body={scope,rows};
    fs.writeFileSync(path.join(dir,hash(body)+'.json'),JSON.stringify(body),{mode:0o600,flag:'wx',flush:true});
    return;
  }
  return fs.readdirSync(dir).flatMap(name=>{
    const f=path.join(dir,name),stat=fs.lstatSync(f);
    if (!stat.isFile() || stat.nlink!==1 || !/^[a-f0-9]{64}\.json$/.test(name)) throw Error('首跑证据路径异常');
    const body=JSON.parse(fs.readFileSync(f,'utf8'));
    if (hash(body)+'.json'!==name || !same(body.scope,scope)) throw Error('首跑证据已替换');
    return body.rows;
  }).sort((a,b)=>a.index-b.index);
}

function collect(owner,receiptId,head,productCommit,accountRoot) {
  const scope=identity(owner,receiptId,head,productCommit);
  if (!scope) return null;
  const attempts=[], origins=new Map();
  let writeFailed=false;
  function note({id,phase,group,listed,r,proof}) {
    const start=attempts.length;
    const exit=r.processExit, signal=r.signal || null, errorCode=r.error?.code || null;
    const outcome=proof?'complete':errorCode==='ETIMEDOUT'?'timeout':signal || errorCode || exit!==0 && exit!==1?'interrupted':'missing-receipt';
    const processResult={exit,signal,errorCode,timeoutMs:r.timeoutMs,outcome,outputDigest:hash(r.stdout)};
    let complete=[],active=null;
    try { ({complete,active}=decode(id,r.trace,listed,proof)); }
    catch { processResult.outcome='unverified'; }
    function add(row,status) {
      const initial=origins.get(row.name);
      if (row.result?.ok && !initial && phase!=='diagnose') return;
      const attempt={index:attempts.length,id,phase,group,process:processResult,name:row.name,timeoutMs:row.timeoutMs,
        originId:initial?.id || null,originDigest:initial?.digest || null,
        result:row.result || null,status,rawDigest:row.rawDigest || null,detail:row.detail || '',truncated:row.truncated || false};
      const current={...attempt,digest:hash(attempt)};
      attempts.push(current);
      if (!initial) origins.set(row.name,current);
    }
    for (const row of complete) add(row,row.result.status);
    if (active) add(active,outcome);
    // 未进入某套时只记进程故障，不把超时强行归给相邻套件。
    if (!active && (!proof || processResult.outcome==='unverified')) add({name:null,timeoutMs:null},processResult.outcome);
    if (accountRoot && attempts.length>start) {
      try { journal(accountRoot,scope,attempts.slice(start)); } catch { writeFailed=true; }
    }
  }
  function snapshot() {
    if (accountRoot && attempts.length) {
      try { if (!same(journal(accountRoot,scope),attempts)) writeFailed=true; } catch { writeFailed=true; }
    }
    const payload={version:1,scope,attempts:attempts.slice(),...(writeFailed?{incomplete:true}:{})};
    return {...payload,digest:hash(payload)};
  }
  return {note,snapshot};
}

function valid(envelope,scope) {
  if (!scope || !envelope || !same(envelope.scope,scope) || envelope.version!==1 || !Array.isArray(envelope.attempts)) return false;
  const {digest,...payload}=envelope;
  if (payload.incomplete || hash(payload)!==digest) return false;
  const first=new Map(), ids=new Set();
  for (const {digest:seal,...row} of payload.attempts) {
    const origin=first.get(row.name), unique=JSON.stringify([row.id,row.name]);
    if (row.index!==ids.size || hash(row)!==seal || !row.id || ids.has(unique) || !row.group || !['initial','split','diagnose'].includes(row.phase)
        || (origin?.id || null)!==row.originId || (origin?.digest || null)!==row.originDigest
        || row.phase==='diagnose' && row.name && !origin || row.phase==='initial' && row.name && origin
        || !validDigest(row.process?.outputDigest) || !validTime(row.process.timeoutMs)
        || row.name!==null && (typeof row.name!=='string' || !validTime(row.timeoutMs))
        || row.result && (!validDigest(row.rawDigest) || row.result.name!==row.name || row.status!==row.result.status
          || typeof row.detail!=='string' || row.detail!==redactEvidence(row.detail))) return false;
    ids.add(unique);
    if (!origin) first.set(row.name,{id:row.id,digest:seal});
  }
  return true;
}

// 归档时把两次原文和原报告摘要绑定。错误或缺件只标取证不足，不改原来的判绿标准。
function archive(report,owner,reportDigest) {
  const envelope=report?.firstEvidence;
  if (!envelope) return {};
  const scope=identity(owner || envelope.scope,report.releaseReceipt,report.head,report.productCommit);
  try {
    if (!valid(envelope,scope)) return {firstEvidenceError:'首跑凭据缺失或范围不符'};
    const attempts=envelope.attempts;
    const found=(id,result,phase)=>attempts.filter(r=>r.id===id && (r.phase==='diagnose')===phase
      && r.process.outcome==='complete' && same(r.result,result)).length===1;
    if (!report.suiteResults.every(group=>group.suites.every(row=>row.ok || found(group.id,row,false)))
      || !report.diagnose.every(d=>!d.result || found(d.id,d.result,true))
      || !attempts.every(row=>row.process.outcome!=='complete' || (row.phase==='diagnose'
        ? report.diagnose.some(d=>d.id===row.id && d.exit===row.process.exit && same(d.result,row.result))
        : report.suiteResults.some(g=>g.id===row.id && g.label===row.group && g.suites.some(r=>same(r,row.result))))))
      return {firstEvidenceError:'首跑或点名结果与逐套凭据不符'};
    return {firstEvidence:envelope,firstEvidenceDigest:hash([reportDigest,envelope.digest])};
  } catch { return {firstEvidenceError:'首跑证据格式未知'}; }
}

// row 来自原轮入库归档，order 来源是独立的原派发。旧轮无证据时只返回未知。
function read(row,order,name) {
  try {
    const q=row?.qaCoverage, e=q?.firstEvidence;
    if (!e || q.firstEvidenceError) return unknown(q?.firstEvidenceError || '缺原轮首跑证据');
    const scope=identity({project:order.project,taskId:order.taskId,consoleRunId:order.runId,runId:order.roundId},
      q?.receiptId,order.snapshot,order.productHead);
    if (!scope || !same(scope,identity(row,q.receiptId,row.shipIdentity?.snapshotHead,row.shipIdentity?.productHead))
        || q.head!==scope.head || q.productCommit!==scope.productCommit || !validDigest(q.reportDigest)
        || !valid(e,scope) || hash([q.reportDigest,e.digest])!==q.firstEvidenceDigest) return unknown('原派发、双仓版本或原始凭据不符');
    const attempts=e.attempts.filter(r=>r.name && key(r.name)===key(name));
    const first=attempts[0], reruns=attempts.slice(1);
    if (!first || first.phase==='diagnose' || attempts.some(r=>r.truncated || r.process.outcome==='unverified' || r.name!==first.name)
        || reruns.some(r=>r.originDigest!==first.digest) || attempts.filter(r=>r.phase==='diagnose').length>1)
      return unknown('逐套证据不完整');
    const d=reruns.find(r=>r.phase==='diagnose');
    if (attempts.some(r=>r.process.outcome==='complete' && r.result?.ok===false && r.phase!=='diagnose') && !d)
      return unknown('缺点名复跑证据');
    return {known:true,rootCause:'未知',scope,first,reruns,passedOnRetry:reruns.at(-1)?.result?.ok===true};
  } catch { return unknown('缺原轮证据'); }
}

module.exports={writer,collect,archive,read};
