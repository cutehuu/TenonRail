'use strict';
// 只读所属项目点名的原生文件。账里只保留摘要、量值和计时口径。
const fs=require('node:fs'),path=require('node:path');
const same=require('node:util').isDeepStrictEqual;
const digest=(...xs)=>require('node:crypto').createHash('sha256').update(JSON.stringify(['workbuddy',...xs])).digest('hex');
const norm=f=>path.resolve(f).replace(/\\/g,'/').toLowerCase();
const count=n=>Number.isSafeInteger(n)&&n>=0;
function check(ok,why) { if(!ok) throw Error('WorkBuddy 用量缺证或冲突，'+why); }
function only(arr,why) { check(arr.length===1,why); return arr[0]; }
const flat=value=>typeof value==='string'?value:Array.isArray(value)?value.map(flat).join('\n'):value?.text||'';
function values(events){
  const messages=new Map(),seq=new Set();
  for(const e of events) {
    if(e.type!=='function_call' && !(e.type==='message' && e.role==='assistant')) continue;
    const {messageId,stepSeq,usage:u,rawUsage:r}=e.providerData;
    check(typeof messageId==='string' && messageId && count(stepSeq),'模型消息身份');
    const sample=messages.get(messageId)||{stepSeq};
    check(stepSeq===sample.stepSeq,'消息步骤变化');
    messages.set(messageId,sample);
    if(!u && !r) continue; // 一次回复可有多次工具调用，仅末条带读数。
    check(u && r && u.requests===1 && [u.inputTokens,u.outputTokens,u.totalTokens].every(count)
      && u.inputTokens+u.outputTokens===u.totalTokens && u.inputTokens===r.prompt_tokens
      && u.outputTokens===r.completion_tokens && u.totalTokens===r.total_tokens,'输入输出合计');
    const hit=r.prompt_cache_hit_tokens??r.prompt_tokens_details?.cached_tokens??u.inputTokensDetails?.[0]?.cached_tokens;
    const write=r.prompt_cache_write_tokens??r.cache_creation_input_tokens;
    const matches=(a,b)=>a==null||a===b;
    check((hit==null||count(hit)) && (write==null||count(write)) && (hit??0)+(write??0)<=u.inputTokens
      && matches(r.prompt_tokens_details?.cached_tokens,hit) && matches(u.inputTokensDetails?.[0]?.cached_tokens,hit)
      && (r.prompt_cache_miss_tokens==null || count(hit)&&count(r.prompt_cache_miss_tokens)&&hit+r.prompt_cache_miss_tokens===u.inputTokens),'缓存分项');
    check(r.credit==null || Number.isFinite(r.credit)&&r.credit>=0,'积分');
    const value={inputTokens:u.inputTokens,outputTokens:u.outputTokens,cacheReadTokens:hit??null,cacheWriteTokens:write??null,credits:r.credit??null};
    check(!sample.value||same(sample.value,value),'重复读数不同');
    sample.value=value;
  }
  for(const {stepSeq,value} of messages.values()){
    check(value && !seq.has(stepSeq),'缺失或重复步骤');
    seq.add(stepSeq);
  }
  const steps=[...seq].sort((a,b)=>a-b);
  check(steps.length && steps.at(-1)-steps[0]+1===steps.length,'步骤不连续');
  const sums={modelCalls:steps.length};
  for(const k of ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','credits']){
    const xs=[...messages.values()].map(s=>s.value[k]);
    const total=xs.includes(null)?null:xs.reduce((a,b)=>a+b,0);
    check(total==null || (k==='credits'?Number.isFinite(total):count(total)),'合计溢出');
    sums[k]=total===null?null:k==='credits'?Number(total.toPrecision(14)):total;
  }
  return sums;
}
function turn(events,sessionId,requestId,home){
  const items=events.filter(e=>e.providerData?.conversationRequestId===requestId);
  const a=items[0], b=items.at(-1);
  check(requestId && a && a.type==='message' && a.role==='user' && a.providerData.startsNewUserRequest===true
    && items.filter(e=>e.role==='user').length===1 && b.type==='message'&&b.role==='assistant'
    && b.status==='completed' && b.providerData.rawUsage && a.timestamp<b.timestamp,'未取得完整回合');
  check(items.every(e=>e.sessionId===sessionId && e.cwd && norm(e.cwd)===norm(home) && count(e.timestamp)
    && e.timestamp>=a.timestamp && e.timestamp<=b.timestamp && e.providerData.agent===a.providerData.agent),'项目、会话或子任务');
  const other=events.slice(events.indexOf(a),events.lastIndexOf(b)+1);
  check(!other.some(e=>['function_call','function_call_result','message'].includes(e.type)
    && e.providerData?.conversationRequestId!==requestId),'回合交叠或记录缺请求号');
  return {sampleId:digest(sessionId,requestId),sessionDigest:digest(sessionId),
    ...values(items),agentMs:b.timestamp-a.timestamp,timeBasis:'host-turn-span',costUsd:null};
}
function workbuddyResult(events,sessionId,home,task,book,root) {
  check(task && task.state==='completed' && task.exitCode===0 && /^console-\d+-[a-f0-9]+$/.test(task.runId),'派发终态');
  const start=only(book.filter(r=>r.runId===task.runId&&['dry','planned'].includes(r.kind)),'派发起点');
  const clue='[中控台] 执行结束 exit=0 runId='+task.runId;
  const result=only(events.filter(e=>e.type==='function_call_result' && e.name==='Bash'
    && flat(e.output).split(/\r?\n/).some(s=>s.trim()===clue)),'没有唯一中控回执');
  const requestId=result.providerData?.conversationRequestId;
  const items=events.filter(e=>e.providerData?.conversationRequestId===requestId);
  const call=only(items.filter(e=>e.type==='function_call'),'必须是该派发独占的工具调用');
  check(items.filter(e=>e.type==='function_call_result').length===1 && result.status==='completed'
    && call.name==='Bash' && call.callId && call.callId===result.callId
    && call.timestamp<=Date.parse(task.from) && Date.parse(task.at)<=result.timestamp,'工具身份或时间边界');
  let cmd;
  try {cmd=JSON.parse(call.arguments).command;} catch {throw Error('原生工具参数不完整');}
  check(typeof cmd==='string' && !/[;&|$<>\x60\r\n]/.test(cmd),'须直接执行一条中控命令');
  const args=cmd.trim().split(/\s+/);
  const unquote=s=>s?.replace(/^["'](.*)["']$/,'$1');
  const file=unquote(args[1]);
  check(/^node(?:\.exe)?$/i.test(args[0]) && file && norm(path.resolve(home,file))===norm(path.join(root,'scripts/tenonrail-console.cjs'))
    && unquote(args[2])===start.input && args.includes('--exec') && args.filter(x=>x.startsWith('--task-id=')).length===1
    && args.includes('--task-id='+task.taskId),'中控命令或任务号不符');
  check(!book.some(r=>r.runId!==task.runId && r.project===task.project && r.taskId
    && ['dry','planned'].includes(r.kind) && Date.parse(r.at)>=call.timestamp && Date.parse(r.at)<=result.timestamp),'同时有其他派发');
  const data=turn(events,sessionId,requestId,home);
  if(start.hostRequest)check(start.hostRequest===data.sampleId,'中控环境与会话不符');
  const out=flat(result.output);
  const test=args.includes('--self-check') && /^SELF-CHECK GREEN\r?$/m.test(out)?'clear':null;
  return {schema:1,scope:'dispatch-exclusive',provider:'workbuddy',project:task.project,taskId:task.taskId,
    runId:task.runId,...data,hostTest:test,toolMs:result.timestamp-call.timestamp};
}
function fromSession(session,task,book,root) {
  check(typeof session==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(session),'须指定会话标识');
  const paths=require('./tenonrail-paths.cjs'),home=paths.currentProject()?.projectHome;
  check(home && task && task.project===paths.currentProject().project,'派发项目未接管');
  const base=path.join(require('node:os').homedir(),'.workbuddy','projects');
  const dir=norm(home).replace(/[:\\/]+/g,'-');
  const file=path.join(base,dir,session+'.jsonl');
  const st=fs.lstatSync(file);
  check(st.isFile() && st.size<=64*1024*1024 && norm(fs.realpathSync(file))===norm(file),'会话文件类型、路径或大小不符');
  let events;
  try {events=fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s));}
  catch {throw Error('指定会话读取不完整');}
  return workbuddyResult(events,session,home,task,book,root);
}
function requestAnchor(env) {
  const session=env.CODEBUDDY_SESSION_ID,request=env.CODEBUDDY_CONVERSATION_REQUEST_ID;
  if(!session||!request||env.CODEX_THREAD_ID||env.CODEX_SESSION_ID) return {};
  return {hostRequest:digest(session,request)};
}
module.exports={fromSession,turn,workbuddyResult,requestAnchor};

function selfCheck(){
  const assert=require('node:assert/strict');
  const root=path.resolve(__dirname,'../..'),home=path.resolve(root,'example');
  const t={project:'p',taskId:'example-1',runId:'console-123-123abcde',state:'completed',exitCode:0,
    from:new Date(3).toISOString(),at:new Date(5).toISOString()};
  const book=[{...t,kind:'dry',input:'走链',at:t.from,hostRequest:digest('session','request')}];
  const base=(timestamp,type,extra={},more={})=>({sessionId:'session',cwd:home,timestamp,type,
    providerData:{conversationRequestId:'request',agent:'main',...more},...extra});
  const sample=i=>({stepSeq:i,messageId:'msg-'+i,usage:{requests:1,inputTokens:10,outputTokens:2,totalTokens:12},
    rawUsage:{prompt_tokens:10,completion_tokens:2,total_tokens:12,prompt_cache_hit_tokens:7,prompt_cache_miss_tokens:3,
      prompt_cache_write_tokens:1,credit:0}});
  const command='node '+path.join(root,'scripts/tenonrail-console.cjs')+' 走链 --exec --task-id=example-1 --self-check';
  const shared={callId:'a',name:'Bash'};
  const rows=[base(1,'message',{role:'user'},{startsNewUserRequest:true}),
    base(2,'function_call',{...shared,arguments:JSON.stringify({command})},sample(1)),
    base(6,'function_call_result',{...shared,status:'completed',output:'SELF-CHECK GREEN\n[中控台] 执行结束 exit=0 runId='+t.runId}),
    base(9,'message',{role:'assistant',status:'completed'},sample(2))];
  const run=(r=rows,b=book)=>workbuddyResult(r,'session',home,t,b,root);
  const x=run();
  assert.deepEqual([x.inputTokens,x.outputTokens,x.cacheReadTokens,x.cacheWriteTokens,x.agentMs,x.toolMs,x.credits,x.costUsd,x.hostTest],[20,4,14,2,8,4,0,null,'clear']);
  for(const change of [
    r=>r.pop(),r=>r.push(r.at(-1),r[2]),r=>r.splice(1,0,r[1]),r=>r[2].callId='wrong',r=>r[2].timestamp=4,
    r=>r[1].arguments=r[1].arguments.replace('example-1','example-2'),r=>r[1].cwd=root,r=>r[3].providerData.agent='other',
    r=>r[3].providerData.stepSeq=4,r=>r[3].providerData.rawUsage.prompt_cache_hit_tokens=12,r=>delete r[1].providerData.usage,
    r=>r[3].providerData.rawUsage.completion_tokens=0,r=>r[3].providerData.messageId='msg-1',r=>r[1].providerData.conversationRequestId='wrong'
  ]){const r=structuredClone(rows);change(r);assert.throws(()=>run(r));}
  assert.throws(()=>run(rows,[{...book[0],hostRequest:digest('other')}]));
  const empty=structuredClone(rows);delete empty[1].providerData.rawUsage.credit;
  assert.equal(run(empty).credits,null);
  assert.deepEqual(requestAnchor({CODEBUDDY_SESSION_ID:'session',CODEBUDDY_CONVERSATION_REQUEST_ID:'request'}),{hostRequest:x.sampleId});
  assert.deepEqual(requestAnchor({CODEBUDDY_SESSION_ID:'session'}),{});
  return {ok:true};
}
module.exports.selfCheck=selfCheck;
if(require.main===module) {
  if(process.argv.length===3&&process.argv[2]==='--self-check') console.log(JSON.stringify(selfCheck()));
  else console.log('用法 node scripts/lib/tenonrail-workbuddy-usage.cjs --self-check。导入走中控 账本馆 --exec task-usage --import-workbuddy=<会话号> --run=<派发> --task=<任务> --project=<项目> --scope=dispatch-exclusive');
}
