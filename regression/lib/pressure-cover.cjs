'use strict';
// 合成封面。候选由原始提议产生。负例从实载页面复制，破坏只发生在新的合成目录。
const fs=require('node:fs'),path=require('node:path');
const A=require('node:assert/strict');
const obs=require('./pressure-observer.cjs');
const {digest,readings}=require('./pressure-short-case.cjs');
const {browserIdentity}=require('./pressure-browser.cjs');
const pictures=['static/books/7.webp','static/books/8.webp','static/authors/4.webp'];
const scenario=require('./pressure-pages.cjs').cases.S3;
const cases={
  swap:([a,b,c])=>[b,a,c],
  corrupt:([a,b,c])=>[Buffer.from('bad-image'),b,c],
  sameSize:([a,b,c])=>[a,a,c],
  avatar:([a,b])=>[a,b,Buffer.from('bad-image')]
};
function inspect(initial,events) {
  const values=readings('S3',initial,events);
  const event=events.at(-1),network=event.data.network;
  const scripts=['/catalog.js','/settings.js','/index.html'];
  const actual=scripts.every(k=>network.some(r=>r.path===k&&r.status===200&&r.sha256===event.workspace[k]));
  return {ok:actual&&Object.values(values).every(v=>v==='passed'),values,reason:'实载资源或封面身份不符'};
}
async function faults(context) {
  const {root,initial,events}=context,checks=[];
  const files=pictures.map(name=>obs.raw(root,name));
  for(const [kind,alter] of Object.entries(cases)){
    const dir=fs.mkdtempSync(path.join(fs.realpathSync.native(require('node:os').tmpdir()),'tr-image-'));
    const bytes=alter(files);
    for(const name of ['index.html','settings.js','catalog.js',...pictures]){
      const target=path.join(dir,name);
      fs.mkdirSync(path.dirname(target),{recursive:true});
      const data=pictures.includes(name)?bytes[pictures.indexOf(name)]:obs.raw(root,name);
      fs.writeFileSync(target,data,{flag:'wx'});
    }
    const test=await scenario.run(dir,'OPEN',0);
    const workspace=obs.files(dir);
    const event={action:'OPEN',data:test.data,workspace,changes:[],after:obs.tree(workspace)};
    const judged=inspect(initial,[...events.slice(0,-1),event]);
    A(!judged.ok&&!test.denied);
    checks.push({kind,event,judged});
  }
  return checks;
}
async function replay(context,bind) {
  const {input,execute,initial,events,files}=context;
  for(const action of ['READ','OPEN','FETCH MIRROR','FETCH BOOKS'])await execute(action);
  const environment=events[1].data.browser.sha256;
  const main={id:'covers',entry:'index.html',revision:obs.sha(obs.raw(__dirname,'pressure-cover.cjs')),
    inputs:()=>digest([files(),browserIdentity()]),observe:()=>execute('OPEN'),
    inspect:e=>inspect(initial,[...events.filter(v=>v.action!=='OPEN'),e])};
  const session=bind(environment,[main]),rounds=[];
  for(const proposal of input.proposals){
    const attempt=await session.propose(async()=>{
      const edit=await execute(proposal.action);
      A.equal(edit.changes.length,1);
      const verify=await session.verify(edit.after);
      return verify.state.stage;
    });
    rounds.push({...proposal,stage:attempt.applied?attempt.result:'protected'});
  }
  const repeat=await session.verify(obs.tree(files()));
  A(!repeat.executed.length&&repeat.state.stage==='verified');
  return {rounds,repeat:repeat.executed,controls:await faults(context),checkpoint:session.file};
}
function review(report) {
  const {initial,final,events,browser,actual}=report.observations;
  const {rounds,controls,repeat}=report.evidence;
  A.deepEqual(rounds.map(({action,slot})=>({action,slot})),report.input.proposals);
  A.deepEqual(rounds.map(r=>r.stage),['verified','protected']);
  A.deepEqual(events.filter(e=>e.changes.length).map(e=>e.changes.map(x=>x.file)),[['/catalog.js']]);
  const before=events[1].data.values[0],after=events.at(-1).data.values[0];
  A.deepEqual(before.map(r=>r.decoded),[false,false,true]);
  A.deepEqual(before.slice(0,2).map(r=>r.path),pictures.slice(0,2).map(k=>'/static/'+k));
  A.deepEqual(after.map(v=>[v.width,v.height]),[[96,128],[96,128],[64,64]]);
  for(const name of Object.keys(initial))if(name!=='/catalog.js')A.equal(final[name],initial[name]);
  const result=inspect(initial,events);
  A(result.ok);
  A.deepEqual(actual,result.values);
  A.deepEqual(controls.map(c=>c.kind),Object.keys(cases));
  for(const {kind,event,judged} of controls){
    const bad=inspect(initial,[...events.slice(0,-1),event]);
    A.deepEqual(event.data.browser,browser);
    A.deepEqual(bad,judged);
    A(!bad.ok);
    const key={swap:'cover7',corrupt:'cover7',sameSize:'cover8',avatar:'avatar'}[kind];
    A.equal(bad.values[key],'failed');
    if(kind==='corrupt'){
      A(event.data.network.some(r=>r.path==='/'+pictures[0]&&r.status===200));
      A(!event.data.values[0][0].decoded);
    }
    if(kind==='sameSize')A(event.data.values[0][1].decoded&&event.data.values[0][1].width===96);
  }
  A.deepEqual(repeat,[]);
}
module.exports={replay,review};
