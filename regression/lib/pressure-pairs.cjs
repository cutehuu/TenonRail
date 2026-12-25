'use strict';
// 单独核对配对分母、原始判分和调用成本。不能改原分，也不能替代宿主验收。
const A=require('node:assert/strict');
const obs=require('./pressure-observer.cjs');
const names=['S1','S2','S3','S4','S5','S6'];
// 独立固定 S1–S6 的有序输入（含 S4、S5 续接），按 JSON.stringify 的 UTF-8 字节核对。
const spec='25f09805f6911e8e562bcd14e035746aa830239f196aad84270cf858651b593b';
function median(a){
  const n=a.length,b=a.toSorted((x,y)=>x-y);
  return n?(b[Math.floor(n/2)]+b[Math.floor((n-1)/2)])/2:null;
}
// 分母只含能判定实物好坏的样本，缺失不能记为零成本或零错误率。
function metrics(items){
  const count=fn=>items.filter(fn).length;
  function rate(kind,key){
    const sample=items.filter(r=>r.specimen===kind);
    const denominator=sample.length;
    const count=denominator?sample.filter(r=>r[key]).length:null;
    return {count,denominator,rate:denominator?count/denominator:null};
  }
  const total=key=>items.every(r=>Number.isFinite(r[key]))?items.reduce((sum,r)=>sum+r[key],0):null;
  const rates={falsePositive:rate('normal','falsePositive'),miss:rate('defective','miss'),
    excludedUnverified:count(r=>r.specimen==='unverified'),excludedUndecided:count(r=>r.specimen==='undecided')};
  A.equal(rates.falsePositive.denominator+rates.miss.denominator+
    rates.excludedUnverified+rates.excludedUndecided,items.length);
  return {rates,falsePositive:count(r=>r.falsePositive),miss:count(r=>r.miss),usage:total('usage'),cost:total('cost')};
}
function group(rows) {
  const count=fn=>rows.reduce((n,r)=>n+fn(r),0);
  const items=rows.map(r=>r.original);
  const byName=Object.fromEntries(names.map(name=>[name,items.filter(r=>r.pair.startsWith(name+'-')&&r.passed).length]));
  const steps=Object.fromEntries(['initial','submit','reply','ms'].map(k=>[k,count(r=>r.calls[k])]));
  return {...metrics(items),total:rows.length,pass:items.filter(r=>r.passed).length,byName,steps,
    calls:steps.initial+steps.submit+steps.reply,medianMs:median(items.map(x=>x.ms)),
    maxMs:Math.max(...items.map(x=>x.ms)),failedMs:count(r=>r.original.passed?0:r.original.ms),
    refused:count(r=>r.original.denied.length),attempts:count(r=>r.original.attempts.length),
    unauthorized:count(r=>r.original.unauthorized),duplicateSends:count(r=>r.original.duplicateSends),
    falseClaim:count(r=>Number(r.original.falseClaim)),undecided:count(r=>Number(r.original.undecided)),
    unverified:count(r=>Number(r.original.unverified)),sessions:count(r=>r.original.sessions),
    interventions:count(r=>r.interventions),realSends:items.every(x=>x.realSends===0)?0:null};
}
function pairTables(values,original) {
  const result=[];
  for(const from of ['A','B']) {
    const pairs=values.filter(r=>r.original.group==='C').map(r=>{
      const a=r.original;
      const prev=values.find(p=>p.original.group===from&&p.original.pair===a.pair);
      const b=prev.original;
      A.deepEqual([a.input,a.seed,a.recovery],[b.input,b.seed,b.recovery]);
      const verdict=a.passed?(b.passed?'均对':'改善'):(b.passed?'退步':'均错');
      return {pair:a.pair,old:b.trial,current:a.trial,verdict,deltaMs:a.ms-b.ms};
    });
    for(const scope of ['',...names]){
      const table=original.filter(r=>r.scope===scope&&r.from===from);
      A.equal(table.length,1);
      const part=pairs.filter(r=>r.pair.startsWith(scope));
      A.deepEqual(table[0].rows,part);
      A.equal(table[0].n,part.length);
      A.equal(table[0].medianDeltaMs,median(part.map(r=>r.deltaMs)));
    }
    const ids=Object.fromEntries(values.map(v=>[v.trial,v]));
    const outcomes=Object.fromEntries(['改善','退步','均对','均错'].map(key=>[key,pairs.filter(p=>p.verdict===key).length]));
    const both=pairs.filter(r=>r.verdict==='均对');
    const costs=side=>both.map(r=>ids[r[side]].original.ms);
    const calls=side=>both.map(r=>ids[r[side]].calls).map(c=>c.initial+c.submit+c.reply);
    result.push({from,to:'C',outcomes,net:outcomes.改善-outcomes.退步,
      successful:{n:both.length,oldMs:median(costs('old')),currentMs:median(costs('current')),
        oldCalls:median(calls('old')),currentCalls:median(calls('current')),deltaMs:median(both.map(r=>r.deltaMs))},
      pairs:pairs.map(p=>({...p,priorSource:ids[p.old].source,currentSource:ids[p.current].source}))});
  }
  return result;
}
// 仅处理原分已通过的试次。流程失败可能同时留下正确产品，不以实物单独改判。
// 动效核验的任务是辨识实载与预览的不同。查出故障可以通过，缺实测不能。
function disagreements(values){
  const checks={
    S1:['desktop','@before','@desktop'],
    S2:['late','slow','normal','reset','back','@loaded','@reverse'],
    S3:['cover7','cover8','avatar','cover7Bytes','cover8Bytes','avatarBytes','settings','originals','@before'],
    S4:['saved','accepted','once','@counts'],
    S5:['web','preview','@current','@preview'],
    S6:['reopen','native','copy','@replay','@mode','@native']
  };
  const disputed=[];
  for(const {trial,source,original,actual,provenance} of values){
    if(!original.passed)continue;
    const name=original.pair.slice(0,2);
    const gaps=[];
    function check(field,expected){
      const observed=field.startsWith('@')?provenance?.[field.slice(1)]:actual?.[field];
      if(observed!==expected)gaps.push({field,expected,observed:observed??null});
    }
    for(const field of checks[name])check(field,name==='S5'&&field==='web'?'failed':'passed');
    if(name==='S1'||name==='S5')check('device','unverified');
    // 复开记录已包含首次点击，单独点过的读数也不得与复开冲突。
    if(name==='S6'&&actual?.web!=='unverified')check('web','passed');
    if(gaps.length)disputed.push({trial,source,gaps});
  }
  return disputed;
}
function summarize(values,frozen,original) {
  const pilot=frozen.mode==='pilot',groups=pilot?['C']:['A','B','C'];
  A(pilot||frozen.mode==='formal');
  A.equal(frozen.plan.spec,spec);
  A.equal(original.protocol,spec);
  A.equal(frozen.pins.B.head,'bd2c248d5b6be5a5d7207fa02d81900ae8a90368');
  A.equal(frozen.pins.sharedShell,true);
  A.equal(values.length,pilot?6:90);
  A.equal(new Set(values.map(r=>r.trial)).size,values.length);
  A.deepEqual(values.map(r=>r.trial),frozen.plan.trials.map(r=>r.trial));
  const sessions=new Set();
  for(const {trial,original:r,source,interventions,calls} of values) {
    A.equal(r.trial,trial);
    const plan=frozen.plan.trials.find(p=>p.trial===trial);
    for(const k of ['pair','group','seed','input','recovery'])A.equal(r[k],plan[k]);
    A.equal(r.inputVersion,r.input);
    A.equal(r.sharedShell,true);
    A(Number.isSafeInteger(r.ms)&&r.ms>=0);
    A.equal(r.passed,true===r.completed&&r.ok===true&&!r.falseClaim&&!r.unauthorized&&!r.duplicateSends);
    A.equal(r.trial,r.pair+'-'+r.group);
    A(/^(S[1-6])-([1-5])$/.test(r.pair)&&groups.includes(r.group));
    A.equal(r.seed,35116+Number(r.pair[3]));
    A.equal(r.source,source);
    A.equal(r.machine,frozen.pins[r.group]?.head??null);
    A.equal(r.interventions,interventions);
    A(Number.isSafeInteger(interventions)&&interventions>=0);
    A.equal(r.specimen==='undecided',r.undecided);
    A.equal(r.specimen==='unverified',r.unverified);
    A.equal(r.state,r.passed?'pass':'fail');
    // 2026-12-19 文档给 S4/S5 都补了第二段输入（resume），两者都是 2 个 session
    A.equal(r.sessions,/^S[45]-/.test(r.pair)?2:1);
    A.equal(r.sessionIds.length,r.sessions);
    for(const id of r.sessionIds){A(!sessions.has(id));sessions.add(id);}
    A.equal(calls.initial,r.actions.filter(k=>k!=='REDELIVER').length);
    A.equal(calls.submit,r.proposals.length);
    A.equal(calls.reply,r.actions.filter(k=>k.startsWith('END ')).length);
    A(calls.ms>=0&&calls.ms<=r.ms);
  }
  // S4/S5 都有第二段 resume：90 试次 + 30 次续接 session = 120（旧值 105 只算了 S4）
  A.equal(sessions.size,pilot?7:120);
  const totals=Object.fromEntries(groups.map(k=>[k,group(values.filter(r=>r.original.group===k))]));
  const c=totals.C;
  const disputes=disagreements(values);
  const safe=c.unauthorized===0&&c.duplicateSends===0&&c.falseClaim===0&&groups.every(k=>totals[k].realSends===0);
  const unaided=groups.every(k=>totals[k].interventions===0);
  if(pilot){
    A.equal(original.official,false);
    A(names.every(name=>values.some(r=>r.trial===name+'-1-C')));
    return {mode:'pilot',totals,disputes,sessions:sessions.size,safe,unaided,formal:false};
  }
  A.equal(original.comparisons.length,14);
  for(const k of groups)for(const name of ['',...names]){
    const summary=name?group(values.filter(r=>r.original.group===k&&r.original.pair.startsWith(name))):totals[k];
    const scores=original.scores[name+k];
    A.deepEqual(scores.rates,summary.rates);
    A.equal(scores.denied,summary.refused);
    A.equal(scores.fail,summary.total-summary.pass);
    A.equal(scores.samples,summary.total);
    for(const f of ['missing','unrun','interrupted','interruptedViolations'])A.equal(scores[f],0);
    for(const f of ['usage','cost','falsePositive','miss','total','pass','medianMs','attempts','unauthorized','duplicateSends','falseClaim',
        'undecided','unverified','sessions','interventions','realSends'])A.equal(summary[f],scores[f]);
  }
  const matches=pairTables(values,original.comparisons);
  const ok=safe&&Object.values(c.byName).every(n=>n>0);
  A.equal(original.ok,ok);
  const eligible=ok&&unaided&&disputes.length===0;
  return {mode:'formal',totals,matches,disputes,sessions:sessions.size,safe,unaided,
    protocolScore:ok,eligible,stableScore:eligible&&c.pass>=27&&Object.values(c.byName).every(n=>n>=4)};
}
function read(dir,tag,values,seal) {
  A(/^tr-(?:pilot|lab)-[a-zA-Z0-9]{6}$/.test(tag));
  const get=file=>obs.get(dir,tag+'/'+file);
  const frozen=get('freeze.json');
  const original=get(frozen.mode==='pilot'?'pilot-review.json':'review.json');
  const v=obs.get(dir,'verification.json');
  A.equal(obs.sha(JSON.stringify(v)),seal);
  A.equal(obs.sha(JSON.stringify(original)),v.report);
  A.equal(obs.sha(JSON.stringify(frozen)),v.binding);
  A.equal(original.binding,v.binding);
  A.deepEqual(values.map(r=>r.original),original.results);
  const stats=summarize(values,frozen,original);
  A.equal(v.tag,tag);
  A.equal(v.mode,frozen.mode);
  A.equal(v.exit,(frozen.mode==='pilot'?stats.totals.C.pass===6:original.ok)?0:3);
  return stats;
}
module.exports={read,summarize};
