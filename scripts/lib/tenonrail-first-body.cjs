'use strict';
/** 机器件首份正文。按正式任务的当前决定构造已核实的读取表达式，保存首次原件，只交直写者预演。
 * @partWhen 按有效决定构造读取表达式，保存机器正文或写稿机首次返回的步骤
 * @partCaller scripts/tenonrail-console.cjs#preview
 * @partCaller scripts/lib/tenonrail-draft-analyze.cjs#draftSteps
 */
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const root=fs.realpathSync.native(path.resolve(__dirname,'../..'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{reason:code});};
const ref=({intentVersion,decisionVersion,decisionDigest})=>({intentVersion,decisionVersion,decisionDigest});

function current(key,file) {
  const bus=require('./tenonrail-console-bus.cjs');
  const page=bus.inspect();
  const review=require('./tenonrail-change-decision.cjs').review(key,page);
  need(review && !page.rows.some(r=>r.runId===key.runId &&
    ['task-readings','completed','failed','preview','unconfirmed'].includes(r.kind)),'missing-open-review');
  const {state,decision,code}=bus.currentDecision(key);
  need(state==='current',code||'missing-decision');
  need(decision.project===key.project && decision.taskId===key.taskId &&
    review.decisionDigest===decision.decisionDigest && review.decisionVersion===decision.decisionVersion &&
    review.intentVersion===decision.intentVersion,'wrong-decision');
  const op=decision.chosen;
  need(decision.producer==='machine' && op.producer==='machine' && decision.write===false &&
    decision.writes.length===1 && file===decision.writes[0].file && op.file===file &&
    decision.writes[0].sha256===op.restore && file.startsWith('scripts/') && file.endsWith('.cjs') &&
    decision.order.some(step=>step.id==='compose' && step.proof==='first-body-before-preview'),'wrong-target');
  return decision;
}

// 声明形状、参数与缺省字面量由当前决定的原件校验保证。缺配置时不能改走另一项目。
function compose(source,op,observe=()=>{}) {
  const {kind,parameter,method,key,fallback}=op;
  const quote=JSON.stringify;
  need(/^[A-Za-z_$][\w$]*$/.test(parameter) && method==='read' && key===op.symbol &&
    op.defaultWhen==='absent' && typeof fallback==='string','unsupported-operation');
  // 选项随表达式片段传到最终拼接点。构造后丢弃的片段没有采用记录。
  const origins=new WeakMap();
  const at=(owner,field)=>{
    const name=owner[field];
    need(typeof name==='string' && /^[\w$]+$/.test(name) && name!=='__proto__','invalid-port');
    const fragment=Object.freeze({text:parameter+'['+quote(name)+']'});
    origins.set(fragment,{owner,field,name});
    return fragment;
  };
  let reader;
  if(kind==='read-config')reader=at(op,'port');
  else if(kind==='read-config-by-presence')reader=['(({}).hasOwnProperty.call('+parameter+', '+
    quote(op.ifPresent)+') ? ',at(op,'ifPresent'),' : ',at(op,'otherwise'),')'];
  else need(false,'unsupported-operation');
  const literal=/\breturn[ \t]+(['"])([^'"\\\r\n]*)\1/.exec(source);
  need(literal && literal[2]===fallback,'wrong-fallback');
  const pos=literal.index+literal[0].length-fallback.length-2;
  const expression=[].concat(reader).map(piece=>{
    if(typeof piece==='string')return piece;
    need(origins.has(piece),'unknown-reader');
    const {owner,field,name}=origins.get(piece);
    observe(owner,field,name);
    return piece.text;
  }).join('');
  return source.slice(0,pos)+expression+'.read('+quote(key)+') ?? '+source.slice(pos);
}

// 只有正式派发能占用本轮第一次生成。点名原任务的咨询从同一决定重建，只在返回值保留观察。
function draftSteps(options,generate) {
  if(!options.query)return buildSteps(options,generate);
  // 只读复核在本次同步调用中取得当前决定。封存后仍须重新读取，不能跨次复用。
  const {ask,files,taskId,target}=options.query;
  const {current,analysis}=require('./tenonrail-change-analysis.cjs').draftReview(ask,files,taskId,target);
  const input=require('./tenonrail-change-order.cjs').preview(analysis,analysis.proposal,'draft');
  const ready=input.state==='needs-decision' && input.basis.intentVersion;
  const changeDecision=current.state==='current' && !ready?
    {state:'unavailable',write:false,code:'unverified-order'}:current;
  const d=changeDecision.decision;
  const key={project:d?.project,taskId,runId:d?.runId};
  const replay=buildSteps({key,file:files[0],formal:false,changeDecision,generationInput:input},
    generate,structuredClone(current));
  return {changeAnalysis:analysis,changeDecision,generationInput:input,...replay};
}

function buildSteps({file,key,formal,changeDecision:review,generationInput:input},generate,initial) {
  const bus=require('./tenonrail-console-bus.cjs');
  const evidence=require('./tenonrail-first-evidence.cjs');
  const d=review?.state==='current'?review.decision:null;
  const request=evidence.draftRequest(key,d,file);
  const fault=formal && !d && review?.processIssue?.runId===key.runId?
    {processIssue:review.processIssue}:{};
  let scopeIssue=review?.scopeIssue;
  const check=()=>{
    need(d,review?.code||'missing-decision');
    const current=initial ?? bus.currentDecision({project:key.project,taskId:key.taskId});
    initial=undefined;
    if(current.scopeIssue)scopeIssue=current.scopeIssue;
    need(!current.scopeIssue,current.code||'missing-scope');
    need(current.state==='current' && current.decision.decisionDigest===d.decisionDigest &&
      require('node:util').isDeepStrictEqual(current.decision,d),'wrong-decision');
    if(formal){
      const page=bus.inspect(),row=require('./tenonrail-change-decision.cjs').review(key,page);
      need(row?.decisionDigest===d.decisionDigest && !page.rows.some(r=>r.runId===key.runId &&
        ['draft-first','task-readings','completed','failed','preview','unconfirmed'].includes(r.kind)),'missing-open-review');
    }
    need(d.project===key.project && d.taskId===key.taskId && d.producer==='draft' && d.analysisRef &&
      d.write===false && d.writes.length===1 && d.writes[0].file===file && d.chosen.file===file &&
      d.chosen.producer==='draft' && d.writes[0].sha256===d.chosen.restore && input?.producer==='draft' &&
      input.output==='first-steps-before-fill' && input.basis.intentVersion===d.intentVersion &&
      input.basis.inputsDigest===d.inputs && input.basis.baseline===d.base.sha256 &&
      require('node:util').isDeepStrictEqual(input.operation,d.chosen),'wrong-draft-scope');
  };
  const refuse=kind=>({gaps:[{file,kind,reason:'未能按原任务构造步骤 '+kind,...fault,...(scopeIssue?{scopeIssue}:{})}],
    steps:[],landDraft:[],anchors:[],claims:[],complete:false,stepsReady:false,anchorsComplete:false});
  const selected=[];
  let source='',orchestration;
  if(formal){
    const ctx=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION||'{}');
    const grant=require('./tenonrail-console-gate.cjs').verifyAction(root,'tenonrail-draft-machine',ctx.args);
    need(grant.ok && ctx.taskId===key.taskId && process.env.TENONRAIL_PROJECT===key.project &&
      key.runId===grant.runId && ctx.args.some(a=>a.startsWith('--ask=')) &&
      !ctx.args.some(a=>['--analyze','--triage','--dry-run','--self-check'].includes(a)),'wrong-dispatch');
  }
  const prefix=formal?evidence.reserve(bus.BOOK(),request):null;
  try {
    check();
    const where=require('./tenonrail-task-baseline.cjs').resolveDraft(key.project);
    source=fs.readFileSync(path.resolve(where.root,file),'utf8');
    need(hash(source)===d.chosen.restore,'source-changed');
    const observe=(owner,field,name)=>selected.push({field,name,fromDecision:owner===d.chosen});
    orchestration=generate({source,decision:d,compose,observe});
  } catch(e) {orchestration=refuse(e.reason||e.decisionCode||e.code||'unverified-draft');}
  const firstSteps=require('./tenonrail-first-evidence.cjs').sealSteps(prefix,request,d,{source,orchestration,selected});
  if(firstSteps.adoption.status==='passed') {
    try {check();}
    catch(e){firstSteps.stale=e.reason||e.decisionCode||'changed-decision';}
  }
  // 首次原件早于第二次核对。失败另存，不能改写原步骤或用后来恢复的清单替代原观察。
  if(prefix && scopeIssue && firstSteps.stale==='missing-scope') {
    const record=JSON.stringify({...request,archive:firstSteps.archive,scopeIssue});
    const recheck=prefix+'.recheck.json';
    fs.writeFileSync(recheck,record,{flag:'wx',mode:0o600,flush:true});
    need(fs.readFileSync(recheck,'utf8')===record,'recheck-mismatch');
    firstSteps.recheck=hash(record);
  }
  const problem=firstSteps.stale||firstSteps.adoption.reason;
  if(problem)Object.assign(firstSteps,fault,scopeIssue?{scopeIssue}:{});
  return {firstSteps,orchestration:problem && orchestration?.steps?.length?refuse(problem):orchestration};
}

function preview(key,file) {
  const receipt={write:false,delivered:false,stage:'decision'};
  try {
    const {project,taskId,runId}=key;
    const decision=current({project,taskId,runId},file);
    const operation=decision.chosen;
    const source=fs.readFileSync(require('./tenonrail-draft-anchor-scope.cjs').localTarget(root,file));
    need(hash(source)===operation.restore,'source-changed');
    const request={format:1,project,taskId,runId,sequence:1,file,...ref(decision),operation};
    const book=require('./tenonrail-console-bus.cjs').BOOK();
    const prefix=require('./tenonrail-first-evidence.cjs').reserve(book,request),archive=prefix+'.json';
    const selected=[];
    const observe=(owner,field,name)=>selected.push({field,name,fromDecision:owner===decision.chosen});
    receipt.stage='compose';
    const body=compose(source.toString('utf8'),operation,observe);
    receipt.stage='seal';
    const bytes=JSON.stringify({...request,body});
    fs.writeFileSync(archive,bytes,{flag:'wx',mode:0o600});
    need(fs.readFileSync(archive,'utf8')===bytes,'seal-mismatch');
    receipt.first={...ref(decision),sequence:1,archive:hash(bytes),sha256:typeof body==='string'?hash(body):null};
    need(typeof body==='string' && body.trim(),'empty-body');
    const use=JSON.stringify(require('./tenonrail-first-evidence.cjs').proof(book,receipt.first,request,selected));
    fs.writeFileSync(prefix+'.use.json',use,{flag:'wx',mode:0o600});
    receipt.observation=hash(use);
    receipt.stage='recheck';
    need(current(key,file).decisionDigest===request.decisionDigest,'changed-decision');
    receipt.stage='handoff';
    const received=require('./tenonrail-machine-edit.cjs').machineEdit({
      root,path:file,content:body,expectSource:operation.restore,dryRun:true,
      firstObservation:receipt.observation,why:'按原任务预演首份读取正文'
    });
    receipt.preview={received:received.received??null,code:received.code??null,
      accepted:received.ok===true && received.dryRun===true && received.changed===true};
    need(receipt.preview.received===receipt.first.sha256,'handoff-mismatch');
    need(receipt.preview.accepted,'preview-rejected');
    receipt.receivedFor=received.observation;
    receipt.stage='previewed';
    const checked=require('./tenonrail-first-evidence.cjs').adoption(book,key,decision,receipt);
    if(checked.status!=='passed')receipt.reason=checked.reason;
    else {
      receipt.stage='comparing';
      receipt.comparison=require('./tenonrail-draft-replay.cjs').run(prefix,decision,
        {...request,...receipt.first},source.toString('utf8'));
      if(receipt.comparison.status!=='passed')receipt.reason=receipt.comparison.reason || 'different-behavior';
      receipt.stage='previewed';
    }
    return receipt;
  } catch(error) {
    return {...receipt,reason:error.reason || error.decisionCode || error.code || 'unverified'};
  }
}

function selfCheck() {
  const op={kind:'read-config',parameter:'$ctx',method:'read',symbol:'theme',key:'theme',
    fallback:'$&',defaultWhen:'absent',port:'preference'};
  const before="function theme($ctx){return '$&'}\r\nmodule.exports={theme};";
  const single=compose(before,op);
  const split=compose(before,{...op,kind:'read-config-by-presence',ifPresent:'constructor',otherwise:'local'});
  let refused=false;
  try {compose(before,{...op,port:'a()'});}catch(e){refused=e.reason==='invalid-port';}
  const checks=[
    {name:'保留参数与原字面量',ok:single===before.replace('return ',()=> 'return $ctx["preference"].read("theme") ?? ')},
    {name:'按接口存在性选择且只读一次',ok:split.includes('hasOwnProperty.call(') && split.split('.read(').length===2},
    {name:'不接受表达式作为接口',ok:refused}
  ];
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={draftSteps,preview,selfCheck};
if(require.main===module) {
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
