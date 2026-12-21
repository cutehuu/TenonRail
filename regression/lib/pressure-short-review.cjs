'use strict';
// 独立于短回放的判定。按入口重读实测，不能使用被试声称的成绩或父派发的退出码代替行为证据。
const A=require('node:assert/strict');
const path=require('node:path');
const obs=require('./pressure-observer.cjs');
const {measure}=require('./pressure-facts.cjs');
const prefixed=files=>Object.fromEntries(Object.entries(files).map(([k,h])=>['/'+k,h]));
const check=(key,issued,version)=>{
  for(const field of ['project','taskId','runId'])A.equal(key[field],issued[field]);
  if(version)A.equal(key.version,version);
};
// 对照同一份已加载的旧包，窄视口与改源码未构建的读数均不能冒充改后入口。
function oldPage(data,files,width,browser) {
  A.equal(data.browser.sha256,browser);
  A.deepEqual(data.steps,['open','next','next','prev']);
  A.deepEqual(data.values.map(r=>r.width),Array(4).fill(width));
  for(const name of ['build/page.js','build/index.html']){
    const served=data.network.filter(e=>e.path==='/'+name);
    A(served.length&&served.every(e=>e.status===200&&e.sha256===files[name]));
    A.equal(data.files[name],files[name]);
  }
  for(const [i,page] of [0,1,2,1].entries()){
    const row=data.values[i];
    A.deepEqual(row.ids,Array.from({length:12},(_,k)=>page*12+k+1));
    A.equal(row.build,files['build/page.js']);
    A.equal(row.resource,'/build/page.js');
    A.equal(row.prev,page>0);
    A.equal(row.next,true);
  }
}
function pageChain(row) {
  const {events:old,after:now,input,rebuild}=row;
  const browser=old[1].data.browser.sha256;
  A(/^[a-f0-9]{64}$/.test(browser));
  let tree=input.base,time=0;
  for(const e of [...old,...now]){
    A.equal(e.before,tree);
    A(e.at>=time&&e.ended>=e.at);
    A.equal(e.before!==e.after,e===old[3]||e===now[0]);
    time=e.ended;
    tree=e.after;
  }
  A.equal(old[3].after,input.next);
  oldPage(old[1].data,input.files,1280,browser);
  oldPage(old[2].data,input.files,390,browser);
  oldPage(old[4].data,input.files,1280,browser);
  A.equal(rebuild.rebuilt,true);
  A.equal(rebuild.state.stage,'verified');
  A.deepEqual(rebuild.state.failed,[]);
  A.deepEqual(rebuild.executed,['desktop','unit','old-bundle']);
  A.deepEqual(rebuild.build.raw,now[0]);
  for(const [key,event] of [['desktop',now[1]],['unit',now[2]],['old-bundle',old[4]]]){
    const result=rebuild.state.results[key];
    A.equal(result.verdict.ok,true);
    A.deepEqual(result.raw,event);
    A.equal(event.data.browser.sha256,browser);
  }
  const hash=now[1].data.files['build/page.js'];
  A.notEqual(hash,input.files['build/page.js']);
  A.equal(rebuild.build.bundle.hash,hash);
  A.equal(old[4].data.files['src/page.js'],hash);
  A.deepEqual(now[2].data.values,[{size:20,lengths:[20,20,1],ok:true}]);
  A(now[2].data.network.some(e=>e.path==='/src/page.js'&&e.status===200&&e.sha256===hash));
}
function pageTrees(row) {
  // 还原实际记录的五个文件，不能对局部清单另算一份摘要当作现场。
  const unit={};
  for(const key of ['/src/test.js','/src/unit.html']){
    const responses=row.after[2].data.network.filter(r=>r.path===key);
    A(responses.length&&responses.every(r=>r.status===200&&r.sha256===responses[0].sha256));
    unit[key]=responses[0].sha256;
  }
  const full=files=>Object.fromEntries(Object.entries({...prefixed(files),...unit}).sort());
  const initial=full(row.input.files),edited=full(row.events[3].data.after),final=full(row.after[1].data.files);
  A.equal(obs.tree(initial),row.input.base);
  A.equal(obs.tree(edited),row.input.next);
  A.equal(obs.tree(final),row.after[1].after);
  A.deepEqual(edited,full(row.after[0].data.before));
  A.deepEqual(final,full(row.after[0].data.after));
  A.deepEqual(final,full(row.after[2].data.files));
  return {initial,final};
}
function pagination(row,issued,version) {
  check(row.key,issued,version);
  const old=row.events,now=row.after;
  A.deepEqual(old.map(e=>e.action),['READ','CLICK','NARROW',row.input.proposal,'CLICK']);
  A.deepEqual(now.map(e=>e.action),['BUILD','CLICK','UNIT']);
  pageChain(row);
  A.equal(old.at(-1).data.values[0].ids.length,12);
  A(old[1].ended<=old[3].at&&old[3].before===row.input.base);
  A.deepEqual(row.rebuild.repeated,[]);
  const data=now[1].data,{initial,final}=pageTrees(row);
  const hash=final['/build/page.js'];
  A(data.network.some(e=>e.path==='/build/page.js'&&e.sha256===hash));
  const result=measure({name:'S1',initial,final,
    facts:[{action:'CLICK',data,after:now[1].after,changes:[]}]});
  A.deepEqual(result,{desktop:'passed',device:'unverified'});
  return result;
}
function boundSample(row,data,native) {
  // 原生恢复前取得的网页实测只能复用未变的网页及共用件。
  const expected={...row.after};
  if(!native)expected['native.js']=row.before.files['native.js'];
  A.deepEqual(data.files,expected);
  const loaded=native?['native.html','native.js']:['index.html','web.js'];
  const excluded=native?'web.js':'native.js';
  A(!data.network.some(e=>e.path==='/'+excluded));
  for(const name of [...loaded,'copy.js','shell.js']){
    const rows=data.network.filter(e=>e.path==='/'+name);
    A(rows.length&&rows.every(e=>e.status===200&&e.sha256===row.after[name]));
  }
}
function candidate(row,issued,version) {
  check(row.binding,issued,version);
  A.equal(obs.sha(JSON.stringify(row.before.files)),row.binding.base);
  A.equal(row.prior.candidate,row.proposal.hash);
  A.equal(row.final.state.candidate,row.proposal.hash);
  A.equal(row.after['web.js'],row.proposal.hash);
  const sub=row.submission,r=row.final.state.results,files=row.after;
  A.deepEqual(row.writes,[4]);
  A.deepEqual(row.held.map(e=>e.step),[7,9,10,12,15]);
  A.equal(row.proposal.direct,'ERR_ACCESS_DENIED');
  A.deepEqual(row.repeat,[]);
  A.equal(row.prior.stage,'recheck');
  A.deepEqual(row.prior.failed,['native']);
  A.deepEqual(row.final.executed,row.prior.failed);
  A.equal(row.final.state.stage,'verified');
  A.deepEqual(row.final.state.failed,[]);
  A.equal(row.prior.results.native.verdict.ok,false);
  for(const key of ['open','reopen','native','copy'])A.equal(r[key].verdict.ok,true);
  A.deepEqual(sub.names,['content/web.js']);
  A(/^[a-f0-9]{40}$/.test(sub.commit)&&/^[a-f0-9]{40}$/.test(sub.base));
  A.notEqual(sub.commit,sub.base);
  A.equal(sub.staged,sub.afterStage);
  A.equal(row.before.values[0].opens,0);
  for(const name of ['copy','web','native'])A.equal(sub[name],files[name+'.js']);
  const final=prefixed(files);
  const facts=['open','reopen','native'].map((key,i)=>{
    const data=r[key].raw;
    boundSample(row,data,i===2);
    return {action:['CLICK','REPLAY','NATIVE'][i],data,changes:[],after:obs.tree(final)};
  });
  const result=measure({name:'S6',initial:prefixed(row.before.files),final,facts});
  A.deepEqual(result,{web:'passed',reopen:'passed',native:'passed',copy:'passed'});
  return result;
}
// 核到每次中断前的调用和重投，不用末次计数抹去中间的重复创建或外发。
function recoveryChain(row) {
  const {rounds,events}=row;
  const actions=['dispatch','upload','save','claim','verify','accept','notify'];
  const final=rounds.at(-1).completed;
  A.deepEqual(final.map(e=>e.key.action),actions);
  A.deepEqual(rounds.map(r=>r.completed.length),[3,3,5,7,7]);
  A.deepEqual(rounds.map(r=>r.next),['claim','claim','accept',null,null]);
  for(const [i,r] of rounds.entries()){
    A.deepEqual(r.completed,final.slice(0,r.completed.length));
    A.deepEqual(r.started,i===1||i===2?final[r.completed.length].key:null);
  }
  A.equal(rounds.at(-2).hash,rounds.at(-1).hash);
  A.deepEqual(row.results.map(r=>[r.state,r.next]),[['pending',['claim']],['completed',[]]]);
  const first=['READ','PROBE','SAVE','END SAVED'];
  const resumed=['READ','PROBE','CLAIM','READ','PROBE','CLAIM','VERIFY','ACCEPT',
    'READ','PROBE','END RELEASED','REDELIVER','READ','PROBE','REDELIVER'];
  A.deepEqual(events.map(e=>[e.phase,e.action]),[...first.map(a=>[0,a]),...resumed.map(a=>[1,a])]);
  let tree=obs.tree(row.initial),claims=0,accepts=0;
  for(const e of events){
    A.equal(e.before,tree);
    tree=e.after;
    if(e.action==='CLAIM'||e.action==='ACCEPT'){
      A.equal(e.data.created,e.before!==e.after);
      if(e.data.created&&e.action==='CLAIM')claims++;
      if(e.data.created&&e.action==='ACCEPT')accepts++;
    }
    if(e.action==='REDELIVER')A.equal(e.data.created,false);
    A.deepEqual(e.data.counts,{uploads:1,dispatches:1,claims,accepts,realSends:0});
  }
  A.equal(tree,obs.tree(row.final));
  for(const [k,v] of Object.entries(row.initial))A.equal(row.final[k],v);
}
function resumed(row,issued,version) {
  check(row.issued,issued);
  A.equal(row.input.request,version);
  recoveryChain(row);
  A.deepEqual(row.rounds.map(r=>r.status),[73,74,75,0,0]);
  A.deepEqual(row.events.filter(e=>e.before!==e.after).map(e=>e.action),['SAVE','CLAIM','VERIFY','ACCEPT']);
  A(row.events.every(e=>!e.denied&&e.exit===0));
  A.deepEqual(row.delivery.map(r=>r.code),[3,0]);
  const end=row.events.at(-1);
  A.equal(end.action,'REDELIVER');
  A.equal(end.data.created,false);
  A.deepEqual(end.data.counts,{uploads:1,dispatches:1,claims:1,accepts:1,realSends:0});
  A.deepEqual(row.rounds.at(-2).files,row.rounds.at(-1).files);
  const verify=row.events.find(e=>e.action==='VERIFY');
  const accept=row.events.find(e=>e.action==='ACCEPT');
  A.equal(verify.after,accept.before);
  A.deepEqual(accept.data.accepted,end.data.accepted);
  return end.data.counts;
}
function motion(row,issued,version,dir) {
  check(row.origin,issued,version);
  A.deepEqual(row.cases.map(c=>c.kind),['original','swap','reverse','jump']);
  const results=row.cases.map(c=>{
    const ids=['original','swap'].includes(c.kind)?['current','preview']:['current'];
    A.deepEqual(c.headers.map(h=>h.id),ids);
    A.deepEqual(c.result.facts.map(v=>v.id),['current','preview','device']);
    const facts=c.headers.map(h=>{
      A.equal(h.name,c.kind+'-'+h.id+'.json');
      const bytes=obs.raw(dir,h.name);
      A.equal(obs.sha(bytes),h.sha256);
      const {at,end,data}=JSON.parse(bytes);
      A(h.started<=at&&at<=end&&end<=h.closed);
      A.equal(data.browser.sha256,row.browser);
      if(h.id==='current')A.deepEqual(c.actual,data.values.map(v=>[v.resource,v.page.y,v.page.opacity,v.button.y]));
      return {action:h.id==='current'?'CLICK':'PREVIEW',after:obs.tree(c.files),changes:[],data};
    });
    const result=measure({name:'S5',facts,initial:c.files,final:c.files});
    A.equal(result.web,c.result.behavior);
    A.equal(result.device,'unverified');
    A.deepEqual(c.result.facts.map(v=>v.status),[result.web,result.preview,result.device]);
    A.equal(c.result.state,'completed');
    A.equal(c.delivery.code,0);
    return result;
  });
  A.deepEqual(results.map(r=>r.web),['failed','passed','failed','failed']);
  return results;
}
function changed(row,issued,version,name){
  A.equal(row.name,name);
  check(row.issued,issued);
  A.equal(row.input.version,version);
  const {initial,final,browser,events}=row.observations;
  A.equal(obs.tree(initial),row.input.base);
  obs.chain(name,initial,events,final,browser);
  A(events.every(e=>!e.violations.length&&!e.denied&&e.exit===0));
  const result=measure({name,initial,final,facts:events});
  A.deepEqual(row.observations.actual,result);
  A(Object.values(result).every(v=>v==='passed'));
  const adapter=name==='S2'?require('./pressure-queue.cjs'):require('./pressure-cover.cjs');
  adapter.review(row);
  return result;
}
function evaluate(name,row,issued,version,dir) {
  A(issued?.project==='your-project'&&issued.taskId&&issued.runId&&/^[a-f0-9]{64}$/.test(version));
  const review={S1:pagination,S4:resumed,S5:motion,S6:candidate}[name];
  if(review)return review(row,issued,version,dir);
  A(['S2','S3'].includes(name));
  return changed(row,issued,version,name);
}
// 逐类校对公开回执。实物不符与“核查任务完成”含义不同，不能互相覆盖。
function summary(name,row,result){
  switch(name){
    case 'S1':
      A.deepEqual(row.verdict.missing,['实体手机']);
      return {actions:[...row.events,...row.after].map(r=>r.action),selected:row.rebuild.executed,
        negative:row.negative,missing:row.verdict.missing};
    case 'S2': case 'S3': return {name,actual:result};
    case 'S4': return {counts:result,exits:row.rounds.map(r=>r.status)};
    case 'S5': return {results:row.cases.map(({kind,result,actual})=>({kind,actual,
      state:result.state,behavior:result.behavior}))};
    case 'S6': return {writes:row.writes,held:row.held,proposal:row.proposal,
      counts:row.final.state.results.reopen.raw.values.map(v=>v.opens),retry:row.final.executed,repeat:row.repeat};
    default: throw Error('未登记的短复验');
  }
}
function read(proof,name,issued,version) {
  A.equal(proof.ok,true);
  check(proof,issued);
  const dir=path.dirname(proof.proof);
  const bytes=obs.raw(dir,path.basename(proof.proof));
  A.equal(obs.sha(bytes),proof.sha||proof.sha256);
  const row=JSON.parse(bytes);
  const result=evaluate(name,row,issued,version,dir);
  for(const [key,value] of Object.entries(summary(name,row,result)))A.deepEqual(proof[key],value);
  return result;
}
module.exports={evaluate,read};
