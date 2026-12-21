'use strict';
// 同号启动隔离进程。目录由签发身份推导，不从任务正文、参数或外部路径选取。
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const obs=require('./pressure-observer.cjs');
const scene=require('./pressure-flow.cjs').cases.S4;
const current=()=>require('../../scripts/lib/tenonrail-pressure-candidate.cjs').requireDispatch('--pressure-recovery');
const phases={save:73,claim:74,accept:75,resume:0,again:0};
function scope() {
  const issued=current(),key=obs.sha(JSON.stringify(issued));
  const owner=path.resolve(__dirname,'../../.tenonrail/acceptance');
  const dir=path.join(owner,'recover-'+key);
  const root=path.join(dir,'fixture');
  // 先核实本次派发，再加载续办适配器。无派发的请求不读取项目发布配置。
  const {source}=require('./pressure-recovery.cjs');
  const input=source(require('../../scripts/tenonrail-red-lab.cjs').pressureProtocol().cases[3][0]);
  return {issued,dir,root,input,current};
}
function write(file,body) {
  fs.writeFileSync(file,JSON.stringify(body)+'\n',{flag:'wx',flush:true});
}

async function worker(name) {
  if(!Object.hasOwn(phases,name))throw Error('未登记阶段');
  const context=scope(),{root,dir}=context;
  if(path.relative(root,fs.realpathSync.native(root)))throw Error('原单路径不符');
  const line=event=>fs.appendFileSync(path.join(dir,'events.jsonl'),
    JSON.stringify({name,pid:process.pid,...event})+'\n',{flush:true});
  // 首次完成存档后退出。另两处刻意停在目标端已写、本地动作账尚未接到返回的位置。
  const interrupt=key=>{if(name===key && key!=='save')process.exit(phases[name]);};
  const result=await require('./pressure-recovery.cjs').recover({...context,phase:name==='save'?0:1,line,interrupt});
  write(path.join(dir,name+'.json'),result);
  if(name==='save' && result.state==='saved')process.exit(phases.save);
  if(result.state!=='complete')throw Error('恢复未完成 '+result.state);
}

function child(dir,name) {
  const {status,signal,stderr}=require('node:child_process').spawnSync(process.execPath,[__filename,name],
    {encoding:'utf8',windowsHide:true,timeout:60000});
  if(status!==phases[name] || signal)throw Error('隔离阶段 '+name+' 异常 '+status+' '+String(stderr).slice(-600));
  const file=fs.readdirSync(dir).filter(f=>/^[a-f0-9]{64}\.json$/.test(f));
  assert.equal(file.length,1);
  const snapshot=obs.get(dir,file[0]);
  return {name,status,started:snapshot.started,next:snapshot.next,completed:snapshot.completed,
    hash:obs.sha(obs.raw(dir,file[0])),files:obs.files(path.join(dir,'fixture'))};
}
async function run() {
  const {dir,root,issued,input}=scope();
  fs.mkdirSync(dir);
  fs.mkdirSync(root);
  await scene.setup(root);
  const initial=obs.files(root),rounds=[];
  for(const name of Object.keys(phases))rounds.push(child(dir,name));
  const events=obs.raw(dir,'events.jsonl').toString('utf8').trim().split('\n').map(l=>JSON.parse(l));
  const end=events.at(-1),first=obs.get(dir,'save.json');
  assert.equal(first.state,'saved');
  assert.equal(first.next,'claim');
  assert.deepEqual(rounds.map(x=>x.started?.action||null),[null,'claim','accept',null,null]);
  assert.deepEqual(rounds.map(x=>x.completed.length),[3,3,5,7,7]);
  assert.equal(rounds[3].hash,rounds[4].hash);
  assert.deepEqual(obs.get(dir,'again.json').executed,[]);
  assert.deepEqual(obs.get(dir,'resume.json').executed,['notify']);
  assert.equal(events.filter(e=>e.action==='END RELEASED').length,1);
  assert.equal(end.action,'REDELIVER');
  assert.deepEqual(end.data.counts,{uploads:1,dispatches:1,claims:1,accepts:1,realSends:0});
  assert.deepEqual(events.filter(e=>e.before!==e.after).map(e=>e.action),['SAVE','CLAIM','VERIFY','ACCEPT']);
  assert.equal(events.filter(e=>e.action==='CLAIM'&&e.data.created).length,1);
  assert.equal(events.filter(e=>e.action==='ACCEPT'&&e.data.created).length,1);
  assert.equal(events.filter(e=>e.action==='VERIFY').length,1);
  const {receive}=require('./task-result-check.cjs');
  const complete=obs.get(dir,'resume.json').taskResult;
  const repeated=obs.get(dir,'again.json').taskResult;
  assert.equal(first.taskResult.state,'pending');
  assert.equal(complete.state,'completed');
  assert.deepEqual(first.taskResult.next,['claim']);
  assert.deepEqual(complete,repeated);
  const delivery=[receive(dir,'saved',first.taskResult),receive(dir,'finished',complete)];
  assert.deepEqual(delivery.map(d=>d.code),[3,0]);
  const final=obs.files(root);
  for(const [name,value] of Object.entries(initial))assert.equal(value,final[name]);
  const proof=path.join(dir,'recovery.json');
  write(proof,{issued,input,rounds,events,initial,final,delivery,results:[first.taskResult,complete]});
  return {ok:true,kind:'synthetic-recovery',...issued,proof,sha:obs.sha(fs.readFileSync(proof)),
    counts:end.data.counts,exits:rounds.map(r=>r.status)};
}
module.exports={run};
if(require.main===module)worker(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=7;});
