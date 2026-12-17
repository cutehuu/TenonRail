'use strict';
/**
 * 鲁班锁 · 落刀撤回归属，按原任务、产品提交和已审替换推导未提交改动的逆向片段。
 * 只提供复审依据，不写文件，不从文件名或文字描述推断撤回权限。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const hash = text=>crypto.createHash('sha256').update(text).digest('hex');
const lf = s=>s.replace(/\r\n/g,'\n');
const scope = require('./tenonrail-draft-anchor-scope.cjs');

function unique(text, sample) {
  const pos = text.indexOf(sample);
  if (!sample || pos<0 || text.indexOf(sample,pos+1)>=0) throw Error('原片段缺失或重复');
  return pos;
}

function bytesFromGit(home, source, file) {
  const {gitAt}=require('./tenonrail-project-git.cjs');
  const staged=gitAt(home,['--no-replace-objects','diff','--cached','--quiet','--',file]);
  if (staged.status!==0) throw Error('目标有暂存内容或暂存状态不可核');
  const result=gitAt(home,['--no-replace-objects','show',source.base+':'+file],undefined,null);
  if (result.status!==0 || !result.stdout) throw Error('目标来源提交不可读');
  const bytes=result.stdout, raw=bytes.toString('utf8');
  if (!Buffer.from(raw).equals(bytes) || raw.includes('\0')) throw Error('原件不是无损文本');
  // Git 中可能是 LF，工作树可能是 CRLF。只认原写入回执准确命中的字节。
  const before=[raw,lf(raw),lf(raw).replace(/\n/g,'\r\n')].find(x=>hash(x)===source.before);
  if (!before) throw Error('来源提交不能重建本次写入前的字节');
  return before;
}

function forward(before, steps, afterHash) {
  const text=lf(before);
  const edits=steps.map(s=>{
    if (s.op!=='replace' || s.count!==1 || !s.newText?.trim()) throw Error('仅核对已审唯一替换');
    const start=unique(text,s.oldText);
    return {start,end:start+s.oldText.length,value:s.newText};
  }).sort((a,b)=>b.start-a.start);
  let result=text,limit=text.length;
  for (const edit of edits) {
    if (edit.end>limit) throw Error('原单修改范围交叠');
    result=result.slice(0,edit.start)+edit.value+result.slice(edit.end);
    limit=edit.start;
  }
  const bytes=before.includes('\r\n') ? result.replace(/\n/g,'\r\n') : result;
  if (!edits.length || hash(bytes)!==afterHash) throw Error('原稿无法重建写后实物');
  return bytes;
}

// 从两端核对旧行在当前件中的位置。只接受保留下来的原行和能区分的新增行。
function align(lines, current, forward) {
  const result=[];
  let i=forward?0:lines.length-1, j=forward?0:current.length-1, step=forward?1:-1;
  for (;i>=0 && i<lines.length;i+=step) {
    while (j>=0 && j<current.length && lines[i]!==current[j]) j+=step;
    if (j<0 || j>=current.length) throw Error('原片段已被并发修改');
    result[i]=j;
    j+=step;
  }
  return result;
}

function inverse(file, original, applied, live) {
  const a=lf(original).split('\n'), b=lf(applied).split('\n'), c=lf(live).split('\n');
  if (a.at(-1)==='' && b.at(-1)==='') { a.pop(); b.pop(); }
  let start=0, suffix=0;
  while (start<a.length && start<b.length && a[start]===b[start]) start++;
  while (suffix<a.length-start && suffix<b.length-start && a.at(-1-suffix)===b.at(-1-suffix)) suffix++;
  if (start===a.length && start===b.length) throw Error('无可撤回差异');
  if (start+suffix===a.length || start+suffix===b.length) {
    if (start>0) start--;
    else if (suffix>0) suffix--;
    else throw Error('整文件新增或删除不能作为片段撤回');
  }
  const end=b.length-suffix;
  // 文件末尾没有换行时，给未改过的末行追加注释也属于邻接增量。
  // 仅当整份写后字节仍连续存在、增量与改动行不相交才可用原行定位。
  const outside=(suffix>0 && live.startsWith(applied)) || (start>0 && live.endsWith(applied));
  const lines=outside ? b : c;
  const left=align(b,lines,true),right=align(b,lines,false);
  for (let i=start;i<end;i++) if (left[i]!==right[i] || left[i]!==left[start]+i-start)
    throw Error('改动区有同事新增内容或位置不唯一');
  if (start===0 && suffix===0 && (a.length!==1 || b.length!==1))
    throw Error('不能整件撤回');
  let from=b.slice(start,end).join('\n'), to=a.slice(start,a.length-suffix).join('\n');
  if (start===0 && suffix===0) {
    // 单行配置只给出可唯一定位的取值，不能拿整行覆盖同事的新内容。
    const line=/^(.+?[=:]\s*)([^;\s]+)(\s*;?\s*)$/u;
    const prev=line.exec(from), next=line.exec(to);
    if (!prev || !next || prev[1]!==next[1] || prev[3]!==next[3]) throw Error('缺可区分的局部取值');
    from=prev[2]; to=next[2];
  }
  if (!from.trim() || !to.trim() || from===to || from.length>8000 || to.length>8000)
    throw Error('片段超出字面替换范围');
  unique(lf(live),from);
  return {file,before:from,after:to};
}

function fromRecord(home, row, steps, saved) {
  const source=row.knifeSource, file=row.path;
  const before=bytesFromGit(home,source,file);
  const applied=forward(before,steps.filter(s=>s.file===file),source.after);
  const live=fs.readFileSync(scope.localTarget(home,file));
  const text=live.toString('utf8');
  if (!Buffer.from(text).equals(live)) throw Error('现件不是无损文本');
  const sourceProof={batch:row.knifeBatch,from:source.base,acceptedRunId:source.acceptedRunId,dispatch:source.dispatch};
  if(saved && saved.file===file && hash(live)===saved.after) {
    // 换入后可能还没写回执。仅为原批次重建步骤，不能将当前内容当作新的待写前像。
    const change=inverse(file,before,applied,applied);
    return {change,write:{file,before:saved.before,after:saved.after},...sourceProof};
  }
  const change=inverse(file,before,applied,text);
  const [write]=scope.projectWrites(home,[{op:'replace',file,oldText:change.before,newText:change.after,count:1}]);
  if (hash(live)!==write.before) throw Error('生成撤回依据时现件发生变化');
  return {change,write,...sourceProof};
}

// 每次从机器账、产品账及 Git 对象重新计算，调用方只能点名原任务。
function inspectTask({project,taskId},saved) {
  const key={project,taskId};
  if (!project || !taskId) throw Error('缺项目或原任务');
  const book=require('./tenonrail-console-bus.cjs').inspect();
  const map=require('../tenonrail-intent-map.cjs');
  const basis=map.revisions(key,book).at(-1);
  if (!basis) throw Error('缺原单依据');
  const boundary=require('./tenonrail-intent-boundary.cjs');
  boundary.beforeCut(basis);
  const home=boundary.registered(project);
  const batch=require('./tenonrail-knife-batch.cjs');
  const flight=batch.queued(home);
  if (flight && !saved?.digest) throw Error('落刀批次尚未收口');
  const own=book.rows.filter(r=>r.taskId===taskId && r.project===project);
  const record=own.findLast(r=>r.kind==='draft-accepted');
  if (!record?.runId || !/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(record.plan)
      || own.some(r=>r.kind==='skill-cancelled' || r.kind==='draft-superseded' && r.previousPlan===record.plan))
    throw Error('原受理稿已失效');
  const machineHome=path.resolve(__dirname,'../..');
  const body=lf(fs.readFileSync(scope.localTarget(machineHome,record.plan),'utf8'));
  const tags=Array.from(body.matchAll(/^<!-- tenonrail-intent (.+) -->$/gm));
  if (tags.length!==1 || tags[0][1]!==JSON.stringify(map.identity(basis))) throw Error('原话与原稿不一致');
  const report=require('./tenonrail-knife-machine.cjs').inspect(body,home);
  if (!report.reviewed?.length) throw Error('原稿缺可证明的替换步');
  const steps=report.reviewed;
  const source=batch.originOf([[project,taskId,record.runId,record.plan,basis.order.base]],steps);
  const ledger=require('./tenonrail-machine-ledger.cjs');
  const rows=ledger.readLedger(home);
  const pieces=[],closed=[];
  let authorized=false;
  if (basis.original===basis.effective && !basis.replaces && map.failureClause(basis.original)) {
    const current=map.assess(body,key,record.plan);
    if (!current.ok || !current.review?.ok || current.version!==basis.version) throw Error('撤回前原话复审失效');
    const files=steps.map(s=>s.file);
    boundary.checkFiles(basis.order,project,home,files);
    require('./tenonrail-intent-policy.cjs').evaluate(basis,files);
    authorized=true;
  }
  for (const file of new Set(steps.map(s=>s.file))) {
    let row=ledger.lastFor(rows,file);
    const prior=saved?.writes?.find(item=>item.file===file);
    if(saved && row?.knifeReversal) {
      const undo=row.knifeReversal;
      if(row.project!==project || row.machine!=='tenonrail-knife-line' || row.action!=='apply' || !prior ||
         undo.project!==project || undo.taskId!==taskId || undo.runId!==saved.runId || undo.digest!==saved.digest ||
         undo.before!==prior.before || undo.after!==prior.after || row.hash!==prior.after.slice(0,16) ||
         hash(fs.readFileSync(scope.localTarget(home,file)))!==prior.after) throw Error('已撤回实物与原单不符');
      closed.push(row.knifeBatch);
      row=ledger.lastFor(rows.slice(0,rows.indexOf(row)),file);
      if(!row || row.knifeBatch!==undo.batch)throw Error('原落刀与恢复回执不相邻');
    }
    const origin=row?.knifeSource;
    if (row?.action!=='apply' || row.project!==project || row.machine!=='tenonrail-knife-line'
        || !/^[a-f0-9]{32}$/.test(row.knifeBatch) || !origin || row.hash!==origin.after?.slice(0,16)
        || Object.keys(source).some(k=>origin[k]!==source[k])) throw Error('写入归属与当前任务不符 '+file);
    pieces.push(fromRecord(home,row,steps,prior));
  }
  if (new Set(pieces.map(p=>p.batch)).size!==1) throw Error('原任务的改件来自不同批次');
  if(new Set(closed).size>1)throw Error('撤回回执批次不一致');
  const digest=map.digest([basis.version,pieces]);
  if(saved && (saved.digest!==digest || saved.version!==basis.version ||
      map.digest(saved.writes)!==map.digest(pieces.map(p=>p.write)))) throw Error('撤回范围或实物变化');
  const complete=closed.length===pieces.length && !flight;
  if(!flight && !complete && (closed.length || pieces.some(p=>
      hash(fs.readFileSync(scope.localTarget(home,p.write.file)))!==p.write.before)))
    throw Error('有恢复实物而无完整的恢复回执');
  return {project,taskId,version:basis.version,pieces,digest,authorized,flight,restored:complete?closed[0]:null};
}

// 只给原派发留下可复核的候选摘要，既有停止和重试分支仍由走链机负责。
function afterFailure(key, runId, saved) {
  if (!runId) return null;
  try {
    const book=require('./tenonrail-console-bus.cjs').inspect();
    if (book.readError || book.damagedLines.length) return null;
    const rows=book.rows.filter(r=>r.taskId===key.taskId && r.project===key.project);
    const accepted=rows.findLast(r=>r.kind==='draft-accepted');
    const actions=rows.filter(r=>r.intentId==='cut');
    const attempt=actions.filter(r=>r.runId===runId);
    if (!accepted || attempt.length!==2 || attempt[0].kind!=='dry' || attempt[1].kind!=='failed'
        || !(attempt[1].exitCode>0) || actions.at(-1)!==attempt[1] || rows.indexOf(accepted)>=rows.indexOf(attempt[0]))
      return null;
    const report=inspectTask(key,saved);
    const allowed=report.authorized && report.pieces.every(p=>p.dispatch===runId) &&
      attempt[0].machine==='tenonrail-kickoff-cut' && attempt[1].machine==='tenonrail-kickoff-cut';
    const evidence={runId,version:report.version,digest:report.digest,files:report.pieces.map(p=>p.change.file)};
    if(!allowed)return {...evidence,state:'evidence-only'};
    const state=report.restored?'restored':report.flight?'resuming':'authorized';
    return {...evidence,state,batch:report.restored,writes:report.pieces.map(p=>p.write)};
  } catch (error) {
    return {runId,state:'unverified',why:error.message};
  }
}

function selfCheck() {
  const checks=[];
  const pass=(name,ok)=>checks.push({name,ok:!!ok});
  const file='content/component.js', original='before\nopen(1);\nafter\n', applied='before\nopen(2);\nafter\n';
  const deny=live=>{try {inverse(file,original,applied,live);return false;}catch{return true;}};
  const other='heading\n'+applied+'footer\n';
  const edit=inverse(file,original,applied,other);
  pass('只恢复原动作并保留同事前后新增内容',edit.before==='open(2);' && other.replace(edit.before,()=>edit.after)==='heading\n'+original+'footer\n');
  pass('重复片段、同一处改写和移除均无撤回依据',
    deny(applied+applied) && deny(applied.replace('2','3')) && deny(original));
  const tail=applied.trimEnd(), head=original.trimEnd();
  pass('无换行的未改末行允许同事追加，末行本身是目标时拒绝',
    inverse(file,head,tail,tail+' // note').before==='open(2);' &&
    (()=>{try {inverse(file,'a\nb','a\nc','a\nc // note');return false;}catch{return true;}})());
  pass('单行只返回唯一取值',inverse(file,'let n=1;','let n=2;','let n=2;').before==='2');
  let refused=false;
  try { inverse(file,'one\ntwo','other\nnew','other\nnew'); } catch { refused=true; }
  pass('无共同上下文拒绝整件覆盖',refused);
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={inspectTask, inverse, afterFailure, selfCheck};
