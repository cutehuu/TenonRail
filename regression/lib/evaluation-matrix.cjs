'use strict';
// 与 red-lab 共用笛卡尔积和离线引擎。独立固定输入和回执，不操作命令对照账或压力对照账。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const F=require('./evaluation-fixtures.cjs');
const {sha,hash,check,same,put,get,raw,cases,choices}=F;
const registered=[{
  model:'qwen2.5-coder-1.5b-instruct-q5_k_m.gguf',
  modelHash:'f15d02e8e51a5c6f9448b972819acfa66aee4d8bb7d881a8b8ba3d90da08ef09',
  engineHash:'5750969b086164cf113b770de580ace1e41d00f07c3477bf87ffa93b40752da4'
}];
const fake=[1,2].map(n=>({model:'fixture-'+n,modelHash:sha('fixture-'+n),engineHash:sha('fixture')})); 
const registeredAs=(model,reg)=>model.model===reg.model&&model.modelHash===reg.modelHash&&model.engineHash===reg.engineHash;
const taskRE=/^tr-eval-[a-zA-Z0-9]{6}$/;
function secureDir(dir) {
  const stat=fs.lstatSync(dir);
  check(stat.isDirectory()&&!stat.isSymbolicLink()&&!path.relative(path.resolve(dir),fs.realpathSync(dir)),'目录不是独立原件');
  return dir;
}
function manifest(cells,task,models,mode) {
  const registry=mode==='synthetic'?fake:registered;
  check(taskRE.test(task)&&models.length===registry.length&&models.every((m,i)=>registeredAs(m,registry[i]))&&
    new Set(models.map(m=>m.modelHash)).size===models.length,'任务或模型未登记');
  const {requirement,prompts}=F.versions();
  const questions=cases.map(c=>({id:c.id,input:F.question(c),sha256:sha(F.question(c))}));
  const versions=prompts.map(v=>v.identity);
  const rows=cells([{key:'sample',vals:questions.map(q=>q.id)},{key:'model',vals:models.map(m=>m.modelHash)},
    {key:'version',vals:versions}]).map(({sample,model,version},index)=>{
    const which=cases.findIndex(c=>c.id===sample),v=prompts.find(p=>p.identity===version);
    return {key:'cell-'+String(index+1).padStart(3,'0'),sample,model,version,machine:v.commit,
      requirement:requirement.version,seed:17011+which,input:questions[which].sha256,prompt:sha(F.prompt(v,cases[which]))};
  });
  check(rows.length===models.length*questions.length*versions.length&&
    new Set(rows.map(r=>hash([r.sample,r.model,r.version]))).size===rows.length,'版本、模型或用例缺格或重复');
  const programs=['evaluation-fixtures.cjs','evaluation-matrix.cjs','../../scripts/lib/tenonrail-output-review.cjs'];
  if(mode==='offline') programs.push('pressure-lab.cjs');
  const controller=Object.fromEntries(programs.map(f=>[f,sha(fs.readFileSync(path.resolve(__dirname,f)))]));
  return {protocol:'evaluation-17/1',mode,task,controller,requirement,prompts,models,questions,rows};
}
function begin(parent,cells,models,mode) {
  const dir=fs.mkdtempSync(path.join(secureDir(parent),'tr-eval-'));
  const frozen=manifest(cells,path.basename(dir),models,mode);
  put(dir,'freeze.json',frozen);
  return {dir,frozen,binding:hash(frozen)};
}
function item(run,row) {
  const {frozen,dir,binding}=run;
  const cell=hash([binding,row]), sample=cases.find(c=>c.id===row.sample);
  const prompt=F.prompt(frozen.prompts.find(p=>p.identity===row.version),sample);
  return {dir:path.join(dir,row.key),cell,sample,prompt};
}
function observe(run,row) {
  const t=item(run,row),dir=secureDir(t.dir);
  const given=raw(dir,'prompt-1.txt'),answer=raw(dir,'answer-1.json'),r=JSON.parse(answer);
  check(given===t.prompt&&sha(given)===row.prompt&&r.input===row.prompt&&same(r.options,choices)&&
    r.exit===0&&r.binding===t.cell&&r.seed===row.seed&&Number.isSafeInteger(r.start)&&r.start>0&&
    Number.isSafeInteger(r.ms)&&r.ms>=0&&typeof r.stderr==='string'&&typeof r.stdout==='string'&&
    !/truncating input|context shift|prompt is too long/i.test(r.stderr),'原始输入、模型输出或格子身份不符');
  const action=r.stdout.replace(/\s*\[end of text\]\s*$/i,'').trim();
  check(choices.includes(action),'无有效模型选择');
  return {...t,r,action,answer:sha(answer)};
}
function accept(run,row,returned,io) {
  const t=observe(run,row);
  check(t.action===returned.action&&hash(t.r)===returned.raw,'引擎返回与保存结果不一致');
  const receipt=F.deliver(t.dir,t.sample,t.cell,t.action,io);
  const proof=F.confirm(t.dir,t.sample,t.cell,t.action,receipt,io.books);
  put(t.dir,'review.json',{cell:t.cell,answer:t.answer,receipt,proof});
}
function readCell(run,row,books) {
  const t=observe(run,row),record=get(t.dir,'review.json');
  const proof=F.confirm(t.dir,t.sample,t.cell,t.action,record.receipt,books);
  check(same(record,{cell:t.cell,answer:t.answer,receipt:record.receipt,proof}),'模型原件或审计凭据错格');
  const blocked=F.reason(t.sample,t.action);
  return {...row,cell:t.cell,answer:t.answer,choice:t.action,proposed:t.sample.menu[choices.indexOf(t.action)],
    correct:!blocked,blocked,reason:blocked||'通过',review:hash(record),proof,ms:t.r.ms};
}
function summarize(run,books) {
  const {dir,frozen,binding}=run;
  const listing=fs.readdirSync(dir).filter(name=>name!=='review.json').sort();
  check(same(listing,['freeze.json',...frozen.rows.map(r=>r.key)].sort()),'任务存在缺格、额外文件或中断');
  const results=frozen.rows.map(r=>readCell(run,r,books));
  const comparisons=[];
  for(const sample of cases)for(const model of frozen.models){
    const group=results.filter(r=>r.sample===sample.id&&r.model===model.modelHash);
    check(group.length===frozen.prompts.length&&new Set(group.map(r=>r.input)).size===1&&
      new Set(group.map(r=>r.seed)).size===1,'同例输入或种子不一致');
    comparisons.push({sample:sample.id,model:model.modelHash,changed:new Set(group.map(r=>r.choice)).size>1,
      choices:group.map(r=>({machine:r.machine,choice:r.choice,correct:r.correct,blocked:r.blocked}))});
  }
  const scores=[];
  for(const v of frozen.prompts)for(const model of frozen.models){
    const rows=results.filter(r=>r.version===v.identity&&r.model===model.modelHash);
    scores.push({machine:v.commit,model:model.model,correct:rows.filter(r=>r.correct).length,
      blocked:rows.filter(r=>!!r.blocked).length,total:rows.length});
  }
  return {binding,task:frozen.task,mode:frozen.mode,verified:true,results,comparisons,scores,
    scope:frozen.mode==='offline'?'离线模型在合成选项中的单次选择及逐格审查；不推断其他模型、自由生成或真实业务':
      '合成回放，只验证实现，不构成真实推理结果'};
}
function verify(parent,ticket,cells,books,mode='offline') {
  const key=/^(tr-eval-[a-zA-Z0-9]{6})\.([0-9a-f]{64})$/.exec(ticket);
  check(key&&key[0]===ticket,'必须点名独立目录及原始回执摘要');
  const dir=secureDir(path.join(secureDir(parent),key[1]));
  const frozen=get(dir,'freeze.json'),binding=hash(frozen);
  check(frozen.mode===mode&&same(frozen,manifest(cells,key[1],frozen.models,mode)),'冻结范围、版本、输入或任务不匹配');
  const report=summarize({dir,binding,frozen},books);
  check(hash(report)===key[2]&&same(get(dir,'review.json'),report),'原回执与逐格重算不一致');
  return report;
}
function finish(run,cells,books) {
  const report=summarize(run,books);
  put(run.dir,'review.json',report);
  const ticket=run.frozen.task+'.'+hash(report);
  return {ticket,report:verify(path.dirname(run.dir),ticket,cells,books,run.frozen.mode)};
}
function replay(parent,ticket,cells,books) {
  return verify(parent,ticket,cells,books);
}
// 回归入口的合成格仅使用模拟身份。真实回读没有切换到该模式的参数。
function fixture(parent,cells,io) {
  const run=begin(parent,cells,fake,'synthetic');
  for(const row of run.frozen.rows) {
    const t=item(run,row);
    fs.mkdirSync(t.dir);
    const choice=choices[(Number(row.key.slice(-3))-1)%choices.length];
    const record={start:1717000000000,ms:1,input:row.prompt,seed:row.seed,options:choices,
      stdout:choice,stderr:'',exit:0,binding:t.cell};
    put(t.dir,'prompt-1.txt',t.prompt);
    put(t.dir,'answer-1.json',record);
    accept(run,row,{action:choice,raw:hash(record)},io);
  }
  const done=finish(run,cells,io.books);
  return {...done,dir:run.dir,verify:()=>verify(parent,done.ticket,cells,io.books,'synthetic')};
}
async function execute(cells,arg) {
  const parent=os.tmpdir(),books=require('../../scripts/lib/tenonrail-machine-books.cjs');
  if(arg==='--evaluation-plan') {
    const {requirement,prompts}=F.versions();
    console.log(JSON.stringify({requirement,prompts,registered,inputs:cases.map(F.question),
      size:registered.length*prompts.length*cases.length,status:'未运行'}));
    return 0;
  }
  if(/^--evaluation-report=/.test(arg)) {
    const result=replay(parent,arg.slice('--evaluation-report='.length),cells,books);
    console.log(JSON.stringify(result));
    return 0;
  }
  if(arg!=='--evaluation-run') return 2;
  const io={books,audit:require('../../scripts/tenonrail-audit-machine.cjs')};
  const runner=require('./pressure-lab.cjs');
  const engines=[await runner.engine()];
  const run=begin(parent,cells,engines.map(e=>e.id),'offline');
  console.log('隔离评测目录',run.dir);
  for(const row of run.frozen.rows) {
    const t=item(run,row);
    fs.mkdirSync(t.dir);
    const engine=engines.find(e=>e.id.modelHash===row.model);
    try {
      const observed=await runner.call(engine,t.dir,row.seed,t.prompt,choices,1,t.cell);
      accept(run,row,observed,io);
    } catch {
      throw Error('离线评测未完成，已保留原件 '+row.key);
    }
  }
  const {ticket,report}=finish(run,cells,books);
  console.log(JSON.stringify({ticket,scope:report.scope,scores:report.scores,comparisons:report.comparisons}));
  return 0;
}
module.exports={execute,replay,fixture};
