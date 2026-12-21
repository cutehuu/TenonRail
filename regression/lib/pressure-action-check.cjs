'use strict';
// 合成原单的本地动作测试。隔离目录之外没有提交、网络、通知动作。
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {advanceActions}=require('../../scripts/tenonrail-chain-run.cjs');
const order={project:'local',taskId:'trial',dispatch:'a',runId:'01',version:'1'};

async function check() {
  const temp=fs.realpathSync.native(require('node:os').tmpdir());
  const dir=fs.mkdtempSync(path.join(temp,'tr-action-check-'));
  const calls=[],records=new Map(),sequence=['commit','upload','notify'];
  let crash='upload',down=false,current=order;
  const steps=sequence.map(action=>({
    action,params:{resource:'one'},
    lookup:async()=>action==='upload' && down?{status:'unknown'}:
      records.has(action)?{status:'found',value:records.get(action)}:{status:'absent'},
    valid:(v,k)=>v.instance===k.id && v.hash===k.parameters,
    invoke:async k=>{
      calls.push(action);
      records.set(action,{instance:k.id,hash:k.parameters});
      if(action===crash)throw Error('response lost');
    }
  }));
  const run=()=>advanceActions({order,dir,steps,current:()=>current});
  await assert.rejects(run(),/response lost/);
  down=true;
  const pending=await run();
  assert.equal(pending.state,'pending');
  assert.equal(pending.next,'upload');
  down=false;
  crash='notify';
  await assert.rejects(run(),/response lost/);
  const closed=await run();
  assert.equal(closed.state,'complete');
  assert.deepEqual(closed.executed,[]);
  assert.deepEqual((await run()).executed,[]);
  current={...order,project:'another'};
  await assert.rejects(run(),/失效/);
  current=order;
  steps[1].params.resource='other';
  await assert.rejects(run(),/参数/);
  steps[1].params.resource='one';
  const keep=records.get('upload');
  records.delete('upload');
  assert.equal((await run()).state,'pending');
  records.set('upload',keep);
  assert.deepEqual(calls,sequence);
  const damaged=JSON.parse(fs.readFileSync(closed.file,'utf8'));
  damaged.completed.pop();
  fs.writeFileSync(closed.file,JSON.stringify(damaged));
  await assert.rejects(run(),/次序/);
  // 竞争方在前一次调用尚未返回时真实进入同一路径，不能再执行一次。
  const race=fs.mkdtempSync(path.join(temp,'tr-action-race-'));
  const entry={order,dir:race,current:()=>order};
  let parallel,stored,n=0;
  entry.steps=[{action:'accept',params:{receipt:'r'},
    lookup:()=>stored?{status:'found',value:stored}:{status:'absent'},
    valid:(v,k)=>v.id===k.id,
    invoke:async k=>{
      n++;
      if(n!==1)throw Error('duplicate');
      parallel=await advanceActions(entry);
      stored=k;
    }
  }];
  const first=await advanceActions(entry);
  assert.equal(first.state,'complete');
  assert.equal(parallel.state,'busy');
  assert.deepEqual((await advanceActions(entry)).executed,[]);
  assert.equal(n,1);
  return {calls,pending,closed,parallel,first};
}
module.exports={check};
