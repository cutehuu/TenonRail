#!/usr/bin/env node
'use strict';
/**
 * 宿主自适应通知处（2026-12-02 主人令）
 *
 * 主人裁决：「针对不同宿主设计不同通知能力——识别到 WorkBuddy 就用 WorkBuddy 自带通知，
 * 用 ChatGPT 就用 ChatGPT 通道」。本件是可复用的宿主识别 + 通道适配 + 送达回执落账。
 *
 * 用法：
 *   node scripts/lib/tenonrail-host-notify.cjs --detect              识别当前宿主与通道
 *   node scripts/lib/tenonrail-host-notify.cjs --plan                只报会走哪个通道、不写账
 *   node scripts/lib/tenonrail-host-notify.cjs --receipt=<runId> --host=<宿主> --channel=<通道> --by=<签收方> --digest=<通知原摘要>
 *                                                              落一条送达回执（agent 收到宿主通知后调）
 *   node scripts/lib/tenonrail-host-notify.cjs --self-check
 *
 * 边界：Codex 桌面通过原会话事件投递，排队、唤醒请求和回执分别记录，
 *       本件收到通知后落凭据。未知宿主降级为拉取式并如实标 notification=unknown，不假装送达。
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/** 宿主识别表：按 env 指纹判当前宿主。纯函数、可测。 */
const HOSTS = [
  { id: 'workbuddy', test: e => /workbuddy/i.test(e.CLIENT_INFO_PRODUCT_NAME || '') || !!e.WORKBUDDY_APP_VERSION,
    channel: 'workbuddy-native', note: 'WorkBuddy 原生后台任务完成通知（task-notification）' },
  { id: 'codex', test: e => /codex/i.test(e.CLIENT_INFO_PRODUCT_NAME || '') || !!e.CODEX_SESSION_ID || !!(e.CODEX_THREAD_ID && e.CODEX_APP_RUNTIME_CLI_PATH),
    channel: 'codex-native', note: 'Codex 原生通知' },
  { id: 'chatgpt', test: e => /chatgpt/i.test(e.CLIENT_INFO_PRODUCT_NAME || '') || !!e.CHATGPT_SESSION_ID,
    channel: 'chatgpt-native', note: 'ChatGPT 通道' },
  { id: 'dsh', test: e => !!e.DSH_HOME || !!e.DSH_SESSION_ID || !!e.DSH_PROFILE,
    channel: 'dsh-native', note: 'DeepSeek Harness 会话' },
  { id: 'grok-build', test: e => e.CURSOR_AGENT === '1' && /[\\/]\.grok[\\/]agent-host-daemon[\\/]/i.test(String(e.CURSOR_AGENT_STORE_FILES_DIR || '')),
    channel: 'grok-native', note: 'Grok Build' },
  { id: 'cli', test: e => !e.CLIENT_INFO_PRODUCT_NAME && !e.WORKBUDDY_APP_VERSION,
    channel: 'pull-only', note: '无宿主通知能力，降级为按任务号拉取' }
];

function detectHost(env) {
  const e = env || process.env;
  const found = HOSTS.filter(h => { try { return h.test(e); } catch (_) { return false; } })[0]
    || { id: 'unknown', channel: 'unknown', note: '未识别宿主，不假装送达' };
  /* 2026-12-05 主人令：对话账要按软件+窗口分册。会话 ID 从各宿主 env 取，取不到就是空，
     绝不编造；窗口身份是"有没有"，不是"必须"。detectHost 只附字段，不改原有 id/channel。 */
  const sid = String((found.id==='grok-build' && e.CURSOR_CONVERSATION_ID)
    || e.CODEBUDDY_SESSION_ID || e.CLAUDE_SESSION_ID || e.CODEX_SESSION_ID
    || (found.id==='codex' && e.CODEX_THREAD_ID) || e.CHATGPT_SESSION_ID || e.CURSOR_SESSION_ID || e.DSH_SESSION_ID || '').trim();
  return Object.assign({}, found, { sessionId: sid });
}

function hostsReleaseJob(env = process.env) {
  if (env.TENONRAIL_RELEASE_HOST_JOB === '1') return true;
  if (env.TENONRAIL_RELEASE_HOST_JOB === '0') return false;
  const host = detectHost(env);
  if (host.id === 'grok-build') return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(host.sessionId);
  return host.id === 'codex' && !!env.CODEX_THREAD_ID && !!env.CODEX_APP_RUNTIME_CLI_PATH;
}


function grokNoticeFile(session, root) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(session || ''))) return '';
  return path.join(root || path.join(require('os').homedir(), '.grok', 'tenonrail-notify'), session + '.json');
}
function writeGrokNotice(session, payload, root) {
  const file = grokNoticeFile(session, root);
  if (!file || payload?.channel !== 'grok-native' || !/^[a-f0-9]{64}$/.test(payload.digest || '')
      || !/^console-\d+-[a-f0-9]{12}$/.test(payload.runId || '')) return '';
  const fs = require('fs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ runId: payload.runId, channel: payload.channel, digest: payload.digest }) + '\n', { mode: 0o600 });
  return file;
}
function clearGrokNotice(session, root) {
  const file = grokNoticeFile(session, root);
  if (file) require('fs').rmSync(file, { force: true });
}

// 只在宿主承接的作业已经输出终态时登记。写出不是送达，接收端仍须返回原摘要。
function publish(runId, env=process.env, write=console.log) {
  const {id:host,channel}=detectHost(env);
  if (!hostsReleaseJob(env) || ['pull-only','unknown'].includes(channel))
    return {ok:false,why:'无原生后台作业'};
  const bus=require('./tenonrail-console-bus.cjs');
  const status=bus.runStatus(runId);
  if (!status.digest || !status.lifecycle.some(row=>row.kind==='planned' && row.intentId==='release')
      || [status.dispatchProblems,status.archiveProblems].some(book=>book.readError || book.damagedLines.length))
    return {ok:false,why:'缺少原派发或终态'};
  if (bus.releaseCancelled(runId)) return {ok:false,why:'原任务已取消'};
  const digest=status.digest;
  const sent=bus.readRows().find(row=>row.kind==='notification-published' && row.actor==='tenonrail-host-notify'
    && row.runId===runId && row.host===host && row.channel===channel && row.digest===digest);
  if (host==='grok-build') writeGrokNotice(detectHost(env).sessionId, {runId, channel, digest});
  if (sent) return {ok:true,row:sent,reused:true};
  write('[宿主通知] runId='+runId+' host='+host+' channel='+channel+' digest='+digest);
  const row=bus.record({kind:'notification-published',actor:'tenonrail-host-notify',runId,host,channel,digest});
  return {ok:true,row,reused:false};
}

// 原发版派发只存会话指纹。续发时必须仍在同一窗口，绝不按最近窗口猜测。
function releaseThread(env=process.env) {
  const thread=env.CODEX_THREAD_ID;
  if (!hostsReleaseJob(env) || detectHost(env).id!=='codex' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(thread || '') ||
      !path.isAbsolute(env.CODEX_APP_RUNTIME_CLI_PATH || '') ||
      !/^codex(?:\.exe)?$/i.test(path.basename(env.CODEX_APP_RUNTIME_CLI_PATH))) return '';
  return require('node:crypto').createHash('sha256').update(thread).digest('hex');
}
function queueEvent(env,message,spawn) {
  const thread=env.CODEX_THREAD_ID;
  const clean={...process.env};
  for (const key of Object.keys(clean)) if (/^(TENONRAIL_|NODE_OPTIONS$|CODEX_REMOTE)/i.test(key)) delete clean[key];
  const r=spawn(env.CODEX_APP_RUNTIME_CLI_PATH,['queue','--thread',thread,'--message',message,'--resume'],
    {cwd:ROOT,encoding:'utf8',env:clean,windowsHide:true,timeout:20000,maxBuffer:65536});
  const output=String(r.stdout || '')+'\n'+String(r.stderr || '');
  const match=/Queued message ([\w-]+) for thread ([\w-]+)/i.exec(output);
  if (r.error || r.status==null) return {state:'unknown',reason:r.error?.code || 'interrupted'};
  if (r.status!==0) return {state:'failed',exitCode:r.status};
  if (!match || match[2]!==thread) return {state:'unknown',reason:'unconfirmed-output'};
  return {state:/warn|could not resume|failed to resume|active writer/i.test(output)
    ? 'queued-warning' : 'resume-requested',messageId:match[1]};
}

// 子进程只传原派发与退码。宿主进程重新取账，确认已输出才免去另一份排队消息。
// 通道确认不等同于结果签收。父进程失联时仍由守望按原来的窗口指纹投递。
function attachRelease(child,runId,report) {
  let handled=false;
  child.once('message',message=>{
    if (message?.kind!=='release-report' || message.runId!==runId || !child.connected) return;
    try {
      handled=report(message.code)===true;
      child.send({kind:'release-reported',runId,handled},()=>{});
    } catch { if (child.connected) child.disconnect(); }
  });
  return ()=>handled;
}

function returnRelease(runId,code,link=process) {
  if (!link.connected || !link.send) return false;
  return new Promise(resolve=>{
    const finish=value=>{
      clearTimeout(limit);
      link.removeListener('disconnect',lost);
      link.removeListener('message',answer);
      resolve(value);
    };
    const lost=()=>finish(false);
    const answer=row=>finish(row?.kind==='release-reported' && row.runId===runId && row.handled===true);
    const limit=setTimeout(lost,20000);
    link.once('disconnect',lost);
    link.once('message',answer);
    try { link.send({kind:'release-report',runId,code},e=>{if(e)lost();}); } catch { lost(); }
  });
}

// 归档核对是机器签收。宿主送达另记，不能从队列或归档成功推断人已经收到。
async function archiveReceipt(runId,project,roundId) {
  const bus=require('./tenonrail-console-bus.cjs');
  const status=bus.runStatus(runId);
  if (!status.archiveNotice || status.outcome?.project!==project ||
      status.archiveNotice.roundId!==roundId || status.receivers.length) return;
  return bus.acknowledge(runId,status.archiveNotice.digest,'release-archive');
}

// 守望子进程退出事件触发。先记唯一投递意图，意外中断不能再次投递或冒充签收。
async function wakeRelease(runId,env=process.env,testSpawn) {
  const fingerprint=releaseThread(env);
  const shadow=!!(process.env.TENONRAIL_CONSOLE_SHADOW_BOOK || env.TENONRAIL_CONSOLE_SHADOW_BOOK);
  if (!fingerprint || !/^console-\d+-[a-f0-9]{12}$/.test(runId) ||
      shadow!==!!testSpawn || env.TENONRAIL_SHIP_SNAPSHOT_ISO || process.env.TENONRAIL_SHIP_SNAPSHOT_ISO)
    return {state:'unavailable'};
  const bus=require('./tenonrail-console-bus.cjs');
  return require('./tenonrail-deploy-state.cjs').withProjectLock(ROOT,'notify:'+runId,()=>{
    const book=bus.inspect();
    if (book.readError || book.damagedLines.length) throw Error('派发账不完整');
    const rows=book.rows;
    const plan=rows.find(r=>r.runId===runId && r.kind==='planned' && r.intentId==='release');
    if (!plan || plan.releaseThread!==fingerprint || !/^[\w.-]{1,120}$/.test(plan.taskId || '')
        || !/^[\w.-]{1,80}$/.test(plan.project || '') || plan.project!==env.TENONRAIL_PROJECT)
      return {state:'unbound'};
    if (rows.some(r=>r.project===plan.project && r.taskId===plan.taskId && r.kind==='skill-cancelled'))
      return {state:'cancelled'};
    const order=bus.repairOrder(rows,plan.project,plan.taskId);
    const status=bus.runStatus(runId);
    const digest=status.digest;
    if (!digest && order?.runId!==runId) return {state:'inactive'};
    if (digest && (status.notificationState==='delivered' || status.receivers?.length)) return {state:'received'};
    if (status.archiveNotice) {
      return archiveReceipt(runId,plan.project,status.archiveNotice.roundId).then(()=>({state:'archived'}));
    }
    if (digest && !publish(runId,env).ok) return {state:'unpublished'};
    const event=digest ? 'result' : 'repair', key=digest || order.anchor;
    const prior=rows.findLast(r=>r.kind==='release-wake' && r.actor==='tenonrail-host-notify' &&
      r.runId===runId && r.event===event && r.key===key);
    if (prior) return {state:prior.state,reused:true};
    const identity={kind:'release-wake',actor:'tenonrail-host-notify',runId,event,key};
    // 不把工单说明、日志或其他可变代码拼进发给宿主的消息。
    const message='【鲁班锁发版守望】项目 '+plan.project+' 任务 '+plan.taskId+' 原派发 '+runId+
      '。请先查原任务状态。已处理、已取消或不匹配时不重复执行。'+(digest
      ? '终态摘要 '+digest+'。请核对原发布回执并签收、汇报结果，不重发。'
      : '进化机待修单 '+key+'。仅在原单仍有效时按已有授权接手，核验根因并按原单交件，由原派发复验续发。');
    if (bus.releaseCancelled(runId)) return {state:'cancelled'};
    if (!digest && bus.repairOrder(bus.readRows(),plan.project,plan.taskId)?.anchor!==key)
      return {state:'inactive'};
    bus.record({...identity,state:'sending'});
    const result=queueEvent(env,message,testSpawn || require('node:child_process').spawnSync);
    bus.record({...identity,...result});
    return result;
  });
}

// 本窗直接显示分项结论。打印不产生后台送达或用户签收记录。
function resultNotice(value,key,write=console.log) {
  const view=require('./tenonrail-task-result.cjs');
  const text=view.describe(value,key);
  write('[任务结果] '+text+' runId='+key.runId+' digest='+value.sha256);
  return {text,digest:value.sha256};
}

async function receipt(row,env=process.env) {
  if (!row || !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(String(row.runId || ''))) {
    return { ok: false, why: 'runId 无效' };
  }
  if (!String(row.host || '').trim() || !String(row.channel || '').trim() || !String(row.by || '').trim()) {
    return { ok: false, why: '回执须 host/channel/by 齐全' };
  }
  if (detectHost(env).id!==row.host || !/^[a-f0-9]{64}$/.test(row.digest || ''))
    return {ok:false,why:'签收须在原宿主提供收到的终态摘要'};
  if (!HOSTS.some(host=>host.id===row.host && host.channel===row.channel && host.channel!=='pull-only')) {
    return {ok:false,why:'送达回执必须绑定受支持的原生宿主通道'};
  }
  const bus=require('./tenonrail-console-bus.cjs');
  const lock=require('./tenonrail-deploy-state.cjs').withProjectLock;
  try {
    return await lock(ROOT,'notify:'+row.runId,async ()=>{
      const status=bus.runStatus(row.runId);
      if (!status.digest || [status.dispatchProblems,status.archiveProblems].some(book=>book.readError || book.damagedLines.length)) {
        return {ok:false,why:'任务终态缺失或来源账不完整，先核对任务'};
      }
      const publications=bus.readRows();
      const index=publications.findIndex(r=>r.kind==='notification-published' && r.actor==='tenonrail-host-notify'
        && r.runId===row.runId && r.host===row.host && r.channel===row.channel && r.digest===row.digest);
      const archived=status.archiveNotice?.digest===row.digest;
      if (index<0 || (!archived && status.digest!==row.digest) || bus.releaseCancelled(row.runId))
        return {ok:false,why:'未写出该宿主通知、任务已取消或回执已过期'};
      if (archived) {
        const plan=publications.find(r=>r.runId===row.runId && r.kind==='planned');
        if (row.host==='codex' && plan?.releaseThread && plan.releaseThread!==releaseThread(env))
          return {ok:false,why:'原会话不匹配'};
        await bus.acknowledge(row.runId,row.digest,row.host);
      }
      const prior=publications.slice(index+1).find(entry=>entry.kind==='notification-delivered'
        && entry.actor==='tenonrail-host-notify' && entry.runId===row.runId && entry.by
        && entry.host===row.host && entry.channel===row.channel && entry.digest===row.digest);
      if (prior) { if (row.host==='grok-build') clearGrokNotice(detectHost(env).sessionId); return {ok:true,row:prior,reused:true}; }
      const saved=bus.record({runId:row.runId,host:row.host,channel:row.channel,by:row.by,digest:row.digest,kind:'notification-delivered',actor:'tenonrail-host-notify'});
      if (row.host==='grok-build') clearGrokNotice(detectHost(env).sessionId);
      return {ok:true,row:saved,reused:false};
    });
  } catch (error) {
    return {ok:false,why:error.code==='EADDRINUSE' ? '同一任务终态正在签收' : error.message};
  }
}

async function selfCheck() {
  const t = [];
  const wb = detectHost({ CLIENT_INFO_PRODUCT_NAME: 'WorkBuddy', WORKBUDDY_APP_VERSION: '5.11.3' });
  t.push(['WorkBuddy 识别到原生通道', wb.id === 'workbuddy' && wb.channel === 'workbuddy-native']);
  const cg = detectHost({ CLIENT_INFO_PRODUCT_NAME: 'ChatGPT' });
  t.push(['ChatGPT 识别到自己的通道', cg.id === 'chatgpt' && cg.channel === 'chatgpt-native']);
  const dsh = detectHost({ DSH_HOME: 'C:\\Users\\x\\.dsh', DSH_SESSION_ID: 'session-X' });
  t.push(['DSH 识别到自己的通道与会话ID', dsh.id === 'dsh' && dsh.sessionId === 'session-X']);
  const cl = detectHost({});
  t.push(['无宿主降级拉取、不假装送达', cl.channel === 'pull-only']);
  const grok = detectHost({ CURSOR_AGENT: '1', CURSOR_CONVERSATION_ID: 'sess-g', CURSOR_AGENT_STORE_FILES_DIR: 'C:\\Users\\x\\.grok\\agent-host-daemon\\stores' });
  t.push(['Grok Build 只认本机代理仓，通道为会话钩子', grok.id === 'grok-build' && grok.channel === 'grok-native' && grok.note === 'Grok Build' && grok.sessionId === 'sess-g']);
  t.push(['代理窗有会话才承接发版通知', hostsReleaseJob({ CURSOR_AGENT:'1', CURSOR_CONVERSATION_ID:'a40efd29-d55c-4498-af50-86f2e03e4a76', CURSOR_AGENT_STORE_FILES_DIR:'C:\\Users\\x\\.grok\\agent-host-daemon\\stores' }) && !hostsReleaseJob({ CURSOR_AGENT:'1', CURSOR_AGENT_STORE_FILES_DIR:'C:\\Users\\x\\.grok\\agent-host-daemon\\stores' })]);
  t.push(['仅有 Cursor 代理标记不算 Grok Build', detectHost({ CURSOR_AGENT: '1' }).id !== 'grok-build']);
  t.push(['未识别宿主不恒判 workbuddy', detectHost({ CLIENT_INFO_PRODUCT_NAME: 'OtherIDE' }).id === 'unknown']);
  t.push(['会话ID从env取供分窗', detectHost({ CLIENT_INFO_PRODUCT_NAME: 'WorkBuddy', CODEBUDDY_SESSION_ID: 'sess-X' }).sessionId === 'sess-X']);
  const codex = {CODEX_SESSION_ID:'codex-session',CODEX_THREAD_ID:'codex-thread',CODEX_APP_RUNTIME_CLI_PATH:'local-app'};
  t.push(['Codex 桌面后台作业默认持有发版生命周期，无需提交者补参',hostsReleaseJob(codex)
    && !hostsReleaseJob({CODEX_SESSION_ID:'codex-cli'}) && !hostsReleaseJob({})]);
  t.push(['显式选择可覆盖宿主默认值',hostsReleaseJob({TENONRAIL_RELEASE_HOST_JOB:'1'})
    && !hostsReleaseJob({...codex,TENONRAIL_RELEASE_HOST_JOB:'0'})]);
  t.push(['无会话ID不编造', detectHost({ CLIENT_INFO_PRODUCT_NAME: 'WorkBuddy' }).sessionId === '']);
  t.push(['回执缺字段被拒', (await receipt({ runId: 'x', host: '' })).ok === false]);
  const fs=require('node:fs');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-native-notice-'));
  const before=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
  process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=path.join(dir,'console.jsonl');
  try {
    const bus=require('./tenonrail-console-bus.cjs'), runId='notify-fixture';
    const thread='00000000-0000-0000-0000-000000000001';
    const env={CODEX_THREAD_ID:thread,CODEX_APP_RUNTIME_CLI_PATH:path.resolve(dir,'codex.exe'),TENONRAIL_PROJECT:'fixture'};
    const id='console-123-123456abcdef',calls=[];
    const send=(exe,args,opts)=>{
      calls.push({exe,args,opts});
      return {status:0,stdout:'Queued message example for thread '+thread+'.',
        stderr:calls.length===1 ? 'Warning: message was queued, but could not resume thread' : ''};
    };
    const plan={runId:id,project:'fixture',taskId:'fixture-job',intentId:'release',input:'发版',releaseThread:releaseThread(env)};
    bus.record({...plan,kind:'planned'});
    bus.record({...plan,kind:'running'});
    const order={...plan,kind:'release-repair-assigned',actor:'tenonrail-evolution-machine',roundId:'round-1',
      anchor:'a'.repeat(64),snapshot:'a'.repeat(40),before:'b'.repeat(40),productHead:'c'.repeat(40),
      groups:[{step:'forbidden-log-data'}]};
    t.push(['无派单、影子账或错窗均不向真实宿主排队',
      (await wakeRelease(id,env,send)).state==='inactive' && (await wakeRelease(id,env)).state==='unavailable'
      && (await wakeRelease(id,{...env,CODEX_THREAD_ID:thread.replace(/1$/,'2')},send)).state==='unbound' && !calls.length]);
    const {EventEmitter}=require('node:events');
    const local=new EventEmitter(),worker=new EventEmitter();
    local.connected=worker.connected=true;
    local.send=r=>worker.emit('message',r);
    worker.send=r=>local.emit('message',r);
    let reports=0;
    const handled=attachRelease(local,id,code=>{reports++;return code===3;});
    t.push(['原窗直接接单只交接一次，未排队未冒领送达',
      await returnRelease(id,3,worker) && handled() && reports===1 && !calls.length]);
    worker.send=()=>worker.emit('disconnect');
    t.push(['原窗失联交还守望，不误报已送达',!await returnRelease(id,3,worker)]);
    bus.record(order);
    const queued=await wakeRelease(id,env,send);
    t.push(['待办只投原窗一次，退出零但唤醒警告绝不充当已接手',queued.state==='queued-warning'
      && (await wakeRelease(id,env,send)).reused && calls.length===1 && calls[0].args[2]===thread
      && calls[0].args.at(-1)==='--resume' && !calls[0].args.join(' ').includes('forbidden-log-data')
      && bus.repairOrder(bus.readRows(),plan.project,plan.taskId)?.anchor===order.anchor]);
    bus.record({...plan,kind:'completed',exitCode:0});
    const beforeWake=bus.runStatus(id).digest;
    const w=await wakeRelease(id,env,send);
    t.push(['终态另投一次，摘要稳定，实际签收前保持未送达',w.state==='resume-requested'
      && (await wakeRelease(id,env,send)).reused && calls.length===2 && calls[1].args[4].includes(beforeWake)
      && bus.runStatus(id).digest===beforeWake && bus.runStatus(id).notificationState==='published']);
    t.push(['队列失败、无凭据和超时不冒充唤醒成功',queueEvent(env,'test',()=>({status:1})).state==='failed'
      && queueEvent(env,'test',()=>({status:0})).state==='unknown'
      && queueEvent(env,'test',()=>({status:null})).state==='unknown']);
    const info={runId,host:'codex',channel:'codex-native',by:'fixture'};
    bus.record({kind:'planned',runId,intentId:'release',taskId:'fixture',project:'fixture'});
    const printed=[], emit=text=>printed.push(text);
    const desktop={CODEX_THREAD_ID:'thread',CODEX_APP_RUNTIME_CLI_PATH:'runtime'};
    t.push(['桌面宿主仅给线程时能认出原生后台',hostsReleaseJob(desktop) && detectHost(desktop).sessionId==='thread']);
    t.push(['后台在途时宿主不能签成已送达',!publish(runId,desktop,emit).ok && !(await receipt({...info,digest:'f'.repeat(64)},codex)).ok]);
    bus.record({kind:'failed',runId,intentId:'release',exitCode:7});
    const digest=bus.runStatus(runId).digest;
    t.push(['无发布凭据不得签收',!(await receipt({...info,digest},codex)).ok && !printed.length]);
    const posted=publish(runId,desktop,emit);
    t.push(['输出原摘要一次，缺真实签收仍未确认',posted.ok && publish(runId,desktop,emit).reused
      && printed.length===1 && printed[0].endsWith('digest='+digest) && bus.runStatus(runId).notificationState==='published'
      && bus.runStatus(runId).notification==='unknown' && !(await receipt(info,codex)).ok
      && !(await receipt({...info,digest},{})).ok && !(await receipt({...info,digest:'0'.repeat(64)},codex)).ok]);
    const first=await receipt({...info,digest},codex), again=await receipt({...info,digest},codex);
    t.push(['同摘要同宿主只保留一份送达回执',first.ok && again.reused
      && bus.readRows().filter(row=>row.runId===runId && row.kind==='notification-delivered').length===1
      && bus.runStatus(runId).notification==='codex-native']);
    const removed={...plan,taskId:'stopped',runId:'console-456-123456abcdef'};
    bus.record({...removed,kind:'planned'});
    bus.record({...removed,kind:'running'});
    bus.record({...order,...removed,kind:'release-repair-assigned'});
    bus.record({project:removed.project,taskId:removed.taskId,kind:'skill-cancelled'});
    const silent=await wakeRelease(removed.runId,env,send);
    bus.record({...removed,kind:'failed',exitCode:7});
    const ignored=await wakeRelease(removed.runId,env,send);
    t.push(['已取消的待修与迟到终态都不唤醒、不打印、不发凭据',
      silent.state==='cancelled' && ignored.state==='cancelled' && calls.length===2 &&
      !publish(removed.runId,env,emit).ok && printed.length===1 &&
      !bus.readRows().some(r=>r.runId===removed.runId && ['notification-published','release-wake'].includes(r.kind))]);
  } finally {
    if (before===undefined) delete process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
    else process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=before;
    fs.rmSync(dir,{recursive:true,force:true});
  }
  return { ok: t.every(x => x[1]), checks: t };
}

async function main() {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = await selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[宿主通知] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  if (a.indexOf('--detect') >= 0 || a.indexOf('--plan') >= 0) {
    const h = detectHost();
    console.log('宿主=' + h.id + ' 通道=' + h.channel + ' 说明=' + h.note);
    return;
  }
  const get = k => { const x = a.find(v => v.indexOf('--' + k + '=') === 0); return x ? x.slice(k.length + 3) : ''; };
  if (a.some(v => v.indexOf('--receipt=') === 0)) {
    const r = await receipt({ runId: get('receipt'), host: get('host'), channel: get('channel'), by: get('by'), digest:get('digest') });
    console.log(r.ok ? '[宿主通知] 回执已落账 ' + r.row.runId : '[宿主通知] 拒：' + r.why);
    process.exit(r.ok ? 0 : 2);
  }
  console.error('用法：--detect | --plan | --receipt=<runId> --host=<宿主> --channel=<通道> --by=<签收方> --digest=<通知原摘要> | --self-check');
  process.exit(2);
}

module.exports = { attachRelease, returnRelease, archiveReceipt, resultNotice, releaseThread, wakeRelease, detectHost: detectHost, hostsReleaseJob, publish, receipt: receipt, selfCheck: selfCheck, HOSTS: HOSTS, grokNoticeFile, writeGrokNotice, clearGrokNotice };
if (require.main === module) main().catch(error=>{console.error(error.message);process.exitCode=1;});
