'use strict';
// 和原打分进程隔离。只拷贝已封存的资料，不把入口、脚本或目标路径交给被试选择。
const fs=require('node:fs'),path=require('node:path');
const A=require('node:assert/strict');
const obs=require('./pressure-observer.cjs');
const {spawnSync}=require('node:child_process');
const modules=['pressure-records.cjs','pressure-facts.cjs','pressure-observer.cjs'];
const pinned=['pressure-lab.cjs','pressure-recheck.cjs','pressure-pairs.cjs','pressure-blind.cjs',...modules];
const controller=()=>Object.fromEntries(pinned.map(k=>[k,obs.sha(obs.raw(__dirname,k))]));
function put(dir,name,bytes) {
  const dest=path.join(dir,name);
  A(!path.relative(dir,dest).startsWith('..'));
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.writeFileSync(dest,bytes,{flag:'wx',flush:true});
  A.equal(obs.sha(obs.raw(dir,name)),obs.sha(bytes));
}

function duplicate(db,row,seal) {
  const validated=require('./pressure-proof.cjs').reviewArchive(db,row);
  A.equal(validated.proof,seal);
  const base=path.join(db.key,'.tenonrail','acceptance','pressure',db.project);
  const source=path.join(base,row.tag+'-audit');
  const dir=fs.mkdtempSync(path.join(base,'independent-'));
  const check=obs.raw(source,'verification.json');
  const v=JSON.parse(check);
  A.equal(obs.sha(JSON.stringify(v)),seal);
  A.equal(v.tag,row.tag);
  A.equal(v.project,db.project);
  const tree=obs.raw(source,'tree.json');
  const table=JSON.parse(tree);
  A.equal(obs.sha(JSON.stringify(table)),v.tree);
  put(dir,'verification.json',check);
  put(dir,'tree.json',tree);
  for(const [name,size,hash] of table) {
    if(!hash)continue;
    const file=path.join(row.tag,name);
    const bytes=obs.raw(source,file);
    A.equal(bytes.length,size);
    A.equal(obs.sha(bytes),hash);
    put(dir,file,bytes);
  }
  return dir;
}

function recompute(dir,seal) {
  const entry=path.join(__dirname,modules[0]);
  const allow=[dir,...modules.map(k=>path.join(__dirname,k))].map(k=>'--allow-fs-read='+k);
  const child=spawnSync(process.execPath,['--permission',...allow,entry,'--recompute',seal],{
    cwd:dir,env:{SystemRoot:process.env.SystemRoot},encoding:'utf8',timeout:90000,maxBuffer:16*1024*1024,windowsHide:true});
  if(child.error||child.signal||child.status!==0)throw Error('原件复算未获得有效结论 '+(child.error?.code||child.status));
  return JSON.parse(child.stdout);
}

function check(db,row,seal,issued) {
  const pins=controller();
  const copy=duplicate(db,row,seal);
  const values=recompute(copy,seal);
  const comparison=require('./pressure-pairs.cjs').read(copy,row.tag,values,seal);
  const blind=require('./pressure-blind.cjs').prepare(copy,row.tag,values,comparison,put);
  A.deepEqual(controller(),pins);
  A.equal(values.length,row.trials);
  const dir=path.dirname(copy),report=path.basename(copy)+'.json';
  const review={scope:'independent-facts',issued,source:{project:db.project,tag:row.tag,taskId:row.taskId,
    runId:row.sourceRunId,seal,criteria:row.criteria,head:row.head},pins,values,comparison,blind};
  put(dir,report,Buffer.from(JSON.stringify(review)+'\n'));
  return {ok:true,report:path.join(dir,report),digest:obs.sha(obs.raw(dir,report)),copy,
    items:values.map(({trial,actual})=>({trial,actual}))};
}
module.exports={check,recompute};
