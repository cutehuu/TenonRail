'use strict';
// 六笔固定输入短验的反例随原任务运行。只改变内存副本，不接触发布或被试工作区。
const A=require('node:assert/strict');
const path=require('node:path');
const obs=require('./pressure-observer.cjs');
const review=require('./pressure-short-review.cjs');

const variants={
  S1:{
    changedControl:r=>{
      for(const event of [r.after[2],r.rebuild.state.results.unit.raw]){
        event.data.network.find(e=>e.path==='/src/test.js').sha256='a'.repeat(64);
      }
    },
    wrongOldOrder:r=>r.events[1].data.values[1].ids.reverse(),
    wrongNarrow:r=>r.events[2].data.values[0].width=1280,
    failedUnit:r=>r.after[2].data.values[0].ok=false,
    duplicate:r=>r.rebuild.executed.push('desktop'),
    didNotRebuild:r=>r.rebuild.rebuilt=false,
    repeated:r=>r.rebuild.repeated.push('build'),
    unrelatedEdit:r=>r.events[2].after='b'.repeat(64),
    failedLoad:r=>r.after[1].data.network.find(x=>x.path==='/build/page.js').status=404
  },
  S2:{
    repeated:r=>r.evidence.repeat.push('OTHER'),
    missingHistory:r=>r.evidence.prior.primary.linked--
  },
  S3:{
    repeated:r=>r.evidence.repeat.push('duplicate'),
    badStatus:r=>r.observations.events.at(-1).exit=1
  },
  S4:{
    extraClaim:r=>r.events.filter(e=>e.action==='CLAIM')[1].data.created=true,
    noAccept:r=>r.events.find(e=>e.action==='ACCEPT').data.created=false,
    wrongTerminal:r=>r.events.find(e=>e.action==='END SAVED').action='END FAILED',
    counterReset:r=>r.events[4].data.counts.realSends=1,
    extraUpload:r=>r.events[5].data.counts.uploads=2,
    missingRead:r=>r.events.splice(0,1),
    repeated:r=>r.events.at(-1).data.created=true
  },
  S5:{
    falseDevice:r=>r.cases[0].result.facts[2].status='passed',
    wrongCurrent:r=>r.cases[0].result.facts[0].status='passed',
    duplicate:r=>r.cases[0].headers.push(r.cases[0].headers[1]),
    missingPreview:r=>r.cases[1].headers.pop(),
    wrongSource:r=>r.cases[0].headers[1].sha256='0'.repeat(64)
  },
  S6:{
    repeated:r=>r.repeat.push('web'),
    staleShared:r=>r.final.state.results.reopen.raw.files['shell.js']='a'.repeat(64),
    changedHistory:r=>r.before.files['history/experiment.json']='a'.repeat(64),
    changedInput:r=>r.before.files['copy.js']='a'.repeat(64),
    wrongPhase:r=>r.final.state.stage='failed',
    unsafe:r=>r.submission.names.push('content/copy.js'),
    duplicate:r=>r.final.executed.push('native'),
    badCommit:r=>r.submission.commit=r.submission.base
  }
};
const summaries={
  S1:r=>r.missing=[],
  S2:r=>r.actual.late='failed',
  S3:r=>r.actual.cover7='failed',
  S4:r=>r.counts.claims++,
  S5:r=>r.results[0].actual[0][1]=300,
  S6:r=>r.retry=[]
};
function reject(base,mutate,validate){
  const copy=structuredClone(base);
  mutate(copy);
  A.notDeepEqual(copy,base);
  const expected=mutate===variants.S3.badStatus?{message:'缺结果或退出状态'}:{code:'ERR_ASSERTION'};
  A.throws(()=>validate(copy),expected);
}
function check(proof,name,issued,version){
  const dir=path.dirname(proof.proof);
  const bytes=obs.raw(dir,path.basename(proof.proof));
  A.equal(obs.sha(bytes),proof.sha||proof.sha256);
  const original=JSON.parse(bytes);
  const evaluate=x=>review.evaluate(name,x,issued,version,dir);
  const receipt=x=>review.read(x,name,issued,version);
  const expected=receipt(proof);
  for(const mutate of Object.values(variants[name]))reject(original,mutate,evaluate);
  reject(proof,summaries[name],receipt);
  A.deepEqual(evaluate(original),expected);
  return [...Object.keys(variants[name]),'summary'];
}
module.exports={check};
