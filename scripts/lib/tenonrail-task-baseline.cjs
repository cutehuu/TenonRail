'use strict';
/** 任务改前基线。派发前按实际项目和目标冻结原件，收工与换窗时复核同一任务的输入。 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./tenonrail-project-config.cjs');
const paths = require('./tenonrail-paths.cjs');
const {gitAt} = require('./tenonrail-project-git.cjs');
const machine = fs.realpathSync.native(path.resolve(__dirname, '../..'));
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const digest = value => hash(JSON.stringify(value));
const real = p => fs.realpathSync.native(p);
const same = (a,b) => !path.relative(a,b);
function requireFact(ok, why) { if (!ok) throw Error(why); }
function inside(base, file) {
  const rel=path.relative(base,file);
  return !path.isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+path.sep);
}

// 首次按调用上下文选根。回读只能沿原项目登记查找，拒绝借当前窗口的默认项目补证。
function location(row,resume,rows=[]) {
  if (row.intentId==='machine') return {machine,root:machine,project:null,source:'machine'};
  const list=config.registry().projects.filter(p=>p?.takenOver===true && p.projectHome);
  const cwd=real(process.cwd());
  const owners=list.flatMap(p=>{
    try {const root=real(p.projectHome); return inside(root,cwd)?[{root,name:p.project}]:[];}
    catch {return [];}
  }).sort((a,b)=>b.root.length-a.root.length);
  const env=process.env.TENONRAIL_PROJECT;
  const home=process.env.TENONRAIL_PROJECT_HOME;
  if (!resume && list.length>1) {
    requireFact(env || owners.length || (home && config.projectAtRoot(home)),
      '多项目任务缺少明确选根依据，不能借默认项目');
  }
  const requested=resume?.project || row.project || env || owners[0]?.name ||
    (home && config.projectAtRoot(home)?.project) || (list.length===1 && list[0].project);
  requireFact(requested,'产品根不唯一或没有接管登记');
  const p=config.project(requested);
  const root=real(p.projectHome);
  requireFact(config.projectAtRoot(root)?.project===p.project,'项目登记与物理根不唯一');
  requireFact(!owners.length || owners[0].name===p.project,'当前目录与任务项目冲突');
  requireFact(!env || config.project(env).project===p.project,'指定项目与任务冲突');
  const attempt=resume ? resume.isolation?.attempt : process.env.TENONRAIL_WORKFLOW_BASE;
  let actualRoot=root, isolation=null;
  if (attempt) {
    const prepared=rows.filter(x=>x.kind==='workflow-prepared' && x.project===p.project &&
      x.taskId===row.taskId && x.attempt===attempt);
    const start=prepared[0];
    requireFact(row.taskId && prepared.length===1 && start.workflow?.route==='planned' &&
      same(real(start.projectHome),root) && same(real(start.machineRoot),machine),'隔离任务没有对应的受理记录');
    const w=require('./tenonrail-draft-stage-guide.cjs').workspace(start.workflow,start,row.taskId,start.workflow);
    requireFact(w.stage==='draft' && w.baseline?.passed,'隔离工作区与派发版本不一致');
    actualRoot=real(w.tree);
    isolation={attempt,commit:w.baseline.commit,registeredRoot:root};
  }
  requireFact(!home || (path.isAbsolute(home) && (same(real(home),actualRoot) ||
    (resume && same(real(home),root)))),'项目根覆盖缺少对应登记');
  if (!resume) {
    const actual=paths.projectHome();
    requireFact(actual && same(real(actual),actualRoot),'分析器实际读取根与任务不一致');
  }
  const output=paths.archonConfig().projectDraftHome;
  requireFact(output && !path.isAbsolute(output) && inside(actualRoot,path.resolve(actualRoot,output)),'生成目录越界');
  return {machine,root:actualRoot,project:p.project,source:real(config.registryFile()),
    registration:digest(p),draftHome:path.resolve(actualRoot,output),isolation};
}

// 只认原话中明确点名的机器件。引用脚本作依据的产品需求仍按产品清单受理。
function machineTarget(request,explicit='') {
  const original=String(request||'').trim();
  if(!/scripts[\\/]/.test(original) && !/^\.?[\\/]?scripts[\\/]/.test(explicit))return null;
  const triage=require('./tenonrail-draft-triage.cjs');
  const split=triage.mixedTargets(original,explicit);
  if(split && (split.product.length || split.machine.length!==1))return null;
  const text=split?original.replace(/\\/g,'/'):original;
  const start=/^(?:请(?:帮我)?|帮我|麻烦(?:帮我)?)?\s*(?:修改|调整|更新)\s+(scripts\/[\w./-]+\.cjs)(?=[\s，,、。]|$)/u.exec(text);
  const end=/(?:^|[\s。；;，,])目标\s+(scripts\/[\w./-]+\.cjs)\s*$/u.exec(text);
  const file=split?.machine[0] || explicit || start?.[1] || end?.[1];
  if(!file?.startsWith('scripts/'))return null;
  const paths=text.match(/scripts\/[\w./-]+/g)||[];
  if(!/^scripts\/(?:[\w.-]+\/)*[\w.-]+\.cjs$/.test(file) ||
    file.split('/').some(s=>s==='.' || s==='..' || s.toLowerCase()==='.git' || s.endsWith('.')) ||
    paths.length>1 || paths.some(item=>item!==file) || (start && end) ||
    (!split && triage.mentionedProducts(text).length) ||
    require('./tenonrail-edit-guard.cjs').whoOwns(file).owner!=='machine')return {problem:'机器目标不唯一或归属不符'};
  return split?{file,readOnly:split.readOnly}:{file};
}

function targets(row,args) {
  const flag=name=>args.filter(a=>a.startsWith('--'+name+'=')).map(a=>a.slice(name.length+3));
  if (row.intentId==='machine') {
    const files=flag('path');
    requireFact(files.length===1 && /^(?:scripts\/|regression\/|docs\/|AGENTS\.md$)/.test(files[0]),'没有唯一受支持的机器件目标');
    return {files};
  }
  const raw=[...flag('ask'),...flag('target'),...flag('title')].join(' ');
  const triage=require('./tenonrail-draft-triage.cjs');
  const files=triage.mentionedProducts(raw);
  const asks=flag('ask'),explicit=flag('target');
  const analysis=args.includes('--analyze');
  const ordinary=asks.length===1 && !args.some(x=>/^--(?:plan|triage|self-check|dry-run)(?:=|$)/.test(x));
  const split=files.length && triage.mixedTargets(asks[0] || flag('title')[0],explicit[0],files);
  if(split || (!files.length && (analysis || ordinary))) {
    requireFact(explicit.length<=1 && asks.length<=1,'目标或原话重复');
    if(split && (split.product.length || split.machine.length!==1 || !(analysis || ordinary))) {
      for(const file of split.machine)
        requireFact(require('./tenonrail-edit-guard.cjs').whoOwns(file).owner==='machine','点名脚本不属于机器件 '+file);
      return {files:[...split.product,...split.machine],readOnly:split.readOnly};
    }
    const target=machineTarget(asks[0],explicit[0]);
    if(split)requireFact(target?.file===split.machine[0],target?.problem || '机器目标不明确');
    if(target) {
      requireFact(target.file,target.problem);
      if(!analysis)requireFact(row.project && row.taskId && !explicit.length &&
        (!process.env.TENONRAIL_ASK_TARGET || process.env.TENONRAIL_ASK_TARGET===target.file),'普通机器目标须有原任务，且只能在原话点名');
      return {files:[target.file],readOnly:target.readOnly};
    }
  }
  requireFact(files.length,'未定位到明确产品文件');
  return {files:[...new Set(files)].sort()};
}

function fileAt(root,rel) {
  requireFact(typeof rel==='string' && rel && !/[\\:\x00-\x1f]/.test(rel) &&
    !rel.split('/').some(s=>!s || s==='.' || s==='..' || s.toLowerCase()==='.git'),'不是仓内规范路径');
  const target=path.resolve(root,rel);
  requireFact(inside(root,target),'文件超出所属根');
  let file=root;
  for (const part of rel.split('/')) {
    file=path.join(file,part);
    let st;
    try {st=fs.lstatSync(file);}
    catch (e) {if(e.code==='ENOENT')return 'absent';throw e;}
    requireFact(!st.isSymbolicLink() && (file===target ? st.isFile():st.isDirectory()),'路径含链接或非普通文件');
  }
  return hash(fs.readFileSync(target));
}

// Git 的 v2 格式在同一次查询里给出提交和路径状态。-z 保留含空格的原始路径。
function statusEntry(line) {
  const [type,xy]=line.split(' ',2);
  if (type==='?' || type==='!') return {path:line.slice(2),xy:type.repeat(2)};
  const fields=type==='1'?8:type==='u'?10:0;
  requireFact(fields && xy?.length===2,'Git 路径状态不可识别');
  const file=line.split(' ').slice(fields).join(' ');
  requireFact(file,'Git 路径状态缺目标');
  return {path:file,xy:xy.replace(/\./g,' ')};
}

function gitView(root,files) {
  if (!fs.existsSync(path.join(root,'.git'))) return {kind:'content'};
  const query=(...args)=>{
    const r=gitAt(root,['--no-optional-locks','--literal-pathspecs',...args]);
    requireFact(r.status===0 && !r.error,'Git 证据读取失败 '+args[0]);
    return r.stdout;
  };
  requireFact(same(real(query('rev-parse','--show-toplevel').trim()),root),'Git 工作树与登记不一致');
  const records=query('status','--porcelain=v2','--branch','--no-ahead-behind','--no-renames',
    '--untracked-files=all','--ignored=matching','-z','--',...files).split('\0').filter(Boolean);
  const oid=records.find(line=>line.startsWith('# branch.oid '))?.slice('# branch.oid '.length);
  requireFact(oid==='(initial)' || /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid||''),'无法取得原始提交');
  const head=oid==='(initial)'?null:oid;
  const changes=records.filter(line=>!line.startsWith('# ')).map(statusEntry);
  const index=hash(query('ls-files','--stage','-z','--',...files));
  return {kind:'git',head,index,changes};
}
function machineRevision() {
  if (!fs.existsSync(path.join(machine,'.git'))) return null;
  const r=gitAt(machine,['rev-parse','--verify','HEAD']);
  requireFact(r.status===0,'机器版本未取得');
  return r.stdout.trim();
}
function readTargets(where,files) {
  const start=performance.now();
  const items=files.map(file=>{
    if(!where.mixed)return {file,sha256:fileAt(where.root,file)};
    const scope=where.mixed.machine.includes(file)?'machine':'product';
    return {file,scope,sha256:fileAt(scope==='machine'?where.machine:where.root,file)};
  });
  return {items,ms:performance.now()-start};
}
function sampleInputs(row,where,files,ref,initial) {
  if(!row.project || !row.taskId || files.length>64)return;
  try {
    const read=()=>readTargets(where,files);
    const cold=initial||read();
    if(cold.ms>25 || !cold.items.some(x=>x.sha256!=='absent'))return;
    const pair=require('../tenonrail-band-coldhot.cjs').measured(row,ref.sha256,cold,()=>read().items);
    if(pair)row.coldHot=pair;
  } catch { /* 计量缺件不改变受理结果 */ }
}
function observe(where, files, initial) {
  const items=(initial||readTargets(where,files)).items;
  const git=gitView(where.root,where.mixed?.product || files);
  const machineGit=where.mixed && gitView(where.machine,where.mixed.machine);
  // 取材单独核对，不填进签发决定所用的 items。
  const evidenceRoot=where.projectRoot || where.root;
  const references=where.readOnly?.map(file=>({file,scope:'product',role:'reference',write:false,
    sha256:fileAt(evidenceRoot,file)}));
  const tools=where.project?['tenonrail-task-result','tenonrail-skill-read','tenonrail-deploy-state','tenonrail-console-gate',
    'tenonrail-draft-analyze','tenonrail-draft-ask','tenonrail-draft-triage','tenonrail-intent-policy',
    'tenonrail-change-analysis','tenonrail-change-order','tenonrail-change-decision','tenonrail-config-readers','tenonrail-first-body','tenonrail-first-evidence','tenonrail-machine-edit','tenonrail-impact-spread','tenonrail-edit-guard','tenonrail-product-surface',
    'tenonrail-draft-edit','tenonrail-draft-anchor-scope','tenonrail-step-ir','tenonrail-draft','tenonrail-project-config','tenonrail-paths']:['tenonrail-machine-edit'];
  const entries=['scripts/tenonrail-console.cjs','scripts/tenonrail-intent-map.cjs'];
  if (where.project) entries.push('scripts/tenonrail-draft-machine.cjs','scripts/tenonrail-continue.cjs');
  const libs=tools.concat(['tenonrail-console-bus','tenonrail-project-git','tenonrail-task-baseline']);
  const engine=entries.concat(libs.map(name=>'scripts/lib/'+name+'.cjs')).map(rel=>{
    const sha256=fileAt(machine,rel);
    requireFact(sha256!=='absent','缺少机器输入 '+rel);
    return {file:rel,sha256};
  });
  return {where,git,items,node:process.version,engine,scope:'declared-targets',
    ...(machineGit?{machineGit}:{}),
    ...(references?{references,referenceGit:gitView(evidenceRoot,where.readOnly)}:{}),
    machineHead:machineGit ? machineGit.head || null : where.project ? machineRevision() : git.head || null};
}

function related(a,b) {
  return a.kind==='dry' && a.intentId===b.intentId &&
    (a.project || '')===(b.project || '') && (b.taskId ? a.taskId===b.taskId : a.runId===b.runId);
}
function revision(rows,row,saved) {
  if (!row.taskId || !row.project) return null;
  const versions=require('../tenonrail-intent-map.cjs').revisions(row,{rows});
  const current=versions.at(-1)?.version || null;
  if (!saved) return current;
  // 只读分析可先于正式受理。限定为同一机器原件、同一原话和首条正式派发，不借旧任务换要求。
  const first=versions[0];
  const admitted=first && saved.files.length===1 && saved.files[0].startsWith('scripts/') &&
    saved.prompt===digest(['--ask='+first.original]) &&
    rows.some(r=>related(r,row) && r.decisionFormat===2 && r.runId===first.messageId &&
      r.baselineRef?.start===saved.key.runId && r.baselineRef.sha256===rows.find(x=>related(x,row))?.baselineRef?.sha256);
  const initial=row.intentId==='draft' && saved.intentVersion===null && versions.length===1 &&
    (first.messageId===saved.key.runId || admitted) && !first.replaces;
  requireFact(initial || saved.intentVersion===current,'原话版本已变化');
  return current;
}
function storage(book,first) {
  const local=path.join(machine,'docs','_机器账本','册','console-dispatch.jsonl');
  const folder=same(local,path.resolve(book))?path.join(machine,'.tenonrail','inputs'):path.resolve(book)+'.inputs';
  return path.join(folder,hash(first.runId)+'.json');
}
function binding(book,row) {
  return {book:hash(path.resolve(book)),runId:row.runId,orderHash:row.orderHash,intent:row.intentId,
    taskId:row.taskId||null,project:row.project||null};
}
function load(book,first) {
  requireFact(first.baselineRef?.sha256 && first.baselineRef.start===first.runId,'缺原任务基线');
  const text=fs.readFileSync(storage(book,first),'utf8');
  requireFact(hash(text)===first.baselineRef.sha256,'原任务基线内容变化');
  const saved=JSON.parse(text);
  requireFact(digest(saved.key)===digest(binding(book,first)),'基线与原任务归属不符');
  return saved;
}
// 证据跟随受理账。只读既有决定引用的版本，孤立文件不能恢复一次决定。
function analysisKey(book,row) {
  return {format:1,book:hash(path.resolve(book)),project:row.project,taskId:row.taskId,runId:row.runId,
    start:row.base.start,baseline:row.base.sha256,intent:row.intentVersion,version:row.decisionVersion,
    previous:row.previousDigest,inputs:row.inputs,policy:row.policyRevision};
}
function evidenceFile(book,row,id) {
  requireFact(/^[a-f0-9]{64}$/.test(id),'缺分析凭据');
  const dir=path.dirname(storage(book,row));
  requireFact(same(dir,real(dir)),'分析目录不符');
  return path.join(dir,'analysis-'+id+'.json');
}
function readAnalysis(book,row) {
  const file=evidenceFile(book,row,row.analysisRef);
  requireFact(fs.lstatSync(file).isFile() && same(real(file),file),'分析原件不符');
  const raw=fs.readFileSync(file);
  requireFact(hash(raw)===row.analysisRef,'分析原件变化');
  const saved=JSON.parse(raw);
  requireFact(digest(saved.key)===digest(analysisKey(book,row)),'分析原件与决定不符');
  return saved.facts;
}
function saveAnalysis(book,row,live) {
  const {inputs,consumers,observed,impact,choices,localChange,route,reason}=live;
  const facts={inputs,consumers,observed,impact,choices,localChange,route,reason,proposal:live.proposal};
  const text=JSON.stringify({key:analysisKey(book,row),facts}),analysisRef=hash(text);
  const file=evidenceFile(book,row,analysisRef);
  fs.writeFileSync(file,text,{flag:'wx',mode:0o600,flush:true});
  readAnalysis(book,{...row,analysisRef});
  return analysisRef;
}

// 写稿只取机器目标原件。沿用项目登记与派发身份，目标字节从机器根取，不给写稿机写权。
function targetLocation(row,resume,rows,files,readOnly) {
  const where=location(row,resume,rows);
  if(readOnly?.length)where.readOnly=readOnly;
  if(row.intentId!=='draft')return where;
  const scripts=files.filter(file=>file.startsWith('scripts/'));
  if(!scripts.length)return where;
  if(files.length===scripts.length)return {...where,projectRoot:where.root,root:machine};
  const product=files.filter(file=>!file.startsWith('scripts/'));
  requireFact(product.length,'未找到对应的产品目标');
  return {...where,mixed:{machine:scripts,product}};
}
// 在接收正文前识别明确的字面替换和整件输入。无需再存一份原文，也不读取取材目录。
function askForm(text) {
  if(typeof text!=='string' || !text.trim())return;
  if(/新建\s+[\w./-]+(?:\s*(?:与|和|、|,)\s*[\w./-]+)*\s*[，,；;]?\s*内容(?:原样)?取自\s+[\w./-]+/.test(text))
    return 'source-file';
  const swap=/(?:把|将)\s*`([^`\n]+)`\s*(?:改为|替换为|换成)\s*`([^`\n]+)`/.exec(text);
  if(swap && swap[1].trim() && swap[2].trim() && swap[1]!==swap[2])return 'literal';
  return 'request';
}

// 只解释已结束的产品写稿。旧输入可提供原文作只读核对，不能用改后的稿反推原始参数。
function draftOrigin(page,start,detail,ask) {
  const {runId,project,taskId}=start;
  const {baseline:base,changeDecision:current,taskResult:result}=detail;
  const gap=reason=>({kind:'unverified',reason});
  const rows=page.rows.filter(r=>r.runId===runId);
  const reads=rows.filter(r=>r.kind==='task-readings');
  const end=rows.filter(r=>['completed','failed','preview','unconfirmed'].includes(r.kind));
  if(!end.length || reads[0]?.readings?.machineAnalysis || reads[0]?.path!=='--ask')return;
  if(page.readError || page.damagedLines.length || reads.length!==1 || end.length!==1 ||
      ![start,...reads,...end].every(r=>r.project===project && r.taskId===taskId && r.actor==='console' &&
        r.intentId==='draft' && r.machine==='tenonrail-draft-machine') || end[0].exitCode!==reads[0].readings?.exitCode ||
      rows.indexOf(start)>=rows.indexOf(reads[0]) || rows.indexOf(reads[0])>=rows.indexOf(end[0]) ||
      !['failed','completed'].includes(end[0].kind))return gap('wrong-dispatch');
  if(!base?.intentVersion || !base.prompt || base.runId!==runId || base.project!==project ||
      base.sha256!==start.baselineRef?.sha256 || (base.start!==runId && start.askDigest!==base.prompt))
    return gap('missing-input');
  const raw=require('../tenonrail-intent-map.cjs').revisions(start,page).at(-1);
  if(!raw?.effective || raw.version!==base.intentVersion)return gap('wrong-intent');
  const original=digest(['--ask='+raw.effective])===base.prompt;
  if(ask!==undefined && (typeof ask!=='string' || digest(['--ask='+ask])!==base.prompt))return gap('wrong-input');
  const form=ask!==undefined?askForm(ask):original?askForm(raw.effective):base.askForm;
  if(!form || (base.askForm && form!==base.askForm))return gap('missing-input');
  const input={form,prompt:base.prompt,intentVersion:base.intentVersion};
  if(['literal','source-file'].includes(form))return {...input,kind:'supplied'};
  const first=rows.filter(r=>r.kind==='draft-first');
  if(!first.length && current?.state==='absent' && !detail.resultProblem)
    return {...input,kind:'uncovered',reason:'no-decision'};
  const d=current?.decision, a=result?.adoption, ref=result?.scope?.decision;
  if(!original || detail.resultProblem || current?.state!=='current' || d?.producer!=='draft' ||
      d.intentVersion!==base.intentVersion || ref?.decisionDigest!==d.decisionDigest ||
      ref?.decisionVersion!==d.decisionVersion || result?.format!==3 || a?.status!=='passed' ||
      result.scope.runId!==runId || result.scope.taskId!==taskId || result.scope.project!==project ||
      first.length!==1 || !a.archive || first[0].first?.archive!==a.archive ||
      first[0].first?.decisionDigest!==d.decisionDigest || first[0].first?.stale ||
      rows.some(r=>r.kind==='draft-accepted'))return gap('unverified-first');
  return {...input,kind:'generated',decisionDigest:d.decisionDigest,archive:a.archive};
}

function freeze(book,rows,row,args) {
  const {files,readOnly}=targets(row,args);
  const where=targetLocation(row,null,rows,files,readOnly);
  const prompt=row.intentId==='draft' ? digest(args.filter(arg=>/^--(?:ask|title)=/.test(arg))) : null;
  const prompts=prompt && args.filter(arg=>/^--(?:ask|title)=/.test(arg));
  const form=prompts?.length===1 && prompts[0].startsWith('--ask=') ? askForm(prompts[0].slice(6)) : undefined;
  if(form)row.askDigest=prompt;
  const first=rows.find(x=>related(x,row));
  if (first) {
    const saved=load(book,first);
    const current=revision(rows,row,saved);
    if(!current && prompt)requireFact(saved.prompt===prompt,'未绑定原话版本且研判请求变化');
    requireFact(digest(saved.observed.where)===digest(where),'原项目依据已变化');
    requireFact(digest(files)===digest(saved.files),'任务输入范围已变，保留原始基线');
    sampleInputs(row,where,files,first.baselineRef);
    return first.baselineRef;
  }
  const intentVersion=revision(rows,row);
  const initial=readTargets(where,files);
  const observed=observe(where,files,initial);
  const data=JSON.stringify({key:binding(book,row),at:new Date().toISOString(),intentVersion,prompt,...(form?{askForm:form}:{}),files,observed});
  const file=storage(book,row);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,data,{flag:'wx',mode:0o600});
  requireFact(hash(fs.readFileSync(file))===hash(data),'基线回读失败');
  const ref={start:row.runId,sha256:hash(data)};
  sampleInputs(row,where,files,ref,initial);
  return ref;
}
function attribution(rows,row,where,item) {
  if (row.intentId!=='machine' || item.sha256==='absent') return 'unknown';
  const receipts=rows.filter(r=>r.kind==='task-readings' && r.runId===row.runId && r.path===item.file);
  const commit=receipts.length===1 && receipts[0].readings?.sha;
  if (!/^[\da-f]{7,40}$/.test(commit||'')) return 'unknown';
  const blob=gitAt(where.root,['show',commit+':'+item.file],null,null);
  return blob.status===0 && hash(blob.stdout)===item.sha256?'this-run':'unknown';
}
function review(book,rows,runId,detail=false) {
  const entry=rows.filter(r=>r.kind==='dry' && r.runId===runId);
  requireFact(entry.length===1,'缺唯一原派发');
  const row=entry[0];
  const first=rows.find(x=>related(x,row));
  requireFact(row.baselineRef?.sha256,row.baselineRef?.reason || '受理时未保存目标基线');
  requireFact(digest(first.baselineRef)===digest(row.baselineRef),'原任务范围被替换');
  const saved=load(book,first), before=saved.observed;
  const where=targetLocation(row,before.where,rows,saved.files,before.where.readOnly);
  requireFact(digest(where)===digest(before.where),'项目登记或真实读取根发生变化');
  const intentVersion=revision(rows,row,saved);
  const now=observe(where,saved.files);
  const inputs=view=>view.items.concat(view.references || []);
  const originals=inputs(before);
  const changed=inputs(now).flatMap((item,i)=>item.sha256===originals[i].sha256?[]:
    [{...item,original:originals[i].sha256,owner:attribution(rows,row,where,item)}]);
  const differs=(a,b)=>a?.index!==b?.index || a?.kind!==b?.kind ||
    digest(a?.changes||[])!==digest(b?.changes||[]);
  const indexChanged=differs(now.git,before.git) || differs(now.machineGit,before.machineGit) ||
    differs(now.referenceGit,before.referenceGit);
  const toolsChanged=now.node!==before.node || digest(now.engine)!==digest(before.engine);
  return {state:changed.length || indexChanged || toolsChanged?'changed':'unchanged',
    runId,start:first.runId,sha256:row.baselineRef.sha256,project:where.project,
    changed,indexChanged,toolsChanged,headChanged:now.git.head!==before.git.head || now.machineHead!==before.machineHead ||
      now.referenceGit?.head!==before.referenceGit?.head,
    ...(detail?{intentVersion,prompt:saved.prompt,...(saved.askForm?{askForm:saved.askForm}:{}),before,now}:{})};
}

// 只读分析不补签原话。核对中控实际写入的请求与本次写稿参数，有版本时再核对原话链。
function draftSource(base,taskId,ask,target,page) {
  const {project,runId,start,intentVersion}=base;
  const key={project,taskId};
  const file=process.env.TENONRAIL_CONTINUE_SHADOW || (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK
    ? process.env.TENONRAIL_CONSOLE_SHADOW_BOOK+'.tasks':undefined);
  const state=require('../tenonrail-continue.cjs').checkpointFor({...key,file});
  requireFact(!state.readError&&!state.damagedLines.length,'任务账缺失或损坏');
  const event=id=>{
    const hits=state.history.filter(r=>r.kind==='request' && r.from==='中控' && r.eventId===id &&
      r.taskId===taskId && r.project===project);
    requireFact(hits.length===1 && hits[0].text?.trim(),'缺少唯一任务原文');
    return hits[0].text;
  };
  const raw=event(runId);
  const current=require('../tenonrail-intent-map.cjs').revisions(key,page).at(-1);
  requireFact((current?.version||null)===intentVersion,'原话版本不符');
  const original=current?current.effective:event(start);
  const strip=text=>{
    const tail=text.match(/[ \t]*目标\s+([\w./-]+)\s*$/u);
    return tail && tail[1]===target?text.slice(0,tail.index):text;
  };
  const request=strip(original);
  const matches=strip(ask)===request && strip(raw)===request &&
    (!target.startsWith('scripts/') || strip(event(start))===request) &&
    (current || base.prompt===digest(['--ask='+ask]));
  return {kind:current?'intent-source':'task-request',project,taskId,runId,start,intentVersion,
    original,request,matches:!!matches};
}

function selfCheck() {
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-inputs-'));
  const checks=[];
  try {
    const file=path.join(dir,'sample.js');
    const raw='点击下一首时切换歌曲',literal='把 `old()` 改为 `next()`';
    checks.push({name:'只认明确替换或整件取材，空输入、描述和相同字面不得冒充自带改法',
      ok:askForm(literal)==='literal' && askForm('新建 app/X.java，内容原样取自 source/X')==='source-file' &&
        !askForm(' ') && askForm('修法待定')==='request' && askForm('把 `x` 改为 `x`')==='request' && askForm(raw)==='request'});
    const before=fileAt(dir,'sample.js');
    fs.writeFileSync(file,'A'.repeat(1024)+'1');
    const first=fileAt(dir,'sample.js');
    fs.writeFileSync(file,'A'.repeat(1024)+'2');
    checks.push({name:'非仓库全文件差异',ok:before==='absent' && first!==fileAt(dir,'sample.js') && gitView(dir,['sample.js']).kind==='content'});
    let stopped=false;
    try {fileAt(dir,'../sample.js');}catch {stopped=true;}
    checks.push({name:'拒绝越界目标',ok:stopped});
    checks.push({name:'纯机器任务归机器根',ok:location({intentId:'machine'}).root===machine});
    return {ok:checks.every(x=>x.ok),checks};
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
}
// 受理阶段与取证共用选根实现。子进程会从机器目录启动，需显式携带已经核实的物理根。
function resolveDraft(project) {
  return location({intentId:'draft',project});
}
// 只交出本次派发引用的受理原件，重投沿用原运行号。只读持有方在取得句柄之后再核实字节。
function acceptedInput(book,row) {
  const ref=row.baselineRef;
  requireFact(ref?.start && /^[a-f0-9]{64}$/.test(ref.sha256),'缺受理原件摘要');
  return {kind:'inputs',file:storage(book,{runId:ref.start}),sha256:ref.sha256};
}
module.exports={freeze,review,draftOrigin,acceptedInput,readAnalysis,saveAnalysis,resolveDraft,draftSource,machineTarget,selfCheck};
if (require.main===module) {
  if (!process.argv.includes('--self-check')) console.log('用法：--self-check');
  else { const result=selfCheck();console.log(JSON.stringify(result));if(!result.ok)process.exitCode=1; }
}
