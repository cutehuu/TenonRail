'use strict';
// 同一个结果逐一投递到本地隔离账、通知和任务记录。无需宿主账号，不写真账。
const {join}=require('node:path');
const A=require('node:assert/strict');
const work=require('../../scripts/lib/tenonrail-work-report.cjs');
const view=require('../../scripts/lib/tenonrail-task-result.cjs');
const exit=require('../../scripts/lib/tenonrail-writer-exit.cjs');
const host=require('../../scripts/lib/tenonrail-host-notify.cjs');
const history=require('../../scripts/tenonrail-continue.cjs');

function receive(dir,phase,value) {
  const key=value.scope,output=[];
  const opts={file:join(dir,'work.jsonl')};
  const command=value.exitCode??(value.state==='failed'?1:0);
  const code=exit.outcomeCode(command,value,key);
  const machine=value.action==='commit'?'machine-edit':'synthetic';
  const form={machine,phase,...key,ok:value.state==='completed',taskResult:value,head:key.version};
  const first=work.end(form,opts);
  A(first.ok&&!first.skipped,first.why);
  const second=work.end(form,opts);
  A.deepEqual(second.row,first.row);
  A(second.skipped);
  A(!work.end({...form,ok:!form.ok},opts).ok);
  A(!work.end({...form,project:'another'},opts).ok);
  const saved=work.read(opts).filter(r=>r.phase===phase);
  A.equal(saved.length,1);
  A.deepEqual(saved[0].taskResult,value);
  const notice=host.resultNotice(value,key,line=>output.push(line));
  A.equal(output.length,1);
  A(output[0].includes(value.sha256));
  A.throws(()=>host.resultNotice({...value,state:'forged'},key,line=>output.push(line)));
  A.throws(()=>host.resultNotice(value,{...key,taskId:'foreign'},line=>output.push(line)));
  A.equal(output.length,1);
  const file=join(dir,phase+'.tasks');
  const event={...key,from:'中控',eventId:key.runId,kind:'result',text:notice.text,evidence:notice.digest,file};
  history.taskEvent(event);
  const {history:rows}=history.checkpointFor(event);
  A.equal(rows.length,1);
  A.equal(rows[0].text,view.describe(value,key));
  A.equal(rows[0].evidence,value.sha256);
  return {phase,notification:notice,code,work:saved[0].taskResult.sha256,history:rows[0].evidence};
}

function writerChecks(dir) {
  const key={project:'local',taskId:'writer-receipt',runId:'local-test'};
  const readings={sha:'abc123ef',impactChecks:1,remaining:1,latestTest:'red'};
  const value=view.writer(key,readings,3);
  const sample=receive(dir,'test-commit',value);
  A.equal(sample.code,3);
  A.equal(value.state,'failed');
  A.equal(value.parts[0].status,'passed');
  A.equal(value.parts[1].status,'failed');
  const record={...key,actor:'console',intentId:'machine',machine:'lib/tenonrail-machine-edit'};
  const start={...record,kind:'dry'};
  const row={...record,kind:'task-readings',machine:'tenonrail-machine-edit',readings,resultVersion:1,taskResult:value};
  const end={...record,kind:'failed',exitCode:3,resultDigest:value.sha256};
  const check=rows=>view.writerStatus(rows,key.runId);
  A.deepEqual(check([start,row,end]).taskResult,value);
  for(const rows of [[row,start,end],[start,end,row],[start,row,row,end],[start,end],[row,end],
    [start,{...row,project:'another'},end],[start,{...row,readings:{...readings,sha:'aabbccdd'}},end],
    [start,row,{...end,kind:'completed',exitCode:0}],[start,row,{...end,resultDigest:'other'}]])
    A.throws(()=>check(rows));
  return sample;
}
module.exports={receive,writerChecks};
