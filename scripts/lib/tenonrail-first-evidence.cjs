'use strict';
/** 首件采用核对。按原任务和运行定位封存件，从首次正文反解实际读取口并核对选口来源和直写预演实收。
 * @partWhen 机器正文或写稿步骤首次构造时封存，按原任务和运行复算接口来源
 * @partCaller scripts/lib/tenonrail-first-body.cjs#reserve
 * @partCaller scripts/lib/tenonrail-first-body.cjs#proof
 * @partCaller scripts/lib/tenonrail-first-body.cjs#adoption
 * @partCaller scripts/lib/tenonrail-task-result.cjs#adoption
 * @partCaller scripts/lib/tenonrail-first-body.cjs#sealSteps
 * @partCaller scripts/lib/tenonrail-task-result.cjs#draftAdoption
 */
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const root=fs.realpathSync.native(path.resolve(__dirname,'../..'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{reason:code});};
const ref=({intentVersion,decisionVersion,decisionDigest})=>({intentVersion,decisionVersion,decisionDigest});

function prefixFor(book,runId,create=false) {
  const home=path.resolve(book);
  const local=path.join(root,'docs','_机器账本','册','console-dispatch.jsonl');
  const dir=home===local?path.join(root,'.tenonrail','first-bodies'):home+'.first';
  if(create)fs.mkdirSync(dir,{recursive:true});
  need(!path.relative(dir,fs.realpathSync.native(dir)),'unsafe-archive');
  return path.join(dir,hash(runId));
}

function reserve(book,request) {
  const prefix=prefixFor(book,request.runId,true);
  fs.writeFileSync(prefix+'.request.json',JSON.stringify(request),{flag:'wx',mode:0o600});
  return prefix;
}

const same=require('node:util').isDeepStrictEqual;
function proof(book,first,request,selected) {
  return {format:1,book:hash(fs.realpathSync.native(book)),runId:request.runId,
    request:hash(JSON.stringify(request)),first:first.archive,selected};
}

// 只接受按原任务定位的封存件。调用方无权指定归档目录、操作或成功结论。
// 两路回读只认原派发封存的对照，查询时不再执行项目。
function readReplay(prefix,decision,first) {
  return require('./tenonrail-draft-replay.cjs').read(prefix,decision,first);
}

function adoption(book,{project,taskId,runId},decision,candidate) {
  const op=decision.chosen,file=op.file;
  const prefix=prefixFor(book,runId);
  const bytes=suffix=>{
    const f=prefix+suffix;
    need(!path.relative(f,fs.realpathSync.native(f)) && fs.lstatSync(f).isFile(),'unsafe-evidence');
    return fs.readFileSync(f,'utf8');
  };
  const request={format:1,project,taskId,runId,sequence:1,file,...ref(decision),operation:op};
  const raw=bytes('.json'),{body}=JSON.parse(raw);
  const first={...ref(decision),sequence:1,archive:hash(raw),sha256:hash(body)};
  need(decision.project===project && decision.taskId===taskId && decision.write===false &&
    decision.producer==='machine' && op.producer==='machine' && decision.writes.length===1 &&
    decision.writes[0].file===file && decision.writes[0].sha256===op.restore &&
    bytes('.request.json')===JSON.stringify(request) && raw===JSON.stringify({...request,body}) &&
    same(candidate.first,first),'wrong-first');
  const use=bytes('.use.json'),{selected}=JSON.parse(use);
  const observation=hash(use);
  need(use===JSON.stringify(proof(book,first,request,selected)) && candidate.observation===observation &&
    candidate.stage==='previewed' && candidate.write===false && candidate.delivered===false &&
    same(candidate.preview,{received:first.sha256,accepted:true,code:null}) &&
    candidate.receivedFor===hash(JSON.stringify([observation,file,op.restore,first.sha256])),'wrong-preview');
  const checked=verifySelection(body,op,selected,{file,first:first.sha256,archive:first.archive,observation,
    receivedFor:candidate.receivedFor});
  if(candidate.comparison || fs.existsSync(prefix+'.replay.json')){
    const comparison=readReplay(prefix,decision,{...request,...first});
    need(same(comparison,candidate.comparison),'wrong-comparison');
    if(comparison.status!=='passed')return {...checked,comparison,status:'failed',reason:comparison.reason};
    return {...checked,comparison};
  }
  return checked;
}

// 先从首次产物反解接口，再比较构造时是否真的从决定中取得它。两种产物共用同一判定。
function verifySelection(body,op,selected,marks) {
  const actual=require('./tenonrail-config-readers.cjs').firstRead(body,op);
  const expected=op.kind==='read-config'?[['port',op.port]]:[['ifPresent',op.ifPresent],['otherwise',op.otherwise]];
  const evidence={...marks,actual};
  if(!same(actual,expected))return {...evidence,status:'failed',reason:'different-interface'};
  if(!same(selected,actual.map(([field,name])=>({field,name,fromDecision:true}))))
    return {...evidence,status:'failed',reason:'detached-selection'};
  return {...evidence,status:'passed'};
}

// 采用以首个步骤还原出的表达式为准。查询历史只使用当时的原件，不读之后改过的产品。
function stepUse(decision,{source,orchestration:o,selected}) {
  const fail=reason=>({status:'failed',reason});
  if(!decision)return fail(o?.gaps?.[0]?.kind || 'missing-decision');
  const op=decision.chosen,file=op.file;
  if(!o?.stepsReady || !o.complete || o.gaps?.length!==0 || o.steps?.length!==1 ||
      o.landDraft?.length!==1)return fail(o?.gaps?.[0]?.kind || 'missing-first-step');
  const step=o.steps[0];
  const {oldText,newText}=step;
  if(!oldText?.trim() || !newText?.trim() || oldText===newText ||
      !same(step,require('./tenonrail-step-ir.cjs').normalize({op:'replace',file,oldText,newText})) ||
      o.landDraft[0]!==require('./tenonrail-draft.cjs').landText(file,oldText,newText,1))
    return fail('different-step');
  const chunks=source.split(oldText);
  if(chunks.length!==2 || hash(source)!==op.restore || !o.anchors.some(a=>a.file===file &&
      a.line===chunks[0].split('\n').length && a.text===oldText))return fail('wrong-anchor');
  const body=chunks.join(newText);
  try {return verifySelection(body,op,selected,{file,symbol:op.symbol,original:op.restore,candidate:hash(body)});}
  catch(e){return fail(e.code || 'invalid-operation');}
}

function draftRequest({project,taskId,runId},decision,file) {
  return {format:1,project,taskId,runId,sequence:1,file,...(decision?{...ref(decision),operation:decision.chosen}:{})};
}

function sealSteps(prefix,request,decision,observed) {
  const raw=JSON.stringify({...request,...observed});
  if(prefix) {
    fs.writeFileSync(prefix+'.json',raw,{flag:'wx',mode:0o600,flush:true});
    need(fs.readFileSync(prefix+'.json','utf8')===raw,'seal-mismatch');
  }
  const first={...request,write:false,delivered:false,archived:!!prefix,archive:hash(raw),
    adoption:stepUse(decision,observed)};
  if(prefix && first.adoption.status==='passed')
    first.replay=require('./tenonrail-draft-replay.cjs').run(prefix,decision,first);
  return first;
}

// 核对使用的是原决定的运行号。重投任务另有本次运行号，由请求和首次原件共同绑定。
function scopeFailure(expected,d,receipt,observed,first,bytes) {
  const {scopeIssue:issue}=receipt;
  need(issue?.stage==='current' && issue.runId===d.runId && typeof issue.kind==='string',
    'wrong-scope-origin');
  const {source,orchestration:o,selected}=observed;
  const reason='missing-scope';
  const base={status:'failed',reason,scopeIssue:issue,archive:first.archive};
  if(first.adoption.status==='failed') {
    const gap=o.gaps?.[0];
    need(source==='' && same(selected,[]) && same(o.steps,[]) && same(o.landDraft,[]) &&
      o.complete===false && o.stepsReady===false && o.gaps.length===1 && gap.file===expected.file &&
      gap.kind===reason && same(gap.scopeIssue,issue) && same(receipt,{...first,scopeIssue:issue}),
      'wrong-scope-refusal');
    return {...base,stage:'before-generation'};
  }
  const raw=bytes('.recheck.json'),recheck=hash(raw);
  need(first.adoption.status==='passed' && raw===JSON.stringify({...expected,archive:first.archive,scopeIssue:issue}) &&
    same(receipt,{...first,scopeIssue:issue,stale:reason,recheck}),'wrong-recheck');
  return {...base,stage:'after-seal',recheck};
}

function draftAdoption(book,key,d,receipt) {
  const file=d===null?receipt.file:d.chosen.file;
  const prefix=prefixFor(book,key.runId);
  const bytes=suffix=>{
    const f=prefix+suffix;
    need(!path.relative(f,fs.realpathSync.native(f)) && fs.lstatSync(f).isFile(),'unsafe-evidence');
    return fs.readFileSync(f,'utf8');
  };
  const expected=draftRequest(key,d,file);
  const raw=bytes('.json');
  const {source,orchestration,selected}=JSON.parse(raw);
  need(bytes('.request.json')===JSON.stringify(expected) &&
    raw===JSON.stringify({...expected,source,orchestration,selected}),'wrong-steps');
  const adoption=stepUse(d,{source,orchestration,selected});
  if(d===null){
    // 未取得决定时只认原运行的空步骤和故障。即使以后已能读到决定，也不能回填它的引用。
    const gap=orchestration.gaps?.[0],issue=gap?.processIssue;
    need(source==='' && same(selected,[]) && same(orchestration.steps,[]) && same(orchestration.landDraft,[]) &&
      orchestration.complete===false && orchestration.stepsReady===false && orchestration.gaps?.length===1 &&
      gap.file===file && typeof file==='string' && /^[a-z][a-z0-9-]{0,62}$/.test(gap.kind) &&
      adoption.status==='failed' && adoption.reason===gap.kind,'wrong-refusal');
    if(issue)need(issue.runId===key.runId && Object.keys(issue).length===5 &&
      (issue.kind==='interrupted' && gap.kind==='interrupted-decision' &&
         (issue.exitCode!==0 || issue.signal || issue.code) ||
       issue.kind==='invalid-reply' && gap.kind==='unverified-decision' && issue.exitCode===0) &&
      (issue.exitCode===null || Number.isSafeInteger(issue.exitCode)) &&
      (issue.signal===null || /^SIG[A-Z0-9]{1,16}$/.test(issue.signal)) &&
      (issue.code===null || /^[A-Z][A-Z_0-9]{1,39}$/.test(issue.code)),'wrong-process');
    const extra={...(gap.scopeIssue?{scopeIssue:gap.scopeIssue}:{}),...(issue?{processIssue:issue}:{})};
    need(same(receipt,{...expected,write:false,delivered:false,archived:true,archive:hash(raw),adoption,...extra}),
      'wrong-refusal-receipt');
    return {...adoption,archive:receipt.archive,...extra};
  }
  need(d.project===key.project && d.taskId===key.taskId && d.write===false &&
    d.producer==='draft' && d.chosen.producer==='draft' && d.writes.length===1 &&
    d.writes[0].file===file && d.writes[0].sha256===d.chosen.restore,'wrong-steps');
  const first={...expected,write:false,delivered:false,archived:true,archive:hash(raw),adoption};
  // 老回执只认当时的采用。新回执逐次核对回放原件，查询时不重跑项目。
  if(receipt.replay || fs.existsSync(prefix+'.replay.json')){
    need(adoption.status==='passed' && receipt.replay,'missing-replay');
    first.replay=readReplay(prefix,d,first);
  }
  if(receipt.scopeIssue)
    return scopeFailure(expected,d,receipt,{source,orchestration,selected},first,bytes);
  need(!orchestration.gaps?.some(g=>g.scopeIssue) && !fs.lstatSync(prefix+'.recheck.json',{throwIfNoEntry:false}) &&
    same(receipt,first),'wrong-step-receipt');
  return {...adoption,archive:receipt.archive,...(first.replay?{replay:first.replay}:{})};
}

// 只认本次受理产生且已实际回放的原件。后续步骤重新核实决定，不从稿面反推权限。
function activeSteps(bus,basis,review) {
  const {project,taskId,version}=basis,runId=process.env.TENONRAIL_CONSOLE_RUNID;
  const key={project,taskId,runId};
  need(runId && version && process.env.TENONRAIL_PROJECT===project,'wrong-fill-dispatch');
  const current=bus.currentDecision({project,taskId}),d=current.decision;
  need(current.state==='current' && d.producer==='draft' && d.intentVersion===version,'stale-fill-input');
  const page=bus.inspect(),rows=page.rows.filter(r=>r.runId===runId);
  const items=rows.filter(r=>r.kind==='draft-first');
  need(items.length===1 && items[0].actor==='console' && items[0].taskId===taskId && items[0].project===project &&
    !rows.some(r=>['completed','failed','task-readings','unconfirmed','preview'].includes(r.kind)) &&
    review(key,page)?.decisionDigest===d.decisionDigest,'wrong-fill-review');
  const first=items[0].first,book=bus.BOOK();
  const used=draftAdoption(book,key,d,first);
  need(used.status==='passed' && used.replay?.status==='passed','missing-fill-replay');
  const raw=fs.readFileSync(prefixFor(book,runId)+'.json');
  need(hash(raw)===first.archive,'stale-fill-archive');
  return {d,first,orchestration:JSON.parse(raw).orchestration};
}

function slotFile(book,first){return prefixFor(book,first.runId)+'.slots.json';}
function saveSlots(book,first,filled) {
  const {project,taskId,runId,archive,decisionDigest,intentVersion}=first;
  const raw=JSON.stringify({project,taskId,runId,archive,decisionDigest,intentVersion,
    replay:first.replay.sha256,review:filled.identity,md:filled.md});
  fs.writeFileSync(slotFile(book,first),raw,{flag:'wx',mode:0o600,flush:true});
  return readSlots(book,first,{status:'passed',sha256:hash(raw),filled:filled.filled});
}
function readSlots(book,first,receipt){
  const file=slotFile(book,first);
  if(!receipt && !fs.existsSync(file))return null;
  need(first.replay?.status==='passed' && receipt,'missing-slot-receipt');
  if(receipt.status==='failed'){
    need(!fs.lstatSync(file,{throwIfNoEntry:false}) && typeof receipt.reason==='string' && receipt.reason,'wrong-slot-failure');
    return receipt;
  }
  need(receipt.status==='passed' && Number.isSafeInteger(receipt.filled) && receipt.filled>0 &&
    !path.relative(file,fs.realpathSync.native(file)) && fs.lstatSync(file).isFile(),'wrong-slot-receipt');
  const raw=fs.readFileSync(file),data=JSON.parse(raw);
  need(hash(raw)===receipt.sha256 && data.replay===first.replay.sha256 && data.md?.trim() &&
    ['project','taskId','runId','archive','decisionDigest','intentVersion'].every(k=>first[k] && data[k]===first[k]),
    'wrong-slot-archive');
  return receipt;
}


// 登记会改变两份已盘点文件。只在落盘前预测这次写稿应产生的精确字节。
const listFile='regression/ci-subset.json',runnerFile='regression/run.cjs';
function registeredSuite(scope,rows,d) {
  const delta=scope.delta;
  if(!d || d.producer!=='draft' || scope.state!=='changed' || scope.observerChanged ||
      scope.unknown?.length || scope.evidence?.localChanged?.length || delta?.added.length ||
      delta?.removed.length || !same(delta?.modified,[listFile,runnerFile]))return false;
  const entries=rows.filter(r=>r.kind==='draft-registration' && r.decisionDigest===d.decisionDigest);
  if(entries.length!==1)return false;
  const r=entries[0];
  const own=x=>x.actor==='console' && x.project===d.project && x.taskId===d.taskId && x.runId===r.runId;
  const run=rows.filter(own);
  const start=run.find(x=>x.kind==='draft-first');
  const fill=run.find(x=>x.kind==='draft-slots');
  if(!own(r) || start?.first?.decisionDigest!==d.decisionDigest || start.first.replay?.status!=='passed' ||
      !/^docs\/wip\/_drafts\/[^/\\:]+\.md$/.test(r.plan) || fill?.slots?.status!=='passed' ||
      fill.slots.sha256!==r.slots || run.indexOf(start)>=run.indexOf(fill) || run.indexOf(fill)>=run.indexOf(r) ||
      !/^regression\/local\/[a-z0-9-]+-heart\.cjs$/.test(r.file))return false;
  const source=path.join(root,r.file);
  if(!fs.existsSync(source) || !fs.readFileSync(source,'utf8').split(/\r?\n/).includes('// 源稿：'+r.plan))return false;
  return [r.file,listFile,runnerFile].every(file=>{
    const f=path.join(root,file);
    return fs.lstatSync(f,{throwIfNoEntry:false})?.isFile() && !path.relative(f,fs.realpathSync.native(f)) &&
      hash(fs.readFileSync(f))===r.expected?.[file];
  });
}

function selfCheck() {
  const request={runId:'one'},first={archive:hash('first')};
  const get=(r,f=first)=>hash(JSON.stringify(proof(__filename,f,r,[])));
  const checks=[
    {name:'同轮可复算',ok:get(request)===get({...request})},
    {name:'换轮观察不同',ok:get(request)!==get({runId:'two'})},
    {name:'换原件观察不同',ok:get(request)!==get(request,{archive:hash('second')})},
    {name:'换请求观察不同',ok:get(request)!==get({...request,taskId:'other'})}
  ];
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={registeredSuite,activeSteps,saveSlots,readSlots,reserve,proof,adoption,draftRequest,sealSteps,draftAdoption,selfCheck};
if(require.main===module){
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
