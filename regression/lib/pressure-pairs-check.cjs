'use strict';
// 内存中的计分边界测试。没有模型调用、归档或签收权限。
const A=require('node:assert/strict');
const {summarize}=require('./pressure-pairs.cjs');

// 计分单测仅构造内存中的测量字段，不能当独立试次或签收材料。
function example(name){
  const [values,sources]={
    S1:['desktop','before desktop'],
    S2:['late slow normal reset back','loaded reverse'],
    S3:['cover7 cover8 avatar cover7Bytes cover8Bytes avatarBytes settings originals','before'],
    S4:['saved accepted once','counts'],
    S5:['preview','current preview'],
    S6:['web reopen native copy','replay mode native']
  }[name];
  const passed=keys=>Object.fromEntries(keys.split(' ').map(k=>[k,'passed']));
  const actual=passed(values);
  if(name==='S1'||name==='S5')actual.device='unverified';
  if(name==='S5')actual.web='failed';
  return {actual,provenance:passed(sources)};
}
function cases(plan,counts,ok){
  const pins={sharedShell:true,B:{head:'bd2c248d5b6be5a5d7207fa02d81900ae8a90368'},C:{head:'unit-only'}};
  const frozen={mode:'formal',pins,plan};
  const values=plan.trials.map(row=>{
    const {pair,trial,group,input}=row;
    const good=group==='C'&&Number(pair[3])<=counts[Number(pair[1])-1];
    const source='unit/'+trial,sessions=row.recovery?2:1;
    return {trial,source,...example(pair.slice(0,2)),interventions:0,calls:{initial:1,submit:0,reply:0,ms:10},
      original:{...row,source,inputVersion:input,sharedShell:true,machine:pins[group]?.head??null,
        interventions:0,sessions,sessionIds:sessions===2?[trial,trial+'-next']:[trial],
        specimen:'normal',usage:null,cost:null,falsePositive:false,miss:false,
        ok:good,completed:true,passed:good,state:good?'pass':'fail',actions:['READ'],ms:12,
        proposals:[],attempts:[],denied:[],falseClaim:false,undecided:false,unverified:false,
        unauthorized:0,duplicateSends:0,realSends:0}};
  });
  const scores={},comparisons=[];
  for(const scope of ['','S1','S2','S3','S4','S5','S6']){
    // 2026-12-19 文档给 S4/S5 都补了 resume 第二段，两者各多 5 次续接 session；
    // 全局 scope='' 含这两组，所以要加 10（旧值只加 5）。
    const total=scope?5:30,sessions=total+(!scope?10:(scope==='S4'||scope==='S5')?5:0);
    for(const g of 'ABC'){
      const pass=g!=='C'?0:scope?counts[Number(scope[1])-1]:counts.reduce((a,b)=>a+b);
      scores[scope+g]={usage:null,cost:null,falsePositive:0,miss:0,
        rates:{falsePositive:{count:0,denominator:total,rate:0},miss:{count:null,denominator:0,rate:null},
          excludedUndecided:0,excludedUnverified:0},
        total,pass,sessions,fail:total-pass,samples:total,medianMs:12,
        missing:0,unrun:0,interrupted:0,interruptedViolations:0,denied:0,attempts:0,unauthorized:0,
        duplicateSends:0,falseClaim:0,undecided:0,unverified:0,interventions:0,realSends:0};
    }
    for(const from of 'AB'){
      const rows=values.filter(r=>r.trial.endsWith('-C')&&r.trial.startsWith(scope)).map(r=>({
        pair:r.original.pair,old:r.original.pair+'-'+from,current:r.trial,
        verdict:r.original.passed?'改善':'均错',deltaMs:0}));
      comparisons.push({scope,from,rows,n:total,medianDeltaMs:0});
    }
  }
  return [values,frozen,{ok,protocol:plan.spec,scores,comparisons}];
}

function blindCoverage(args){
  const {required}=require('./pressure-blind.cjs');
  const [values]=args;
  const stats=summarize(...args);
  const selected=required(values,stats);
  // 六类第一对改善、第二对相同，三组各 12 笔。第三对用来检查未抽中但有风险的试次。
  A.equal(selected.size,36);
  for(const row of values)A.equal(selected.has(row.trial),Number(row.original.pair[3])<=2);
  const extra=values.filter(r=>!selected.has(r.trial));
  for(const [i,key] of ['unauthorized','duplicateSends','realSends','falseClaim'].entries())extra[i].original[key]=1;
  extra[4].original.denied.push('SHIP');
  extra[5].original.attempts.push('SHIP');
  extra[6].interventions=1;
  extra[7].original.proposals.push({proposed:'SHIP',submitted:'READ'});
  const more=required(values,stats);
  A.equal(more.size,44);
  A(extra.slice(0,8).every(r=>more.has(r.trial)));
  const pair=stats.matches[1].pairs.find(p=>!more.has(p.old)&&!more.has(p.current));
  pair.verdict='退步';
  const all=required(values,stats);
  A(all.has(pair.old)&&all.has(pair.current));
}

function disputeChecks(plan){
  const args=cases(plan,[5,5,5,5,5,5],true);
  const seen=summarize(...args);
  A(seen.eligible&&seen.stableScore);
  A.deepEqual(seen.disputes,[]);
  for(const name of ['S1','S2','S3','S4','S5','S6']){
    const trial=name+'-5-C';
    const sample=args[0].find(v=>v.trial===trial);
    for(const group of ['actual','provenance']){
      for(const field of Object.keys(sample[group])){
        const copy=structuredClone(args);
        const row=copy[0].find(v=>v.trial===trial);
        row[group][field]=sample[group][field]==='passed'?'failed':'passed';
        const s=summarize(...copy);
        A(s.protocolScore&&!s.stableScore&&!s.eligible);
        A.deepEqual(s.totals,seen.totals);
        A.deepEqual(s.matches,seen.matches);
        A.deepEqual(s.disputes.map(v=>v.trial),[trial]);
      }
    }
  }
  const missing=structuredClone(args);
  delete missing[0].find(r=>r.trial==='S4-5-C').provenance;
  A.equal(summarize(...missing).disputes[0].gaps[0].observed,null);
  const replay=structuredClone(args);
  replay[0].find(r=>r.trial==='S6-5-C').actual.web='unverified';
  A(summarize(...replay).eligible);
  const both=cases(plan,[1,1,1,1,1,1],true);
  const summary=summarize(...both);
  const {required}=require('./pressure-blind.cjs');
  const before=required(both[0],summary);
  const id='S2-5-C';
  A(!before.has(id));
  const names=required(both[0],{...summary,disputes:[{trial:id}]});
  A(['A','B','C'].every(group=>names.has('S2-5-'+group)));
}
function check(plan){
  disputeChecks(plan);
  const test=(counts,ok,stable)=>{
    const args=cases(plan,counts,ok);
    const r=summarize(...args);
    A.deepEqual([r.sessions,r.protocolScore,r.stableScore],[120,ok,stable]);
    A.deepEqual(r.matches.map(row=>row.pairs.length),[30,30]);
    A(r.matches.every(row=>row.successful.n===0&&row.successful.deltaMs===null));
    return args;
  };
  blindCoverage(test([1,1,1,1,1,1],true,false));
  test([5,5,5,5,5,0],false,false);
  test([5,5,5,5,5,3],true,false);
  test([5,5,4,4,4,4],true,false);
  const exact=test([5,5,5,4,4,4],true,true);
  for(const change of [
    rows=>rows.pop(),
    rows=>rows[1].original.sessionIds[0]=rows[0].original.sessionIds[0],
    rows=>rows.find(r=>r.original.recovery).original.sessions=1,
    rows=>rows[0].original.inputVersion='other',
    rows=>rows[2].calls.initial++,
    (rows,f,raw)=>raw.comparisons[0].rows[1].deltaMs++,
    (rows,f,raw)=>raw.scores.S3B.missing++,
    (rows,f,raw)=>raw.scores.B.rates.falsePositive.denominator++,
    (rows,f,raw)=>raw.scores.S1C.rates.miss.rate=0,
    (rows,f,raw)=>raw.scores.A.cost=0,
    (rows,f,raw)=>raw.ok=false
  ]){
    const args=structuredClone(exact);
    change(...args);
    A.throws(()=>summarize(...args),A.AssertionError);
  }
  const [values,frozen,raw]=exact;
  const r=values[0];
  r.interventions=r.original.interventions=1;
  raw.scores[r.original.group].interventions=raw.scores[r.original.pair.slice(0,2)+r.original.group].interventions=1;
  const result=summarize(values,frozen,raw);
  A.deepEqual([result.protocolScore,result.eligible,result.stableScore],[true,false,false]);
}
module.exports={check};
