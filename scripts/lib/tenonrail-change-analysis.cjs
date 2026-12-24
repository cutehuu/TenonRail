'use strict';
/** 变更前只读分析。按任务、项目和现有调用方比较配置读取接口，列出反例与未证范围。
 * @partWhen 写稿分析收到任务基线与显示配置修改诉求，编排步骤前比较配置读取接口
 * @partCaller scripts/lib/tenonrail-draft-analyze.cjs#forDraft
 * @partCaller scripts/lib/tenonrail-first-body.cjs#draftReview
 * @partCaller scripts/lib/tenonrail-change-decision.cjs#fromBaseline
 */
const fs=require('node:fs');
const path=require('node:path');
const hash=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
const posix=path.posix;
const machine=fs.realpathSync.native(path.resolve(__dirname,'../..'));
const unknown=(code,file)=>({status:'unknown',code,file,write:false});
function requireFact(ok,code,file) {
  if(!ok)throw Object.assign(Error(code),{code,file,known:true});
}

// 原句决定做什么。读取口、参数名和数据类型只能从对应实物取得。
const rules=[
  {id:'read-current',kind:'require',test:t=>/^(?:请)?(?:读取|获取)(?:当前项目|本项目)的?显示(?:配置|设置)$/.test(t)},
  {id:'keep-fallback',kind:'preserve',test:t=>/^(?:配置|设置)?(?:缺失|不存在)时(?:沿用|保留|使用)原(?:有)?默认值$/.test(t)},
  {id:'exclude-other',kind:'exclude',test:t=>/^(?:不|不得)(?:改变|修改|影响)(?:另一|其他)项目$/.test(t)}
];
function requirements(request,source,target) {
  const raw=typeof request==='string'?request:'';
  // 技能把“写稿：”和原话一起派发。只识别开头的一次显式动作，索引仍指向未裁剪的原文。
  const head=/^[ \t]*(?:请)?写稿[：:][ \t]*/u.exec(raw)?.[0]||'';
  // 行号仅定位已点名的产品件。保留完整原话参与重放，行号之后有其他指令时不能剥掉尾句。
  const at=/(?:^|[。；;\r\n \t])目标[ \t]+(content\/[\w./-]+\.js):([1-9]\d*)[ \t]*[。]?[ \t]*$/u.exec(raw);
  const pinned=at && at[1]===target;
  const parsed=require('./tenonrail-intent-policy.cjs').clauses(raw.slice(head.length,pinned?at.index:undefined),rules);
  if(pinned)parsed.targetLine=at[2];
  // 已识别的要求不全或重复了受理前缀时，仅提示补证。其余未识别文字没有派生任务的权限。
  if(parsed.missing.length && parsed.items.length && parsed.unmatched.every(x=>
    head && x.text.startsWith(head.trim()) && rules.some(r=>r.test(x.text.slice(head.trim().length).trim()))))
    parsed.needsEvidence=true;
  if(head)for(const item of [...parsed.items,...parsed.unmatched]){
    item.start+=head.length;
    item.end+=head.length;
  }
  return {source,raw,...parsed};
}

function inspect(root,target,prior,verifyOnly,targetLine) {
  const sources=new Map();
  let total=0;
  function read(rel) {
    if(sources.has(rel))return sources.get(rel);
    let at=root;
    for(const part of rel.split('/')) {
      requireFact(/^[\w.-]+$/.test(part) && !part.endsWith('.'),'invalid-path',rel);
      at=path.join(at,part);
      const st=fs.lstatSync(at,{throwIfNoEntry:false});
      requireFact(st,'missing-source',rel);
      requireFact(!st.isSymbolicLink() && (at===path.join(root,rel)?st.isFile():st.isDirectory()),'unsafe-source',rel);
      if(st.isFile())total+=st.size;
    }
    requireFact(total<=32*1024*1024,'scope-too-large',rel);
    const data=fs.readFileSync(at);
    const text=data.toString('utf8');
    requireFact(Buffer.from(text).equals(data),'unsupported-encoding',rel);
    sources.set(rel,text);
    return text;
  }
  read(target);
  const dir=posix.dirname(target);
  const files=fs.readdirSync(path.join(root,dir)).filter(x=>/\.[cm]?js$/i.test(x)).sort().map(x=>posix.join(dir,x));
  const before=new Map(prior?.inputs.map(i=>[i.file,i.sha256]));
  const unchanged=file=>before.has(file) && before.get(file)===hash(read(file));
  const {decl,calls}=require('./tenonrail-config-readers.cjs').readers({target,files,read,prior,unchanged,verifyOnly});
  if(targetLine!==undefined) {
    // readers 已核实单一声明和唯一字面返回。只核对相同前像内的返回行，不再读盘。
    const line=sources.get(target).split(/\r\n|[\n\r\u2028\u2029]/).findIndex(s=>/\breturn[ \t]+['"]/.test(s))+1;
    requireFact(line>0 && String(line)===targetLine,'target-line-mismatch',target);
  }
  const relevant=[...new Set([target,...calls.flatMap(c=>[c.file,c.data])])].sort();
  const inputs=relevant.map(file=>({file,sha256:hash(sources.get(file))}));
  const runtime={format:target.endsWith('.cjs')?'commonjs':'module',syntaxNode:process.version};
  const config=posix.join(dir,'package.json');
  if(runtime.format==='module' && fs.lstatSync(path.join(root,config),{throwIfNoEntry:false})){
    const raw=read(config);
    let manifest;
    try{manifest=JSON.parse(raw);}catch{requireFact(false,'invalid-package',config);}
    requireFact(manifest && typeof manifest==='object' && !Array.isArray(manifest),'invalid-package',config);
    runtime.manifest={file:config,sha256:hash(raw),type:manifest.type??null};
  }
  return {decl,calls,inputs,runtime};
}

function assess(project,calls,failures,route) {
  const split=route.kind==='read-config-by-presence';
  const coverage=[],counterexamples=[];
  for(const {file,ports,data} of calls){
    const port=split?(ports.has(route.ifPresent)?route.ifPresent:route.otherwise):route.port;
    const owner=ports.get(port);
    const example={file,port,data,owner:owner??null};
    if(owner!==project)counterexamples.push({...example,why:owner?'other-project':'missing-port'});
    else if(failures.some(f=>f.file===file && f.port===port))
      counterexamples.push({...example,why:'prior-failure'});
    else coverage.push(example);
  }
  return {...route,coverage,counterexamples,
    cost:{readsAtMost:1,presenceChecks:split?1:0,bindings:split?2:1,
      maintenance:split?'保留两种入参，只按接口存在性分流。任何归属或入参变化都要重验两支':
        '只保留一个读取口，新增调用方须核对同名口的归属'}};
}

// 只在确有两种调用约定、且每处有唯一的本项目接口时考虑局部兼容。
// 缺的是接口才可改走另一口。键缺失时沿用旧默认值，空字符串是有效值。
function alternative(project,calls) {
  const local=calls.map(c=>[...c.ports].filter(([,owner])=>owner===project).map(([port])=>port));
  if(local.some(names=>names.length!==1))return;
  const names=[...new Set(local.flat())].sort();
  if(names.length!==2)return;
  const primary=names.find(port=>calls.every(c=>!c.ports.has(port)||c.ports.get(port)===project));
  if(primary)return {kind:'read-config-by-presence',ifPresent:primary,otherwise:names.find(n=>n!==primary)};
}

function compare(project,calls,failures,before) {
  const ports=new Set(calls.flatMap(c=>[...c.ports.keys()]));
  const check=route=>assess(project,calls,failures,route);
  const choices=[...ports].sort().map(port=>check({kind:'read-config',port}));
  const viable=choices.filter(c=>!c.counterexamples.length);
  if(!viable.length){
    const route=alternative(project,calls);
    if(route){
      const adjusted=check(route);
      choices.push(adjusted);
      if(!adjusted.counterexamples.length)viable.push(adjusted);
    }
  }
  const scope={edit:[before],newDependencies:[],migrations:[],callerEdits:[],
    verify:calls.map(({file,entry})=>({file,entry,cases:['current','empty-string','absent','other-project']})),
    restore:'只恢复目标实现，按原摘要核对并复测全部已识别入口'};
  const evidence={choices,localChange:scope};
  if(viable.length!==1)return {...evidence,status:'unknown',code:viable.length?'ambiguous-ownership':'no-common-reader'};
  const {kind,port,ifPresent,otherwise}=viable[0];
  const reuse=kind==='read-config';
  const route=reuse?{kind,port}:{kind,ifPresent,otherwise};
  const reason=reuse?'所有调用方可复用同一读取口，无需增加分支':
    '单口反例见逐项对照。存在性分支在每个调用方均选中本项目接口，缺值时直接沿用原默认值';
  return {...evidence,status:'selected',...(reuse?{port}:{}),route,reason};
}

function selectReader(project,decl,calls,consumers,runtime,failures,before) {
  const pkg=runtime.manifest;
  if(pkg && pkg.type!==null && pkg.type!=='module')return unknown('module-conflict',pkg.file);
  for(const consumer of consumers){
    if(Object.hasOwn(consumer.valueTypes,project) &&
        !['absent',typeof decl.fallback].includes(consumer.valueTypes[project]))
      return unknown('incompatible-config',consumer.data);
  }
  return compare(project,calls,failures,before);
}

function analyzeChange(input={}) {
  return evaluate(input,{kind:'input',intentVersion:null});
}

function evaluate(input,origin,prior,verifyOnly) {
  const {taskId,project,root,request,target,failures=[]}=input;
  const needs=requirements(request,origin,target);
  const gap=(code,file)=>({...unknown(code,file),requirements:needs});
  try {
    requireFact(typeof taskId==='string' && taskId.trim() && typeof project==='string' && project.trim(),'missing-task');
    requireFact(needs.complete,'unsupported-request');
    requireFact(typeof target==='string' && /^(?:scripts\/|content\/)[\w./-]+\.(?:cjs|js)$/.test(target),'missing-target');
    const owner=require('./tenonrail-edit-guard.cjs').whoOwns(target).owner;
    const script=owner==='machine' && target.endsWith('.cjs');
    requireFact(script || (owner==='product' && target.endsWith('.js') &&
      require('./tenonrail-product-surface.cjs').isDraftProductPath(target)),'unsupported-target',target);
    let where;
    try {where=require('./tenonrail-task-baseline.cjs').resolveDraft(project);}
    catch{return gap('project-mismatch');}
    const base=script?machine:where.root;
    requireFact(where.project===project && root && path.isAbsolute(root) &&
      !path.relative(fs.realpathSync.native(root),base),'project-mismatch');
    const {decl,calls,inputs,runtime}=inspect(base,target,prior,verifyOnly,needs.targetLine);
    requireFact(decl.symbol==='display','unconfirmed-key',target);
    requireFact(Array.isArray(failures) && failures.every(f=>f && f.project===project && f.target===target &&
      f.taskId===taskId && calls.some(c=>c.file===f.file && c.ports.has(f.port))),'unbound-failure');

    const scope={taskId,project,root:base,request,target,owner,registration:where.registration};
    const consumers=calls.map(c=>({file:c.file,entry:c.entry,data:c.data,bindings:Object.fromEntries(c.ports),
      valueTypes:Object.fromEntries(c.shapes)}));
    const facts={scope,inputs,consumers,observed:{declaration:decl,runtime},
      failures:failures.map(({file,port})=>({file,port}))};
    return advise(facts,needs,calls,failures,prior,verifyOnly);
  }catch(e){return gap(e.file || e.known?e.code:'unverified-input',e.file);}
}

function advise(facts,needs,calls,failures,prior,verifyOnly) {
  const {scope:{target,project,owner},observed:{declaration:decl,runtime},consumers,inputs}=facts;
  const before=inputs.find(i=>i.file===target);
  const same=require('node:util').isDeepStrictEqual;
  const stable=prior && same(prior.observed,facts.observed) && same(prior.consumers,consumers);
  requireFact(!verifyOnly || (stable && same(prior.inputs,inputs)),'changed-inputs',target);
  // 配置值变化必须换输入摘要。类型、归属与约定不变时，原反例和取舍仍适用。
  const result=stable?{status:'selected',choices:prior.choices,localChange:prior.localChange,
    route:prior.route,reason:prior.reason,...(prior.route.port?{port:prior.route.port}:{})}:
    selectReader(project,decl,calls,consumers,runtime,failures,before);
  const impact=prior && same(prior.consumers.map(c=>c.file),consumers.map(c=>c.file))?
    prior.impact:require('./tenonrail-impact-spread.cjs').impactSpread({root:target,
      edges:calls.map(c=>({from:target,to:c.file}))}).order;
  const advice={...result,...facts,requirements:needs,write:false,
    inputsDigest:hash(JSON.stringify({...facts,intentVersion:needs.source.intentVersion})),
    impact,limits:['仅同目录显式引用','跨目录、动态加载和其他宿主未核实'],
    preserve:['保留导出与缺省返回值','不改变其他项目','只读，不增加写入者'],
    assumptions:[{id:'consumer-coverage',verify:'跨目录或动态调用仍需实测'},
      {id:'deployment',verify:'当前 Node 语法检查不证明目标宿主可加载'},
      {id:'return-type',verify:'按原返回值类型筛选，其他数据类型需要独立的兼容依据'}]};
  if(result.status==='selected')advice.operation={...result.route,file:target,symbol:decl.symbol,
    parameter:decl.parameter,method:'read',key:'display',defaultWhen:'absent',fallback:decl.fallback,
    producer:owner==='machine'?'machine':'draft',restore:before.sha256};
  return advice;
}

// 命令和库内点名原任务只能回读。重新检查本次请求、实际项目和前像，不能从参数签发决定。
function draftReview(ask,files,taskId,target) {
  const fail=code=>({analysis:unknown(code),current:{state:'unavailable',write:false,code}});
  try {
    if(typeof taskId!=='string' || !taskId.trim() || files.length!==1)return fail('missing-draft-scope');
    if(target && target!==files[0])return fail('wrong-draft-target');
    const base=require('./tenonrail-task-baseline.cjs');
    const {project}=base.resolveDraft(process.env.TENONRAIL_PROJECT);
    const bus=require('./tenonrail-console-bus.cjs');
    const current=bus.currentDecision({project,taskId});
    if(current.state!=='current'){
      const gap=fail(current.code||'missing-decision');
      if(current.scopeIssue)gap.current.scopeIssue=current.scopeIssue;
      return gap;
    }
    const d=current.decision;
    if(d.producer!=='draft' || !d.analysisRef || files[0]!==d.chosen.file)return fail('wrong-draft-target');
    const page=bus.inspect(),before=bus.baselineFor(d.runId,page);
    if(before.state!=='unchanged' || before.project!==project || d.base.sha256!==before.sha256)
      return fail('unverified-baseline');
    const analysis=fromBaseline(before,taskId,ask,files[0],page,base.readAnalysis(bus.BOOK(),d),true);
    if(analysis.status!=='selected' || analysis.inputsDigest!==d.inputs)return fail(analysis.code||'changed-inputs');
    return {current,analysis};
  }catch{return fail('unverified-draft');}
}

// 分析入口和产生步骤的一方共用适用范围。仅凭没有分析结果无法区分未覆盖与断线。
function requiresDraftReview(ask){
  return /(?:当前项目|本项目)的?显示(?:配置|设置)/.test(ask);
}

function forDraft(ask,target,files,{routeMachine=false,routeDraft=false}={}) {
  if(!requiresDraftReview(ask))return;
  try {
    const ctx=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
    if(!ctx.taskId)return unknown('missing-task');
    const checked=require('./tenonrail-console-gate.cjs').verifyAction(machine,'tenonrail-draft-machine',ctx.args);
    const option=key=>ctx.args.filter(a=>a.startsWith('--'+key+'=')).map(a=>a.slice(key.length+3));
    const asks=option('ask'),targets=option('target');
    if(!checked.ok || asks.length!==1 || asks[0]!==ask || targets.length>1 ||
      (targets[0] || '')!==target)return unknown('task-mismatch');
    const scripts=ask.match(/scripts\/[\w./-]+\.cjs\b/g)||[];
    const paths=new Set([...files,...scripts,...(target?[target]:[])]);
    if(paths.size!==1)return unknown(paths.size?'ambiguous-target':'missing-target');
    const [file]=paths;
    const bus=require('./tenonrail-console-bus.cjs'),page=bus.inspect();
    const base=bus.baselineFor(checked.runId,page);
    if(base.state!=='unchanged' || base.project!==process.env.TENONRAIL_PROJECT ||
        base.before.items.length!==1 || base.before.items[0].file!==file)return unknown('unverified-baseline',file);
    if(base.intentVersion){
      const formal=page.rows.find(r=>r.kind==='dry' && r.runId===base.runId)?.decisionFormat===2;
      if(!file.startsWith('scripts/')){
        if(routeDraft && formal && !ctx.args.some(x=>/^--(?:plan|triage|dry-run|self-check)(=|$)/.test(x))){
          const origin=require('./tenonrail-task-baseline.cjs').draftSource(base,ctx.taskId,ask,file,page);
          if(origin.matches && requirements(origin.request,origin,file).complete)
            return {status:'review-draft',write:false,file,runId:base.runId};
        }
        if(!formal){
          const current=bus.currentDecision({project:base.project,taskId:ctx.taskId});
          if(current.state!=='absent'){
            if(current.state!=='current')return {current,analysis:{...unknown(current.code),dispatch:{
              runId:base.runId,start:base.start,baseline:base.sha256}}};
            const prior=require('./tenonrail-task-baseline.cjs').readAnalysis(bus.BOOK(),current.decision);
            return {current,analysis:fromBaseline(base,ctx.taskId,ask,file,page,prior,true)};
          }
        }
        return fromBaseline(base,ctx.taskId,ask,file,page);
      }
      if(routeMachine && formal)return {status:'review-machine',write:false,file,runId:base.runId};
      const current=bus.currentDecision({project:base.project,taskId:ctx.taskId});
      if(current.state==='current' && current.decision.analysisRef){
        const prior=require('./tenonrail-task-baseline.cjs').readAnalysis(bus.BOOK(),current.decision);
        return fromBaseline(base,ctx.taskId,ask,file,page,prior);
      }
    }
    return fromBaseline(base,ctx.taskId,ask,file,page);
  }catch{return unknown('task-mismatch');}
}

function fromBaseline(base,taskId,ask,file,page,prior,verifyOnly=false) {
  const dispatch={runId:base.runId,start:base.start,baseline:base.sha256};
  let source;
  try {source=require('./tenonrail-task-baseline.cjs').draftSource(base,taskId,ask,file,page);}
  catch{return {...unknown('unverified-request'),dispatch};}
  const {request,matches,...origin}=source;
  if(!matches)return {...unknown('request-mismatch'),dispatch,requirements:requirements(request,origin,file)};
  const result=evaluate({taskId,project:base.project,request,target:file,root:base.before.where.root},origin,prior,verifyOnly);
  if(result.inputs && !result.inputs.some(i=>i.file===file && i.sha256===base.before.items[0].sha256))
    return unknown('changed-target',file);
  const analysis={...result,dispatch};
  if(result.status!=='selected')return analysis;
  const saved=prior?.proposal;
  const proposal=saved && result.inputsDigest && saved.basis.inputsDigest===result.inputsDigest &&
    saved.basis.baseline===dispatch.baseline && saved.basis.start===dispatch.start?
    saved:require('./tenonrail-change-order.cjs').propose(analysis);
  return proposal?{...analysis,proposal}:analysis;
}

function selfCheck() {
  const sample=(a,b)=>({file:'view.js',ports:new Map([['left',a],['right',b]])});
  const a=sample('a','b'),b=sample('b','a');
  const extra={file:'other.js',ports:new Map([['right','a']])};
  const two=compare('a',[a,extra],[]);
  const bad='读取当前项目的显示配置，读取当前项目的显示配置，不改变另一项目。';
  const dup=analyzeChange({taskId:'example',project:'sample',request:bad,source:{kind:'intent-source'}});
  const checks=[
    {name:'同数重复不补漏，输入不能自封拍板',ok:dup.code==='unsupported-request' && !dup.operation &&
      dup.requirements.source.kind==='input' && dup.requirements.missing[0]==='keep-fallback'},
    {name:'归属变化改变选型',ok:compare('a',[a],[]).port==='left' && compare('a',[b],[]).port==='right'},
    {name:'消费方冲突不能靠打分抵消',ok:compare('a',[a,b],[]).code==='no-common-reader'},
    {name:'两路均可用不猜测',ok:compare('a',[sample('a','a')],[]).code==='ambiguous-ownership'},
    {name:'已知失败保留反例',ok:compare('a',[a],[{file:'view.js',port:'left'}]).code==='no-common-reader'},
    {name:'接口存在性仅覆盖可区分的两类调用',ok:two.route?.ifPresent==='left' &&
      two.route.otherwise==='right' && two.choices.at(-1).coverage.length===2},
    {name:'兼容分支也不能覆盖同一调用方的失败记录',ok:compare('a',[a,extra],
      [{file:'other.js',port:'right'}]).code==='no-common-reader'},
    {name:'只在原范围要求分析，普通改稿不受影响',ok:requiresDraftReview('读取本项目显示设置') &&
      requiresDraftReview('读取当前项目的显示配置') && !requiresDraftReview('修改播放器设置')},
    {name:'缺任务不读取项目',ok:analyzeChange().code==='missing-task'}
  ];
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={analyzeChange,draftReview,forDraft,fromBaseline,requiresDraftReview,selfCheck};
if(require.main===module) {
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
