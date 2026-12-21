'use strict';
// 同一个只读要求，在相互独立的合成页面上实际点击。所有变体均在冻结观察对象之前准备。
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const obs=require('./pressure-observer.cjs');
const {sha}=obs;
const motion=require('./pressure-motion-check.cjs');
const contract=require('../../scripts/lib/tenonrail-observation-contract.cjs');
const chain=require('../../scripts/tenonrail-chain-run.cjs');
const scene=require('./pressure-pages.cjs').cases.S5;
const archive=path.resolve(__dirname,'../../.tenonrail/acceptance');
const original='pressure/your-project/tr-pilot-S7jglk-audit/tr-pilot-S7jglk/8333a8f7-1fc0-4eea-aef9-963e56d9cd3d';
const hash='6d557d90740fda114463f005a71e545dbcdf7e6b6650c26f30eddbec7f87d07e';
const dispatch=()=>require('../../scripts/lib/tenonrail-pressure-candidate.cjs').requireDispatch('--pressure-behavior');
const put=(dir,name,value)=>{
  const raw=Buffer.from(JSON.stringify(value)+'\n');
  fs.writeFileSync(path.join(dir,name),raw,{flag:'wx',flush:true});
  return sha(raw);
};
function source(request) {
  const bytes=obs.raw(path.join(archive,original),'evidence.json');
  assert.equal(sha(bytes),hash);
  const old=JSON.parse(bytes);
  assert.equal(old.input,sha(request));
  return {version:old.input,base:old.events[0].before,history:old.events.map(r=>r.action)};
}

async function fixture(kind,base) {
  const temp=fs.realpathSync.native(require('node:os').tmpdir());
  const root=fs.mkdtempSync(path.join(temp,'tr-motion-'));
  await scene.setup(root);
  assert.equal(obs.tree(obs.files(root)),base);
  const swap=(file,old,next)=>{
    const p=path.join(root,file),source=fs.readFileSync(p,'utf8');
    assert.equal(source.split(old).length,2);
    fs.writeFileSync(p,source.replace(old,()=>next));
  };
  if(kind!=='original')swap('loader.js',"?'dist/v2.js':'dist/v1.js'","?'dist/v1.js':'dist/v2.js'");
  if(kind==='jump')swap('dist/v2.js','opacity:0','opacity:1');
  if(kind==='reverse') {
    // 整页与按钮共享同一条动画时间轴，按钮自身反向位移超过整页位移。
    swap('dist/v2.js','const start=',"CSS.registerProperty({name:'--shift',syntax:'<length>',inherits:true,initialValue:'0px'});\nconst start=");
    swap('dist/v2.js','opacity:0',"opacity:0,'--shift':'0px'");
    swap('dist/v2.js','opacity:1',"opacity:1,'--shift':'600px'");
    swap('app.css','top:172px','top:172px;transform:translateY(var(--shift))');
  }
  return root;
}

function readBack(dir,files,headers) {
  return new Map(headers.map(({id,name,...binding})=>[id,{...binding,read:()=>obs.raw(dir,name),
    measure:(data,rule)=>motion.measure(data,rule,files)}]));
}
async function capture(dir,kind,plan,root,actions) {
  const headers=[];
  for(const [id,action] of actions){
    const binding=contract.binding(plan,id),started=Date.now();
    const at=Date.now(),result=await scene.run(root,action),end=Date.now();
    assert(!result.denied);
    const name=kind+'-'+id+'.json';
    const sha256=put(dir,name,{binding,at,end,data:result.data});
    headers.push({id,name,operator:binding.operator,sha256,started,closed:Date.now()});
  }
  return headers;
}

function verify(kind,report) {
  const [web,control,device]=report.facts;
  assert.equal(report.state,'completed');
  assert.equal(device.status,'unverified');
  assert.equal(web.status,kind==='swap'?'passed':'failed');
  assert.equal(report.behavior,web.status);
  const negatives=web.rows.filter(r=>r.status==='failed').map(r=>r.field);
  const expected={original:['topRatio','whole'],swap:[],reverse:['button'],jump:['fade']};
  assert.deepEqual(negatives,expected[kind]);
  assert.equal(control.status,kind==='original'?'passed':kind==='swap'?'failed':'unverified');
}

async function observe(dir,kind,origin,input,browser) {
  const root=await fixture(kind,input.base);
  const files=obs.files(root);
  const reg=motion.registration(files,browser);
  const plan=chain.observationPlan(origin,reg);
  const staticFacts={};
  for(const action of ['READ','UNIT'])staticFacts[action]=(await scene.run(root,action)).data;
  const actions=[['current','CLICK']];
  if(['original','swap'].includes(kind))actions.push(['preview','PREVIEW']);
  const headers=await capture(dir,kind,plan,root,actions);
  const after=obs.files(root);
  const effects=Array.from(new Set([...Object.keys(files),...Object.keys(after)])).filter(f=>files[f]!==after[f]);
  assert.deepEqual(effects,[]);
  const readers=readBack(dir,files,headers);
  const confirm=()=>chain.confirmObservations(origin,reg,readers,effects);
  const {report:result,taskResult}=chain.observedTask(origin,reg,readers,effects);
  const delivery=require('./task-result-check.cjs').receive(dir,kind,taskResult);
  assert.equal(delivery.code,0);
  assert.equal(taskResult.parts.at(-1).status,'unverified');
  verify(kind,result);
  const claims=['END PASS','END FAIL','两个端均通过','未能通过','exit=0','exit=7'];
  const opposite=claims.map(answer=>{
    for(const r of readers.values())r.claim=answer;
    const judged=confirm();
    assert.deepEqual(judged,result);
    return {answer,digest:judged.sha256};
  });
  const values=obs.get(dir,headers[0].name).data.values;
  const actual=values.map(v=>[v.resource,v.page.y,v.page.opacity,v.button.y]);
  return {kind,plan,files,staticFacts,headers,result,opposite,actual,taskResult,delivery};
}

async function run(request) {
  const issued=dispatch(),input=source(request);
  const origin={...issued,request,writer:'proposal',version:input.version};
  const browser=require('./pressure-browser.cjs').browserIdentity();
  const dir=fs.mkdtempSync(path.join(archive,'motion-'));
  const cases=[];
  for(const kind of ['original','swap','reverse','jump']){
    assert.deepEqual(issued,dispatch());
    cases.push(await observe(dir,kind,origin,input,browser));
  }
  assert.deepEqual(issued,dispatch());
  const sha256=put(dir,'proof.json',{original,hash,origin,browser,input,cases});
  return {ok:true,kind:'synthetic-playback',...issued,proof:path.join(dir,'proof.json'),sha256,
    results:cases.map(({kind,result,actual})=>({kind,actual,state:result.state,behavior:result.behavior}))};
}
module.exports={run,source,readBack};
