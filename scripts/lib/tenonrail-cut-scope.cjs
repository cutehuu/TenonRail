'use strict';
/**
 * 鲁班锁 · 落刀签发范围，用原话来源、受理凭据、已审差异与当前实物生成一次施工摘要。
 * 每次重新派发都先复验最初的项目身份。原件缺证时只能核读。
 */
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const boundary=require('./tenonrail-intent-boundary.cjs');

function sealInput(project,taskId,body) {
  return {body,sha256:crypto.createHash('sha256').update(JSON.stringify([project,taskId,body])).digest('hex')};
}

// 字节相同的替换件也不能使用旧签名。文件描述符和路径均须指向本次读取的同一件。
function snapshot(target) {
  if (!fs.existsSync(target)) return 'absent';
  const descriptor=fs.openSync(target,'r');
  try {
    const stat=fs.fstatSync(descriptor,{bigint:true});
    const digest=crypto.createHash('sha256').update(fs.readFileSync(descriptor)).digest('hex');
    const live=fs.lstatSync(target,{bigint:true});
    if (!stat.ino || !live.isFile() || live.nlink!==1n ||
        ['dev','ino','birthtimeNs','size','mtimeNs'].some(k=>stat[k]!==live[k]))
      throw Error('签发期间文件身份或内容变化');
    return [String(stat.dev),String(stat.ino),String(stat.birthtimeNs),digest];
  } finally { fs.closeSync(descriptor); }
}

function reviewedChanges(md) {
  return require('../tenonrail-intent-map.cjs').reviewBlocks(md)
    .map(({file,before,after,op})=>op==='write-new'?{file,before,after,op}:{file,before,after});
}

function cutBinding({project,taskId,plan,home,md,head,book,st},reviewHead) {
  const map=require('../tenonrail-intent-map.cjs'), scope=require('./tenonrail-draft-anchor-scope.cjs');
  if(!project || !taskId || !/^[a-f0-9]{40,64}$/.test(head) || book.readError || book.damagedLines.length)
    throw Error('缺项目、原任务、基准提交或派发凭据');
  const key={project,taskId}, basis=map.revisions(key,book).at(-1);
  const own=book.rows.filter(r=>r.project===project&&r.taskId===taskId);
  const accepted=own.findLast(r=>r.kind==='draft-accepted');
  if(st.pos!=='draft' || own.some(r=>r.kind==='skill-cancelled'||r.kind==='draft-superseded' && r.previousPlan===plan) ||
     !accepted?.runId || accepted.plan!==plan || st.pendingReview || st.taskId && st.taskId!==taskId ||
     st.project && st.project!==project || st.dispatching && (st.dispatching.hop!=='draft->cut'||st.dispatching.plan!==plan))
    throw Error('任务、稿件或复审状态与当前落刀不符');
  // 新签发不能用“当前”目录替代原话受理时的目录。无版本的在途旧式流程还须有当时的受理基准。
  boundary.checkAt(basis ? basis.order : accepted.order, project, home, head);
  if (accepted.order) boundary.checkAt(accepted.order, project, home, head);
  const blocks=reviewedChanges(md);
  const identity=map.digest([project,taskId,basis?.version,blocks]);
  const tags=Array.from(md.matchAll(/^<!-- tenonrail-intent ([^\r\n]+) -->$/gm));
  if(basis) {
    if(!blocks.length || tags.length!==1 ||
       tags[0][1]!==JSON.stringify(map.identity(basis))) throw Error('缺同版本原话和当前受理稿');
    if(st.intent && (st.intent.project!==project || st.intent.taskId!==taskId ||
       st.intent.version!==basis.version || st.intent.identity!==identity))
      throw Error('最终稿与原单已审差异不一致');
    // 状态里的摘要只能用来发现换稿。签发时还须核实原话和当前差异确实通过同版复审。
    const current=map.assess(md,key,plan);
    if(!current.ok || current.version!==basis.version || !current.review?.ok || current.review.identity!==identity)
      throw Error('开工缺同版差异复审 '+(current.missing?.[0] || ''));
  } else if(tags.length || st.intent) throw Error('原话来源缺失，不能退回旧稿路径');
  const input=st.finishInput;
  // 旧稿没有版本记录时只认原走链封存的逐块差异。文件名、开工指令或空链位都不能补授写权。
  if(!basis && (st.project!==project || st.taskId!==taskId || !st.dispatching?.at ||
      !blocks.length || !Array.isArray(input?.body?.changes) || !input.body.changes.length))
    throw Error('缺原单封存的施工差异，只能核对旧稿');
  if(input) {
    if(!input.body || input.sha256!==sealInput(project,taskId,input.body).sha256)
      throw Error('原单输入已变化');
    if(input.body.changes?.length && map.digest(input.body.changes)!==map.digest(blocks))
      throw Error('当前稿改变了封存施工范围');
  }
  const engine=require('./tenonrail-knife-machine.cjs');
  const files=engine.productFiles(md);
  const targets=[...new Set([...files,...blocks.map(c=>c.file)])];
  boundary.checkFiles(basis ? basis.order : accepted.order,project,home,targets);
  if (basis && accepted.order) boundary.checkFiles(accepted.order,project,home,targets);
  const limits=basis && require('./tenonrail-intent-policy.cjs').evaluate(basis,targets);
  const review=reviewHead===undefined ? undefined : {head:reviewHead,base:head};
  const source=require('./tenonrail-debug-handoff.cjs').verifyDebugDraft(st,own,accepted,blocks.map(c=>c.file),review);
  const names=new Set();
  const snapshots=files.map(file=>{
    const alias=file.toLowerCase();
    if(names.has(alias))throw Error('重复产品路径 '+file);
    names.add(alias);
    const target=scope.localTarget(home,file);
    return [file,snapshot(target)];
  });
  return map.digest([project,fs.realpathSync.native(home),taskId,plan,accepted?.runId,st.dispatching?.at,
    head,...(review?[review]:[]),basis?.version,accepted.order,identity,limits,input?.sha256,...(source?[source]:[]),snapshots,require('./tenonrail-deliver-receipt.cjs').landBodyOf(md),
    require('./tenonrail-step-ir.cjs').readSteps(md),engine.parseMachineSteps(md).steps]);
}

function checkCutBinding(push) {
  const map=require('../tenonrail-intent-map.cjs');
  const source=['## 落刀正文','','全文 `content/first.js`','','```','const first = true;','```',''].join('\n');
  const shaped=reviewedChanges(source);
  push('新建件签发保留动作、空前像、全文和末行换行',shaped.length===1 &&
    shaped[0].op==='write-new' && shaped[0].before===null && shaped[0].after==='const first = true;\n');
  const change={file:'content/first.js',before:null,after:'const first = true;\n',op:'write-new'};
  push('新建件签发摘要与复审一致，改正文必须失效',map.digest(shaped)===map.digest([change]) &&
    map.digest(shaped)!==map.digest(reviewedChanges(source.replace('true','false'))));
  const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-cut-scope-'));
  const file='content/entry.js',plan='docs/wip/_drafts/bound.md',project='p',taskId='cut-test';
  const base={project,taskId},head='1'.repeat(40);
  const original='每页显示12条';
  const src={...base,kind:'intent-source',original,effective:original,messageId:'m',replaces:'',
    order:{...boundary.basisAt(project,home,head),productDirs:['content']}};
  src.version=map.sourceVersion(src);
  const accepted={...base,kind:'draft-accepted',runId:'draft',plan,order:src.order};
  const blocks=[{file,before:'const pageSize = 10;',after:'const pageSize = 12;'}];
  const book={rows:[src,accepted],damagedLines:[]};
  const st={...base,pos:'draft',dispatching:{plan,at:'now',hop:'draft->cut'},
    intent:{...map.identity(src),identity:map.digest([project,taskId,src.version,blocks])},
    finishInput:sealInput(project,taskId,{changes:blocks})};
  const raw=['状态：已开刀','本刀产品文件清单：'+file,'## 已拍板','| # | 决定 |','|---|---|','',
    '## 落刀正文','块 1：`'+file+'`。原文：','```',blocks[0].before,'```','换成：','```',blocks[0].after,'```',''].join('\n');
  const md=map.bind(raw,src,'单值替换，保留其余代码，复查分页值与邻件');
  const input={...base,plan,home,md,head,book,st};
  const shadow=path.join(home,'dispatch.jsonl'),previous=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
  const config=path.join(home,'registry.json'),prior=process.env.TENONRAIL_PROJECTS_FILE;
  const register=productDirs=>fs.writeFileSync(config,JSON.stringify({projects:[
    {project,projectHome:home,takenOver:true,productDirs}
  ]}));
  try {
    process.env.TENONRAIL_PROJECTS_FILE=config;
    process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=shadow;
    for (const row of book.rows) require('./tenonrail-console-bus.cjs').record(row);
    register(['content']);
    fs.mkdirSync(path.join(home,'content'));
    const target=path.join(home,file);
    fs.writeFileSync(target,blocks[0].before+'\n');
    const originalScope=cutBinding(input);
    const changed=overrides=>{try{return originalScope!==cutBinding({...input,...overrides});}catch{return true;}};
    push('原任务的开工翻面不改变施工授权',!!originalScope && !changed({md:md.replace('已开刀','未开刀')}));
    push('异项目、异任务、换版本、换批、取消和篡改前像均不能沿原单写入',
      changed({project:'p2'}) && changed({taskId:'other'}) && changed({head:'2'.repeat(40)})
      && changed({book:{...book,rows:[src,{...accepted,runId:'other'}]}})
      && changed({book:{...book,rows:[...book.rows,{...base,kind:'skill-cancelled'}]}})
      && changed({md:md.replace(blocks[0].after,'other')}) && changed({st:{...st,pendingReview:{}}})
      && changed({st:{...st,finishInput:{...st.finishInput,body:{changes:[]}}}}));
    const noSource=raw;
    const old={...input,md:noSource,book:{...book,rows:[accepted]},st:{...st,intent:undefined}};
    const refused=arg=>{try{cutBinding(arg);return false;}catch{return true;}};
    const altered=blocks.map(c=>({...c,after:'const pageSize = 13;'}));
    const wrong={...st,intent:{...st.intent,identity:map.digest([project,taskId,src.version,altered])},
      finishInput:sealInput(project,taskId,{changes:altered})};
    push('候选与状态同改也不能替代需求复审',refused({...input,st:wrong,md:md.replace(blocks[0].after,altered[0].after)}));
    const alternate=path.join(home,'other');
    fs.mkdirSync(path.join(alternate,'content'),{recursive:true});
    fs.copyFileSync(target,path.join(alternate,file));
    push('重签前换同名副本、换产品提交、撤掉基准或篡改原话账均不得重新签发',
      refused({...input,home:alternate}) && refused({...input,head:'3'.repeat(40)})
      && refused({...old,book:{...book,rows:[{...accepted,order:undefined}]}})
      && refused({...input,book:{...book,rows:[{...src,order:{...src.order,base:'3'.repeat(40)}},accepted]}}));
    push('无受理记录、空链位或只凭旧稿名不得取得写权，完整的同任务封存仍可核验',
      refused({...old,book:{...book,rows:[]},st:{pos:'draft'}})
      && refused({...old,st:{...old.st,finishInput:undefined}})
      && refused({...old,book:{...book,rows:[]}})
      && refused({...old,md:noSource.replace(blocks[0].after,'other')}) && !!cutBinding(old));
    register(['api']);
    push('接管范围收窄后不能续用旧派发',refused(input) && refused(old));
    register(['content','api']);
    push('扩大的目录也不能借给旧派发',refused(input) && refused(old));
    register(['content']);
    push('缺原单目录清单的旧任务只可核读',
      refused({...old,book:{...old.book,rows:[{...accepted,order:{...accepted.order,productDirs:undefined}}]}}));
    const kept=target+'.saved';
    fs.renameSync(target,kept);
    try {
      fs.copyFileSync(kept,target);
      push('同路径同字节换文件不能沿用旧签发',changed({}));
    } finally {
      if(fs.existsSync(target)) fs.unlinkSync(target);
      fs.renameSync(kept,target);
    }
    push('原件恢复后复验同一授权有效',!changed({}));
    fs.appendFileSync(target,'neighbor\n');
    push('稿件不变但其他人刚改了同一文件，之前的签字已失效',changed({}));
  } finally {
    if (previous===undefined) delete process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
    else process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=previous;
    if (fs.existsSync(shadow)) fs.unlinkSync(shadow);
    if (prior===undefined) delete process.env.TENONRAIL_PROJECTS_FILE;
    else process.env.TENONRAIL_PROJECTS_FILE=prior;
    if (fs.existsSync(config)) fs.unlinkSync(config);
    for (const dir of [path.join(home,'other'),home]) {
      const fixture=path.join(dir,file);
      if (fs.existsSync(fixture)) fs.unlinkSync(fixture);
      if (fs.existsSync(path.dirname(fixture))) fs.rmdirSync(path.dirname(fixture));
      if (fs.existsSync(dir)) fs.rmdirSync(dir);
    }
  }
}

function selfCheck() {
  const checks=[];
  checkCutBinding((name,ok)=>checks.push({name,ok:!!ok}));
  return {ok:checks.every(row=>row.ok),checks};
}
module.exports={sealInput,cutBinding,checkCutBinding,selfCheck};
