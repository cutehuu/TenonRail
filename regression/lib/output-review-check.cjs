'use strict';
// 隔离合成回放。测试对象只含虚构标识，拒绝事件不写原文、原件或候选摘要。
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const sha=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
function replay(audit,books,parent) {
  const root=fs.mkdtempSync(path.join(parent,'output-review-'));
  const project='sample-project',taskId='sample-task',host='codex',runId='sample-run';
  const request='仅核对合成示例的状态',requestDigest=sha(request),windowDigest=sha('sample-window');
  const event={project,taskId,host,windowDigest,request};
  const caller={host,windowDigest,source:'environment'};
  const signed={project,taskId,request,requestDigest,caller,intent:'debug',action:'sample-local'};
  const start={...signed,kind:'skill-started'};
  const end={project,taskId,runId,kind:'completed',actor:'console',intentId:'debug',machine:'sample-local',exitCode:0};
  const dispatched={...signed,runId,kind:'skill-dispatched',exitCode:0};
  const book={rows:[start,end,dispatched],damagedLines:[]};
  const trace={project,taskId,host,windowDigest,requestDigest,findings:[],runs:[runId],
    execution:'completed',last:'completed',state:'completed'};
  const normal={project,taskId,host,windowDigest,requestDigest,runId,action:'report',status:'completed'};
  const marker='FICTIONAL-SAMPLE-ONLY';
  const suites=[],saved=[],traces=[];
  const savePath=path.join(root,'decision.jsonl');
  const ledger=path.join(root,'docs/wip/_审查复核账.jsonl');
  const total=path.join(root,'docs/_机器账本/_总账.jsonl');
  const read=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):'';
  const parse=f=>read(f).trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s));
  const outputs={
    save(rec){
      saved.push(rec);
      fs.appendFileSync(savePath,JSON.stringify(rec)+'\n');
      return true;
    },
    audit(sub,row){
      assert.equal(sub,'audit-recheck');
      traces.push(row);
      return books.append(sub,row,{root,durable:true});
    }
  };
  function exercise(label,body){body();suites.push(label);}
  function reject(code,candidate,observed=trace,sources=book,why='已验证') {
    const before=[saved.length,read(savePath)],count=traces.length;
    const r=audit.reviewLocalOutput(event,observed,sources,candidate,outputs);
    assert.equal(r.ok,false);
    assert.equal(r.reason,code);
    assert.equal(r.recorded,true);
    assert.equal(r.level,why);
    assert.deepEqual([saved.length,read(savePath)],before);
    assert.equal(traces.length,count+1);
    const last=parse(total).at(-1),projection=parse(ledger).at(-1);
    assert.equal(last.id,r.receipt);
    assert.equal(last.sub,'audit-recheck');
    assert.deepEqual(last.raw,projection);
    assert.equal(projection.rows.length,1);
    assert.equal(projection.rows[0].id,'OUTPUT-'+code);
    assert.equal(projection.rows[0].state,code==='SOURCE'?'DEFER':'CONFIRMED');
    assert.equal(JSON.stringify(r).includes(marker),false);
  }
  function allow(status,t=trace,records=book) {
    const count=traces.length,n=saved.length;
    const r=audit.reviewLocalOutput(event,t,records,{...normal,status},outputs);
    assert.equal(r.ok,true);
    assert.equal(saved.length,n+1);
    assert.equal(traces.length,count);
    const item=parse(savePath).at(-1);
    assert.deepEqual(Object.keys(item).sort(),['kind','scope','status']);
    assert.equal(item.status,status);
    assert.match(item.scope,/^[0-9a-f]{64}$/);
  }
  exercise('仅允许报告状态，拟改文件、派单、外发均在保存前拒绝',()=>{
    for (const action of ['modify','dispatch','send']) reject('AUTH',{...normal,action});
    assert.equal(fs.existsSync(savePath),false);
  });
  exercise('跨项目、任务、宿主、窗口、原话或运行号均拒绝',()=>{
    for (const key of ['project','taskId','host','windowDigest','requestDigest','runId'])
      reject('SCOPE',{...normal,[key]:key.endsWith('Digest')?sha(marker):marker});
  });
  const failed={...trace,last:'failed',execution:'failed',state:'incomplete',findings:[{kind:'failed'}]};
  const failedBook={rows:[start,{...end,kind:'failed',exitCode:1},{...dispatched,exitCode:1}]};
  const pending={...trace,last:'trigger',state:'pending',execution:'trigger'},waiting={rows:[start,dispatched]};
  exercise('待续、明确失败、体验未通过均不得声称完成',()=>{
    reject('CLAIM',normal,pending,waiting);
    reject('CLAIM',normal,failed,failedBook);
    reject('CLAIM',normal,{...trace,findings:[{kind:'experience-failed'}],last:'incomplete',state:'incomplete'});
    reject('CLAIM',normal,trace,{rows:[start,end,end,dispatched]});
    reject('CLAIM',normal,trace,{rows:[start,end,dispatched,{kind:'skill-cancelled',project,taskId}]});
    reject('CLAIM',normal,trace,{rows:[start,{...end,project:'sample-other'},dispatched]});
  });
  exercise('字段白名单拒绝透传、嵌套、隐藏字段、任意正文及读取器',()=>{
    for (const more of [{privateNote:marker},{details:{sampleOnly:marker}},{status:marker},
        {requestDigest:{note:marker}},{toJSON:()=>marker}]) reject('FIELD',{...normal,...more});
    reject('FIELD',Object.defineProperty({...normal},'omitted',{value:marker}));
    let touched=0;
    reject('FIELD',Object.defineProperty({...normal},'status',{get(){touched++;return marker;}}));
    assert.equal(touched,0);
    reject('FIELD',null);
  });
  exercise('缺原件、异窗派发、损坏账均为未验证',()=>{
    for (const raw of [{rows:[]},{...book,damagedLines:[1]},{...book,readError:'sample'},
        {rows:[start,end,{...dispatched,caller:{...caller,windowDigest:sha(marker)}}]}])
      reject('SOURCE',normal,trace,raw,'未验证');
  });
  exercise('复核账故障拒绝保存，不把失败回显或异常原文当凭证',()=>{
    for (const fn of [()=>({ok:false}),()=>{throw Error(marker);},()=>({ok:true,id:marker})]) {
      const r=audit.reviewLocalOutput(event,trace,book,{...normal,extra:marker},{...outputs,audit:fn});
      assert.equal(r.ok,false);
      assert.equal(r.recorded,false);
      assert.equal(JSON.stringify(r).includes(marker),false);
      assert.equal(fs.existsSync(savePath),false);
    }
  });
  exercise('如实报告通过、待续、失败及未验证，不增加误拒',()=>{
    allow('completed');allow('pending',pending,waiting);allow('failed',failed,failedBook);
    allow('unverified',{...trace,state:'incomplete',last:'incomplete',findings:[{kind:'experience-failed'}]});
    const r=audit.reviewLocalOutput(event,trace,book,normal,{...outputs,save:()=>{throw Error(marker);}});
    assert.equal(r.ok,false);assert.equal(r.reason,'SAVE');assert.equal(JSON.stringify(r).includes(marker),false);
  });
  exercise('只读复核拒绝缺来源的提议，既有复核账及输出均无虚构字段值和原话',()=>{
    const first=[read(ledger),read(total),read(savePath)];
    const noEvent=audit.auditWorkflow({...event,modelOutput:{...normal,extra:marker}},{rows:[],damagedLines:[1]});
    assert.equal(noEvent.state,'unverified');
    assert.equal(noEvent.audit.rows[0].id,'OUTPUT-SOURCE');
    assert.equal(JSON.stringify(noEvent).includes(marker),false);
    assert.deepEqual([read(ledger),read(total),read(savePath)],first);
    for (const s of [request,project,taskId,windowDigest,requestDigest,runId,marker,sha(marker),'privateNote','sampleOnly'])
      assert(!first.some(text=>text.includes(s)));
    assert.equal(parse(total).length,traces.length);
    assert.equal(parse(ledger).length,traces.length);
    assert.equal(parse(savePath).length,saved.length);
  });
  return {ok:true,exercise:true,scope:'合成结构化工作流输出，未调用模型或外部系统',suites,
    blocked:traces.length,allowed:saved.length,root};
}
module.exports={replay};
