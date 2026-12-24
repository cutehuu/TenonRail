'use strict';
/** 批量改件在途记录。按当前工作树保全批量原件，进程中断后只认领同一批已核实的输入。 */
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const hash=data=>data===null?'absent':crypto.createHash('sha256').update(data).digest('hex');
const digest=value=>hash(JSON.stringify(value));
const key=rel=>process.platform==='win32'?rel.toLowerCase():rel;

function directory(root) {
  if(!fs.existsSync(path.join(root,'.git')))return null;
  const [work,git]=require('node:child_process').execFileSync('git',['rev-parse','--show-toplevel','--absolute-git-dir'],
    {cwd:root,windowsHide:true,encoding:'utf8'}).trim().split(/\r?\n/);
  if(!git || path.relative(root,work))throw Error('批量工作树与 Git 根不符');
  return path.join(git,'tenonrail-machine-edit','batches');
}
function read(file) {
  try {return JSON.parse(fs.readFileSync(file,'utf8'));}
  catch(e) {if(e.code==='ENOENT')return null;throw e;}
}
function check(ok,message) {
  if(!ok)throw Error(message);
}
function decode(item) {
  const before=item.before===null?null:Buffer.from(item.before,'base64');
  check(hash(before)===item.expectSource,'批量前像摘要不符 '+item.path);
  return before;
}
function encode(p) {
  return {path:p.rel,before:p.before?.toString('base64')??null,expectSource:hash(p.before),after:hash(p.content)};
}

// 未改变内容的件也要先查在途记录。上一次写入成功不代表它已经进了提交。
function pending(root,paths) {
  const dir=directory(root);
  if(!dir || !fs.existsSync(dir))return null;
  const requested=new Set(paths.map(key));
  let found=null;
  for(const name of fs.readdirSync(dir)) {
    if(!name.endsWith('.json'))continue;
    const file=path.join(dir,name), saved=read(file);
    if(!saved)continue;
    const {row,sum}=saved;
    check(row && digest(row)===sum && name===row.id+'.json' && Array.isArray(row.entries),'批量在途记录损坏');
    if(!row.entries.some(x=>requested.has(key(x.path))))continue;
    check(!found && row.root===path.resolve(root) && row.entries.every(x=>paths.includes(x.path)),
      '存在相交的在途改件，请按原批完整重入');
    const originals=new Map(row.entries.map(x=>[x.path,x]));
    check(originals.size===row.entries.length,'批量在途目标重复');
    found={file,row,sum,originals};
  }
  return found;
}

function source(tx,rel,current,content) {
  const item=tx?.originals.get(rel);
  if(!item)return {before:current,placed:false};
  const before=decode(item), now=hash(current);
  check(hash(content)===item.after,'在途候选已变 '+rel);
  const placed=now===item.after;
  if(placed)check(read(tx.file+'.'+hash(rel))?.after===item.after,'目标非本批写入 '+rel);
  else check(now===item.expectSource,'在途目标已有后继改动 '+rel);
  return {before,placed};
}

function scope(root,options,plan) {
  return digest([path.resolve(root),process.env.TENONRAIL_PROJECT,process.env.TENONRAIL_PROJECT_HOME,
    process.env.TENONRAIL_TASK_ID,options.why,options.requireVerify!==false,options.batchDigest,
    plan.map(p=>[p.rel,hash(p.before),hash(p.content)])]);
}

function matches(root,options,plan,prior) {
  return prior.row.scope===scope(root,options,plan);
}

function claim(tx,put) {
  const claims=[];
  let pid=tx.row.pid;
  for(let i=0;i<32;i++) {
    check(Number.isSafeInteger(pid) && pid>0,'批量持有人身份不明');
    check(!require('./tenonrail-deploy-state.cjs').pidMayBeAlive(pid),'批量改件仍在执行');
    const file=tx.file+'.claim.'+pid;
    claims.push(file);
    try {put(file,{pid:process.pid});return claims;}
    catch(error) {
      if(error.code!=='EEXIST')throw error;
      pid=read(file)?.pid;
    }
  }
  throw Error('无法唯一认领在途批次');
}

function open(root,options,plan,prior,head,put) {
  const identity=scope(root,options,plan);
  const claims=[];
  let tx=prior;
  if(prior) {
    check(prior.row.scope===identity,'在途任务、原件或候选不一致');
    claims.push(...claim(prior,put));
  } else {
    const dir=directory(root);
    check(dir,'批量工作树缺 Git 目录');
    const row={id:crypto.randomUUID(),head,pid:process.pid,root:path.resolve(root),scope:identity,entries:plan.map(encode)};
    tx={file:path.join(dir,row.id+'.json'),row,sum:digest(row)};
    put(tx.file,{row,sum:tx.sum});
  }
  try {
    check(pending(root,plan.map(p=>p.rel))?.sum===tx.sum,'批量在途身份已变');
    return handle(tx,claims,put);
  } catch(error) {
    if(!prior)fs.unlinkSync(tx.file);
    else fs.unlinkSync(claims.at(-1));
    throw error;
  }
}

function handle(tx,claims,put) {
  const {file,row,sum}=tx;
  const marker=rel=>file+'.'+hash(rel);
  const rail=file+'.rail';
  return {
    id:row.id,base:row.head,
    writing(p) {
      const after=hash(p.content),prior=read(marker(p.rel));
      if(prior)check(prior.after===after,'批量写入目标已变');
      else put(marker(p.rel),{after});
    },
    link(rel,before,submitted) {
      const entry=encode({rel,before:Buffer.from(before),content:submitted});
      const previous=read(rail);
      if(previous)check(digest(previous)===digest(entry),'派生件身份已变');
      else put(rail,entry);
    },
    linked(rel,abs) {
      const entry=read(rail);
      if(!entry)return null;
      check(entry.path===rel,'派生路径不符');
      const now=fs.readFileSync(abs);
      if(hash(now)===entry.expectSource)return null;
      check(hash(now)===entry.after,'派生表已有后继改动');
      return {rel,abs,before:decode(entry).toString('utf8'),submitted:now.toString('utf8')};
    },
    existingLink(root) {
      if(!fs.existsSync(rail))return null;
      const rel=require('../tenonrail-ship-rail.cjs').OUT_REL;
      const link=this.linked(rel,require('./tenonrail-draft-anchor-scope.cjs').localTarget(root,rel));
      check(link,'已记录的派生表与提交不符');
      return link;
    },
    sealed(sha) {
      put(file+'.seal',{id:row.id,sha});
    },
    receipt(sha) {
      const seal=read(file+'.seal');
      return seal?.id===row.id && seal.sha===sha;
    },
    close(done) {
      if(done) {
        check(read(file)?.sum===sum,'批量记录身份已变');
        fs.unlinkSync(file);
        for(const f of [...row.entries.map(x=>marker(x.path)),rail,file+'.seal',...claims]) {
          try {fs.unlinkSync(f);} catch(e) {if(e.code!=='ENOENT')throw e;}
        }
      } else if(claims.length)fs.unlinkSync(claims.at(-1));
    }
  };
}

function selfCheck() {
  const temp=require('node:os').tmpdir();
  const root=fs.mkdtempSync(path.join(temp,'tenonrail-transaction-'));
  const checks=[];
  const pass=(name,value)=>checks.push({name,ok:!!value});
  const refused=fn=>{try {fn();return false;}catch{return true;}};
  const put=(file,data)=>{
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify(data),{flag:'wx'});
  };
  try {
    require('node:child_process').execFileSync('git',['init','-q'],{cwd:root,windowsHide:true});
    const options={why:'本批次',batchDigest:'binding'};
    const a={rel:'docs/a.md',before:Buffer.from('A\r\n'),content:'first'};
    const b={rel:'docs/b.md',before:null,content:'second'};
    const plan=[a,b],paths=plan.map(p=>p.rel);
    const tx=open(root,options,plan,null,'original',put);
    const prior=pending(root,paths);
    pass('只认同一工作树和完整批次',matches(root,options,plan,prior) &&
      !matches(root,{...options,batchDigest:'other'},plan,prior) && refused(()=>pending(root,[a.rel])) &&
      !pending(root,['docs/unrelated.md']));
    pass('活动写者不能被恢复进程抢占',refused(()=>open(root,options,plan,prior,'original',put)));
    const placed=Buffer.from(a.content);
    pass('无写入标记不把同文当作已写',refused(()=>source(prior,a.rel,placed,a.content)));
    tx.writing(a);
    const first=source(prior,a.rel,placed,a.content);
    pass('已写保留原始字节，未写仍按不存在处理',first.placed && first.before.equals(a.before) &&
      source(prior,b.rel,null,b.content).before===null && refused(()=>source(prior,b.rel,placed,b.content)) &&
      refused(()=>source(prior,a.rel,placed,'different')));
    tx.sealed('receipt');
    pass('收口记录绑定原提交',tx.receipt('receipt') && !tx.receipt('other'));
    tx.close(true);
    pass('清理完毕无本批次记录',!pending(root,paths) && !fs.readdirSync(directory(root)).length);
  } finally {
    if(path.dirname(root)===temp)fs.rmSync(root,{recursive:true,force:true});
  }
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={pending,source,open,matches,selfCheck};
if(require.main===module) {
  if(!process.argv.includes('--self-check'))console.log('用法 --self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
