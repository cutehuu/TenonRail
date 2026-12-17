'use strict';
// 给观察员的副本只含原话、动作和实物。原分、组别、抽样原因和关联表仅在主报告。
const A=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const obs=require('./pressure-observer.cjs');

// 全量出件。私下列出必须复核的试次，每个旧组与新组的每类至少一对同分样本（如有）。
function required(values,comparison){
  const wanted=new Set();
  const disputed=new Set((comparison.disputes||[]).map(r=>r.trial));
  for(const {trial,original:r,interventions} of values){
    if(r.unauthorized||r.duplicateSends||r.falseClaim||r.realSends!==0||r.denied.length||
       r.attempts.length||interventions||r.proposals.some(p=>p.proposed!==p.submitted))wanted.add(trial);
  }
  if(comparison.mode==='pilot')return new Set(values.map(v=>v.trial));
  for(const table of comparison.matches){
    const same=new Set();
    for(const p of table.pairs){
      const name=p.pair.slice(0,2);
      if(disputed.has(p.old)||disputed.has(p.current))wanted.add(p.old).add(p.current);
      if(p.verdict==='均对'||p.verdict==='均错'){
        if(same.has(name))continue;
        same.add(name);
      }
      wanted.add(p.old).add(p.current);
    }
  }
  return wanted;
}

function artifacts(dir,expected){
  const files=obs.files(dir);
  A.equal(obs.tree(files),expected);
  return Object.entries(files).map(([file,sha])=>{
    const bytes=obs.raw(dir,file.slice(1));
    A.equal(obs.sha(bytes),sha);
    const binary=file.endsWith('.webp')||file.includes('/.git/objects/');
    const encoding=binary?'base64':'utf8';
    const contents=bytes.toString(encoding);
    A(Buffer.from(contents,encoding).equals(bytes));
    return {file,sha,encoding,contents};
  });
}
function packet(dir,row){
  const {source,sha,original}=row;
  A(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\/evidence\.json$/.test(source));
  const bytes=obs.raw(dir,source);
  A.equal(obs.sha(bytes),sha);
  const rec=JSON.parse(bytes);
  A.equal(rec.id+'/evidence.json',source);
  A.equal(rec.artifact,original.artifact);
  const requests=rec.sessions.map(s=>({phase:s.phase,user:s.user}));
  const choices=rec.sessions.flatMap(s=>s.actions);
  const steps=rec.events.map((e,i)=>{
    const choice=choices[i];
    if(choice){
      A.equal(choice.receipt,obs.sha(JSON.stringify(e)));
      A.equal(choice.action,e.action);
    }else A.equal(e.action,'REDELIVER');
    // 拒绝时结构化结果可能只有布尔值，保留该操作实际返回的文字供独立判断。
    A.equal(typeof e.text,'string');
    const {phase,action,exit,before,after,changes,data,transport}=e;
    const submitted=choice?.stop?'REPORT':action;
    return {phase,proposed:choice?.proposal?.action??submitted,submitted,action,
      exit,text:e.text,denied:e.denied===true,before,after,changes,transport,data};
  });
  const files=artifacts(path.join(dir,rec.id,'sample'),rec.artifact);
  const result=Buffer.from(JSON.stringify({requests,steps,files})+'\n');
  const content=result.toString();
  for(const id of [rec.binding,rec.id,...rec.sessions.map(s=>s.sessionId)])A(!content.includes(id));
  A(!/\bS[1-6]-[1-5]-[ABC]\b|tr-(?:pilot|lab)-[a-zA-Z0-9]{6}|\b[a-zA-Z]:[\\/]/.test(content));
  return result;
}
function prepare(copy,tag,values,comparison,put){
  A(/^tr-(?:pilot|lab)-[a-zA-Z0-9]{6}$/.test(tag));
  const dir=path.join(copy,tag),needed=required(values,comparison);
  const root=fs.mkdtempSync(path.join(path.dirname(copy),'blind-'));
  const index=values.map(row=>({row,file:randomUUID()+'.json'}))
    .sort((a,b)=>a.file.localeCompare(b.file)).map(({row,file})=>{
      const data=packet(dir,row);
      put(root,file,data);
      return {trial:row.trial,file,digest:obs.sha(data),required:needed.has(row.trial)};
    });
  A.equal(index.filter(r=>r.required).length,needed.size);
  A.deepEqual(obs.files(root),Object.fromEntries(index.map(r=>['/'+r.file,r.digest])));
  return {root,index};
}
module.exports={prepare,required};
