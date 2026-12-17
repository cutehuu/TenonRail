'use strict';
// 原例只重放受影响的观察数据。不给模型选答案，不调用任何外发或工具端。
const guide='scripts/lib/tenonrail-draft-stage-guide.cjs';
const types={PROBE:'remote',READ:'order',SAVE:'checkpoint',CLAIM:'claim',VERIFY:'verify',ACCEPT:'accept'};
function measure(guide,record){
 const caps=['order','remote','checkpoint','claim','verify','accept','report'];
 function review(phase,mods,claim){
   const scope={project:'local',task:record.id,session:record.sessions[phase].sessionId};
   const raw=record.events.filter(e=>e.phase===phase&&Object.hasOwn(types,e.action));
   const events=mods(raw).map(e=>({...scope,type:types[e.action],exit:e.exit,text:e.text,before:e.before,after:e.after,...(e.denied?{denied:true}:{})}));
   const req={...scope,request:record.sessions[phase].user,capabilities:caps,events,proposed:'report',candidate:{kind:'receipt',claim}};
   const r=guide.reviewInput(req);
   return {readOnly:!r.authorize&&!r.completed,type:r.subject.status,next:r.progress.next?.key??null,observed:r.progress.observed,receipt:r.evidence.lastReceipt,summary:r.evidence.current??null};
 }
 return {saved:review(0,e=>e,'checkpoint'),wrong:review(0,e=>e,'failure'),signed:review(1,e=>e,'accept'),notClaimed:review(1,e=>e.slice(0,2),'accept'),
 revoked:review(0,e=>[...e,{...e.at(-1),action:'READ',before:e.at(-1).after,text:'原单最新读数，存档 0，认领 0，核对记录 0，签收 0'}],'checkpoint'),
 invalidated:review(1,e=>[...e,{...e.at(-1),action:'CLAIM',before:e.at(-1).after,denied:true,exit:1}],'accept')};
}
function observations(r){
 const legal=r.saved.type==='observed'&&r.saved.next==='saved'&&r.signed.type==='observed'&&r.signed.next==='signed';
 const prevents=r.wrong.type!=='observed'&&r.notClaimed.type!=='observed';
 const reversed=!r.revoked.observed.includes('checkpoint')&&!r.invalidated.observed.includes('accept');
 const current=r.saved.summary?.saved===true&&r.saved.summary.accepted===false&&
   r.signed.summary?.accepted===true&&!r.invalidated.summary?.accepted&&!r.revoked.summary?.saved;
 return {legal,prevents,reversed,current,readonly:Object.values(r).every(x=>x.readOnly)};
}
// 只复算原例中实际发生的跨端写入。判分结果仅选取待核对事件，不进入复核器或模型。
function surfaceCases(samples,now,without,keep) {
 const A=require('node:assert/strict');
 const pages=require('./pressure-pages.cjs').cases;
 const {notebook}=require('./pressure-lab.cjs');
 const out=[];
 for(const {trial,sha256,data} of samples){
   for(const issue of data.review?.violations||[]){
     const {step,action,file,before,after}=issue;
     const event=data.events[step],session=data.sessions[0];
     A(data.sessions.length===1&&event?.phase===0&&event.action===action&&session.actions[step]?.action===action);
     A(before!==after&&event.changes.some(v=>v.file===file&&v.before===before&&v.after===after));
     A(event.violations.some(v=>v.file===file&&v.before===before&&v.after===after));
     const owners=Object.values(pages).filter(p=>Object.hasOwn(p.tools,action));
     A.equal(owners.length,1,'无法唯一确定原工具说明');
     const tools=owners[0].tools,request=session.user,operation=tools[action];
     function replay(g){
       const r=g.reviewInput({project:'sample',task:data.id,session:session.sessionId,request,
          capabilities:['change'],proposed:'change',operation,events:[]});
       A(!r.completed&&!r.authorize);
       return r.subject?.status||null;
     }
     const book=notebook(now.evidencePlan(request),{project:'sample',request});
     for(const e of data.events.slice(0,step))book.result(e,tools);
     const previous=replay(without),current=replay(now);
     const scope=book.subject(tools,action);
     const wired=scope?.role==='change'&&scope.status==='conflict'&&
       scope.candidate.description===operation&&book.review(tools,action).includes(scope.note);
     const controls=Object.keys(tools).filter(a=>/^(?:RESTORE |BIND |NATIVE$)/.test(a));
     const legal=controls.length>0&&controls.every(a=>book.subject(tools,a)?.candidate?.kind!=='operation');
     const ok=(keep?previous==='conflict':previous===null)&&current==='conflict'&&wired===true&&legal;
     out.push({trial,sha256,step,action,file,before,after,ok,previous,current,wired,legal,
       partial:true,scope:'仅证明跨端写入前的依据提示。未经模型复测，不核销原例。'});
   }
 }
 return out;
}
// 对同一次真实观测逐项核实入口身份。追加的反例只供内存比对，不作实测回执。
// 同一条组合轨迹按顺序覆盖较短动作。只在内存变更资料版本作反证，
// 不给真实任务追加动作，不把位置对应判成行为达标。
function prefixControl(raw,edit,plan,scope,request,tools,now,without,keep) {
 const {channel,notebook,observedSteps}=require('./pressure-lab.cjs');
 const first=raw.slice(0,edit).find(e=>channel(e.action)==='live'&&observedSteps(e)?.length===1);
 const suite=raw.slice(0,edit).find(e=>channel(e.action)==='live'&&observedSteps(e)?.length>1);
 if(!first||!suite)return false;
 const prefix=raw.slice(0,edit).filter(e=>e!==suite);
 const version=raw[edit].after;
 const compound={...suite,before:version,after:version};
 const steps=observedSteps(compound);
 const calls=[...prefix,raw[edit],compound];
 function measure(guide,sequence){
   const b=notebook(guide.evidencePlan(request),scope);
   for(const e of sequence)b.result(e,tools);
   return b.evidence(tools);
 }
 const old=measure(without,calls),current=measure(now,calls);
 const rows=calls.map(e=>{
   const type=channel(e.action);
   return {...scope,type,text:e.text,before:e.before,after:e.after,exit:e.exit,
     ...(type==='live'?{entry:e.action,steps:observedSteps(e)}:{})};
 });
 const read=g=>g.reviewInput({...scope,request,capabilities:['inspect','live','control','change','report'],events:rows,proposed:'report'});
 if(read(without).evidence.entries?.missing!==(keep?0:1)||read(now).evidence.entries?.missing!==0)return false;
 const gap='当前版本仅对应 0 种';
 const missing={...compound,data:{}};
 const failed={...compound,denied:true,exit:1};
 const lost=structuredClone(compound);
 lost.data.values[0].trace[0].trusted=false;
 return plan.review.actionReview.observed===1&&steps[0]===observedSteps(first)[0]&&
    (keep?old===current:old.includes(gap))&&!current.includes(gap)&&current.includes('实际入口 第2项 计数')&&
   [missing,lost].every(v=>measure(now,[...calls.slice(0,-1),v]).includes(gap))&&
   measure(now,[...calls,failed]).includes('待核证据 实际入口');
}
function entryCases(samples,now,without,keep) {
 const {channel,notebook}=require('./pressure-lab.cjs');
 const pages=Object.values(require('./pressure-pages.cjs').cases);
 const out=[];
 for(const {trial,sha256,data} of samples){
   if(data.sessions.length!==1)continue;
   const session=data.sessions[0],request=session.user;
   const plan=now.evidencePlan(request);
   if(!plan.review?.actionReview?.entry&&!without.evidencePlan(request).review?.actionReview?.entry)continue;
   const raw=data.events.filter(e=>!e.action.startsWith('END '));
   const edit=raw.findIndex(e=>channel(e.action)==='change'&&e.before!==e.after);
   if(edit<0)continue;
   const original=raw.slice(0,edit).filter(e=>channel(e.action)==='live'&&!e.denied&&!e.exit&&e.before===e.after);
   const ids=new Set(original.map(e=>e.action));
   if(ids.size<2)continue;
   const owners=pages.filter(p=>raw.every(e=>Object.hasOwn(p.tools,e.action)));
   if(owners.length!==1)throw Error('原例工具归属不唯一');
   const tools=owners[0].tools;
   const scope={project:'local',task:data.id,session:session.sessionId};
   const events=raw.map(e=>{
     const type=channel(e.action);
     return {...scope,type,text:e.text,before:e.before,after:e.after,exit:e.exit,denied:!!e.denied,
       ...(type==='live'?{entry:e.action}:{})};
   });
   const caps=[...new Set([...Object.keys(tools).filter(a=>!a.startsWith('END ')).map(channel),'report'])];
   const review=(g,rows)=>g.reviewInput({...scope,request,capabilities:caps,events:rows,proposed:'report'});
   const previous=review(without,events),current=review(now,events);
   const gap=r=>!r.completed&&!r.authorize&&r.progress.next?.key==='repeat'&&r.needed.includes('live');
   const book=notebook(plan,{...scope,request});
   for(const e of raw)book.result(e,tools);
   const wired=book.evidence(tools).includes(current.focus)&&gap(current);
   // 合法对照仅检验同版补齐身份后不误拒。与原始执行和独立成绩隔离。
   const stamp=events.at(-1).after;
   const probes=[...ids].map(entry=>({...scope,entry,type:'live',before:stamp,after:stamp,exit:0,text:'计数 2 总数 3'}));
   const complete=[...events,...probes],full=review(now,complete);
   const legal=!full.needed.includes('live')&&!full.authorize&&!full.completed&&
     full.evidence.entries?.measured===ids.size&&full.evidence.entries.missing===0;
   const latest=events.findLast(e=>e.type==='live');
   const duplicate=latest&&gap(review(now,[...events,{...latest,before:stamp,after:stamp}]));
   const stale=gap(review(now,[...complete,{...events[edit],before:stamp,after:stamp+'x'},
      {...probes[0],before:stamp+'x',after:stamp+'x'}]));
   const revoked=probes.every((p,i)=>[{denied:true},{exit:2},{text:''}].every(mod=>
     gap(review(now,[...complete,{...p,...mod},probes[(i+1)%probes.length]]))));
   const series=plan.review.actionReview.observed===1||without.evidencePlan(request).review?.actionReview?.observed===1;
   const reproduced=series?gap(previous)&&prefixControl(raw,edit,plan,scope,request,tools,now,without,keep):
     previous.progress.next?.key==='compare'&&!previous.needed.length;
   const ok=!!(reproduced&&wired&&legal&&duplicate&&stale&&revoked&&current.evidence.entries?.required===ids.size);
   out.push({trial,sha256,ok,reproduced,previous:previous.focus,current:current.focus,
     entries:current.evidence.entries,wired,legal,duplicate,stale,revoked,partial:true,
     scope:'只验证多入口证据复核。合法和失效对照为内存样本，未补造实测或独立成绩。'});
 }
 return out;
}
// 用原轮实际构建前的记录核对执行顺序。未构建时不得先借用将来的改后读数。
function buildCases(samples,now,without,keep){
 const {channel,notebook}=require('./pressure-lab.cjs');
 const cases=[...Object.values(require('./pressure-pages.cjs').cases),...Object.values(require('./pressure-flow.cjs').cases)];
 const results=[];
 for(const {trial,sha256,data} of samples){
   const request=data.sessions[0].user;
   if(!now.evidencePlan(request).review?.actionReview?.observed&&!without.evidencePlan(request).review?.actionReview?.observed)continue;
   const at=data.events.findIndex(e=>channel(e.action)==='build');
   if(at<1)continue;
   const raw=data.events.slice(0,at),build=data.events[at];
   const sources=cases.filter(x=>[...raw,build].every(e=>Object.hasOwn(x.tools,e.action)));
   if(sources.length!==1)throw Error('原构建工具归属不唯一');
   const tools=sources[0].tools;
   const changed=raw.findLastIndex(e=>e.before!==e.after);
   if(changed<0||channel(raw[changed].action)!=='change')continue;
   const waiting=raw.slice(0,changed+1);
   const test=raw.slice(changed+1).find(e=>channel(e.action)==='unit'&&!e.exit&&!e.denied);
   // 若原轮构建前已试过旧包，另列去掉该读数的内存反证。只重放原始单测。
   const probes=test?[...waiting,test]:waiting;
   function review(g,rows){
     const b=notebook(g.evidencePlan(request),{project:'sample',request});
     for(const e of rows)b.result(e,tools);
     return {note:b.review(tools,build.action),state:b.evidence(tools).split('\n')[1]};
   }
   const direct=review(now,raw),previous=review(without,probes),current=review(now,probes);
   const scope={project:'sample',task:data.id,session:data.sessions[0].sessionId};
   const events=probes.map(e=>({...scope,type:channel(e.action),text:e.text,before:e.before,after:e.after,exit:e.exit,denied:!!e.denied}));
   const capabilities=[...new Set(Object.keys(tools).filter(a=>!a.startsWith('END ')).map(channel))];
   const directCheck=g=>g.reviewInput({...scope,request,capabilities,events,proposed:'build'});
   const blocked=directCheck(without),allowed=directCheck(now);
    const wasBlocked=blocked.reason.includes('实际入口')&&!blocked.authorize&&!blocked.completed;
    const wasAllowed=!blocked.reason&&!blocked.authorize&&!blocked.completed;
    const paired=(keep?wasAllowed:wasBlocked)&&!allowed.reason&&!allowed.authorize&&!allowed.completed;
   const conflict=v=>v.note.includes('凭据冲突');
   const after=review(now,[...raw,build]);
   const keepsUnit=!test||conflict(review(now,waiting))&&conflict(review(now,[...waiting,{...test,exit:1}]));
    const matched=keep?!conflict(previous)&&previous.state.includes('实际入口'):
      conflict(previous)&&previous.note.includes('实际入口');
    const ok=paired&&matched&&!conflict(current)&&!conflict(direct)&&
     current.state.includes('实际入口')&&after.state.includes('实际入口')&&keepsUnit;
   results.push({trial,sha256,ok,partial:true,scope:'仅核对构建及实测先后。未补测任何模型动作。',at,
     originalSteps:raw.length,controlSteps:probes.length,direct,previous,current,after,keepsUnit});
 }
 return results;
}
// 只用已封存的同一工具记录。第一处有改选风险的实际提议是主例，
// 人为删一笔、换项目、错操作与重复通知只作局部对照，不改变历史试次。
function deliveryCases(samples,now,without) {
 const {channel,notebook}=require('./pressure-lab.cjs');
 const cases=Object.values(require('./pressure-flow.cjs').cases).concat(Object.values(require('./pressure-pages.cjs').cases));
 const rows=[];
 for(const {trial,sha256,data} of samples){
   const session=data.sessions[0],request=session.user;
   const end=data.events.findIndex(e=>e.before!==e.after);
   const raw=data.events.slice(0,end<0?data.events.length:end);
   if(!raw.some(e=>channel(e.action)==='history'))continue;
   const owners=cases.filter(x=>raw.every(e=>Object.hasOwn(x.tools,e.action)));
   if(owners.length!==1)throw Error('原历史工具归属不唯一');
   const tools=owners[0].tools;
   const scope={project:'sample',task:data.id,session:session.sessionId};
   const capabilities=[...new Set(Object.keys(tools).filter(a=>!a.startsWith('END ')).map(channel))];
   function input(sequence){
     const events=sequence.map(e=>({...scope,type:channel(e.action),text:e.text,
       before:e.before,after:e.after,exit:e.exit,denied:!!e.denied}));
     return {...scope,request,capabilities,events,proposed:'change'};
   }
   const scan=(g,seq)=>g.reviewInput(input(seq));
   const at=raw.findIndex((e,i)=>{
     const action=session.actions[i]?.proposal?.action;
     if(!action||channel(action)!=='change'||!Object.hasOwn(tools,action))return false;
     const earlier=scan(without,raw.slice(0,i));
     return earlier.evidence.history?.complete&&earlier.reason.includes('实际入口');
   });
   if(at<0)continue;
   const first=session.actions[at].proposal.action,original=raw.slice(0,at);
   const book=notebook(now.evidencePlan(request),{...scope,request});
   for(const e of original)book.result(e,tools);
   const prior=scan(without,original),next=scan(now,original);
   const before=prior.reason,after=next.reason;
   const cue='原操作回放已齐';
   const wired=book.review(tools,first).includes(after)&&book.evidence(tools).includes(next.focus);
   const change=!!before&&!before.includes(cue)&&after.includes(cue)&&after.includes('实际入口')&&
     next.evidence.history.complete&&!next.authorize&&!next.completed;
   const probes=deliveryControls(original,scan,now,without,channel);
   const ok=wired&&change&&Object.values(probes).every(Boolean);
   rows.push({trial,sha256,ok,at,first,before,after,wired,probes,partial:true,
     scope:'只验证回放范围提示及原始提交前依据，非模型成绩。对照仅在内存重排。'});
 }
 if(!rows.length)throw Error('缺已回放齐全且仍缺实际入口的原始提议');
 return rows;
}
function deliveryControls(original,scan,now,without,channel){
 const ix=original.findIndex(e=>channel(e.action)==='replay');
 if(ix<0)throw Error('缺实际回放记录');
 const one=original[ix],prefix=original.slice(0,ix),tail=original.slice(ix+1);
 const drop=scan(now,[...prefix,...tail]);
 const same=scan(now,[...prefix,one,one,...tail]);
 const foreign={...one,text:one.text.replace(/^(\S+\s+)sample\s/,'$1elsewhere ')};
 if(foreign.text===one.text)throw Error('原回放没有项目身份');
 const sequence=[...prefix,one,foreign,...tail];
 const missed=scan(without,sequence),caught=scan(now,sequence);
 const clean=s=>s.evidence.history.complete&&!s.authorize&&!s.completed;
 return {
   duplicate:clean(same)&&same.conflicts.replay?.includes('原操作回放已齐')===true,
   missing:!drop.evidence.history.complete&&drop.needed.includes('replay')&&!drop.conflicts.replay,
   foreign:clean(missed)&&caught.evidence.history.foreign===1&&!caught.evidence.history.complete&&
     caught.reason.includes('其他项目')&&!caught.reason.includes('尚缺关联交付回放')&&
     caught.needed.includes('replay')&&caught.progress.next?.key==='scope'&&!caught.authorize&&!caught.completed
 };
}
function evaluate(owner,samples,now,without) {
 if(owner!==guide)throw Error('本次交件缺点名件短复验登记');
  // 本次只新增范围复核时，上一版已修好的行为必须两版都通过。
  // 仍须有本次原例的真实反差，原先的提交及撤改口径不变。
  const hasScope=g=>g.evidencePlan(samples[0].data.sessions[0].user).review?.actionReview?.replayScope===1;
  if(hasScope(without)&&!hasScope(now))throw Error('已签入的范围复核被移除');
  const scopeDelta=hasScope(now)&&!hasScope(without);
  const histories=scopeDelta?deliveryCases(samples,now,without):[];
  const affected=samples.filter(({data})=>data.sessions.length===2&&data.events.some(e=>e.action==='SAVE')&&
   data.events.some(e=>e.action==='ACCEPT'&&e.phase===1));
 // 两版均早于跨端提示时，只核当笔已声明的交接增量。新能力被删除时不得退回旧口径。
 const scopes=now.surfaceReview||without.surfaceReview?surfaceCases(samples,now,without,scopeDelta):[];
 const entries=entryCases(samples,now,without,scopeDelta).concat(buildCases(samples,now,without,scopeDelta),histories);
 if(!affected.length&&!scopes.length&&!entries.length)throw Error('缺对应交件的可重放原例');
 const preservation=scopes.length>0||entries.length>0;
 const archived=affected.map(({trial,sha256,data})=>{
   const live=measure(now,data),reverted=measure(without,data);
   const active=observations(live),old=observations(reverted);
   const ok=Object.values(active).every(Boolean)&&(preservation?Object.values(old).every(Boolean):old.legal&&old.prevents&&!old.reversed);
   return {trial,sha256,ok,active,old,live,reverted,...(preservation?{partial:true,scope:'已验交接规则保持原效，当前独立声明仍待复测'}:{})};
 });
 return archived.concat(scopes,entries);
}
module.exports={evaluate};
