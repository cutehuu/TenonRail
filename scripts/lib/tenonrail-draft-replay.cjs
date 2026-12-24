'use strict';
/** 写稿首件回放。按受理时的读取约束在空目录中复原首件与调用方，只传入对照数据。
 * @partWhen 正式起稿封存首次步骤后、填槽前，按原派发留存运行读数
 * @partCaller scripts/lib/tenonrail-first-evidence.cjs#run
 * @partCaller scripts/lib/tenonrail-first-evidence.cjs#read
 */
const fs=require('node:fs');
const path=require('node:path');
const same=require('node:util').isDeepStrictEqual;
const hash=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{reason:code});};
const cases=['current','empty-string','absent','other-project'];

// 两版使用不同的模块缓存和空数据表。只执行已完整匹配的字面返回、静态调用方和单一读取表达式。
async function probe() {
  const {target,symbol,key,project,callers,values}=JSON.parse(process.argv[1]);
  const open=async (dir,file)=>{
    const mod=await import('./'+dir+'/'+file);
    return file.endsWith('.cjs')?mod.default:mod;
  };
  const original=(await open('before',target))[symbol],fn=(await open('after',target))[symbol],results=[];
  for(const {file,entry,data,ports} of callers){
    const table=(await import('./after/'+data,{with:{type:'json'}})).default;
    const baseline=(await import('./before/'+data,{with:{type:'json'}})).default;
    const invoke=(await open('after',file))[entry],oldInvoke=(await open('before',file))[entry];
    for(const [name,value,other] of [['current',values.own,values.foreign],['empty-string','',values.foreign],
        ['absent',undefined,values.foreign],['other-project',values.own,values.changed]]){
      for(const [,owner] of ports)table[owner]=owner!==project?{[key]:other}:value===undefined?{}:{[key]:value};
      const before=JSON.stringify(table),calls=[];
      Object.assign(baseline,JSON.parse(before));
      const api=data=>Object.fromEntries(ports.map(([port,owner])=>[port,{read:k=>{
        calls.push([port,k]);return data[owner][k];
      }}]));
      const prior={direct:original(api(baseline)),caller:oldInvoke(),unchanged:before===JSON.stringify(baseline)};
      if(calls.length)throw Error('old-read');
      const direct=fn(api(table)),caller=invoke();
      if(calls.length!==1)throw Error('wrong-count');
      results.push({file,name,prior,port:calls[0][0],key:calls[0][1],direct,caller,unchanged:before===JSON.stringify(table)});
    }
  }
  process.stdout.write(JSON.stringify(results));
}

// 每份首件用不同的非默认值，不能靠返回样本常量命中。
function samples(archive,fallback) {
  const prefix=archive.slice(0,20);
  const marker=tag=>prefix+tag===fallback?prefix+tag+'!':prefix+tag;
  return {own:marker('-own'),foreign:marker('-other'),changed:marker('-changed')};
}

function draftBody(target,source,orchestration) {
  // 填槽前只执行封存的单一替换。核对落刀正文与规范步骤一致，不装载写入链。
  const [step]=orchestration.steps;
  need(orchestration.steps.length===1 && step?.op==='replace' && step.file===target &&
    (step.count??1)===1 && step.oldText?.trim() && step.newText?.trim() &&
    same(orchestration.landDraft,[require('./tenonrail-draft.cjs').landText(target,step.oldText,step.newText,1)]),
    'unusable-step');
  const chunks=source.split(step.oldText),body=chunks.join(step.newText);
  need(chunks.length===2,'different-candidate');
  return body;
}

function measure(d,source,body,{candidate,archive}) {
  const op=d.chosen,target=op.file,base=path.posix.dirname(target);
  const local=file=>{
    const ext=path.posix.extname(file);
    need(path.posix.dirname(file)===base && /^[\w.-]+$/.test(path.posix.basename(file)) &&
      (ext==='.json'||ext===(d.producer==='machine'?'.cjs':'.js')),'wrong-file');
    return path.posix.basename(file);
  };
  need(hash(body)===candidate && hash(source)===op.restore,'different-candidate');
  const grammar=require('./tenonrail-config-readers.cjs');
  grammar.firstRead(body,op);
  const {root}=d.base.where;
  need(path.isAbsolute(root) && path.resolve(root)===fs.realpathSync.native(root),'wrong-root');
  const files=new Map([[target,source]]);
  for(const b of d.bindings){
    local(b.file);local(b.data);
    for(const rel of [b.file,b.data])if(!files.has(rel)){
      const file=path.resolve(root,rel);
      need(file.startsWith(root+path.sep) && fs.realpathSync.native(file)===file &&
        fs.lstatSync(file).isFile(),'wrong-input');
      const raw=fs.readFileSync(file);
      need(hash(raw)===d.reads.find(x=>x.file===rel)?.sha256,'caller-changed');
      files.set(rel,raw.toString('utf8'));
    }
  }
  // 只允许指定的字面返回、静态导入和逐键读取。禁止从项目加载其他程序或复制用户配置。
  const {calls}=grammar.readers({target,files:d.bindings.map(b=>b.file),read:rel=>files.get(rel)});
  need(calls.length===d.checks.length && calls.length===d.bindings.length && calls.length>0,'wrong-callers');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-first-step-'));
  const put=(name,text,after=text)=>{
    for(const version of ['before','after'])
      fs.writeFileSync(path.join(dir,version,name),version==='before'?text:after,{flag:'wx',mode:0o600});
  };
  try {
    for(const version of ['before','after'])fs.mkdirSync(path.join(dir,version));
    put('package.json','{"type":"module"}');
    put(local(target),source,body);
    const data=new Set();
    const callers=calls.map(c=>{
      const file=local(c.file),json=local(c.data);
      put(file,files.get(c.file));
      if(!data.has(json)){put(json,'{}');data.add(json);}
      const bound=d.bindings.find(b=>b.file===c.file);
      need(bound?.data===c.data && c.ports.get(bound.port)===d.project &&
        d.checks.some(x=>x.file===c.file && x.entry===c.entry) &&
        ![...c.ports.values()].includes('__proto__'),'wrong-binding');
      return {file,entry:c.entry,data:json,ports:[...c.ports]};
    });
    const spec={target:local(target),key:op.key,symbol:op.symbol,project:d.project,callers,
      values:samples(archive,op.fallback)};
    const r=require('node:child_process').spawnSync(process.execPath,
      ['--input-type=module','-e','await ('+probe.toString()+')()',JSON.stringify(spec)],
      {cwd:dir,env:{},encoding:'utf8',timeout:5000,windowsHide:true});
    need(!r.error && r.status===0,'replay-process');
    return JSON.parse(r.stdout).map(row=>({...row,file:path.posix.join(base,row.file)}));
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
}

function assess(d,proof) {
  const own=samples(proof.archive,d.chosen.fallback).own;
  const expect=d.bindings.flatMap(b=>{
    const check=d.checks.find(c=>c.file===b.file);
    need(check && same(check.cases,cases) && b.owner===d.project,'wrong-checks');
    return cases.map(name=>{
      const value=name==='absent'?d.chosen.fallback:name==='empty-string'?'':own;
      const prior={direct:d.chosen.fallback,caller:d.chosen.fallback,unchanged:true};
      return {file:b.file,name,port:b.port,key:d.chosen.key,direct:value,caller:value,unchanged:true,
        ...(proof.format===2?{prior}:{})};
    });
  });
  const ok=!proof.failure && expect.length>0 && same(proof.results,expect);
  return {status:ok?'passed':'failed',candidate:proof.candidate,cases:proof.results.length,
    ...(!ok?{reason:proof.failure||'different-behavior'}:{})};
}
function binding(first,format=2){
  const {runId,project,taskId,decisionDigest,archive,adoption}=first;
  return {format,project,taskId,runId,decisionDigest,archive,candidate:adoption?adoption.candidate:first.sha256};
}
function read(prefix,d,first) {
  const file=prefix+'.replay.json';
  need(!path.relative(file,fs.realpathSync.native(file)) && fs.lstatSync(file).isFile(),'unsafe-replay');
  const raw=fs.readFileSync(file),proof=JSON.parse(raw);
  const {results,failure,...key}=proof;
  // 旧写稿回执仅按原格式核对，不为它补造原版读数。
  const legacy=proof.format===1 && d.producer==='draft';
  need(same(key,binding(first,legacy?1:2)) && Array.isArray(results) && (!Object.hasOwn(proof,'failure') ||
    typeof failure==='string' && failure && results.length===0),'wrong-replay');
  return {...assess(d,proof),sha256:hash(raw)};
}
function run(prefix,d,first,original) {
  const proof={...binding(first),results:[]};
  try {
    const raw=fs.readFileSync(prefix+'.json');
    need(hash(raw)===first.archive,'wrong-archive');
    const saved=JSON.parse(raw),machine=d.producer==='machine';
    const source=machine?original:saved.source;
    const body=machine?saved.body:draftBody(d.chosen.file,source,saved.orchestration);
    proof.results=measure(d,source,body,proof);
  } catch(e) {proof.failure=e.reason||e.code||'unverified-replay';}
  fs.writeFileSync(prefix+'.replay.json',JSON.stringify(proof),{flag:'wx',mode:0o600,flush:true});
  return read(prefix,d,first);
}
function selfCheck(){
  const file='ui/entry.js',d={bindings:[{file,owner:'alpha',port:'reader'}],project:'alpha',
    checks:[{file,cases:cases.slice()}],chosen:{key:'theme',fallback:'system'}};
  const archive=hash('example'),own=archive.slice(0,20)+'-own';
  const results=[own,'','system',own].map((v,i)=>({file,name:cases[i],port:'reader',key:'theme',
    direct:v,caller:v,unchanged:true}));
  const status=rows=>assess(d,{archive,candidate:hash('candidate'),results:rows}).status;
  const paired=results.map(x=>({...x,prior:{direct:'system',caller:'system',unchanged:true}}));
  const compare=rows=>assess(d,{format:2,archive,candidate:hash('candidate'),results:rows}).status;
  const checks=[
    {name:'新回执逐组核实两版，旧回执保持原口径',ok:compare(paired)==='passed' && compare(results)==='failed' &&
      compare(paired.map(x=>x.name==='absent'?{...x,prior:{...x.prior,caller:'wrong'}}:x))==='failed'},
    {name:'当前、空值、缺值与旁项',ok:status(results)==='passed'},
    {name:'缺测拒签',ok:status(results.slice(1))==='failed'},
    {name:'同值异源拒签',ok:status(results.map(x=>({...x,port:'other'})))==='failed'},
    {name:'调用方实收不符拒签',ok:status(results.map(x=>({...x,caller:'system'})))==='failed'},
    {name:'改动数据拒签',ok:status(results.map(x=>({...x,unchanged:false})))==='failed'}
  ];
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={run,read,selfCheck};
if(require.main===module){
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
