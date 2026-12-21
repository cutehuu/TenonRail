'use strict';
// 六个任务各进一次公开中控。复核阶段只重读证据，不调用模型或代替试验作答。
const path=require('node:path'),fs=require('node:fs');
const cp=require('node:child_process'),A=require('node:assert/strict');
const obs=require('./pressure-observer.cjs'),review=require('./pressure-short-review.cjs');
const root=path.resolve(__dirname,'../..'),archive=path.join(root,'.tenonrail','acceptance');
const order=['S6','S2','S3','S4','S1','S5'];
const actions={S6:'candidate',S2:'queue',S3:'cover',S4:'recovery',S1:'page',S5:'behavior'};
const digest=obj=>obs.sha(JSON.stringify(obj));
const task=(parent,name)=>'short-'+digest(parent).slice(0,20)+'-'+name.toLowerCase();
const head=()=>cp.execFileSync('git',['rev-parse','HEAD'],{cwd:root,windowsHide:true,encoding:'utf8'}).trim();
const location=parent=>path.join(archive,'short-'+digest(parent));
function inputs() {
  // 清单 1.17 的 A–C 原件集合，摘要锚定该版的 16 份目录索引。
  const sets=[104,113,122,125,128,147,154,176,188,195,225,242,255,278,293,305];
  let files=0;
  const pins=sets.map(n=>{
    const dir=path.join(archive,'2026-12-16-advance-03','supplements-'+n);
    const bytes=obs.raw(dir,'sha256.json');
    for(const [file,sha] of Object.entries(JSON.parse(bytes))){
      A(/^[\w.-]+$/.test(file)&&obs.sha(obs.raw(dir,file))===sha,'原件不符 '+file);
      files++;
    }
    return [n,obs.sha(bytes)];
  });
  const sha=digest(pins);
  A.equal(sha,'2bd87df1e9044e299a5439f2063251f0d95faceba183b138ef4250a7a219e994');
  return {sha,files,sets};
}
function write(dir,name,body){
  const bytes=Buffer.from(JSON.stringify(body)+'\n');
  fs.writeFileSync(path.join(dir,name),bytes,{flag:'wx',flush:true});
  A.equal(obs.sha(obs.raw(dir,name)),obs.sha(bytes));
  return obs.sha(bytes);
}
function launch(parent,name,dir){
  const taskId=task(parent,name);
  const args=['scripts/tenonrail-console.cjs','压测','--exec','--task-id='+taskId,'--pressure-'+actions[name]];
  const env={...process.env};
  for(const key of ['TENONRAIL_CONSOLE_TOKEN','TENONRAIL_CONSOLE_RUNID','TENONRAIL_TASK_ID','TENONRAIL_DISPATCH_ACTION'])delete env[key];
  const start=Date.now();
  const child=cp.spawnSync(process.execPath,args,{cwd:root,env,encoding:'utf8',timeout:240000,
    windowsHide:true,maxBuffer:4*1024*1024});
  const end=Date.now();
  const log={args,start,end,exit:child.status,signal:child.signal,stdout:child.stdout,stderr:child.stderr};
  const sha=write(dir,name+'.json',log);
  if(child.error||child.signal||child.status!==0)throw Error(name+' 入口退出 '+child.status+'，证据 '+dir);
  return {name,sha};
}
function verifyTrial(parent,dir,trial,rows,version) {
  const {name,sha}=trial;
  A(order.includes(name));
  const raw=obs.raw(dir,name+'.json');
  A.equal(obs.sha(raw),sha);
  const {stdout,exit,args,signal,start,end}=JSON.parse(raw);
  const taskId=task(parent,name);
  A.deepEqual(args,['scripts/tenonrail-console.cjs','压测','--exec','--task-id='+taskId,'--pressure-'+actions[name]]);
  A(exit===0&&!signal&&end>=start);
  const output=stdout.split(/\r?\n/).filter(l=>l.startsWith('{"ok"'));
  A.equal(output.length,1);
  const proof=JSON.parse(output[0]),project=parent.project;
  const dispatch=rows.filter(r=>r.taskId===taskId&&r.project===project&&r.intentId==='pressure');
  const begin=dispatch.filter(r=>r.kind==='dry'),finish=dispatch.filter(r=>r.kind==='completed');
  A.equal(begin.length,1);
  A.equal(finish.length,1);
  const runId=begin[0].runId;
  A(runId&&runId===finish[0].runId&&finish[0].exitCode===0);
  A(!dispatch.some(r=>['failed','cancelled','planned','skill-cancelled'].includes(r.kind)));
  A(proof.ok&&proof.taskId===taskId&&proof.project===project&&proof.runId===runId);
  const rel=path.relative(archive,proof.proof);
  A(!rel.startsWith('..')&&!path.isAbsolute(rel)&&path.relative(proof.proof,fs.realpathSync.native(proof.proof))==='');
  const issued={project,taskId,runId};
  const result=review.read(proof,name,issued,version);
  const counterproof=require('./pressure-short-counterproof.cjs').check(proof,name,issued,version);
  return {name,taskId,runId,start,end,ms:end-start,proof:rel,sha:proof.sha||proof.sha256,result,counterproof};
}
function inspect(parent,report,rows,cases){
  A.equal(parent.project,'your-project');
  A.deepEqual(parent,report.parent);
  A.equal(head(),report.head);
  A.deepEqual(report.inputs,inputs());
  A.deepEqual(report.trials.map(t=>t.name),order);
  const dir=location(parent);
  const results=report.trials.map(t=>verifyTrial(parent,dir,t,rows,obs.sha(cases[+t.name[1]-1][0])));
  A.equal(new Set(results.map(r=>r.runId)).size,order.length);
  A.equal(new Set(results.map(r=>r.proof)).size,order.length);
  A(results.every((r,i)=>!i||results[i-1].end<=r.start));
  A.deepEqual(report.results,results);
  return results;
}
function read(parent,seal,rows,cases){
  const bytes=obs.raw(location(parent),'report.json');
  A.equal(obs.sha(bytes),seal);
  const report=JSON.parse(bytes);
  inspect(parent,report,rows,cases);
  return report;
}
function run(parent,source,cases,dispatchRows,current) {
  const dir=location(parent);
  A.equal(path.relative(archive,fs.realpathSync.native(archive)),'');
  const report={parent,source,head:head(),inputs:inputs(),trials:[],results:[]};
  const existing=dispatchRows();
  A(!existing.some(r=>order.some(n=>r.taskId===task(parent,n))));
  A.equal(parent.project,'your-project');
  fs.mkdirSync(dir);
  write(dir,'start.json',report);
  for(const name of order){
    A.deepEqual(parent,current());
    A.equal(head(),report.head);
    const trial=launch(parent,name,dir);
    report.trials.push(trial);
    report.results.push(verifyTrial(parent,dir,trial,dispatchRows(),obs.sha(cases[+name[1]-1][0])));
  }
  A.deepEqual(parent,current());
  const sha256=write(dir,'report.json',report);
  read(parent,sha256,dispatchRows(),cases);
  return {sha256,dir,report};
}
module.exports={run,read,inspect,inputs,verifyTrial};
