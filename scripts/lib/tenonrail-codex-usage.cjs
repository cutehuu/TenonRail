'use strict';
/** Codex 请求用量。只读本窗派发所对应的模型请求，不推断任务总用量或费用。
 * @partWhen 正式派发记录本窗请求位置，查任务时复核同一次工具返回和派发号
 * @partCaller scripts/lib/tenonrail-console-bus.cjs#anchor
 * @partCaller scripts/lib/tenonrail-task-readings.cjs#attach
 */
const fs=require('node:fs'),path=require('node:path');
const hash=x=>require('node:crypto').createHash('sha256').update(JSON.stringify(x)).digest('hex');
const count=n=>Number.isSafeInteger(n)&&n>=0;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const run=/^console-\d{13}-[a-f0-9]{12}$/;
const limit=128*1024;
function need(ok){if(!ok)throw Error('缺少同次请求证据');}

// 只按当前宿主的线程号定位，不接受来自派发账的会话号或路径。
function windowFile() {
  const env=process.env,id=env.CODEX_THREAD_ID;
  if(!id || !uuid.test(id) || (env.CODEX_SESSION_ID && env.CODEX_SESSION_ID!==id) ||
     env.CODEBUDDY_SESSION_ID || env.CURSOR_CONVERSATION_ID || env.WORKBUDDY_APP_VERSION)return;
  const root=path.join(require('node:os').homedir(),'.codex','sessions');
  for(const delta of [0,1000]) {
    const d=new Date(parseInt(id.replaceAll('-','').slice(0,12),16)+delta);
    const two=n=>String(n).padStart(2,'0');
    const day=[String(d.getFullYear()),two(d.getMonth()+1),two(d.getDate())];
    const stamp=day.join('-')+'T'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(two).join('-');
    const file=path.join(root,...day,'rollout-'+stamp+'-'+id+'.jsonl');
    if(!fs.existsSync(file))continue;
    need(!path.relative(file,fs.realpathSync.native(file)) && fs.lstatSync(file).isFile());
    return {file,id};
  }
}
function block(file,offset,sizeLimit=limit) {
  const fd=fs.openSync(file,'r');
  try {
    const size=fs.fstatSync(fd).size;
    const start=offset??Math.max(0,size-sizeLimit);
    need(count(start)&&start<size);
    const bytes=Buffer.alloc(Math.min(sizeLimit,size-start));
    need(fs.readSync(fd,bytes,0,bytes.length,start)===bytes.length);
    return {start,bytes};
  } finally {fs.closeSync(fd);}
}
function request(id,call,record) {
  const c=call.payload,p=record.payload,u=p.usage;
  need(call.type==='response_item' && c.type==='custom_tool_call' && c.name==='exec' &&
    typeof c.call_id==='string' && c.call_id.startsWith('call_') && count(call.ordinal) &&
    record.ordinal===call.ordinal+1 && record.type==='token_usage_record' &&
    p.thread_id===id && p.session_id===id && uuid.test(p.turn_id) &&
    c.internal_chat_message_metadata_passthrough?.turn_id===p.turn_id &&
    typeof p.response_id==='string' && p.response_id.startsWith('resp_') &&
    typeof p.model==='string' && /^[\w.-]{1,120}$/.test(p.model) &&
    Date.parse(call.timestamp)<=Date.parse(record.timestamp));
  need([u.input_tokens,u.output_tokens,u.total_tokens,u.cached_input_tokens,u.cache_write_input_tokens].every(count) &&
    u.total_tokens===u.input_tokens+u.output_tokens &&
    u.cached_input_tokens+u.cache_write_input_tokens<=u.input_tokens);
  return {provider:'codex',scope:'model-request',sampleId:hash(['codex',id,p.response_id]),
    model:p.model,inputTokens:u.input_tokens,outputTokens:u.output_tokens,tokens:u.total_tokens,
    cacheReadTokens:u.cached_input_tokens,cacheWriteTokens:u.cache_write_input_tokens};
}
function binding(key,call,record,value) {
  return hash([key.project,key.taskId,key.runId,call.payload.call_id,record.payload.turn_id,
    record.timestamp,record.ordinal,value]);
}
// 后台调用首次只返回编号。只保留仍打开的调用位置，最终须查到同一轮 wait 回执。
const turn=row=>row?.payload?.internal_chat_message_metadata_passthrough?.turn_id;
const cellOf=value=>typeof value==='string' && /^Script running with cell ID (g\d+:\d+)\r?\nWall time /.exec(value)?.[1];
// 空等待只有一段状态文字。有输出时宿主返回分块数组，运行号只从回执分块取。
const headerOf=value=>typeof value==='string'?value:value?.[0]?.text;
function waiting(row){
  const p=row.payload;
  if(row.type==='response_item' && p?.type==='function_call' && p.name==='wait'){
    try {return JSON.parse(p.arguments).cell_id;} catch {}
  }
}
function anchors(id,key,events,now) {
  const active=new Map(),pending=new Map();
  for(let i=0;i<events.length;i++){
    const {row,offset}=events[i],p=row.payload;
    if(row.type!=='response_item')continue;
    if(p.type==='custom_tool_call' && p.name==='exec'){
      const record=events[i+1]?.row;
      try {
        const sample=request(id,row,record);
        const age=now-Date.parse(record.timestamp);
        if(age>=0 && age<1800000)active.set(p.call_id,{offset,binding:binding(key,row,record,sample)});
      } catch {}
    }
    const cell=waiting(row);
    if(cell)pending.set(p.call_id,cell);
    if(p.type==='function_call_output' && pending.has(p.call_id) && !cellOf(headerOf(p.output))){
      for(const [k,v] of active)if(v.cell===pending.get(p.call_id))active.delete(k);
    }
    if(p.type==='custom_tool_call_output' && active.has(p.call_id)){
      const number=cellOf(p.output);
      if(number)active.get(p.call_id).cell=number;
      else active.delete(p.call_id);
    }
  }
  const last=events.at(-1)?.row,before=events.at(-2)?.row;
  const refs=[];
  for(const [k,v] of active){
    if(v.cell || (k===before?.payload?.call_id && last?.type==='token_usage_record' &&
        now-Date.parse(last.timestamp)<120000))refs.push(v);
  }
  if(!refs.length || refs.length>6)return {};
  const [first,...others]=refs.reverse();
  return {codexLaunch:{...first,window:hash(id),...(others.length?{others}:{})}};
}
function anchor(key) {
  try {
    if(!run.test(key.runId)||!key.project||!key.taskId||!process.env.CODEX_TOOL_CALL_ID)return {};
    const win=windowFile();
    if(!win)return {};
    const {bytes,start}=block(win.file,undefined,8*limit),events=[];
    let pos=start===0?0:bytes.indexOf(10)+1;
    for(let end;(end=bytes.indexOf(10,pos))>=0;pos=end+1){
      const line=bytes.toString('utf8',pos,end);
      if(!/"type":"(?:token_usage_record|response_item)"/.test(line))continue;
      if(!/"type":"(?:token_usage_record|(?:custom_tool|function)_call(?:_output)?)"/.test(line))continue;
      events.push({offset:start+pos,row:JSON.parse(line)});
    }
    return anchors(win.id,key,events,Date.now());
  } catch{return {};}
}

function finish(events,output,record,from,cell){
  need(cell && cellOf(output.payload.output)===cell);
  const chunks=[];
  let pending,at=output.ordinal;
  for(const row of events.slice(events.indexOf(output)+1)){
    need(row.ordinal===++at);
    const p=row.payload;
    if(waiting(row)===cell){
      need(!pending && turn(row)===record.payload.turn_id && p.call_id?.startsWith('call_'));
      pending=p.call_id;
    }
    if(!pending || row.type!=='response_item' || p.type!=='function_call_output' || p.call_id!==pending)continue;
    need(turn(row)===record.payload.turn_id);
    const header=headerOf(p.output);
    if(typeof p.output==='string'){
      need(cellOf(header)===cell);
      pending=null;
      continue;
    }
    need(Array.isArray(p.output));
    need(typeof header==='string');
    if(/^Script completed\r?\nWall time /.test(header)){
      need(Date.parse(from)<=Date.parse(row.timestamp));
      return chunks.concat(p.output);
    }
    need(cellOf(header)===cell);
    chunks.push(...p.output);
    pending=null;
  }
  throw Error('尚未收到同一后台调用的完成回执');
}

// 记录位置本身不证明调用归属。必须从同一工具返回中找回真实的运行号。
function confirm(id,events,key) {
  const [call,record]=events;
  const sample=request(id,call,record);
  need(key.codexLaunch.binding===binding(key,call,record,sample));
  let output;
  for(let i=2;i<events.length;i++){
    const row=events[i];
    need(row.ordinal===call.ordinal+i);
    if(row.type==='event_msg' && row.payload.type==='item_completed')continue;
    need(row.type==='response_item' && row.payload.type==='custom_tool_call_output');
    output=row;break;
  }
  need(output && output.payload.call_id===call.payload.call_id &&
    output.payload.internal_chat_message_metadata_passthrough?.turn_id===record.payload.turn_id &&
    Date.parse(record.timestamp)<=Date.parse(key.from));
  const cell=key.codexLaunch.cell;
  if(!cell)need(Date.parse(key.from)<=Date.parse(output.timestamp));
  const chunks=cell?finish(events,output,record,key.from,cell):output.payload.output;
  need(Array.isArray(chunks));
  const ids=new Set();
  for(const chunk of chunks)if(typeof chunk?.text==='string')
    for(const m of chunk.text.matchAll(/\bconsole-\d{13}-[a-f0-9]{12}\b/g))ids.add(m[0]);
  need(ids.has(key.runId));
  return {sample,ids};
}
function returned(win,candidate) {
  const {bytes}=block(win.file,candidate.offset,candidate.cell?32*limit:limit);
  const events=[];
  let pending;
  for(let pos=0,end;(end=bytes.indexOf(10,pos))>=0;pos=end+1){
    const row=JSON.parse(bytes.toString('utf8',pos,end));
    events.push(row);
    if(!candidate.cell && events.length>2 && row.type!=='event_msg')break;
    if(candidate.cell && waiting(row)===candidate.cell)pending=row.payload.call_id;
    if(pending && row.type==='response_item' && row.payload.type==='function_call_output' &&
        row.payload.call_id===pending && /^Script completed\r?\nWall time /.test(row.payload.output?.[0]?.text))break;
  }
  return events;
}
function lookup(win,key,cache) {
  const ref=key.codexLaunch;
  need(win && ref.window===hash(win.id) && count(ref.offset) && run.test(key.runId));
  const found=[];
  const refs=[ref,...(ref.others||[])];
  need(refs.length<=6);
  for(const candidate of refs){
    try {
      need(count(candidate.offset));
      const position=JSON.stringify([candidate.offset,candidate.cell]);
      const events=cache.get(position)||returned(win,candidate);
      if(cache.size>=4)cache.clear();
      cache.set(position,events);
      found.push({...confirm(win.id,events,{...key,codexLaunch:candidate}),offset:candidate.offset});
    } catch {}
  }
  need(found.length===1);
  return found[0];
}

// 一张用户单以宿主的根回合为界。只按已核实的工具调用定位，不按时间段猜测。
// 从受理位置向两侧按块找边界，不读整窗，不输出用户原话或工具内容。
function* orderLines(file,offset,backwards) {
  const size=fs.statSync(file).size;
  let pos=offset,tail=Buffer.alloc(0);
  for(let i=0;i<256 && (backwards?pos>0:pos<size);i++){
    const start=backwards?Math.max(0,pos-limit):pos;
    const {bytes}=block(file,start,backwards?pos-start:Math.min(limit,size-pos));
    pos=backwards?start:start+bytes.length;
    const b=Buffer.concat(backwards?[bytes,tail]:[tail,bytes]);
    if(backwards){
      let end=b.length;
      while(end>0){
        const prev=b.lastIndexOf(10,end-1);
        if(prev<0)break;
        if(prev+1<end)yield JSON.parse(b.toString('utf8',prev+1,end));
        end=prev;
      }
      tail=b.subarray(0,end);
      if(!pos && tail.length)yield JSON.parse(tail.toString('utf8'));
    }else{
      let first=0;
      for(let end;(end=b.indexOf(10,first))>=0;first=end+1)
        if(end>first)yield JSON.parse(b.toString('utf8',first,end));
      tail=b.subarray(first);
    }
  }
}
function orderWindow(file,offset){
  const before=[];
  for(const row of orderLines(file,offset,true)){
    before.push(row);
    if(row.type==='event_msg' && row.payload.type==='task_started')break;
  }
  need(before.at(-1)?.payload.type==='task_started');
  const events=before.reverse();
  for(const row of orderLines(file,offset,false)){
    events.push(row);
    if(row.type==='event_msg' && ['task_complete','task_started','turn_aborted'].includes(row.payload.type))break;
  }
  return events;
}
// 自动续办沿用目标的根号，但用量从本回合重新累计。人工整单仍只接受根回合。
function turnRoot(start,control) {
  const {turn_id:key,root_turn_id:root,turn_attribution:a}=start;
  need(uuid.test(key) && uuid.test(root) && a?.turn_id===key && a.root_turn_id===root);
  const automatic=control && a.turn_trigger==='goal';
  if(root===key)need(a.parent_turn_id===null && (a.turn_trigger==='composer'||automatic));
  else need(automatic && uuid.test(a.parent_turn_id) && a.parent_turn_id!==key && a.initiating_agent_path==null);
  return root;
}
function verifiedTurn(id,events,source,totals=false) {
  const first=events[0],last=events.at(-1),start=first.payload,end=last.payload;
  const key=start.turn_id,attr=start.turn_attribution;
  const closed=last.type==='event_msg' && end.type==='task_complete';
  need(first.type==='event_msg' && start.type==='task_started' && count(start.started_at));
  const root=turnRoot(start,!source);
  if(closed)need(end.turn_id===key && end.root_turn_id===root &&
    end.started_at===start.started_at && end.completed_at>=start.started_at);
  else need(totals && !source);
  const fields=['input_tokens','output_tokens','cached_input_tokens','cache_write_input_tokens','total_tokens'];
  const sums=Object.fromEntries(fields.map(k=>[k,0])),ids=new Set();
  let user=0,final=0,matched=false;
  for(const [i,row] of events.entries()){
    need(row.ordinal===first.ordinal+i);
    const p=row.payload;
    if(i>0 && (!closed || i<events.length-1) && row.type==='event_msg')
      need(!['task_started','task_complete','turn_aborted'].includes(p.type));
    if(row.type==='response_item' && p.type==='message'){
      if(p.role==='user'){
        const meta=p.internal_chat_message_metadata_passthrough;
        const origin=meta?.content_item_metadata?.[0]?.provenance;
        // 宿主有时先以 user 角色发送环境更新。只辨认首条有宿主来源的单段环境记录，不按正文猜。
        const environment=i===1 && meta?.turn_id===key && p.content?.length===1 &&
          p.content[0].type==='input_text' && meta.content_item_kinds?.length===1 &&
          meta.content_item_kinds[0]==='environments.environment_context' &&
          meta.content_item_metadata?.length===1 && origin?.type==='harness' && origin.hook===false &&
          events[2]?.type==='world_state' && events[3]?.type==='turn_context' && events[3].payload.turn_id===key;
        if(!environment)user++;
      }
      if(p.role==='assistant' && p.phase==='final_answer'){
        need(p.content?.length===1 && !!end.last_agent_message && p.content[0].text===end.last_agent_message);
        final++;
      }
    }
    if(row.type!=='token_usage_record')continue;
    need(p.thread_id===id && p.session_id===id && p.turn_id===key && p.root_turn_id===root &&
      /^resp_[\w-]+$/.test(p.response_id) && !ids.has(p.response_id));
    ids.add(p.response_id);
    const u=p.usage;
    need(u.total_tokens===u.input_tokens+u.output_tokens && u.cached_input_tokens+u.cache_write_input_tokens<=u.input_tokens);
    for(const k of fields){
      need(count(u[k]));
      sums[k]+=u[k];
      need(count(sums[k]) && p.turn_token_usage?.[k]===sums[k]);
    }
    if(source && hash(['codex',id,p.response_id])===source.sampleId){
      need(request(id,events[i-1],row).sampleId===source.sampleId && u.input_tokens===source.inputTokens &&
        u.output_tokens===source.outputTokens && u.cached_input_tokens===source.cacheReadTokens &&
        u.cache_write_input_tokens===source.cacheWriteTokens);
      matched=true;
    }
  }
  if(totals){
    need(ids.size>0 && !source && (closed ? count(end.completed_at) && final===1 &&
      events.at(-3)?.type==='token_usage_record' && events.at(-4)?.payload?.phase==='final_answer' : final===0));
    return {scope:'codex-control',turnId:key,trigger:attr.turn_trigger,state:closed?'complete':'partial',
      startedAt:start.started_at,requests:ids.size,inputTokens:sums.input_tokens,cacheReadTokens:sums.cached_input_tokens,
      cacheWriteTokens:sums.cache_write_input_tokens,uncachedInputTokens:sums.input_tokens-sums.cached_input_tokens,
      outputTokens:sums.output_tokens,tokens:sums.total_tokens};
  }
  need(user>=1 && final===1 && events.at(-3)?.type==='token_usage_record' &&
    events.at(-4)?.payload?.phase==='final_answer');
  if(!source){
    need(count(end.completed_at));
    return {scope:'codex-control-v1',messages:user,seconds:end.completed_at-start.started_at};
  }
  need(matched && user===1);
  return {scope:'codex-turn',orderId:hash(['codex-turn',id,key]),requests:ids.size,
    inputTokens:sums.input_tokens,outputTokens:sums.output_tokens,cacheReadTokens:sums.cached_input_tokens,
    cacheWriteTokens:sums.cache_write_input_tokens,tokens:sums.total_tokens};
}
function totalOrder(id,events,source) {
  need(source?.sampleId);
  return verifiedTurn(id,events,source);
}

// 控制窗可包含追问和批准。按宿主本回合计数，不分摊到派发，不导出消息或工具正文。
function controlSnapshot(id,events) {
  const snapshot=verifiedTurn(id,events,null);
  const records=[],calls=new Map(),seen=new Set();
  for(let i=1;i<events.length;i++){
    const event=events[i],p=event.payload;
    if(event.type==='token_usage_record'){
      const a=events[i-1].payload,u=p.usage,t=p.turn_token_usage;
      const tool=['custom_tool_call','function_call'].includes(a.type);
      const kind=tool && ['exec','wait'].includes(a.name)?a.name:
        a.type==='message' && a.role==='assistant' && a.phase==='final_answer'?'final':'other';
      const row={key:hash([id,p.response_id]),ordinal:event.ordinal,kind,
        input:u.input_tokens,cache:u.cached_input_tokens,write:u.cache_write_input_tokens,
        output:u.output_tokens,total:u.total_tokens,
        cumulative:[t.input_tokens,t.cached_input_tokens,t.cache_write_input_tokens,t.output_tokens,t.total_tokens],
        chars:0,eligible:0,repeated:0,duplicates:0,warning:false};
      records.push(row);
      if(tool && a.call_id){need(!calls.has(a.call_id));calls.set(a.call_id,row);}
    }
    if(event.type!=='response_item' || !['custom_tool_call_output','function_call_output'].includes(p.type))continue;
    const row=calls.get(p.call_id);
    if(!row)continue;
    calls.delete(p.call_id);
    const text=typeof p.output==='string'?p.output:
      Array.isArray(p.output)?p.output.map(chunk=>typeof chunk?.text==='string'?chunk.text:'').join('\n'):'';
    row.chars=text.length;
    row.warning=/ParserError|SyntaxError|Script failed|is not recognized|Exception:|invalid arguments/i.test(text);
    const current=new Set();
    for(const raw of text.split(/[\r\n]+/)){
      const line=raw.trim();
      if(line.length<28)continue;
      row.eligible+=line.length;
      if(seen.has(line)){row.repeated+=line.length;row.duplicates++;}
      current.add(line);
    }
    for(const line of current)seen.add(line);
  }
  return {...snapshot,records};
}

// 开账只取本窗最新请求的身份。遇到终态立即停止，绝不借用上一轮。
function activeTurn() {
  const win=windowFile();
  if(!win)return;
  let latest;
  for(const row of orderLines(win.file,fs.statSync(win.file).size,true)){
    const p=row.payload;
    if(row.type==='event_msg' && ['task_complete','turn_aborted'].includes(p.type))return;
    if(row.type==='event_msg' && p.type==='task_started'){
      if(!latest)return;
      need(p.turn_id===latest.turn_id && turnRoot(p,true)===latest.root_turn_id);
      return latest.turn_id;
    }
    if(!latest && row.type==='token_usage_record'){
      need(p.thread_id===win.id && p.session_id===win.id && uuid.test(p.turn_id));
      if(p.turn_id===p.root_turn_id)return p.turn_id;
      latest=p;
    }
  }
}

function control(key,totals=false) {
  const win=windowFile();
  const live=key==='current';
  if(live){key=activeTurn();totals=true;}
  need(win && (key==='last' || uuid.test(key)));
  const events=[];
  for(const row of orderLines(win.file,fs.statSync(win.file).size,true)){
    if(!live && !events.length){
      if(row.type!=='event_msg' || !['task_complete','turn_aborted'].includes(row.payload.type))continue;
      if(key!=='last' && row.payload.turn_id!==key)continue;
      need(row.payload.type==='task_complete');
    }
    events.push(row);
    if(row.type==='event_msg' && row.payload.type==='task_started'){
      need(key==='last' || row.payload.turn_id===key);
      return totals?verifiedTurn(win.id,events.reverse(),null,true):controlSnapshot(win.id,events.reverse());
    }
  }
  throw Error('未找到本窗已完成的控制回合');
}

function order(row) {
  const win=windowFile();
  const {sample,offset}=lookup(win,row,new Map());
  return totalOrder(win.id,orderWindow(win.file,offset),sample);
}

function attach(rows,bands) {
  if(!rows.some(r=>r.codexLaunch))return;
  let win;
  try {win=windowFile();} catch {}
  const cache=new Map();
  return group(rows,bands,key=>lookup(win,key,cache));
}
function group(rows,bands,read) {
  const seen=new Map();
  let linked=0;
  for(const [i,row] of rows.entries()){
    if(!row.codexLaunch)continue;
    const band=bands[i];
    try {
      const {sample,ids}=read(row);
      const prior=seen.get(sample.sampleId);
      const item=prior||{...sample,shared:ids.size>1,runs:[]};
      item.runs.push(row.runId);
      seen.set(sample.sampleId,item);
      band.codexRequest={...sample,shared:item.shared};
      linked++;
    } catch {band.codexRequest={status:'unverified'};}
  }
  const requests=[...seen.values()];
  const sum=field=>{
    const n=requests.reduce((a,b)=>a+b[field],0);
    return requests.length && count(n)?n:null;
  };
  return {scope:'model-request',runs:rows.length,linked,distinct:requests.length,
    observed:{inputTokens:sum('inputTokens'),outputTokens:sum('outputTokens'),tokens:sum('tokens'),
      cacheReadTokens:sum('cacheReadTokens'),cacheWriteTokens:sum('cacheWriteTokens')},
    requests};
}

function selfCheck(){
  const id='01a00000-0000-7000-8000-000000000001',at='2026-01-02T03:04:05Z';
  const meta={turn_id:id},call={type:'response_item',ordinal:10,timestamp:at,payload:{
    type:'custom_tool_call',name:'exec',call_id:'call_demo',internal_chat_message_metadata_passthrough:meta}};
  const record={type:'token_usage_record',ordinal:11,timestamp:at,payload:{thread_id:id,session_id:id,turn_id:id,
    model:'example',response_id:'resp_demo',usage:{input_tokens:25,output_tokens:4,total_tokens:29,
      cached_input_tokens:20,cache_write_input_tokens:2},turn_token_usage:{total_tokens:90}}};
  const key={project:'example',taskId:'task',runId:'console-1234567890123-123456789abc',from:at};
  const pair={...key,runId:'console-1234567890124-123456789abc'};
  const output={type:'response_item',ordinal:12,timestamp:at,payload:{type:'custom_tool_call_output',call_id:'call_demo',
    internal_chat_message_metadata_passthrough:meta,output:[{text:key.runId+' '+pair.runId}]}};
  const events=[call,record,output],sample=request(id,call,record);
  for(const k of [key,pair])k.codexLaunch={binding:binding(k,call,record,sample)};
  const read=k=>confirm(id,events,k);
  const two=group([key,pair],[{},{}],read),one=group([key],[{}],read);
  const reject=change=>{const [r,k]=structuredClone([events,key]);change(r,k);try{confirm(id,r,k);return false;}catch{return true;}};
  const header='Script running with cell ID g2:617\nWall time 0.1 seconds\nOutput:\n';
  const deferred=[call,record,{...output,payload:{...output.payload,output:header}}];
  const launch=rows=>anchors(id,key,rows.map((row,i)=>({row,offset:i})),Date.parse(at));
  const linked={...key,...launch(deferred)};
  for(let i=0;i<2;i++){
    const call_id='call_wait'+i;
    deferred.push({...call,ordinal:13+i*3,payload:{...call.payload,type:'function_call',name:'wait',call_id,
      arguments:JSON.stringify({cell_id:'g2:617'})}},{...record,ordinal:14+i*3},
      {...output,ordinal:15+i*3,payload:{...output.payload,type:'function_call_output',call_id,
        output:[{text:i?'Script completed\nWall time 0.2 seconds\nOutput:\n':header},{text:i?pair.runId:key.runId}]}});
  }
  const badWait=change=>{const r=structuredClone(deferred);change(r);try{confirm(id,r,linked);return false;}catch{return true;}};
  const quiet=structuredClone(deferred);
  quiet[5].payload.output=header;
  const stillOpen=launch(quiet.slice(0,6));
  const resumed=confirm(id,quiet,{...pair,codexLaunch:{...stillOpen.codexLaunch,binding:pair.codexLaunch.binding}});
  const checks=[
    ['空等待保留原后台关联，缺运行号不从状态文字认领',stillOpen.codexLaunch?.cell==='g2:617' &&
      resumed.ids.size===1 && resumed.ids.has(pair.runId) && !launch(quiet).codexLaunch &&
      badWait(r=>r[5].payload.output=header+key.runId) && badWait(r=>r[5].payload.output=header.replace('617','170'))],
    ['后台分批回执按原请求合计，完成后不再挂到下一笔',confirm(id,deferred,linked).ids.size===2 && !launch(deferred).codexLaunch],
    ['缺终态、错后台编号、换调用、换轮次不计',badWait(r=>r.pop()) && badWait(r=>r[6].payload.arguments='{}') &&
      badWait(r=>r[8].payload.call_id='call_wrong') &&
      badWait(r=>r[8].payload.internal_chat_message_metadata_passthrough={turn_id:'other'})],
    ['只收本次请求，不用累计量，缓存不二加',one.observed.tokens===29 && one.observed.inputTokens===25 &&
      one.observed.cacheReadTokens===20 && one.observed.outputTokens===4],
    ['一请求两次派发只计一次，单查仍报共享',two.linked===2 && two.distinct===1 && two.observed.tokens===29 && one.requests[0].shared],
    ['错窗、错回合与错调用不能归账',reject(r=>r[1].payload.thread_id='else') && reject(r=>r[1].payload.turn_id='else') &&
      reject(r=>r[2].payload.call_id='call_other')],
    ['不许时间靠近就算本次',reject(r=>r[2].payload.output=[]) && reject(r=>r.pop()) && reject(r=>r[2].ordinal++)],
    ['同号替换任务或用量无效',reject((r,k)=>k.taskId='other') && reject(r=>r[1].payload.usage.total_tokens++)],
    ['不能用累计读数填补缺项',reject(r=>delete r[1].payload.usage)]
  ].map(([name,ok])=>({name,ok}));
  const start={turn_id:id,root_turn_id:id,started_at:1};
  const each={...record.payload,root_turn_id:id,turn_token_usage:record.payload.usage};
  const stream=[
    {type:'event_msg',payload:{...start,type:'task_started',turn_attribution:{...start,turn_trigger:'composer',parent_turn_id:null}}},
    {type:'response_item',payload:{type:'message',role:'user'}},call,{...record,payload:each},output,
    {type:'response_item',payload:{type:'message',role:'assistant',phase:'final_answer',content:[{text:'ok'}]}},
    {...record,payload:{...each,response_id:'resp_end',turn_token_usage:Object.fromEntries(
      Object.entries(each.usage).map(([k,v])=>[k,2*v]))}},
    {type:'event_msg',payload:{type:'token_count'}},
    {type:'event_msg',payload:{...start,type:'task_complete',completed_at:2,last_agent_message:'ok'}}
  ].map((row,i)=>({...row,ordinal:i+8}));
  const whole=totalOrder(id,stream,sample);
  const withContext=origin=>[stream[0],{type:'response_item',payload:{type:'message',role:'user',
    content:[{type:'input_text',text:'<environment_context/>'}],internal_chat_message_metadata_passthrough:{
      turn_id:id,content_item_kinds:['environments.environment_context'],content_item_metadata:[{provenance:{type:origin,hook:false}}]}}},
    {type:'world_state',payload:{}},{type:'turn_context',payload:{turn_id:id}},...stream.slice(1)]
    .map((row,i)=>({...row,ordinal:i+5}));
  const contextOrder=totalOrder(id,withContext('harness'),sample);
  let rejectUser=false;
  try {totalOrder(id,withContext('user'),sample);}catch{rejectUser=true;}
  checks.push({name:'首条宿主环境更新不算第二条指令，用户同文仍拒绝',ok:rejectUser &&
    contextOrder.orderId===whole.orderId && contextOrder.tokens===whole.tokens});
  const badOrder=change=>{const copy=structuredClone(stream);change(copy);
    try{totalOrder(id,copy,sample);return false;}catch{return true;}};
  checks.push({name:'一条用户指令按完整回合计一次，缺尾、重放、串窗、跳号、累计不符均拒绝',
    ok:whole.tokens===58 && whole.cacheReadTokens===40 && whole.requests===2 &&
    badOrder(c=>c.pop()) && badOrder(c=>c[6].payload.response_id='resp_demo') &&
    badOrder(c=>c[6].payload.thread_id='other') && badOrder(c=>c[4].ordinal++) &&
    badOrder(c=>c[6].payload.turn_token_usage.input_tokens++) &&
    badOrder(c=>c[4]=c[1]) && badOrder(c=>c[8].payload.type='turn_aborted')});
  const automatic=structuredClone(stream);
  automatic[0].payload.turn_attribution.turn_trigger='goal';
  const live=verifiedTurn(id,automatic.slice(0,5),null,true);
  const closed=verifiedTurn(id,automatic,null,true);
  const badLive=change=>{const partial=structuredClone(automatic.slice(0,5));change(partial);
    try{verifiedTurn(id,partial,null,true);return false;}catch{return true;}};
  checks.push({name:'控制回合收尾与终值分列，自动续行不冒充人工指令，拒绝错窗、截断和错累计',
    ok:live.state==='partial' && live.tokens===29 && live.uncachedInputTokens===5 &&
      closed.state==='complete' && closed.tokens===58 && closed.requests===2 && closed.turnId===live.turnId &&
      badLive(c=>c[3].payload.thread_id='other') && badLive(c=>c.shift()) &&
      badLive(c=>c[3].payload.turn_token_usage.total_tokens++) &&
      badLive(c=>c[4]={...c[4],type:'event_msg',payload:{type:'turn_aborted'}})});
  const child=structuredClone(automatic),root=id.slice(0,-1)+'2',parent=id.slice(0,-1)+'3';
  for(const i of [0,3,6,8])child[i].payload.root_turn_id=root;
  Object.assign(child[0].payload.turn_attribution,{root_turn_id:root,parent_turn_id:parent});
  const rejectChild=change=>{
    const c=structuredClone(child);change(c);
    try{verifiedTurn(id,c,null,true);return false;}catch{return true;}
  };
  let refused=false;
  try{totalOrder(id,child,sample);}catch{refused=true;}
  checks.push({name:'嵌套续办逐回合计数，拒绝串根、错回合、缺父和冒领人工整单',
    ok:refused && verifiedTurn(id,child.slice(0,5),null,true).turnId===id &&
      verifiedTurn(id,child,null,true).tokens===58 && controlSnapshot(id,child).records.length===2 &&
      rejectChild(c=>c[3].payload.root_turn_id=id) && rejectChild(c=>c[6].payload.turn_id=parent) &&
      rejectChild(c=>c[8].payload.root_turn_id=parent) && rejectChild(c=>c[0].payload.turn_attribution.parent_turn_id=null) &&
      rejectChild(c=>c[0].payload.turn_attribution.turn_trigger='composer')});
  const audit=controlSnapshot(id,withContext('user'));
  checks.push({name:'多指令只记控制回合，回读不暴露原话和回执，整单仍需派发凭据',
    ok:audit.messages===2 && audit.seconds===1 && audit.records.length===2 &&
      audit.records[0].chars===output.payload.output[0].text.length && audit.records.at(-1).kind==='final' &&
      !JSON.stringify(audit).includes(key.runId) && !JSON.stringify(audit).includes('environment_context') && rejectUser});
  return {checks,ok:checks.every(x=>x.ok)};
}
module.exports={control,activeTurn,anchor,attach,order,selfCheck};
if(require.main===module){
  if(process.argv.includes('--self-check')){
    const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;
  } else console.log('用法 --self-check。中控派发自动记录请求位置，直写任务读数按同次工具返回核对。');
}
