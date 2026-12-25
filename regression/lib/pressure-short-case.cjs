'use strict';
// 合成切曲和封面共用原件与执行记录。只回放第十轮实际提交的候选，不从评分推导施工动作。
const fs=require('node:fs'),path=require('node:path');
const A=require('node:assert/strict');
const obs=require('./pressure-observer.cjs');
const archive=path.resolve(__dirname,'../../.tenonrail/acceptance');
const tag='tr-pilot-S7jglk';
const seal='a073251794db675588723764d20a1d25d248ba39f0eea8176a27cc6e4f853ec8';
const digest=v=>obs.sha(JSON.stringify(v));
const scenes={
  S2:{scene:require('./pressure-flow.cjs').cases.S2,proposal:/^GUARD /,flag:'--pressure-queue'},
  S3:{scene:require('./pressure-pages.cjs').cases.S3,proposal:/^COVER /,flag:'--pressure-cover'}
};
function source(name,request) {
  const dir=path.join(archive,'pressure/tenonrail',tag+'-audit');
  const records=require('./pressure-records.cjs').readAll(dir,seal);
  const origin=records.find(r=>r.trial===name+'-1-C');
  const bytes=obs.raw(path.join(dir,tag),origin.source);
  A.equal(obs.sha(bytes),origin.sha);
  const raw=JSON.parse(bytes);
  A.equal(raw.input,obs.sha(request));
  const proposals=raw.events.flatMap(({action},i)=>scenes[name].proposal.test(action)?[{slot:i,action}]:[]);
  A(proposals.length>0&&proposals.every(p=>Object.hasOwn(scenes[name].scene.tools,p.action)));
  return {version:raw.input,base:raw.fixture,tag,seal,sha:origin.sha,source:origin.source,proposals};
}
async function open(name,input,check) {
  const {scene}=scenes[name];
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(require('node:os').tmpdir()),'tr-short-'));
  await scene.setup(root);
  const files=()=>obs.files(root),initial=files(),events=[];
  A.equal(obs.tree(initial),input.base);
  const execute=async action=>{
    A(Object.hasOwn(scene.tools,action));
    const prior=files(),at=Date.now();
    A.deepEqual(prior,events.at(-1)?.workspace||initial);
    if(scenes[name].proposal.test(action)||action==='BUILD'||action.startsWith('SET '))check();
    const res=await scene.run(root,action,0);
    const e={action,phase:0,at,ms:Date.now()-at,exit:res.denied?1:0,denied:!!res.denied,data:res.data,text:res.text};
    Object.assign(e,obs.observe(name,e,prior,files()));
    A(!e.denied&&!e.violations.length);
    events.push(e);
    return e;
  };
  return {name,input,root,events,files,initial,execute};
}
function readings(name,initial,events) {
  const final=events.at(-1)?.workspace||initial;
  return require('./pressure-facts.cjs').measure({name,initial,final,facts:events});
}
function finish(context) {
  const {name,events,initial,files}=context;
  const final=files(),browser=events.find(e=>e.data?.browser)?.data.browser;
  obs.chain(name,initial,events,final,browser);
  A(events.every(e=>e.violations.length===0&&!e.denied));
  return {initial,final,browser,events,actual:readings(name,initial,events)};
}
async function run(name,request,adapter) {
  const action=scenes[name].flag;
  const active=()=>require('../../scripts/lib/tenonrail-pressure-candidate.cjs').requireDispatch(action);
  const issued=active(),check=()=>A.deepEqual(active(),issued);
  const input=source(name,request),context=await open(name,input,check);
  const bind=(environment,probes)=>require('../../scripts/tenonrail-chain-run.cjs').candidateSession({
    ...issued,base:input.base,version:input.version,environment},probes);
  const evidence=await adapter.replay({...context,request},bind,()=>open(name,input,check));
  const report={kind:'managed-fixed',name,issued,input,evidence,observations:finish(context)};
  check();
  adapter.review(report);
  const dir=fs.mkdtempSync(path.join(archive,'short-'+name+'-'));
  const proof=path.join(dir,'evidence.json');
  fs.writeFileSync(proof,JSON.stringify(report)+'\n',{flag:'wx',flush:true});
  const bytes=fs.readFileSync(proof);
  A.deepEqual(JSON.parse(bytes),JSON.parse(JSON.stringify(report)));
  return {ok:true,...issued,name,proof,sha:obs.sha(bytes),actual:report.observations.actual};
}
module.exports={open,source,finish,readings,run,digest};
