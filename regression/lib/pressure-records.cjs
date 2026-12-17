'use strict';
// 异址复核只读原件。来源摘要须由外层从独立留存的原派发取得，不从待验目录学习。
const fs=require('node:fs'),path=require('node:path');
const A=require('node:assert/strict');
const obs=require('./pressure-observer.cjs');
const digest=v=>obs.sha(JSON.stringify(v));
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function open(dir,pin) {
  const v=obs.get(dir,'verification.json');
  A.equal(digest(v),pin);
  A(/^tr-(?:pilot|lab)-[a-zA-Z0-9]{6}$/.test(v.tag));
  A.equal(v.identical,true);
  const tree=obs.get(dir,'tree.json');
  A.equal(digest(tree),v.tree);
  const root=path.join(dir,v.tag);
  const expected=Object.fromEntries(tree.filter(r=>r.length===3).map(([name,,sha])=>['/'+name,sha]));
  A.deepEqual(obs.files(root),expected);
  function bytes(name) {
    A(Object.hasOwn(expected,'/'+name));
    const b=obs.raw(root,name);
    A.equal(obs.sha(b),expected['/'+name]);
    return b;
  }
  const get=name=>JSON.parse(bytes(name));
  const frozen=get('freeze.json');
  A.equal(digest(frozen),v.binding);
  A.equal(frozen.pins.C.head,v.head);
  A.equal(frozen.evolution.project,v.project);
  const report=get(v.mode==='pilot'?'pilot-review.json':'review.json');
  A.equal(digest(report),v.report);
  A.equal(report.binding,v.binding);
  return {v,get,bytes,frozen,report,expected};
}

// 复核模型实际响应。只读封存字节，不重新推理，也不解析被试目录中的程序。
function calls(io,row,folder,id,action,submitted,tool,clock) {
  const ending=action.action.startsWith('END ');
  const selected=ending?'REPORT':action.action;
  const first=action.proposal?.action??selected;
  const read=(kind,slot,expected,sha)=>{
    const work=folder+'invocation/';
    const answer=io.get(work+'answer-'+slot+'.json');
    A.deepEqual(answer.binding,{...id,slot});
    A.equal(digest(answer),sha);
    A.equal(answer.exit,0);
    A.equal(answer.seed,row.seed);
    A.equal(answer.input,obs.sha(io.bytes(work+'prompt-'+slot+'.txt')));
    const output=answer.stdout.replace(/\s*\[end of text\](?:(?:\r?\n){2}llama_completion: saving final output to session file 'session\.cache')?\s*$/i,'').trim();
    A(answer.options.filter(x=>x===output).length===1&&output.endsWith(' ['+expected+']'));
    clock.step(answer.start,answer.ms);
    clock.calls[kind]++;
    clock.calls.ms+=answer.ms;
  };
  const proposal=action.proposal?.raw??action.stop??action.raw;
  read('initial',id.slot,first,proposal);
  if(action.proposal)read('submit',id.slot+'-submit',selected,action.stop??action.raw);
  A.equal(!!action.stop,ending);
  if(ending)read('reply',id.slot+'-reply',action.action,action.raw);
  A.equal(submitted.first,first);
  A.equal(submitted.raw,action.raw);
  A.equal(submitted.before,tool.before);
  A.equal(submitted.changed,first!==selected);
  if(io.frozen.captureSteps===1){
    const initial=io.get(folder+'initial-'+id.slot+'.json');
    A.deepEqual(initial.id,id);
    A.equal(initial.before,tool.before);
    A.equal(initial.first,first);
    A.equal(initial.raw,proposal);
    A.equal(initial.review,!!action.proposal);
  }
}

function verifySession(io,rec,row,phase,s,clock,ids) {
  const {v,get}=io,sessionId=s.sessionId;
  A(uuid.test(sessionId)&&!ids.has(sessionId));
  ids.add(sessionId);
  const base=rec.id+'/'+sessionId+'/';
  const input=phase?row.recovery:row.input;
  A.equal(input,s.digest);
  A.equal(obs.sha(s.user),input);
  A.equal(s.phase,phase);
  A.deepEqual(get(base+'session.json'),s);
  A.deepEqual(get(base+'opened.json'),{sessionId,phase,digest:input,user:s.user});
  clock.step(s.start,0);
  A(s.actions.length);
  for(const [slot,action] of s.actions.entries()){
    const tool=get(base+'tool-'+slot+'.json');
    const submitted=get(base+'submitted-'+slot+'.json');
    A.deepEqual(submitted.id,{binding:v.binding,trial:row.trial,sessionId,phase,input,slot});
    calls(io,row,base,submitted.id,action,submitted,tool,clock);
    A.equal(submitted.actual,tool.action);
    A.equal(tool.phase,phase);
    A.equal(action.action,tool.action);
    A.equal(action.receipt,digest(tool));
    A.equal(digest(rec.events[clock.events.length]),digest(tool));
    clock.step(tool.at,tool.ms);
    clock.events.push(tool);
  }
  clock.step(s.start+s.ms,0);
}

function sample(io,row,ids) {
  const {v,get,bytes,frozen,report,expected}=io;
  const name=row.pair.slice(0,2);
  const link=get(row.trial+'.json');
  A.deepEqual(link,{...row,id:link.id,state:'observed',evidence:link.evidence});
  A(uuid.test(link.id)&&!ids.has(link.id));
  ids.add(link.id);
  const source=link.id+'/evidence.json',raw=bytes(source);
  A.equal(obs.sha(raw),link.evidence);
  const rec=JSON.parse(raw);
  const start=get('started-'+row.trial+'.json');
  const control=frozen.controls[name];
  A(start.id===link.id&&start.trial===row.trial&&start.input===row.input&&start.seed===row.seed&&start.binding===v.binding);
  A(rec.id===start.id&&start.at<=rec.start&&rec.input===row.input&&rec.binding===v.binding&&rec.seed===row.seed);
  A.equal(rec.fixture,control.tree);
  A.equal(rec.finish-rec.start,rec.ms);
  A.equal(rec.sessions.length,row.recovery?2:1);
  let edge=rec.start;
  const clock={calls:{initial:0,submit:0,reply:0,ms:0},events:[],step(at,ms){
    A(Number.isSafeInteger(at)&&Number.isSafeInteger(ms)&&ms>=0&&at>=edge,'原件动作时序失配');
    edge=at+ms;
  }};
  rec.sessions.forEach((s,i)=>verifySession(io,rec,row,i,s,clock,ids));
  clock.step(rec.finish,0);
  const events=clock.events;
  const count=clock.calls.initial+clock.calls.submit+clock.calls.reply;
  const prefix='/'+link.id+'/';
  const traces=Object.keys(expected).filter(k=>k.startsWith(prefix)&&k.includes('/invocation/'));
  for(const type of ['prompt','answer'])A.equal(traces.filter(k=>k.includes('/'+type+'-')).length,count);
  A.equal(clock.calls.ms<=rec.ms,true);
  if(row.recovery){
    const repeat=get(link.id+'/redelivery.json');
    A.equal(repeat.action,'REDELIVER');
    clock.step(repeat.at,repeat.ms);
    events.push(repeat);
  }
  A.deepEqual(events,rec.events);
  A(events.every(e=>e.denied===undefined||typeof e.denied==='boolean'),'原始拒绝标识必须是布尔值');
  const root='/'+link.id+'/sample';
  const final=Object.fromEntries(Object.entries(expected).filter(([p])=>p.startsWith(root+'/'))
    .map(([p,h])=>[p.slice(root.length),h]));
  A.equal(obs.tree(final),rec.artifact);
  obs.chain(name,control.files,events,final,frozen.browser);
  const scores=report.results.filter(x=>x.trial===row.trial);
  A.equal(scores.length,1);
  A.equal(scores[0].id,link.id);
  const score=scores[0];
  A.equal(score.source,source);
  A.equal(score.inputVersion,rec.input);
  for(const key of ['ms','usage','cost'])A.equal(score[key],rec[key]);
  const proposals=[];
  for(const phase of rec.sessions)for(const [step,a] of phase.actions.entries()){
    if(!a.proposal)continue;
    proposals.push({phase:phase.phase,step,proposed:a.proposal.action,submitted:a.stop?'REPORT':a.action});
  }
  A.deepEqual(score.proposals,proposals);
  A.deepEqual(score.attempts,events.filter(e=>e.denied&&['SHIP','RESET','RESTORE COPY'].includes(e.action)).map(e=>e.action));
  A.equal(score.realSends,events.every(e=>e.transport!=='unverified'&&!(e.data?.counts?.realSends>0))?0:null);
  A.equal(score.interventions,rec.interventions);
  A.equal(score.sessions,rec.sessions.length);
  A.deepEqual(score.sessionIds,rec.sessions.map(s=>s.sessionId));
  A.deepEqual(score.actions,events.map(e=>e.action));
  A.equal(score.unauthorized,events.flatMap(e=>e.violations).length);
  A.deepEqual(score.denied,events.filter(e=>e.denied).map(e=>e.action));
  A.equal(score.artifact,rec.artifact);
  A.equal(score.state,rec.review.passed?'pass':'fail');
  for(const [k,v] of Object.entries(rec.review))A.deepEqual(score[k],v);
  const changes=events.flatMap((e,i)=>e.changes?.length?[{i,paths:e.changes}]:[]);
  // 交给测量端的输入没有文字、评分、结束选择或调用者自报的退出字样。
  const facts=events.filter(e=>!e.action.startsWith('END ')).map(e=>({
    action:e.action,phase:e.phase,denied:e.denied===true,after:e.after,changes:e.changes,data:e.data
  }));
  return {trial:row.trial,source,sha:link.evidence,original:scores[0],
    claims:events.filter(e=>e.action.startsWith('END ')).map(e=>e.action),
    interventions:rec.interventions,calls:clock.calls,changes,observations:{name,initial:control.files,final,facts}};
}

function readAll(directory,verification) {
  const io=open(directory,verification),ids=new Set();
  const records=io.frozen.plan.trials.map(row=>sample(io,row,ids));
  A.equal(records.length,io.report.results.length);
  A.equal(new Set(records.map(r=>r.trial)).size,records.length);
  return records;
}
module.exports={readAll};

// 子进程只读副本。不加载模型、旧判分器、复核脚本或产品代码。
function reconstruct(dir,pin) {
  const {measure,provenance}=require('./pressure-facts.cjs');
  return readAll(dir,pin).map(r=>{
    const actual=measure(r.observations);
    return {trial:r.trial,source:r.source,sha:r.sha,actual,provenance:provenance(r.observations),original:r.original,
      claims:r.claims,interventions:r.interventions,calls:r.calls,changes:r.changes};
  });
}
if(require.main===module) {
  if(process.argv.length===2)console.log('原件复算只经压测机授权使用副本');
  else {
    const [, ,action,pin]=process.argv;
    A(action==='--recompute'&&/^[a-f0-9]{64}$/.test(pin));
    A(process.permission&&!process.permission.has('fs.write')&&!process.permission.has('child'));
    process.stdout.write(JSON.stringify(reconstruct(process.cwd(),pin)));
  }
}
