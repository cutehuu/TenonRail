'use strict';
/** 鲁班锁 · 直写任务读数与宿主用量归账 */

const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const BOOK = 'docs/_机器账本/册/console-dispatch.jsonl';
const USAGE_FIELDS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'agentMs'];
const isRun = value => typeof value === 'string' && /^[A-Za-z0-9._-]{8,180}$/.test(value);

function summarizeEdit(result, verification, wallMs, root = ROOT) {
  const files = result.files || result.seal?.files || [];
  const sha = result.seal?.sha || '';
  let changes = null;
  if (/^[a-f0-9]{7,40}$/.test(sha)) {
    const diff = cp.spawnSync('git', ['diff-tree','--no-commit-id','--numstat','--no-renames','-r',sha],
      { cwd: root, encoding: 'utf8' });
    if (diff.status === 0) {
      const rows = diff.stdout.split(/\r?\n/).filter(Boolean).map(line => line.split('\t', 2));
      if (rows.length && rows.every(row => row.length === 2 && row.every(n => /^\d+$/.test(n)))) {
        changes = rows.reduce((sum, row) => ({ added: sum.added + Number(row[0]), removed: sum.removed + Number(row[1]) }),
          { added: 0, removed: 0 });
      }
    }
  }
  const verified = result.seal?.verify;
  const affected = result.brush?.ran;
  const reuse = result.seal?.reuse;
  return {
    ...(result.implementation ? {implementation:result.implementation} : {}),
    wallMs, sha: sha || null, paths: files.length, changes,
    directChecks: verified?.ran ?? null, impactChecks: affected ?? null,
    impactReruns: result.brush?.reran ?? null,
    ...(result.brush?.profile?.length ? {impactProfile:result.brush.profile} : {}),
    ...(verification?.attempts?.length ? {impactAttempts:verification.attempts} : {}),
    ...(verification?.status==='red' && verification.remaining>0 && result.brush?.recheckSuites?.length===verification.remaining
      ? {recheckSuites:result.brush.recheckSuites.slice(),remaining:verification.remaining} : {}),
    ...(verification?.status==='unverified' || verification?.attempts?.some(a=>a.kind==='broken'||a.kind==='missing')
      ? {impactIncomplete:true} : {}),
    reuse: reuse ?? null,
    latestTest: verification?.status==='unverified' ? 'missing' : ['red','clear'].includes(verification?.status) ? verification.status
      : verified?.ok === false ? 'red' : (verified?.ran > 0 ? 'clear' : 'missing'),
    host: { status: 'missing', inputTokens: null, outputTokens: null, cacheReadTokens: null,
      cacheWriteTokens: null, agentMs: null },
  };
}

function normalizeUsage(row, archived=false) {
  // 旧账只回读有效字段。新导入不接受声明范围，项目、任务和终态仍逐一核实。
  if (!archived && row && Object.hasOwn(row,'scope')) return null;
  if (!row || row.schema !== 1 || !isRun(row.runId) || !isRun(row.sampleId)
      || !['claude-code', 'codex','workbuddy','grok-build'].includes(row.provider)) return null;
  const values = {};
  for (const field of USAGE_FIELDS) {
    const value = row[field];
    if (value == null) { values[field] = null; continue; }
    if (!Number.isSafeInteger(value) || value < 0) return null;
    values[field] = value;
  }
  if (Object.values(values).every(v => v === null)) return null;
  const sample = { schema: 1, runId: row.runId, sampleId: row.sampleId, provider: row.provider, ...values };
  if(row.provider==='workbuddy'){
    const {credits,sessionDigest,timeBasis,toolMs,modelCalls,hostTest}=row;
    if(![row.sampleId,sessionDigest].every(s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s))
        || (credits!==null && !(Number.isFinite(credits)&&credits>=0)) || timeBasis!=='host-turn-span'
        || !Number.isSafeInteger(toolMs)||toolMs<0||values.agentMs==null||toolMs>values.agentMs
        || !Number.isSafeInteger(modelCalls)||modelCalls<1||![null,'clear'].includes(hostTest)) return null;
    Object.assign(sample,{credits,sessionDigest,timeBasis,toolMs,modelCalls,hostTest});
  }
  if (row.project===undefined && row.taskId===undefined && row.provider!=='workbuddy') return sample;
  if (![row.taskId,row.project].every(id=>
      typeof id==='string' && id.trim() && id.length<=200 && !/[\x00-\x1f]/.test(id))
      || values.inputTokens==null || values.outputTokens==null
      || (values.cacheReadTokens??0)+(values.cacheWriteTokens??0)>values.inputTokens
      || !Number.isSafeInteger(values.inputTokens+values.outputTokens)) return null;
  return {...sample,project:row.project,taskId:row.taskId};
}

function usageMatches(usage, task) {
  return !!usage.taskId && !!usage.project && (usage.runId===task.runId && usage.project===task.project && usage.taskId===task.taskId
    && ['completed','failed'].includes(task.state));
}

// 两份同源回执只能保留其中信息更全的一份，不拼接不同样本，也不覆盖零值。
function compareUsage(prior,next) {
  if (!prior || !next || ['project','taskId','runId','provider','sampleId'].some(k=>prior[k]!==next[k])) return 'conflict';
  let more=false, less=false;
  for (const key of [...USAGE_FIELDS,'credits','sessionDigest','timeBasis','toolMs','modelCalls','hostTest']) {
    if (prior[key]===next[key]) continue;
    if (prior[key]==null) more=true;
    else if (next[key]==null) less=true;
    else return 'conflict';
  }
  return more && less ? 'conflict' : more ? 'more' : less ? 'less' : 'equal';
}

function readBook(file, strict=false) {
  try {
    const text=fs.readFileSync(file,'utf8');
    if (strict && text && !text.endsWith('\n')) throw Error('运行账末尾未完成，保留原件');
    return text.split(/\r?\n/).filter(Boolean).map(line => {
      try { return JSON.parse(line); } catch (error) { if (strict) throw Error("运行账有损坏行，保留原件"); return null; }
    }).filter(Boolean);
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

// 只配对同一派发的唯一开始与结束。父进程、子过程各自保留时窗，不相加。
function inputPair(start) {
  if(!start.coldHot)return {};
  try {
    const sample=require('../tenonrail-band-coldhot.cjs').verified(start);
    if(sample)return {coldHot:sample};
  } catch {}
  return {coldHotIssue:'输入对照缺失或不一致'};
}
function dispatchSpans(rows) {
  const spans = new Map(), starts = new Map(), ends = new Map(), invalid = new Set();
  for (const row of rows) {
    if (!isRun(row.runId)) continue;
    const bucket = ['dry','planned'].includes(row.kind) ? starts :
      ['completed','failed','unconfirmed','denied'].includes(row.kind) ? ends : null;
    if (!bucket) continue;
    if (bucket.has(row.runId)) invalid.add(row.runId);
    bucket.set(row.runId,row);
  }
  for (const [id,a] of starts) {
    const b = ends.get(id);
    if (invalid.has(id) || !a.project || !a.taskId || a.project!==b?.project || a.taskId!==b.taskId
        || a.intentId!==b.intentId || !(['debug','draft','cut','chain','machine','release'].includes(a.intentId)
          || a.intentId==='part' && /^register-domain-book-[a-f0-9]{64}$/.test(a.taskId)
            && a.machine==='tenonrail-part-catalog' && b.machine===a.machine)
        || !(Date.parse(a.at)<=Date.parse(b.at))) continue;
    spans.set(id,{project:a.project,taskId:a.taskId,kind:a.intentId,runId:id,from:a.at,at:b.at,
      state:b.kind,exitCode:b.exitCode,dispatchMs:Date.parse(b.at)-Date.parse(a.at),
      ...inputPair(a),...(a.codexLaunch?{codexLaunch:a.codexLaunch}:{})});
  }
  return spans;
}

function projectRows(rows) {
  const tasks = new Map(), spans=dispatchSpans(rows), duplicate=new Set();
  for (const row of rows) {
    if (row.kind !== 'task-readings' || !isRun(row.runId) || !row.readings) continue;
    const span=spans.get(row.runId);
    if (tasks.has(row.runId)) { duplicate.add(row.runId); continue; }
    if (span && ((row.project && row.project!==span.project) || (row.taskId && row.taskId!==span.taskId)
        || (row.intentId && row.intentId!==span.kind))) continue;
    // 派发身份不允许由用量正文自报，只有配对的终态能核定归属。
    const {host,interval,legacyUsage,codexLaunch,coldHot,coldHotIssue,codexRequest,project,taskId,state,from,dispatchMs,runId,at,kind,path:ignored,...actual}=row.readings;
    tasks.set(row.runId,{...actual,runId:row.runId,at:row.at,path:row.path,kind:row.intentId||'machine',host:{status:'missing'}});
  }
  for(const id of duplicate) tasks.delete(id);
  for (const [id,span] of spans) {
    const prior = tasks.get(id);
    if (prior) Object.assign(prior,span,{host:{status:'missing'}});
    else tasks.set(id,{...span,wallMs:null,host:{status:'missing'}});
  }
  const seen = new Map(), legacy = new Set();
  for (const row of rows) {
    if (row.kind !== 'task-usage') continue;
    const usage = normalizeUsage(row.usage,true);
    const task = usage && tasks.get(usage.runId);
    if (!task || row.runId!==usage.runId || row.project && row.project!==task.project
        || row.taskId && row.taskId!==task.taskId) continue;
    // 缺项目及任务的旧记录仅作历史明细，不占用终态样本位。
    if (!usage.taskId) {
      const id=usage.provider+'/'+usage.sampleId;
      if (task.state && task.host.status==='missing' && !task.legacyUsage && !legacy.has(id)) { task.legacyUsage=usage; legacy.add(id); }
      continue;
    }
    if (!usageMatches(usage,task) || row.project!==task.project || row.taskId!==task.taskId
        || !(Date.parse(row.at)>=Date.parse(task.at))) continue;
    delete task.legacyUsage;
    const id=usage.provider+'/'+usage.sampleId, previous=seen.get(id);
    seen.set(id,task);
    if (previous && previous!==task) previous.host=task.host={status:'conflict'};
    if (task.host.status==='conflict') continue;
    if (task.host.status==='observed') {
      const match=compareUsage(normalizeUsage(task.host),usage);
      if (match==='conflict' || !require('node:util').isDeepStrictEqual(task.interval,row.interval)) {
        task.host={status:'conflict'};
        continue;
      }
      if (match!=='more') continue;
    }
    task.host = { status: 'observed', ...usage };
    if (row.interval) task.interval=row.interval;
  }
  return [...tasks.values()];
}

function tasks(root = ROOT, runId) {
  const rows = projectRows(readBook(path.join(root, BOOK)));
  return runId ? rows.filter(row => row.runId === runId) : rows;
}

function observed(row) {
  const h=row.host?.status==='observed' && normalizeUsage(row.host);
  return h && usageMatches(h,row) ? h : null;
}

// 各根的读数先按原始派发合并，再投影成展示行，防止丢掉缓存分项或前案。
function reconcileTask(a,b) {
  const eq=require('node:util').isDeepStrictEqual;
  const fail=()=>{throw Error('跨账派发读数冲突 '+a.runId);};
  if (a.from!==b.from || a.kind!==b.kind) fail();
  if (a.state!==b.state) {
    const index={planned:1,dry:1,running:2,completed:3,failed:3,denied:3,unconfirmed:3};
    const x=index[a.state],y=index[b.state];
    if (!a.from || !x || !y || x===y) fail();
    const [old,next]=x<y?[a,b]:[b,a];
    if (old.at!==old.from || old.host?.status==='observed'
        || ['wallMs','sha','latestTest','reuse','changes','claimsBytes','implementation'].some(k=>old[k]!=null && !eq(old[k],next[k]))) fail();
    return next;
  }
  const clean=({host,legacyUsage,interval,...rest})=>rest;
  if (!eq(clean(a),clean(b))) fail();
  const prior=observed(a), next=observed(b);
  if (!prior || !next) return next?b:a;
  const match=compareUsage(prior,next);
  if (match==='conflict' || !eq(a.interval,b.interval)) fail();
  return match==='more'?b:a;
}

// 不同账本各自都可能是一条合法的续次。合在一起时必须仍是同一条无分叉的链。
function verifyIntervals(roots) {
  const chains=new Map(), digest=v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
  for (const row of roots) {
    if (!row.interval || !observed(row)) continue;
    const {session,from,to}=row.interval;
    if (!digest(session) || !(from===null || digest(from)) || !digest(to) || row.host.provider!=='claude-code')
      throw Error('宿主用量区间无效');
    if (!chains.has(session)) chains.set(session,new Map());
    const links=chains.get(session);
    if (links.has(from)) throw Error('同会话累计区间重叠');
    links.set(from,to);
  }
  for (const links of chains.values()) {
    const ends=new Set(links.values()), starts=[...links.keys()].filter(k=>!ends.has(k));
    if (starts.length!==1 || ends.size!==links.size) throw Error('宿主累计区间不连续');
    let current=starts[0], count=0;
    while (links.has(current) && count<=links.size) {current=links.get(current); count++;}
    if (count!==links.size) throw Error('宿主累计区间无法完整复核');
  }
}

function uniqueTasks(rows,{project,taskId,runId}={}) {
  const found=new Map(), keys=new Map(), sessions=new Set();
  const keep=r=>(!project||r.project===project)&&(!taskId||r.taskId===taskId)&&(!runId||r.runId===runId);
  const key=r=>JSON.stringify([r.project??null,r.taskId??null,r.runId]);
  for(const row of rows) if (keep(row) && row.interval?.session) sessions.add(row.interval.session);
  for (const row of rows) {
    if (!keep(row) && !sessions.has(row.interval?.session)) continue;
    if (row.host?.status==='conflict') throw Error('同账派发读数冲突 '+row.runId);
    const id=key(row),old=found.get(id);
    found.set(id,old?reconcileTask(old,row):row);
    const host=observed(row);
    if (host) keys.set(host.provider+'/'+host.sampleId,id);
  }
  for (const row of rows) {
    const host=observed(row);
    if (!host) continue;
    const owner=keys.get(host.provider+'/'+host.sampleId);
    if (owner && owner!==key(row)) throw Error('同一宿主样本重复归属 '+host.sampleId);
  }
  verifyIntervals(found.values());
  const selected=[...found.values()].filter(keep);
  if (runId && selected.length>1) throw Error('该派发号无法唯一定位，请指明项目与任务');
  return selected;
}

function summarizeTasks(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.kind || 'machine';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  function stats(samples, get) {
    const observed = samples.map(get).filter(value => Number.isFinite(value)).sort((a, b) => a - b);
    const midpoint = Math.floor(observed.length / 2);
    const total = observed.reduce((sum,value)=>sum+value,0);
    return { observed: observed.length, missing: samples.length - observed.length,
      total: observed.length && Number.isFinite(total) && (!Number.isInteger(total) || Number.isSafeInteger(total)) ? total : null,
      median: !observed.length ? null : observed.length % 2 ? observed[midpoint] : (observed[midpoint - 1] + observed[midpoint]) / 2 };
  }
  return [...groups].map(([kind, samples]) => ({ kind, tasks: samples.length,
    ...(kind==='draft'||kind==='machine'?{
      inputPairs:{scope:'dispatch-input',coldMs:stats(samples,t=>t.coldHot?.coldMs),hotMs:stats(samples,t=>t.coldHot?.hotMs),
        latest:samples.filter(t=>t.coldHot).sort((a,b)=>a.coldHot.at.localeCompare(b.coldHot.at)).at(-1)?.coldHot??null,
        failed:samples.filter(t=>t.coldHotIssue).length}}:{}),
    requests:requestSummary(samples),
    elapsedMs: stats(samples, task => task.wallMs), claimsBytes: stats(samples, task => task.claimsBytes),
    directChecks: stats(samples, task => task.directChecks), impactChecks: stats(samples, task => task.impactChecks),
    reuse: stats(samples, task => task.reuse?.rate),
    workbuddyCredits: stats(samples, task => task.host?.credits),
    agentMs: stats(samples, task => task.host?.agentMs),
    verification: { clear: samples.filter(task => task.latestTest === 'clear').length,
      red: samples.filter(task => task.latestTest === 'red').length,
      missing: samples.filter(task => !['red', 'clear'].includes(task.latestTest)).length },
  }));
}

// 汇总只对已核实的请求去重。跨工种共享的同一次请求不能用两个工种的总数相加。
function requestSummary(samples) {
  const {codex}=taskBoard(samples);
  const {observed,linked=0,distinct=0,requests=[]}=codex||{};
  return {scope:'model-request',linked,distinct,missing:samples.length-linked,
    shared:requests.filter(r=>r.shared).length,observed:observed??null};
}
function requestText(q) {
  if(!q)return '';
  const n=k=>q.observed?.[k]??'缺证';
  return ' · Codex 发起请求 '+q.distinct+' 次，关联 '+q.linked+'/'+(q.linked+q.missing)+
    '，输入/输出 '+n('inputTokens')+'/'+n('outputTokens')+'，其中缓存读/写 '+n('cacheReadTokens')+'/'+n('cacheWriteTokens')+
    '，共享 '+q.shared+' 次，不跨工种相加';
}
// 只保留累计量与样本身份的摘要，不保存宿主原文及会话名称。
function usageInterval(source, prior) {
  const sha=v=>require('node:crypto').createHash('sha256').update(JSON.stringify(v)).digest('hex');
  const end=r=>sha([r.uuid,r.usage.input_tokens,r.usage.output_tokens,r.usage.cache_read_input_tokens,
    r.usage.cache_creation_input_tokens]);
  return {session:sha(source.session_id),from:prior?end(prior):null,to:end(source)};
}

function intervalError(book, usage, interval) {
  if (!interval) return null;
  let previous=null;
  for (const row of book) {
    if (row.kind!=='task-usage' || row.usage?.provider!=='claude-code' || !row.interval) continue;
    const saved=row.interval;
    if (row.usage.sampleId===usage.sampleId) {
      return saved.session===interval.session && saved.from===interval.from && saved.to===interval.to
        ? null : 'different-session-or-counters';
    }
    if (saved.session===interval.session) previous=saved;
  }
  return previous && previous.to!==interval.from ? 'discontinuous-session-usage' : null;
}

function nativeUsageError(usage,native) {
  if (!['workbuddy','grok-build'].includes(usage?.provider)) return null;
  if (!native?.session || ['provider','project','taskId','runId'].some(key=>native[key]!==usage[key])) {
    return usage.provider+'-requires-native-session';
  }
  return null;
}

async function importUsageRows(text, root, interval, native) {
  const file = path.join(root, BOOK);
  const release = await require('./tenonrail-deploy-state.cjs').claimRelease(root, 'task-usage-import');
  try {
    for (const rel of ['docs','docs/_机器账本','docs/_机器账本/册',BOOK]) {
      const target=path.join(root,rel);
      const st=fs.lstatSync(target,{throwIfNoEntry:false});
      if (!st || (rel===BOOK ? !st.isFile() : !st.isDirectory()) || path.relative(target,fs.realpathSync(target))) {
        throw Error('[BLOCKED] 运行账必须是本项目内的现有普通文件');
      }
    }
    const project = require('./tenonrail-paths.cjs').currentProject()?.project;
    const book=readBook(file,true);
    const rows = projectRows(book);
    const byRun = new Map(rows.map(row => [row.runId, row]));
    if(native){
      const task=byRun.get(native.runId);
      if(!task || task.project!==project || project!==native.project || task.taskId!==native.taskId)
        throw Error('宿主会话的任务、项目和派发必须与原任务一致');
      const usage=native.provider==='grok-build'
        ? require('./tenonrail-grok-build.cjs').fromSession(native.session,task,book,root)
        : require('./tenonrail-workbuddy-usage.cjs').fromSession(native.session,task,book,root);
      text=JSON.stringify(usage);
    }
    const used = new Map();
    for (const row of book) {
      const sample=row.kind==='task-usage' && normalizeUsage(row.usage,true);
      if (sample?.taskId) used.set(sample.provider+'/'+sample.sampleId,row.runId);
    }
    const outcome = { imported: 0, reused: 0, rejected: [] };
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (!line.trim()) continue;
      let usage;
      try { usage = normalizeUsage(JSON.parse(line)); } catch (_) { /* report the line number below */ }
      const nativeError=nativeUsageError(usage,native);
      if(nativeError){
        outcome.rejected.push({line:index+1,reason:nativeError});continue;
      }
      const task = usage && byRun.get(usage.runId);
      if (!task || !project || task.project!==project) { outcome.rejected.push({ line: index + 1, reason: 'invalid-or-unknown-run' }); continue; }
      if (!usageMatches(usage,task) || !(Date.parse(task.at)<=Date.now())) { outcome.rejected.push({line:index+1,reason:'wrong-dispatch-owner'}); continue; }
      if (task.host?.status==='conflict') { outcome.rejected.push({line:index+1,reason:'conflicting-final-reading'}); continue; }
      const reason=intervalError(book,usage,interval);
      if (reason) { outcome.rejected.push({line:index+1,reason}); continue; }
      const id = usage.provider + '/' + usage.sampleId;
      if (task.host?.status === 'observed') {
        const match=compareUsage(normalizeUsage(task.host),usage);
        if (match==='conflict' || !require('node:util').isDeepStrictEqual(task.interval,interval)) {
          outcome.rejected.push({ line: index + 1, reason:'conflicting-final-reading' });
          continue;
        }
        if (match!=='more') { outcome.reused += 1; continue; }
      } else if (used.has(id)) { outcome.rejected.push({ line: index + 1, reason:'duplicate-host-sample' }); continue; }
      fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), runId: task.runId, project:task.project, taskId:task.taskId, kind: 'task-usage', usage, interval }) + '\n',
        { encoding: 'utf8', flush: true });
      used.set(id, task.runId);
      task.host = { status: 'observed', ...usage };
      outcome.imported += 1;
    }
    return outcome;
  } finally { await release(); }
}

const WB_USAGE='账本馆 --exec task-usage --import-workbuddy=<会话号> --run=<派发> --task=<任务> --project=<项目>。只接所属项目单次中控调用和唯一终态。计费单位为宿主积分，Agent 用时为该回合首尾事件之差，含工具。';
const CLAUDE_USAGE='账本馆 --exec task-usage --import-claude-result=<JSON> --run=<ID> --project=<项目> --task=<任务> 加 --fresh-session 或 --prior-result=<同会话前一份JSON>。缓存读写须有明确数值。';

function claudeResult(source, runId, opts = {}) {
  const read = value => value?.type === 'result' && isRun(value.uuid) && isRun(value.session_id);
  const prior = opts.prior;
  if (!read(source) || !isRun(runId) || (!!opts.fresh === !!prior)
      || (prior && (!read(prior) || prior.session_id !== source.session_id || prior.uuid === source.uuid))) {
    throw new Error('Claude Code 的用量须点名任务并提供首次运行声明或同会话的上一份结果');
  }
  const difference = (to, from) => {
    if (to == null || (prior && from == null)) return null;
    if (!Number.isFinite(to) || to<0 || (prior && (!Number.isFinite(from) || from<0 || to<from))) {
      throw new Error('Claude Code 用量不是可比的累计数字');
    }
    return prior ? to - from : to;
  };
  const got = source.usage || {};
  const old = prior?.usage || {};
  const count = field => {
    const n=difference(got[field],old[field]);
    if (n!=null && (!Number.isSafeInteger(got[field]) || prior && !Number.isSafeInteger(old[field])))
      throw Error('Claude Code 的 token 必须是安全整数');
    return n;
  };
  const input=count('input_tokens'), cacheReadTokens=count('cache_read_input_tokens'), cacheWriteTokens=count('cache_creation_input_tokens');
  const sample = normalizeUsage({schema:1, runId, sampleId:source.uuid, provider:'claude-code',
    project:opts.project,taskId:opts.taskId,
    inputTokens:[input,cacheReadTokens,cacheWriteTokens].includes(null)?null:input+cacheReadTokens+cacheWriteTokens,
    outputTokens:count('output_tokens'),cacheReadTokens,cacheWriteTokens,
    agentMs:source.duration_ms});
  if (!sample?.taskId) throw new Error('Claude Code 没有可验证的用量数值');
  return sample;
}

async function importAuthorized(args, env) {
  const gate = require('./tenonrail-console-gate.cjs');
  const grant = gate.enterAction(ROOT,'lib/tenonrail-machine-books',args,env || {});
  if (!grant.ok) return {ok:false,why:'[BLOCKED] 宿主读数只能经所属项目账本馆导入'};
  const [,inputArg,...options]=args;
  if (args[0]!=='task-usage' || !inputArg) throw Error('须点名本次导入格式和实物');
  const inputPath = value => {
    if (!value || !value.trim() || /[\x00-\x1f]/.test(value)) throw Error('宿主读数文件路径不合法');
    const absolute=path.resolve(ROOT,value);
    const st=fs.statSync(absolute);
    if (!st.isFile() || st.size>16*1024*1024) throw Error('宿主读数须为不超过 16 MiB 的普通文件');
    return fs.readFileSync(absolute,'utf8').replace(/^\uFEFF/, '');
  };
  let text,interval,native;
  if (inputArg.startsWith('--import-task-usage=') && !options.length) {
    text=inputPath(inputArg.slice('--import-task-usage='.length));
  } else if(inputArg.startsWith('--import-grok-build=') || inputArg.startsWith('--import-workbuddy=')) {
    const grok=inputArg.startsWith('--import-grok-build=');
    const arg=key=>options.find(v=>v.startsWith('--'+key+'='))?.slice(key.length+3);
    native={provider:grok?'grok-build':'workbuddy',session:inputArg.slice(grok?'--import-grok-build='.length:'--import-workbuddy='.length),project:arg('project'),taskId:arg('task'),runId:arg('run')};
    if(options.length!==3 || !native.project || !native.taskId || !isRun(native.runId)) throw Error(WB_USAGE);
  } else if(inputArg.startsWith('--import-claude-result=')) {
    const arg=key=>options.find(v=>v.startsWith('--'+key+'='))?.slice(key.length+3);
    const fresh=options.includes('--fresh-session'), previous=arg('prior-result');
    if (options.length!==4 || fresh===!!previous || !arg('run') || !arg('project') || !arg('task')) throw Error(CLAUDE_USAGE);
    const prior=fresh?null:JSON.parse(inputPath(previous));
    const source=JSON.parse(inputPath(inputArg.slice('--import-claude-result='.length)));
    text=JSON.stringify(claudeResult(source,
      arg('run'),{fresh,prior,project:arg('project'),taskId:arg('task')}));
    interval=usageInterval(source,prior);
  } else {
    throw Error('用法为账本馆 --exec task-usage --import-task-usage=<JSONL>，或 '+CLAUDE_USAGE+' 代理窗用 --import-grok-build=<会话号>，参数与 WorkBuddy 相同。');
  }
  const result=await importUsageRows(text,fs.realpathSync(ROOT),interval,native);
  if(result.rejected.length)process.exitCode=2;
  return {runId:grant.runId,...result};
}

// 在 qa_local 当场提取，不从上一轮的同名快照报告补数。只记录本轮覆盖，不改变判绿口径。
function releaseCoverage(report, receiptId, head, productCommit, owner) {
  const plan = report?.selection;
  const sha = value => require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const valid = value => /^[a-f0-9]{40}$/.test(value || '');
  const {onlyKey} = require('../../regression/lib/suite-runner.cjs');
  const keys = list => list.map(onlyKey).sort();
  const begin = Date.parse(report?.startedAt), end = Date.parse(report?.at);
  if (!/^[a-f0-9]{32}$/.test(receiptId || '') || receiptId !== report?.releaseReceipt
      || report.tree !== 'snapshot' || report.railFilter !== 'ship' || report.executionProof !== 1
      || !valid(head) || !valid(productCommit) || report.head !== head || report.productCommit !== productCommit
      || plan?.head !== head || !(end >= begin) || !Number.isSafeInteger(report.total) || report.total <= 0
      || ![plan.names,plan.reuse,plan.skipped,report.executed,report.ranList,report.skippedBySnapshot,
        report.uncovered,report.fail,report.dupName,report.extra,report.incompleteChunks,report.diagnose,
        report.replayGroups].every(Array.isArray)) return null;
  const scheduled = keys(plan.names), reused = keys(plan.reuse), executed = keys(report.executed);
  const waived = keys(plan.skipped.map(r=>r?.name)), expected = [...scheduled,...reused,...waived].sort();
  if (expected.includes('') || new Set(expected).size !== expected.length || expected.length !== report.total
      || sha(waived)!==sha(keys(report.skippedBySnapshot))) return null;
  const combined = [...executed,...reused].sort(), failed = new Set(keys(report.fail));
  const missing = combined.filter(name=>{
    const p = report.greenReceipts?.[name];
    if (failed.has(name)) return false;
    if (!p || !valid(p.head) || !(Date.parse(p.startedAt)<=Date.parse(p.at))) return true;
    return reused.includes(name) ? Date.parse(p.at)>begin :
      p.head!==head || p.startedAt!==report.startedAt || p.at!==report.at;
  });
  const complete = !report.uncovered.length && !report.dupName.length && !report.extra.length
    && !report.incompleteChunks.length && !missing.length && sha(executed)===sha(scheduled)
    && sha(combined)===sha(keys(report.ranList)) && combined.length===report.ran
    && Number.isSafeInteger(report.pass) && report.pass>=0 && failed.size===report.fail.length
    && report.pass+failed.size===report.ran && [...failed].every(name=>executed.includes(name));
  const reportDigest=sha(report);
  return {receiptId,head,productCommit,rail:'ship',mode:plan.mode,reason:plan.reason,
    ...(report.firstEvidence?require('./tenonrail-suite-evidence.cjs').archive(report,owner,reportDigest):{}),
    startedAt:report.startedAt,at:report.at,wallMs:end-begin,total:report.total,
    executed:executed.length,reused:reused.length,waived,uncovered:report.uncovered.length,missingProofs:missing.length,
    failed:failed.size,complete,diagnostics:report.diagnose.length,replayGroups:report.replayGroups,
    scopeDigest:sha([expected,waived]),selectionDigest:sha([executed,reused,waived]),reportDigest};
}

// 只读归档。原派发号为键，不用时间近似匹配，不因后补计量改变已经签收的摘要。
function releaseReadings(id) {
  const bus = require('./tenonrail-console-bus.cjs');
  const home = require('./tenonrail-project-config.cjs').project();
  const project = home?.takenOver && home.project;
  const book = bus.inspect();
  const plans = book.rows.filter(r=>r.runId===id && bus.releaseLaunch(r));
  if (!project || !/^console-\d+-[a-f0-9]{12}$/.test(id) || book.readError || book.damagedLines.length
      || plans.length!==1 || plans[0].project!==project || !plans[0].taskId) throw Error('无法核实本项目原派发');
  const status = bus.runStatus(id);
  if (!status.digest || status.outcome?.taskId!==plans[0].taskId || status.outcome.project!==project
      || [status.dispatchProblems,status.archiveProblems].some(b=>b.readError || b.damagedLines.length)
      || !status.runs.length || status.runs.some(r=>!r.recordedInGit)) throw Error('发版终态或入库归档待核');
  const source = require('./tenonrail-project-git.cjs').gitAt(ROOT,['show','HEAD:docs/plan-exec/发布记录/deploy-runs.jsonl']);
  if (source.status!==0) throw Error('不能回读入库归档');
  const archive = source.stdout.split(/\r?\n/).filter(line=>line.includes(id)).map(line=>JSON.parse(line));
  const result=releaseProfile(book.rows,status,archive);
  result.performance=performanceReadings(result,archive,originalCut(result,status,book.rows));
  return result;
}

// 待完善清单中开测前约定的实单预算。派发至终态包含修复与等待，绝不把最后一个绿轮单拎出来。
function performanceReadings(report, archive, {productFiles, deliveredBy, cutCommit}) {
  const found = kind => report.stages.filter(t=>t.kind===kind);
  const cuts = found('cut').filter(t=>t.state==='completed' && t.exitCode===0);
  const chain = found('chain'), publish = found('release').filter(t=>t.runId===report.runId);
  const cut = cuts.length===1 ? cuts[0] : null, last = report.rounds.at(-1);
  const row = archive.find(r=>r.runId===last?.roundId);
  const shape = row?.steps?.map(s=>s.id).join(',');
  const route = 'preflight,ship_ready,qa_local,assert_oss_apk,publish_ota,deploy_pack,upload_fast,verify,prune_ota';
  const ms = (a,b) => {
    const n = Date.parse(b)-Date.parse(a);
    return Number.isSafeInteger(n) && n>=0 ? n : null;
  };
  const cutMs = ms(report.from,cut?.to), releaseMs = ms(publish[0]?.from,report.to);
  const cutBudgetMs = productFiles===1 ? 300000 : productFiles===2 ? 600000 : null;
  const releaseBudgetMs = shape===route ? 1800000 :
    shape===route.replace('qa_local,','qa_local,apk_build,apk_upload,') ? 2700000 : null;
  const inBudget = (n,limit) => n===null || limit===null ? null : n<=limit;
  const cutWithinBudget = inBudget(cutMs,cutBudgetMs), releaseWithinBudget = inBudget(releaseMs,releaseBudgetMs);
  const q=last?.coverage, identity=row?.shipIdentity, e=row?.effects;
  const shell=shape===route.replace('qa_local,','qa_local,apk_build,apk_upload,');
  const source=shell?e?.apk_upload:e?.assert_oss_apk;
  const apk=source?.receipt, upload=e?.upload_fast, ota=e?.publish_ota;
  const check=e?.verify?.receipt;
  const receiptsAgree=!!(last?.revision && row?.ok===true && [last.apkSha256,last.packageSha256].every(s=>/^[0-9a-f]{64}$/.test(s))
    && source?.phase==='confirmed' && e?.assert_oss_apk?.phase==='confirmed' && (shell || !e.apk_upload)
    && row.preset===shape && row.consoleRunId===report.runId && identity?.productHead===last.product && identity?.snapshotHead===last.machine
    && row.steps.every(s=>s.status==='ok') && e?.verify?.phase==='confirmed' && check?.checked===true
    && ota?.phase==='confirmed' && ota.receipt?.oss===true && upload?.phase==='confirmed'
    && upload.request?.sha256===last.packageSha256 && upload.receipt?.packageSha256===last.packageSha256
    && apk?.sha256===last.apkSha256 && check.apkSha256===last.apkSha256 && apk.bytes>0 && apk.bytes===check.apkBytes
    && [row.revision,identity.revision,identity.onlineRevision,identity.otaRevision,identity.nativeRevision,
      ota.request?.revision,ota.receipt.revision,upload.request.revision,upload.receipt.revision,check.revision].every(x=>x===last.revision));
  const bound=!!(row && row.taskId===report.taskId && row.project===report.project && row.consoleRunId===report.runId);
  const covered=!!(bound && q?.complete===true && q.head===last.machine && q.productCommit===last.product
    && q.rail==='ship' && /^[0-9a-f]{32}$/.test(q.receiptId)
    && [q.scopeDigest,q.selectionDigest,q.reportDigest].every(hash=>/^[0-9a-f]{64}$/.test(hash))
    && [q.total,q.executed,q.reused].every(Number.isSafeInteger)
    && Array.isArray(q.waived) && q.waived.every(n=>typeof n==='string' && n.length) && new Set(q.waived).size===q.waived.length
    && q.wallMs>0 && ms(q.startedAt,q.at)===q.wallMs && ms(publish[0]?.from,q.startedAt)!==null
    && ms(q.at,row.at)!==null && ms(row.at,report.to)!==null
    && q.failed===0 && q.uncovered===0 && q.missingProofs===0 && q.executed>0 && q.reused>=0
    && q.executed+q.reused+q.waived?.length===q.total);
  // 只描述可复核的单次直达样本。历史汇总不补逐套回执，监督施工及升级保留在原任务中。
  const earlier = [...found('debug'),...found('draft')];
  const deliveries = found('draft').filter(r=>r.runId===deliveredBy && r.state==='completed' && r.exitCode===0);
  const direct = report.state==='completed' && report.branch==='direct' && report.releaseDispatches===1
    && report.rounds.length===1 && publish.length===1 && chain.length===1 && chain[0].from===report.from
    && found('debug').length===2 && deliveries.length===1 && found('cut').length===1 && !!cut && !!cutCommit
    && report.stages.length===earlier.length+3
    && earlier.every(t=>ms(report.from,t.from)!==null && ms(t.from,t.to)!==null && ms(t.to,cut.from)!==null)
    && found('debug').every(t=>ms(t.from,deliveries[0].from)!==null) && ms(cut.from,cut.to)!==null
    && ms(cut.to,publish[0].from)!==null && ms(report.to,chain[0].to)!==null
    && report.stages.every(t=>t.state==='completed' && t.exitCode===0 || t.kind==='draft' && t.state==='waiting-literal')
    && !report.supervision.length && !report.verificationUpgrades.length && !report.unpaired.length
    && !report.openBindings.length;
  return {productFiles,cutMs,cutBudgetMs,cutWithinBudget,releaseMs,releaseBudgetMs,releaseWithinBudget,
    cutCommit,firstDispatchDirect:direct,receiptsAgree,archiveIdentity:bound,archivedCoverage:covered};
}

// 只认该任务已完成刀测的提交。升壳的版本提交不是本刀工作量，当前 HEAD 也不能替代原件。
function originalCut(report, status, rows) {
  const unknown={productFiles:null,cutCommit:null,deliveredBy:null};
  const {project,taskId}=report, home=require('./tenonrail-paths.cjs').projectHome();
  const cuts=report.stages.filter(t=>t.kind==='cut' && t.state==='completed' && t.exitCode===0);
  if (!home || cuts.length!==1) return unknown;
  const cut=cuts[0], first=report.rounds[0]?.product;
  const work=require('../tenonrail-continue.cjs').checkpointFor({project,taskId});
  if (work.readError || work.damagedLines.length || work.reportProblems.length) return unknown;
  const receipts=work.history.filter(r=>r.receipt?.state==='cut-verified' && r.taskId===taskId && r.project===project
    && r.receipt.taskId==='draft:'+r.receipt.draft
    && r.receipt.consoleRunId===cut.runId && r.at>=cut.from && r.at<=cut.to);
  if (receipts.length!==1) return unknown;
  const {commit,draft}=receipts[0].receipt;
  if (!draft || !/^[a-f0-9]{40}$/.test(commit || '') || (first!==commit && !(status.shellBumps?.length===1
    && status.shellBumps[0].fromProductHead===commit && status.shellBumps[0].productHead===first))) return unknown;
  const r=require('./tenonrail-project-git.cjs').gitAt(home,['diff-tree','--root','-r','--no-renames','--name-only','--no-commit-id','-z',commit]);
  if (r.status!==0 || !r.stdout.endsWith('\0')) return unknown;
  const plans=rows.filter(t=>t.kind==='draft-accepted' && t.project===project && t.taskId===taskId && t.plan===draft
    && t.at>=report.from && t.at<=cut.from);
  const tasks=report.stages.filter(t=>t.kind==='draft' && t.project===project && t.taskId===taskId);
  const deliveries=rows.filter(r=>r.kind==='task-readings' && r.actor==='console' && r.intentId==='draft'
    && r.path==='--deliver' && r.machine==='tenonrail-draft-machine' && r.readings?.exitCode===0
    && tasks.some(t=>r.runId===t.runId && r.at>=t.from && r.at<=t.to));
  return {productFiles:r.stdout.split('\0').filter(Boolean).length,cutCommit:commit,
    deliveredBy:plans.length===1 && deliveries.length===1 && plans[0].at<=deliveries[0].at ? deliveries[0].runId:null};
}

// 原诊断先入分册、旧投影中断时，中控会在交件启动后重送。双册没有原件仍保留缺证。
function restoredTicket(issue,begin,end,events,summons) {
  const {at,diagnosedAt,restoredFrom,...body}=issue;
  if (restoredFrom!=='evolution' || !(Date.parse(begin.at)<=Date.parse(diagnosedAt)
      && Date.parse(diagnosedAt)<=Date.parse(end.at)) || !body.fingerprint || !body.reason || !body.text) return false;
  const single=(set,id)=>set.filter(r=>r.runId===id && r.taskId===issue.taskId && r.project===issue.project
    && r.stage===issue.stage);
  const a=single(events,issue.runId),b=single(summons,issue.sourceRunId);
  return a.length===1 && b.length===1 && require('node:util').isDeepStrictEqual(a[0],
    {at:diagnosedAt,...body,type:'workflow-takeover'}) && b[0].at===diagnosedAt && b[0].source==='workflow'
    && b[0].owner===issue.owner && b[0].reason===issue.reason && b[0].summon===issue.text
    && b[0].receiver==='supervisor' && b[0].fingerprint===issue.fingerprint;
}
function restoredProof(issue,begin,end) {
  const books=require('./tenonrail-machine-books.cjs');
  const originals=sub=>books.bookFiles(sub).flatMap(f=>{
    const v=books.inspectRows(f);
    if (v.readError || v.damagedLines.length) throw Error('交接分册不可核验');
    return v.rows.filter(r=>r.sub===sub && r.raw).map(r=>r.raw);
  });
  try {return restoredTicket(issue,begin,end,originals('evolution'),originals('summon'));}
  catch {return false;}
}
// 只读原账已有的进化交接。监督修机即使后续复验失败也计入，不据此销原单。
// 截到当次终态所在的行，再核时间；事后补写的旧时间戳不能给历史任务认领施工。
// workflow-resume 由进化机核准提交后生成，读历史不拿今天的 HEAD 反推当时的修法。
function workflowSupervision(rows, indexed, parent, children, supervisors) {
  const owned=r=>r.project===parent.project && (r.taskId===parent.taskId || children.has(r.taskId));
  const stop=rows.findIndex(r=>r.runId===parent.runId && r.kind===parent.state && r.at===parent.at);
  const prior=rows.slice(0,Math.max(0,stop));
  const links=prior.filter(r=>r.kind==='workflow-resume');
  const issues=prior.filter(r=>r.kind==='workflow-evolution' && r.action==='takeover');
  const swaps=prior.filter(r=>r.kind==='draft-superseded');
  const pending=new Set(issues.filter(owned)), evidence=new Map(), missing=new Set();
  function match(link) {
    const {sourceRunId:source,repairRunId:writer}=link;
    const same=r=>r?.project===link.project && r.taskId===link.taskId;
    const list=issues.filter(r=>r.sourceRunId===source);
    const issue=list[0], red=indexed.get(source), fixed=indexed.get(writer);
    const actor='tenonrail-evolution-machine';
    if (!isRun(source) || !isRun(writer) || list.length!==1 || supervisors.has(writer)
        || links.filter(r=>r.sourceRunId===source || r.repairRunId===writer).length!==1
        || !same(issue) || !same(red) || !same(fixed) || issue.actor!==actor || issue.receiver!==actor
        || issue.runId!=='evo-'+source || link.actor!==actor || link.runId!=='resume-'+writer) return;
    const kind=issue.stage==='cut'?'cut':issue.stage==='restore'?'chain':
      ['ask','deliver','fill','once','literal'].includes(issue.stage)?'draft':null;
    if (!kind || red.kind!==kind || red.state!=='failed' || !(red.exitCode>0) || !(issue.code>0)
        || kind!=='chain' && red.exitCode!==issue.code
        || fixed.kind!=='machine' || fixed.state!=='completed' || fixed.exitCode!==0) return;
    // 直写者读数只写 runId，项目和任务从已唯一配对的中控起止行核实。
    const receipts=prior.filter(r=>r.runId===writer && r.kind==='task-readings');
    const proof=receipts[0], checks=proof?.readings;
    if (receipts.length!==1 || proof.machine!=='tenonrail-machine-edit' || proof.path!==issue.owner
        || proof.project!==undefined && proof.project!==link.project || proof.taskId!==undefined && proof.taskId!==link.taskId
        || !/^scripts\/(?:[\w-]+\/)*[\w-]+\.cjs$/.test(issue.owner)
        || checks?.latestTest!=='clear' || !(checks.directChecks>0) || !/^[a-f0-9]{7,64}$/.test(checks.sha || '')) return;
    const events=prior.filter(r=>(r.runId===source || r.runId===writer)
      && ['dry','planned','failed','completed'].includes(r.kind));
    const [begin,end,write,done]=events;
    if (events.length!==4 || events.some(r=>!same(r) || r.actor!=='console')
        || begin.runId!==source || end.kind!=='failed' || write.runId!==writer || done.kind!=='completed'
        || done.repairOrder || done.repairDispatch || [write,done].some(r=>r.machine!=='lib/tenonrail-machine-edit')) return;
    const late=issue.restoredFrom==='evolution';
    if (late && (!restoredProof(issue,begin,end)
        || prior.slice(prior.indexOf(begin)+1,prior.indexOf(issue)).some(r=>same(r) &&
          (r.kind==='skill-cancelled' || r.kind==='workflow-evolution' && r.stage===issue.stage)))) return;
    const order=late ? [begin,end,write,issue,proof,done,link,rows[stop]] : [begin,issue,end,write,proof,done,link,rows[stop]];
    if (order.some((r,i)=>i && !(rows.indexOf(order[i-1])<rows.indexOf(r) && Date.parse(order[i-1].at)<=Date.parse(r.at)))
        || prior.slice(prior.indexOf(issue)+1,prior.indexOf(link)).some(r=>same(r)
          && (r.kind==='skill-cancelled' || r.kind==='workflow-evolution' && r.stage===issue.stage))) return;
    // 撤稿可以晚于交接或未发生。已有撤稿凭据时必须逐项吻合，不能替代原始接续事件。
    const swapped=swaps.filter(r=>r.sourceRunId===source || r.repair?.runId===writer || r.repair?.sourceRunId===source);
    const swap=swapped[0];
    if (swapped.length>1 || swap && (!same(swap) || swap.actor!==actor || !issue.plan || swap.previousPlan!==issue.plan
        || swap.sourceRunId!==source || swap.repair?.sourceRunId!==source || swap.repair.runId!==writer
        || swap.repair.owner!==issue.owner || swap.repair.sha!==checks.sha
        || prior.indexOf(swap)<=prior.indexOf(link) || !(Date.parse(link.at)<=Date.parse(swap.at)
          && Date.parse(swap.at)<=Date.parse(parent.at)))) return;
    return {issue,sha:checks.sha};
  }
  for (const link of links.filter(owned)) {
    const hit=match(link);
    if (!hit) { missing.add(link.runId || link.sourceRunId || 'workflow-resume'); continue; }
    pending.delete(hit.issue);
    evidence.set(link.repairRunId,{sourceRunId:hit.issue.sourceRunId,stage:hit.issue.stage,sha:hit.sha});
  }
  for (const issue of pending) missing.add(issue.sourceRunId || issue.runId || 'workflow-evolution');
  for (const swap of swaps.filter(owned)) {
    if (!evidence.has(swap.repair?.runId)) missing.add(swap.sourceRunId || swap.runId || 'draft-superseded');
  }
  return {evidence,missing};
}


// 退出 3 也可能是已受理、尚待补字。只改读数展示，原退出码、计量资格与故障工单保持原义。
function literalWait(rows, stage) {
  if (stage.kind!=='draft' || stage.state!=='failed' || stage.exitCode!==3) return false;
  const own = rows.filter(r=>r.runId===stage.runId &&
    ['dry','planned','draft-accepted','task-readings','failed','completed','denied','unconfirmed'].includes(r.kind));
  const [start,accepted,proof,end] = own;
  const same = r=>r.project===stage.project && r.taskId===stage.taskId;
  return own.length===4 && start.kind==='dry' && accepted.kind==='draft-accepted' && proof.kind==='task-readings'
    && end.kind==='failed' && end.exitCode===3 && start.at===stage.from && end.at===stage.to
    && [start,accepted,end].every(same) && own.every((r,i)=>r.actor==='console' &&
      (!i || Date.parse(own[i-1].at)<=Date.parse(r.at)))
    && [start,proof,end].every(r=>r.intentId==='draft' && r.machine==='tenonrail-draft-machine')
    && accepted.waitingLiteral===true && accepted.delivered===false && /^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(accepted.plan || '')
    && proof.path==='--ask' && proof.readings?.exitCode===3 && proof.readings.latestTest!=='red'
    && (proof.project===undefined || proof.project===stage.project) && (proof.taskId===undefined || proof.taskId===stage.taskId)
    && !rows.some(r=>r.sourceRunId===stage.runId && r.kind==='workflow-evolution' && r.action==='takeover');
}

// 复验能力升级是独立机器维护单。凭原轮的监督交件、升级前后同红、同派发后继核销和 Git 父链认领。
function isAnchorOrder(order) {
  return order.groups?.length===1 && order.groups[0].step==='qa_local' && order.groups[0].gate==='suite:heart-anchor-fresh';
}
function isContractOrder(order) {
  return order.groups?.length===1 && order.groups[0].step==='qa_local' && order.groups[0].gate==='suite:contract-registry';
}
function upgradeTask(order,preparation) {
  const contract=preparation?'verify-contract-catalog-':'verify-contract-registry-';
  return (isContractOrder(order)?contract:isAnchorOrder(order)?'verify-heart-anchor-':'verify-counterproof-')+order.anchor;
}

// 复读两个已提交的 JSON。只允许申报的入边发生变化，域、其他字段及其余入边顺序均须保留。
function contractDelta(change,source,result) {
  const domain=/^regression\/domains\/([\w-]+)\/contracts\.json$/.exec(change.file)?.[1];
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  if (!domain || hash(source)!==change.source || hash(result)!==change.result || source===result
      || !Array.isArray(change.removed) || !Array.isArray(change.added) || change.removed.length+change.added.length!==1) return false;
  const item=(change.removed[0] || change.added[0]);
  if (!item || ![item.parentSha,item.sourceSha].every(s=>/^[a-f0-9]{40}$/.test(s)) || item.parentSha===item.sourceSha
      || ![item.writer,item.reader].every(s=>typeof s==='string' && /^content\/[\w./-]+\.js$/.test(s) && path.posix.normalize(s)===s)
      || typeof item.symbol!=='string' || !/^[A-Za-z_]\w*$/.test(item.symbol)) return false;
  const before=JSON.parse(source), after=JSON.parse(result);
  const matches=r=>r.writer===item.writer && r.reader===item.reader && r.symbol===item.symbol;
  for (const [doc,text,expected] of [[before,source,change.removed.length],[after,result,change.added.length]]) {
    if (doc.domain!==domain || doc.schema!=='tenonrail-contract-v1' || !Array.isArray(doc.inbound)
        || JSON.stringify(doc,null,2)+'\n'!==text || doc.inbound.filter(matches).length!==expected
        || doc.inbound.some(r=>matches(r) && Object.keys(r).length!==3)) return false;
    doc.inbound=doc.inbound.filter(r=>!matches(r));
  }
  return JSON.stringify(before)===JSON.stringify(after);
}

function contractProof(order,proof,git,product) {
  const [writer]=proof.writers, d=proof.derivation;
  if (!isContractOrder(order) || proof.writers.length!==1 || writer.path!=='scripts/lib/tenonrail-domain-book-output.cjs'
      || writer.taskId!==order.taskId || writer.project!==order.project || d?.producer!=='contract-autofill'
      || d.anchor!==order.anchor || d.before!==order.before || d.product!==order.productHead
      || d.base!==writer.commit || d.commit!==proof.commit || !Array.isArray(d.changes) || d.changes.length!==2
      || new Set(d.changes.map(c=>c.file)).size!==2 || d.changes.flatMap(c=>c.added).length!==1
      || d.changes.flatMap(c=>c.removed).length!==1) return false;
  const [removed]=d.changes.flatMap(c=>c.removed), [added]=d.changes.flatMap(c=>c.added);
  if (removed.parentSha!==added.sourceSha || removed.writer!==added.reader) return false;
  const read=(...args)=>{
    const r=git(['--no-replace-objects',...args]);
    if (r.status!==0) throw Error('契约提交无法回读');
    return r.stdout.replace(/\r\n/g,'\n');
  };
  const changed=(a,b)=>read('diff','--no-renames','--name-only','-z',a,b);
  const upgrade=proof.verifierUpdate.commit;
  if (changed(upgrade,d.base)!==writer.path+'\0'
      || changed(d.base,d.commit)!==d.changes.map(c=>c.file).sort().join('\0')+'\0') return false;
  for (const c of d.changes) {
    if (!/^regression\/domains\/[\w-]+\/contracts\.json$/.test(c.file)) return false;
    const text=head=>{
      if (!read('ls-tree',head,'--',c.file).startsWith('100644 blob ')) throw Error('契约原件类型变化');
      return read('show',head+':'+c.file);
    };
    if (!contractDelta(c,text(d.base),text(d.commit))) return false;
    const edge=c.removed[0] || c.added[0];
    const change=product(['--no-replace-objects','log','-1','--format=%H%n%P%n%s','-S'+edge.symbol,d.product,'--',edge.reader]);
    const [sha,parent,title]=change.stdout.trim().split(/\r?\n/);
    if (change.status!==0 || sha!==edge.sourceSha || parent!==edge.parentSha || !/^落刀产品：.+/.test(title)) return false;
  }
  return true;
}

// 首次接入生成器时，预备升级触发跨机登记。登记只增加这个入口，并补同册的两行手册投影。
function preparationStats(order,p,git) {
  const reg=p.registration, manual='docs/鲁班锁技术手册.md', catalog='regression/manifests/arch-parts.json';
  const read=(...args)=>{
    const r=git(['--no-replace-objects',...args]);
    if (r.status!==0) throw Error('预备升级缺原件');
    return r.stdout.replace(/\r\n/g,'\n');
  };
  const first=/^([1-9]\d*)\t0\tscripts\/tenonrail-evolution-machine\.cjs$/.exec(
    read('diff','--no-renames','--numstat',order.before,p.commit).trim());
  const stats=read('diff','--no-renames','--numstat','-z',p.commit,reg.commit).split('\0').filter(Boolean).map(s=>s.split('\t'));
  if (!first || stats.length!==2 || stats[0][2]!==manual || stats[1][2]!==catalog
      || !stats.every(([a,b])=>/^[1-9]\d*$/.test(a) && b==='1')
      || p.registry?.red!==p.commit || p.registry.green!==reg.commit) throw Error('登记提交或复验头不符');
  const prior=JSON.parse(read('show',p.commit+':'+catalog)), next=JSON.parse(read('show',reg.commit+':'+catalog));
  const added=next.parts.pop(), known=prior.parts.find(r=>r.id==='writer-identity');
  if (added?.id!=='domain-book-output' || added.entry!=='scripts/lib/tenonrail-domain-book-output.cjs'
      || added.kind!=='part' || added.machine!=='evolution' || prior.parts.some(r=>r.id===added.id)
      || known?.entry!=='scripts/lib/tenonrail-writer.cjs'
      || JSON.stringify({...prior,updated:next.updated})!==JSON.stringify(next)) throw Error('登记包含非本次零件');
  const lines=read('diff','--no-ext-diff','-U0',p.commit,reg.commit,'--',manual).split('\n')
    .filter(s=>/^[+-][^+-]/.test(s));
  const header=/^-### 1b\.2 工具与零件（(\d+) 项）$/.exec(lines[0]);
  const tick=String.fromCharCode(96);
  const detail=r=>'+| '+r.name+' '+tick+r.id+tick+' | '+r.machine+' | '+tick+r.entry+tick+' | — | ✅ | '+r.provides+' |';
  const summary=r=>'+| '+tick+r.id+tick+' | '+r.machine+' | '+r.provides+' |';
  if (!header || lines[1]!=='+### 1b.2 工具与零件（'+(Number(header[1])+2)+' 项）'
      || JSON.stringify(lines.slice(2))!==JSON.stringify([detail(known),detail(added),summary(added),summary(known)]))
    throw Error('手册与登记投影不符');
  return {first:{added:Number(first[1]),removed:0},
    registration:stats.reduce((v,[a,b])=>({added:v.added+Number(a),removed:v.removed+Number(b)}),{added:0,removed:0})};
}

function verifierReceipt(order,status,archive) {
  const first = status.runs.find(r=>r.runId===order.roundId), last = status.runs.at(-1);
  const original = archive.find(r=>r.runId===order.roundId), final = archive.find(r=>r.runId===last?.runId);
  const owned = r=>r?.project===order.project && r.taskId===order.taskId && r.consoleRunId===order.runId;
  if (!/^[\w-]+$/.test(order.roundId) || !/^[a-f0-9]{64}$/.test(order.anchor) || !owned(original) || !owned(final)
      || !first?.recordedInGit || first.ok!==false || first.snapshot!==order.snapshot || first.productHead!==order.productHead
      || !last?.recordedInGit || last.ok!==true || status.outcome.state!=='completed' || !last.onlineRevision
      || status.outcome.roundId!==last.runId || !status.outcome.control?.verifiedRounds?.includes(first.runId)
      || original.preset!==final.preset || ![order.preset,original.steps.map(s=>s.id).join(',')].includes(original.preset)
      || !original.steps.some(s=>s.id==='qa_local' && s.status==='error')
      || !final.steps.some(s=>s.id==='qa_local' && s.status==='ok')) throw Error('复验升级缺同轮归档');
  const dir = path.join(ROOT,'.sdy','release-repairs',order.roundId);
  const read = name=>{
    const file=path.join(dir,name+'.json'), st=fs.lstatSync(file);
    if (!st.isFile() || st.nlink!==1 || st.size>2*1024*1024 || path.relative(file,fs.realpathSync(file))) throw Error('复验凭据异常');
    return JSON.parse(fs.readFileSync(file,'utf8'));
  };
  const git = args=>require('./tenonrail-project-git.cjs').gitAt(ROOT,args);
  const ancestor = (a,b)=>[a,b].every(s=>/^[a-f0-9]{40}$/.test(s)) && git(['merge-base','--is-ancestor',a,b]).status===0;
  const h = require('../tenonrail-evolution-rhythm.cjs').checkedHandoff(dir,{runId:first.runId,consoleRunId:order.runId,
    taskId:order.taskId,project:order.project,preset:order.preset,originalSnapshot:first.snapshot,productHead:first.productHead},null,ancestor);
  const v = read('verified'), producer='group-'+order.anchor+'-proof';
  if (h?.anchor!==order.anchor || h.version!==2 || h.groups.length!==order.groups.length
      || !h.groups.every(g=>g.producer===producer && g.before===order.before && g.commit===h.machineHead
        && order.groups.some(s=>s.key===g.key && s.step===g.step && s.gate===g.gate))
      || v.originalRun!==first.runId || v.successor!==last.runId || v.consoleRunId!==order.runId
      || v.taskId!==order.taskId || v.handoffDigest!==h.digest || v.repairHead!==h.machineHead
      || v.productHead!==last.productHead || v.snapshotHead!==last.snapshot || v.onlineRevision!==last.onlineRevision
      || !ancestor(h.machineHead,last.snapshot)) throw Error('升级与核销单不符');
  const proof = read(producer), sha=require('node:crypto').createHash('sha256').update(JSON.stringify(proof)).digest('hex');
  if (!h.groups.every(g=>g.proofDigest===sha) || proof.origin!==first.runId) throw Error('复验交件摘要不符');
  const u = proof.verifierUpdate;
  if (!u) return null;
  const p=u.preparation;
  if (p && !isContractOrder(order)) throw Error('预备登记不属于本组');
  const commits = [order.before,...(p?[p.commit,p.registration?.commit]:[]),u.commit,...proof.writers.map(w=>w.commit)];
  if (isContractOrder(order)) commits.push(proof.commit);
  if (!commits.every(c=>/^[a-f0-9]{40}$/.test(c)) || commits.length<3 || commits.at(-1)!==h.machineHead
      || !status.outcome.control.writerRuns.includes((isAnchorOrder(order)?proof.writers[0]:proof.writers.at(-1)).runId)) throw Error('缺连续原单施工');
  const parents = git(['--no-replace-objects','show','--no-patch','--format=%H %P',...commits.slice(1)]);
  const stats = git(['--no-replace-objects','diff','--no-renames','--numstat',p?p.registration.commit:order.before,u.commit]);
  const match = /^([1-9]\d*)\t0\tscripts\/tenonrail-evolution-machine\.cjs$/.exec(stats.stdout?.trim());
  if (parents.status!==0 || stats.status!==0 || !match || parents.stdout.trim().split(/\r?\n/).join(',')!==
      commits.slice(1).map((c,i)=>c+' '+commits[i]).join(',')) throw Error('升级件不在修复之前');
  if (isContractOrder(order)) {
    const home=require('./tenonrail-paths.cjs').currentProject();
    if (!home?.takenOver || home.project!==order.project || !home.projectHome ||
        !contractProof(order,proof,git,args=>require('./tenonrail-project-git.cjs').gitAt(home.projectHome,args)))
      throw Error('契约生成器、原始边或双仓提交与升级凭据不符');
  }
  if (isAnchorOrder(order)) {
    const [writer,sync]=proof.writers, derived=proof.derivation;
    if (proof.writers.length!==2 || writer.path!=='scripts/lib/tenonrail-draft-fill-heart.cjs'
        || !/^regression\/local\/[a-z0-9-]+-heart\.cjs$/.test(sync.path)
        || derived?.anchor!==order.anchor || derived.before!==order.before || derived.base!==writer.commit
        || derived.product!==order.productHead || sync.path!==derived.file || sync.project!==order.project
        || sync.taskId!==order.taskId || proof.commit!==sync.commit || sync.runId===writer.runId)
      throw Error('正锁同步缺同单生成凭据');
    const text=(head,rel)=>{const r=git(['show',head+':'+rel]);if(r.status!==0)throw Error('缺正锁原件');
      return r.stdout.replace(/\r\n/g,'\n');};
    const hash=t=>require('node:crypto').createHash('sha256').update(t).digest('hex');
    const diff=git(['diff','--name-only',writer.commit,sync.commit]);
    if (diff.status!==0 || diff.stdout.trim()!==sync.path || hash(text(writer.commit,sync.path))!==derived.source
        || hash(text(sync.commit,sync.path))!==derived.result || derived.source===derived.result)
      throw Error('正锁前后实物与派生凭据不符');
  }
  return {proof,added:Number(match[1]),...(p?{prepared:preparationStats(order,p,git)}:{})};
}

function matchPreparation(rows,order,u,next,stats) {
  const p=u.preparation, reg=p?.registration;
  if (!stats || !isContractOrder(order) || !isRun(p.runId) || !isRun(reg?.runId) || p.path!==u.path
      || p.taskId!==upgradeTask(order) || reg.taskId!=='register-domain-book-'+order.anchor
      || p.registry?.red!==p.commit || p.registry.green!==reg.commit) return false;
  const events=item=>rows.filter(r=>r.runId===item.runId && ['dry','planned','task-readings','completed','failed','denied','unconfirmed'].includes(r.kind));
  const first=events(p), catalog=events(reg), seq=[order,...first,...catalog,next];
  if (!next || first.length!==3 || catalog.length!==2 || seq.some((r,i)=>i &&
      !(rows.indexOf(seq[i-1])<rows.indexOf(r) && Date.parse(seq[i-1].at)<=Date.parse(r.at)))) return false;
  for (const [item,span,kind,machine] of [[p,first,'machine','lib/tenonrail-machine-edit'],[reg,catalog,'part','tenonrail-part-catalog']]) {
    const end=span.at(-1);
    if (item.project!==order.project || end.at!==item.at || span[0].kind!=='dry' || end.kind!=='completed' || end.exitCode!==0
        || rows.filter(r=>r.taskId===item.taskId && r.project===item.project && r.intentId===kind).length!==2
        || span.some(r=>r.actor!=='console' || r.repairOrder || r.repairDispatch || r.repairPath)
        || [span[0],end].some(r=>r.project!==item.project || r.taskId!==item.taskId || r.intentId!==kind || r.machine!==machine)) return false;
  }
  const row=first[1], r=row.readings;
  return row.kind==='task-readings' && row.machine==='tenonrail-machine-edit' && row.path===p.path
    && (row.project===undefined || row.project===p.project) && (row.taskId===undefined || row.taskId===p.taskId)
    && /^[a-f0-9]{7,40}$/.test(r?.sha || '') && p.commit.startsWith(r.sha) && r.paths===1
    && r.changes?.added===stats.first.added && r.changes.removed===0 && r.directChecks>0
    && r.latestTest==='red' && !r.impactIncomplete && r.impactChecks>0 && r.remaining===1
    && Array.isArray(r.recheckSuites) && r.recheckSuites.length===1 && r.recheckSuites[0]==='part-registry';
}

function matchVerifier(rows,order,parent,receipt) {
  const {proof,added} = receipt, u = proof.verifierUpdate, writer = proof.writers[0];
  const task = upgradeTask(order,u.preparation);
  const events = rows.filter(r=>r.runId===u.runId && ['dry','planned','task-readings','completed','failed','denied','unconfirmed'].includes(r.kind));
  const [start,reading,end] = events, checks=reading?.readings;
  if (u.preparation && !matchPreparation(rows,order,u,start,receipt.prepared)) return false;
  const writes = rows.filter(r=>r.runId===writer?.runId && r.kind==='dry');
  const deliveries=rows.filter(r=>r.runId===writer?.runId && r.kind==='completed');
  const delivery=deliveries[0];
  const terminal=rows.find(r=>r.runId===parent.runId && r.kind===parent.state && r.at===parent.at);
  const seq=[order,...events,...writes,...deliveries,terminal];
  if (!isRun(u.runId) || u.project!==parent.project || u.taskId!==task || u.path!=='scripts/tenonrail-evolution-machine.cjs'
      || rows.filter(r=>r.project===u.project && r.taskId===task && r.intentId==='machine').length!==2
      || events.length!==3 || start.kind!=='dry' || reading.kind!=='task-readings' || end.kind!=='completed'
      || end.at!==u.at || end.exitCode!==0 || events.some(r=>r.actor!=='console' || r.repairOrder || r.repairDispatch || r.repairPath)
      || [start,end].some(r=>r.project!==u.project || r.taskId!==task || r.intentId!=='machine' || r.machine!=='lib/tenonrail-machine-edit')
      || reading.machine!=='tenonrail-machine-edit' || reading.path!==u.path || reading.project!==undefined && reading.project!==u.project
      || reading.taskId!==undefined && reading.taskId!==task || !/^[a-f0-9]{7,40}$/.test(checks?.sha || '') || !u.commit.startsWith(checks.sha)
      || checks.paths!==1 || checks.changes?.added!==added || checks.changes.removed!==0 || checks.impactIncomplete
      || checks.latestTest!=='clear' || !(checks.directChecks>0) || writes.length!==1 || !terminal
      || deliveries.length!==1 || delivery.exitCode!==0 || delivery.repairOrder!==order.anchor
      || delivery.repairDispatch!==parent.runId || delivery.repairPath!==writer.path || writer.taskId!==parent.taskId
      || writer.project!==parent.project || [writes[0],delivery].some(r=>r.actor!=='console' || r.machine!=='lib/tenonrail-machine-edit'
        || r.taskId!==parent.taskId || r.project!==parent.project || r.intentId!=='machine')
      || seq.some((r,i)=>i && !(rows.indexOf(seq[i-1])<rows.indexOf(r) && Date.parse(seq[i-1].at)<=Date.parse(r.at)))) return false;
  if (isAnchorOrder(order)) {
    const sync=proof.writers[1];
    if (!sync || !isRun(sync.runId) || !u.reproduced.every(r=>r.head===u.commit && r.ok===false)) return false;
    const generated=rows.filter(r=>r.runId===sync.runId && r.kind==='completed' && r.actor==='console'
      && r.intentId==='machine' && r.exitCode===0 && r.project===parent.project && r.taskId===parent.taskId);
    const records=rows.filter(r=>r.runId===sync.runId && r.kind==='task-readings');
    if (generated.length!==1 || records.length!==1 || records[0].path!==sync.path
        || records[0].readings?.latestTest!=='clear' || records[0].readings?.impactIncomplete
        || !/^[a-f0-9]{7,40}$/.test(records[0].readings?.sha || '')
        || !sync.commit.startsWith(records[0].readings.sha)
        || !(rows.indexOf(delivery)<rows.indexOf(records[0]) && rows.indexOf(records[0])<rows.indexOf(generated[0])
          && rows.indexOf(generated[0])<rows.indexOf(terminal))) return false;
  }
  if (isContractOrder(order)) {
    const records=rows.filter(r=>r.runId===writer.runId && r.kind==='task-readings');
    const rec=records[0], read=rec?.readings;
    if (records.length!==1 || rec.path!==writer.path || rec.machine!=='tenonrail-machine-edit' || rec.actor!=='console'
        || !(rows.indexOf(writes[0])<rows.indexOf(rec) && rows.indexOf(rec)<rows.indexOf(delivery))
        || read?.latestTest!=='clear' || read.impactIncomplete || !(read.directChecks>0)
        || !/^[a-f0-9]{7,40}$/.test(read.sha || '') || !writer.commit.startsWith(read.sha)
        || !u.reproduced.every(r=>r.head===u.commit && r.ok===false)) return false;
  }
  const cases = isAnchorOrder(order) || isContractOrder(order) ? order.groups : order.groups.filter(g=>g.step==='qa_local' && g.gate==='counterproof-all');
  return cases.length>0 && u.reproduced.length===cases.length && cases.every(({key})=>{
    const sample = u.reproduced.find(r=>r.key===key), points=proof.evidence.filter(r=>r.key===key);
    return /^[a-f0-9]{64}$/.test(sample?.observed || '') && points.length===2
      && points.some(r=>r.head===order.snapshot && r.ok===false && r.observed===sample.observed)
      && points.some(r=>r.head===proof.commit && r.ok===true && r.observed!==sample.observed);
  });
}

function verificationWork(rows,status,parent,archive) {
  const upgrades=new Map(), missing=new Set();
  const orders=rows.filter(r=>r.kind==='release-repair-assigned' && r.runId===parent.runId
    && (isAnchorOrder(r) || isContractOrder(r) || r.groups?.some(g=>g.step==='qa_local' && g.gate==='counterproof-all')));
  for (const row of archive) {
    if (row.consoleRunId===parent.runId && status.outcome.control?.verifiedRounds?.includes(row.runId)
        && row.steps.some(s=>s.id==='qa_local' && s.status==='error' && s.fails?.some(f=>f.gate==='counterproof-all'))
        && !orders.some(o=>o.roundId===row.runId)) missing.add('verification:'+row.runId);
  }
  for (const order of orders) {
    try {
      if (order.project!==parent.project || order.taskId!==parent.taskId || order.actor!=='tenonrail-evolution-machine'
          || order.intentId!=='release' || rows.filter(r=>r.kind==='release-repair-assigned' && r.anchor===order.anchor).length!==1) {
        throw Error('升级归属待核');
      }
      const receipt=verifierReceipt(order,status,archive);
      if (!receipt && !rows.some(r=>r.taskId===upgradeTask(order) || (isContractOrder(order)
          && (r.taskId===upgradeTask(order,true) || r.taskId==='register-domain-book-'+order.anchor)))) continue;
      if (!receipt || !matchVerifier(rows,order,parent,receipt)) throw Error('升级缺原始计量证据');
      const u=receipt.proof.verifierUpdate;
      const add=(part,role,changes,extra={})=>upgrades.set(part.runId,{taskId:part.taskId,roundId:order.roundId,
        anchor:order.anchor,commit:part.commit,role,changes,...extra});
      if (u.preparation) {
        const p=u.preparation;
        const r=rows.find(row=>row.runId===p.runId && row.kind==='task-readings').readings;
        add(p,'verifier-preparation',receipt.prepared.first,{latestTest:r.latestTest,recheckSuites:r.recheckSuites,remaining:r.remaining});
        add(p.registration,'part-registration',receipt.prepared.registration);
      }
      add(u,'verifier-upgrade',{added:receipt.added,removed:0});
    } catch { missing.add('verification:'+order.roundId); }
  }
  return {upgrades,missing};
}

function releaseProfile(rows,status,archive) {
  const {runId,digest,outcome} = status, {project,taskId,control} = outcome;
  const indexed = new Map(projectRows(rows).map(t=>[t.runId,t]));
  const parent = indexed.get(runId);
  if (!taskId || !project || !digest || !parent?.from || parent.kind!=='release'
      || parent.project!==project || parent.taskId!==taskId) throw Error('缺同任务的唯一时间边界');
  const children = new Set((control?.productRepairs || []).map(r=>r.childTaskId));
  const supervisors = new Set([...(control?.writerRuns || []),
    ...(control?.productRepairs || []).map(r=>r.childRunId)]);
  const through = Date.parse(parent.at);
  // 相同任务不同轮的输入不能归到本派发。按撤销或重派前的实际时点截取。
  const releaseLaunch = require('./tenonrail-console-bus.cjs').releaseLaunch;
  const own = rows.filter(r=>r.project===project && r.taskId===taskId && Date.parse(r.at)<=through);
  const launches = new Set(own.filter(releaseLaunch).map(r=>r.runId));
  for (const r of own) {
    if (r.kind==='completed' && r.intentId==='machine' && r.repairOrder && launches.has(r.repairDispatch)) {
      supervisors.add(r.runId);
    }
  }
  const {upgrades,missing:openUpgrades}=verificationWork(rows,status,parent,archive);
  const workflow=workflowSupervision(rows,indexed,parent,children,supervisors);
  for (const id of workflow.evidence.keys()) supervisors.add(id);
  const starts = own.filter(r=>['skill-started','dry','planned'].includes(r.kind));
  const start = starts[0];
  if (!start || starts.some(r=>Date.parse(r.at)<Date.parse(start.at))) throw Error('原任务起点待核');
  const stages = [...indexed.values()].filter(t=>t.from && t.project===project
      && (t.taskId===taskId || children.has(t.taskId) || upgrades.has(t.runId)) && Date.parse(t.from)<=through
      && (Date.parse(t.at)<=through || t.kind==='chain' && Date.parse(t.from)<=Date.parse(parent.from)))
    .map(t=>({runId:t.runId,project:t.project,taskId:t.taskId,kind:t.kind,state:t.state,from:t.from,to:t.at,dispatchMs:t.dispatchMs,
      exitCode:t.exitCode,...(upgrades.has(t.runId)?{role:upgrades.get(t.runId).role}:{}),
      supervised:supervisors.has(t.runId),commandMs:t.wallMs??null,
      usage:t.host?.status==='observed'?normalizeUsage(t.host):t.legacyUsage??null}))
    .sort((a,b)=>Date.parse(a.from)-Date.parse(b.from));
  const rounds = status.runs.map(r=>{
    const found = archive.filter(a=>a.consoleRunId===runId && a.runId===r.runId);
    const a = found[0], q = a?.qaCoverage;
    if (found.length!==1 || !r.recordedInGit || a.shipIdentity?.snapshotHead!==r.snapshot
        || a.shipIdentity.productHead!==r.productHead || a.taskId && a.taskId!==taskId
        || a.project && a.project!==project) throw Error('发版归档与任务身份不符');
    const coverage = q && a.taskId===taskId && a.project===project && q.head===r.snapshot
      && q.productCommit===r.productHead && a.steps.some(s=>s.id==='qa_local' && ['ok','error'].includes(s.status))
      ? q : null;
    return {roundId:r.runId,machine:r.snapshot,product:r.productHead,revision:r.onlineRevision,
      steps:a.steps.map(s=>({id:s.id,status:s.status,ms:Number.isFinite(s.ms)?s.ms:null})),coverage,
      packageSha256:r.recovery?.packageSha256 || a.effects?.verify?.receipt?.packageSha256
        || a.effects?.upload_fast?.receipt?.packageSha256 || null,
      apkSha256:/^[a-f0-9]{64}$/.test(a.shipIdentity.apkSha256)?a.shipIdentity.apkSha256:null};
  });
  const childEvents = rows.filter(r=>r.project===project && children.has(r.taskId) && Date.parse(r.at)<=through);
  const unpaired = [...new Set([...own,...childEvents].filter(s=>
    ['dry','planned','completed','failed','denied','unconfirmed'].includes(s.kind)
    && ['debug','draft','cut','machine','chain','release'].includes(s.intentId)
    && !stages.some(t=>t.runId===s.runId)).map(s=>s.runId))];
  const openBindings = [
    ...workflow.missing,...openUpgrades,...[...upgrades.keys()].filter(id=>!stages.some(t=>t.runId===id)),
    ...own.filter(r=>r.kind==='release-product-assigned' && !children.has(r.childTaskId)).map(r=>r.runId),
    ...[...supervisors].filter(id=>!stages.some(t=>t.runId===id)),
  ];
  return {project,taskId,runId,digest,state:outcome.state,branch:control?.branch || null,from:start.at,to:parent.at,
    wallToReleaseMs:through-Date.parse(start.at),releaseDispatches:own.filter(releaseLaunch).length,
    stages:stages.map(t=>literalWait(rows,t)?{...t,state:'waiting-literal',rawState:t.state,rawExitCode:t.exitCode}:t),
    unpaired,rounds,openBindings,
    verificationUpgrades:stages.filter(t=>upgrades.has(t.runId)).map(t=>({runId:t.runId,...upgrades.get(t.runId),
      usage:t.usage,dispatchMs:t.dispatchMs,commandMs:t.commandMs})),
    supervision:stages.filter(t=>t.supervised).map(t=>({runId:t.runId,usage:t.usage,...workflow.evidence.get(t.runId)}))};
}

// 宿主样本只在匹配的终态明细展示。跨派发可能重叠，整单由宿主回合单独核对。
function taskBand({project,taskId,runId,readings={},state,kind,at,dispatchMs}) {
  const sample=readings.host?.status==='observed' ? normalizeUsage(readings.host) : null;
  const h=sample && usageMatches(sample,{project,taskId,runId,state}) ? sample : null;
  const test=readings.latestTest??h?.hostTest;
  // 直写者即时回执尚无终态。仅展示本次派发传入的原件对照，持久视图仍从原受理行重建。
  if(!state && runId && runId===process.env.TENONRAIL_CONSOLE_RUNID && !kind) {
    try {
      const {intentId,coldHot,baselineRef}=JSON.parse(process.env.TENONRAIL_MACHINE_ROUTE);
      if(intentId==='machine')readings={...readings,...inputPair({project,taskId,runId,intentId,coldHot,baselineRef})};
    } catch {}
  }
  const wb=h?.provider==='workbuddy';
  return {project:project||null,taskId:taskId||null,runId:runId||null,kind:kind||null,state:state||null,at:at||null,
    elapsedMs:readings.elapsedMs??null,commandMs:readings.wallMs??(wb?h.toolMs:null),dispatchMs:dispatchMs??null,agentMs:h?.agentMs??null,
    ...(h?{inputTokens:h.inputTokens,outputTokens:h.outputTokens,tokens:h.inputTokens+h.outputTokens}:{}),
    ...(wb?{workbuddyCredits:h.credits}:{}),provider:h?.provider??null,sampleId:h?.sampleId??null,
    ...(h?{cacheReadTokens:h.cacheReadTokens,cacheWriteTokens:h.cacheWriteTokens}:{}),
    ...(wb?{timeBasis:h.timeBasis,commandBasis:readings.wallMs==null?'host-single-tool-span':'command',modelCalls:h.modelCalls,toolMs:h.toolMs,sessionDigest:h.sessionDigest}:{}),
    coldHot:readings.coldHot??null,...(readings.coldHotIssue?{coldHotIssue:readings.coldHotIssue}:{}),
    reuse:readings.reuse??null,latestTest:['clear','red'].includes(test)?test:null,
    changes:readings.changes??null,claimsBytes:readings.claimsBytes??null,sha:readings.sha??null,
    implementation:readings.implementation??null,
    ...(state==='planned'?{launchState:'unconfirmed'}:{}),
    note:state==='planned'?'仅见派发计划，启动未确认，不计运行时长'
      :wb?'Agent 计时取宿主首尾时间，含工具。积分按实读':h?'宿主原始样本，跨派发不累加':'命令耗时和派发耗时单列'};
}

// 跨根翻阅同一本账的副本只算一次。只允许相同的读数由缺证升级至有证，冲突时不可静默覆盖。
function taskBoard(rows,{project,taskId,runId}={}) {
  const matched=uniqueTasks(rows,{project,taskId,runId});
  const history=matched.map(row=>taskBand({...row,readings:row}));
  let codex;
  if(matched.some(r=>r.codexLaunch)) {
    try { codex=require('./tenonrail-codex-usage.cjs').attach(matched,history); }
    catch { codex={scope:'model-request',runs:matched.length,linked:0,distinct:0,observed:{tokens:null},requests:[],status:'unavailable'}; }
  }
  history.sort((a,b)=>(a.at||'').localeCompare(b.at||''));
  const current=history.at(-1)??null;
  if (taskId && new Set(history.map(b=>b.project)).size>1) throw Error('不同项目有同名任务，请指明 --project');
  const same=!!current?.taskId && !!current.project && history.every(b=>b.project===current.project && b.taskId===current.taskId);
  const sum=f=>{
    if (!same || !history.every(b=>b[f]!=null)) return null;
    const total=history.reduce((a,b)=>a+b[f],0);
    if(f==='workbuddyCredits')return Number.isFinite(total)?Number(total.toPrecision(14)):null;
    return Number.isSafeInteger(total)?total:null;
  };
  return {history,current,...(codex?{codex}:{}),coverage:{runs:history.length},
    total:same?{commandMs:sum('commandMs'),agentMs:sum('agentMs'),
      ...(history.some(b=>b.provider==='workbuddy')?{workbuddyCredits:sum('workbuddyCredits')}:{})}:null,
    review:current?.sha && /^[0-9a-f]{7,40}$/.test(current.sha)
      ? ['git','show','--stat','--patch',current.sha] : current ? ['node','scripts/tenonrail-audit-machine.cjs','--audit'] : null};
}

// 实时视图仅读当前投影。进行中的命令没有终值，不能与已归档的耗时累加。
function liveRows(rows,now=Date.now()) {
  const view=projectRows(rows), starts=new Map(), finished=new Set(), active=new Set();
  for(const r of rows) {
    if(!isRun(r.runId)) continue;
    if(['completed','failed','denied','preview','unconfirmed'].includes(r.kind)) finished.add(r.runId);
    if(r.kind==='running') {
      const plan=starts.get(r.runId);
      if(plan && r.project===plan.project && r.taskId===plan.taskId && r.intentId===plan.intentId
          && Date.parse(plan.at)<=Date.parse(r.at) && Date.parse(r.at)<=now) active.add(r.runId);
    }
    if(['planned','dry'].includes(r.kind) && r.project && r.taskId
        && ['debug','draft','cut','machine','release','chain'].includes(r.intentId)) {
      if(starts.has(r.runId)) finished.add(r.runId);
      starts.set(r.runId,r);
    }
  }
  for(const [runId,r] of starts) {
    if(finished.has(runId) || !Number.isFinite(Date.parse(r.at)) || Date.parse(r.at)>now) continue;
    const fields={...inputPair(r),runId,taskId:r.taskId,project:r.project,kind:r.intentId,from:r.at,at:r.at,
      state:active.has(runId)?'running':r.kind,elapsedMs:now-Date.parse(r.at)};
    // 长活先路由、后接单。无同派发接单证据，不能从计划推算运行时长或认定已停。
    if(fields.state==='planned') Object.assign(fields,{elapsedMs:null,wallMs:null});
    const row=view.find(v=>v.runId===runId);
    if(row) Object.assign(row,fields); else view.push(fields);
  }
  return view;
}
function readBoard(roots,filters) {
  const now=Date.now();
  return taskBoard([...new Set(roots.map(f=>fs.realpathSync(f)))].flatMap(root=>
    liveRows(readBook(path.join(root,BOOK),true),now)),filters);
}
function displayBoard(board,mode,json) {
  if(!['full','compact','off'].includes(mode)) throw Error('Band 取值为 full、compact 或 off');
  if(mode==='off') return;
  if(json) {console.log(JSON.stringify(mode==='full'?board:board.current,null,2));return;}
  if(!board.current) {console.log('当前筛选没有任务读数');return;}
  const v=(n,u='')=>n==null?'缺证':n+u;
  for(const b of mode==='full'?board.history.slice(-20):[board.current]) {
    const elapsed=b.elapsedMs==null?'':' · 已过 '+v(b.elapsedMs,'ms');
    const status=b.launchState==='unconfirmed'?'planned（启动未确认）':b.state;
    console.log([b.project,b.taskId,b.runId,status].map(x=>x||'无记录').join(' / ')+elapsed+
      (b.commandBasis==='host-single-tool-span'?' · 单命令工具 ':' · 命令 ')+v(b.commandMs,'ms')
      +(b.sampleId?' · 宿主样本输入/输出 '+v(b.inputTokens)+'/'+v(b.outputTokens)
        +' · 缓存读/写 '+v(b.cacheReadTokens)+'/'+v(b.cacheWriteTokens)+' · Agent '+v(b.agentMs,'ms'):'')
      +(b.provider==='workbuddy'?' · 计时含工具 · 积分 '+v(b.workbuddyCredits):'')+' · 复用 '+v(b.reuse?.rate)+' · 测试 '+v(b.latestTest)
      +(b.coldHot?' · 原件首读/复读 '+b.coldHot.coldMs.toFixed(3)+'/'+b.coldHot.hotMs.toFixed(3)+'ms':''));
  }
  if(board.codex) {
    const {linked,runs,distinct,observed}=board.codex;
    console.log('Codex 发起请求 '+distinct+' 次 · 关联派发 '+linked+'/'+runs+
      ' · 已核 token '+v(observed.tokens)+'（含缓存） · 输入/输出 '+v(observed.inputTokens)+'/'+v(observed.outputTokens)+
      ' · 缓存读/写 '+v(observed.cacheReadTokens)+'/'+v(observed.cacheWriteTokens)+' · 共享请求去重，不跨工种相加');
  }
  if(mode==='full' && board.review) console.log('复核 '+board.review.join(' '));
}
module.exports = { CLAUDE_USAGE, requestText, requestSummary, uniqueTasks, liveRows, taskBand, taskBoard, readBoard, displayBoard, summarizeEdit, normalizeUsage, projectRows, importAuthorized, claudeResult, tasks, summarizeTasks, releaseCoverage, releaseReadings, releaseProfile };
if (require.main===module && process.argv.length===2) {
  console.log('node scripts/lib/tenonrail-task-readings.cjs --release=<已归档的中控派发号> | --self-check');
  console.log(CLAUDE_USAGE);
  console.log(WB_USAGE);
  console.log('完整回合用 node scripts/tenonrail-token-meter.cjs --tasks --run=<派发号> --order --json，按 orderId 去重。');
  console.log('账本馆 --exec task-usage --import-task-usage=<JSONL> 接收 schema=1、provider、sampleId、project、taskId、runId、inputTokens（含缓存）、outputTokens。仅供明细核对，缺值不可填零。');
}
if (require.main===module && process.argv.length===3 && process.argv[2].startsWith('--release=')) {
  try { console.log(JSON.stringify(releaseReadings(process.argv[2].slice(10)),null,2)); }
  catch (error) { console.error('[任务读数] '+error.message); process.exitCode=2; }
}

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   断言用本件真实语义，含反例与反向自证；边界诚实：仅覆盖纯函数和临时会话夹具，不操作真实宿主原件或 Git 仓库。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  ck('normalizeUsage：null 输入返回 null（守卫在）', normalizeUsage(null) === null);
  ck('normalizeUsage：schema≠1 拒绝', normalizeUsage({ schema: 2, runId: 'x', sampleId: 'y', provider: 'codex' }) === null);
  ck('normalizeUsage：非法 provider 拒绝', normalizeUsage({ schema: 1, runId: 'x', sampleId: 'y', provider: 'other' }) === null);
  {
    const grok=require('./tenonrail-grok-build.cjs');
    const projects=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'grok-meter-'));
    const session='a40efd29-d55c-4498-af50-86f2e03e4a76';
    const dir=path.join(projects,'fixture','agent-transcripts',session);
    const task={project:'fixture',taskId:'meter-1',runId:'console-123-123456abcdef',state:'completed',exitCode:0};
    const native={...task,session,provider:'grok-build'};
    const read=()=>normalizeUsage(grok.fromSession(session,task,[],ROOT,projects));
    const rejects=()=>{try { read(); return false; } catch { return true; }};
    try {
      fs.mkdirSync(dir,{recursive:true});
      const file=path.join(dir,session+'.jsonl');
      const message={content:[{type:'text',text:'[中控台] 执行结束 exit=0 runId='+task.runId}]};
      const row={role:'assistant',message,usage:{inputTokens:3,outputTokens:4}};
      fs.writeFileSync(file,JSON.stringify(row));
      const sample=read();
      ck('Grok 原生会话读数与唯一派发终态一致',sample?.provider==='grok-build' && usageMatches(sample,task)
        && sample.inputTokens===3 && sample.outputTokens===4 && !nativeUsageError(sample,native));
      ck('Grok 手填用量、缺宿主来源和串单均拒',!!sample && !!nativeUsageError(sample)
        && !!nativeUsageError(sample,{...native,session:''}) && !!nativeUsageError(sample,{...native,provider:'workbuddy'})
        && !!nativeUsageError(sample,{...native,runId:'console-999-abcdef'}) && !usageMatches(sample,{...task,taskId:'other'}));
      fs.appendFileSync(file,'\n'+JSON.stringify(row));
      const duplicate=rejects();
      fs.writeFileSync(file,JSON.stringify({role:'assistant',message}));
      const missingUsage=rejects();
      fs.writeFileSync(file,JSON.stringify({role:'assistant',usage:row.usage}));
      ck('Grok 无唯一中控回执或缺用量不得采信',duplicate && missingUsage && rejects());
    } finally { fs.rmSync(projects,{recursive:true,force:true}); }
  }
  {
    const sample={schema:1,provider:'codex',runId:'console-live-01',sampleId:'fixture-01',taskId:'band',project:'p',
      inputTokens:16,outputTokens:4,agentMs:15};
    const rec={project:'p',taskId:'band',runId:sample.runId,intentId:'machine',at:'2026-01-01T00:00:00Z'};
    const open=[{...rec,kind:'dry'},{...rec,kind:'running'}];
    const start=taskBoard(liveRows(open,Date.parse(rec.at)+60)).current;
    const impl={mode:'light',choice:'existing'};
    const details={...rec,kind:'task-readings',readings:{wallMs:72,implementation:impl}};
    const finished={...rec,kind:'completed'};
    const current=(...a)=>taskBoard(projectRows([...open,...a,finished])).current;
    ck('评审摘要同派发同任务，不接受串单或重复取证',current(details).implementation===impl
      && current({...details,project:'wrong'}).implementation===null && current({...details,taskId:'other'}).commandMs===null
      && current(details,details).implementation===null);
    ck('进行中只读已过时间，命令和宿主暂缺',start.state==='running' && start.elapsedMs===60 && start.agentMs===null && start.commandMs===null);
    const ended=open.concat([{...rec,kind:'task-readings',readings:{wallMs:70,latestTest:'clear',reuse:{rate:0.6}}},
      {...rec,kind:'completed',at:'2026-01-01T00:00:01Z'}]);
    const host={...rec,at:ended.at(-1).at,kind:'task-usage',usage:sample};
    const ref={sha256:'a'.repeat(64)},items=[{file:'scripts/example.cjs',sha256:'b'.repeat(64)}];
    const pair=require('../tenonrail-band-coldhot.cjs').measured(rec,ref.sha256,{items,ms:2},()=>items.slice());
    const paired=projectRows([{...ended[0],baselineRef:ref,coldHot:pair},...ended.slice(1)]);
    const wrong=projectRows([{...ended[0],baselineRef:ref,coldHot:{...pair,project:'other'}},
      {...details,readings:{coldHot:pair}},finished]);
    ck('原件对照只取同任务受理行，错项目不能用后到读数补认',taskBoard(paired).current.coldHot===pair &&
      summarizeTasks(paired)[0].inputPairs.hotMs.observed===1 && !taskBoard(wrong).current.coldHot);
    const opts={fresh:true,project:rec.project,taskId:rec.taskId};
    const source={type:'result',session_id:'session-01',uuid:'sample-01',duration_ms:17,
      usage:{input_tokens:3,output_tokens:2,cache_read_input_tokens:10,cache_creation_input_tokens:2}};
    const first=claudeResult(source,sample.runId,opts);
    const delta=claudeResult({...source,uuid:'sample-02',duration_ms:13,
      usage:{...source.usage,input_tokens:8,cache_read_input_tokens:15,output_tokens:5}},
      sample.runId,{...opts,fresh:false,prior:source});
    const next={...source,uuid:'sample-02',usage:{...source.usage,input_tokens:8,cache_read_input_tokens:15,output_tokens:5}};
    const last={...next,uuid:'sample-03'};
    const interval=usageInterval(source), sequence=[{...host,usage:first,interval},{...host,usage:delta,interval:usageInterval(next,source)}];
    const third={...first,sampleId:last.uuid}, verdict=(prev)=>intervalError(sequence,third,usageInterval(last,prev));
    ck('会话续接只认最近累计量，原笔可重导，不许跨段重算或篡改前值',
      !intervalError([],delta,usageInterval(next,source)) && !intervalError(sequence,first,interval)
      && !verdict(next) && verdict(source) && verdict(null)
      && verdict({...next,usage:{...next.usage,input_tokens:7}})
      && intervalError(sequence,first,usageInterval({...source,session_id:'other-session'})));
    ck('原生单回合逐步复算及交叉归属反例',require('./tenonrail-workbuddy-usage.cjs').selfCheck().ok);
    const wb={...sample,provider:'workbuddy',sampleId:'b'.repeat(64),sessionDigest:'c'.repeat(64),
      timeBasis:'host-turn-span',credits:0,toolMs:4,modelCalls:2,hostTest:'clear'};
    const wbRows=[...ended,{...host,usage:wb}];
    const native=taskBoard(liveRows(wbRows));
    ck('宿主积分实测零与原生计时和重导去重',native.current.workbuddyCredits===0 && native.current.agentMs===15
      && native.total.workbuddyCredits===0 && native.current.toolMs===4 && native.current.latestTest==='clear'
      && taskBoard(liveRows([...wbRows,wbRows.at(-1)])).history.length===1
      && !normalizeUsage({...wb,toolMs:16})
      && compareUsage(wb,{...wb,credits:1})==='conflict');
    const nativeSummary=summarizeTasks(projectRows(wbRows))[0];
    ck('汇总按原派发分开宿主积分和发起请求',nativeSummary.workbuddyCredits.total===0 &&
      !('inputTokens' in nativeSummary) && nativeSummary.requests.observed===null && nativeSummary.requests.linked===0);
    const old={...host,usage:{...first,project:undefined,taskId:undefined}}, fresh={...host,usage:first};
    const band=(...events)=>taskBoard(projectRows([...ended,...events])).current;
    ck('旧账只作历史明细，同源样本回读不被旧样本挡住，缓存单计',band(old).tokens==null
      && band(old,fresh,fresh).tokens===17 && band(fresh,old).agentMs===17 && band(fresh).cacheReadTokens===10
      && delta.inputTokens===10 && delta.outputTokens===3 && delta.cacheReadTokens===5 && delta.agentMs===13);
    const bad=(src,options)=>{try {claudeResult(src,sample.runId,options);} catch {return true;} return false;};
    ck('缺任务、漏缓存、串会话或负累计拒收',bad(source,{...opts,taskId:undefined})
      && bad({...source,usage:{...source.usage,cache_read_input_tokens:null}},opts)
      && bad(source,{...opts,fresh:false,prior:{...source,uuid:'sample-03',session_id:'session-02'}})
      && bad({...source,usage:{...source.usage,output_tokens:-1}},opts));
    ck('错归属、无终态、拒派、早于终态均不签收',band({...fresh,at:rec.at}).tokens==null
      && band({...fresh,taskId:'other'}).tokens==null && band({...fresh,usage:{...first,project:'other'}}).tokens==null
      && !usageMatches(first,rec) && !usageMatches(first,{...rec,state:'denied'}) && !usageMatches(old.usage,finished));
    const a=liveRows(ended), b=liveRows(ended.concat(host,host));
    const partial=liveRows([...ended,{...host,usage:{...sample,agentMs:null}}]);
    const oldWindow=liveRows(open,Date.parse(rec.at)+60);
    const replay=[...oldWindow,...partial,...b];
    ck('写稿和直写的宿主样本只按输入与输出相加，缓存分项单列，缺少时间仍有用量',
      ['draft','machine'].every(intentId=>{
        const values={...sample,cacheReadTokens:11,cacheWriteTokens:1};
        const rows=ended.map(row=>({...row,intentId})), usage={...host,intentId,usage:values};
        const board=taskBoard(liveRows([...rows,usage,usage]));
        return !('tokens' in board.total) && board.current.tokens===20 && board.current.cacheReadTokens===11 &&
          board.current.cacheWriteTokens===1 && board.history.length===1 && board.current.kind===intentId;
      }) && taskBoard(partial).current.tokens===20);
    ck('原派发只有 token 时单列缺少的时间，补齐用时后旧窗口不重复计',
      taskBoard(partial).current.agentMs===null && [replay,replay.slice().reverse()].every(recs=>{
        const board=taskBoard(recs);
        return board.coverage.runs===1 && board.current.tokens===20
          && board.current.agentMs===15 && uniqueTasks(recs).length===1;
      }));
    const historic={...b[0],host:{...b[0].host,cacheReadTokens:3}};
    const changed={...historic,host:{...historic.host,cacheReadTokens:4}};
    const other={...b[0],runId:'other-window',taskId:'other',host:{status:'missing'}};
    ck('无关派发冲突不污染原单的点名读取',taskBoard([...b,other,{...other,wallMs:100}],{taskId:'band'}).current.tokens===20);
    const second={...b[0],runId:'console-live-09',host:{...b[0].host,provider:'claude-code',
      runId:'console-live-09',sampleId:'fixture-09'}};
    const link=(from,to)=>({session:'a'.repeat(64),from:from.repeat(64),to:to.repeat(64)});
    const seg1={...b[0],host:{...b[0].host,provider:'claude-code'},interval:link('b','c')};
    const seg2={...second,interval:link('c','d')};
    const segments=taskBoard([seg2,seg1,seg2]);
    ck('跨根同会话前后两段可逆序回读，同段只列一次，禁止按派发加总 token',
      segments.history.length===2 && segments.history.every(b=>b.inputTokens===16)
      && Object.keys(segments.total).every(key=>!key.toLowerCase().includes('token')));
    const maxed=[seg1,seg2].map(r=>({...r,host:{...r.host,inputTokens:Number.MAX_SAFE_INTEGER-10}}));
    ck('跨派发用量越界不提供近似合计',!('tokens' in taskBoard(maxed).total) &&
      !('inputTokens' in summarizeTasks(maxed)[0]) && !normalizeUsage({...sample,inputTokens:Number.MAX_SAFE_INTEGER}));

    const board=taskBoard([...a,...b,...b],{taskId:'band',project:'p'}), c=board.current;
    ck('终态读数与历史同源，跨根去重，合计按输入与输出计算',board.history.length===1 && c.commandMs===70 && c.agentMs===15
      && c.tokens===20 && board.total.commandMs===70 && c.dispatchMs===1000 && c.latestTest==='clear' && c.reuse.rate===0.6 && board.total.agentMs===15);
    ck('缺证与串任务不得拿命令代宿主',taskBoard(a).current.tokens==null
      && taskBoard([{...b[0],taskId:'other'}]).current.tokens==null
      && taskBoard([{...b[0],host:{...b[0].host,taskId:undefined,project:undefined}}]).current.agentMs===null
      && !('inputTokens' in taskBoard([...b,{...a[0],runId:'console-live-02'}]).total));
    const sampleImpl={mode:'light',choice:'existing',tests:{checks:'passed'},notVerified:['未验宿主']};
    const incomplete=summarizeEdit({seal:{verify:{ok:true,ran:1}}},{status:'unverified'},10);
    if (!incomplete.impactIncomplete || incomplete.latestTest!=='missing') throw Error('不可用直接自检替代缺失的连带复验');
    const edit=summarizeEdit({implementation:sampleImpl},{status:'clear'},65);
    const profile=[{name:'one',phase:'first',kind:'green',startedAtMs:1000,durationMs:3,selection:[{reason:'reads',file:'x'}]}];
    const timed=summarizeEdit({brush:{profile,ran:1,reran:0}},{status:'clear'},65);
    ck('复验逐项实耗保留入选依赖，不替代失败凭据或补造旧账',
      timed.impactProfile?.[0]?.durationMs===3 && timed.impactProfile[0].selection[0].file==='x' &&
      timed.latestTest==='clear' && !timed.impactAttempts && !edit.impactProfile);
    const conflict={...host,usage:{...sample,inputTokens:24}};
    const clashed=order=>{try {taskBoard(projectRows([...ended,...order]));} catch(e){return /读数冲突/.test(e.message);}return false;};
    ck('同账两份终值相异时不取第一份，顺序互换仍拒绝',clashed([host,conflict]) && clashed([conflict,host]));
    const merged=uniqueTasks([...a,...b,...a]);
    ck('原始任务明细去重，不作工种用量合计',merged.length===1 && merged[0].host.inputTokens===16
      && !('inputTokens' in summarizeTasks(merged)[0]) && Object.keys(board.coverage).join()==='runs');
    const display=taskBand({project:rec.project,taskId:rec.taskId,runId:rec.runId,readings:edit});
    ck('直写即时读数与终态审查同源，宿主用量不从改法推断',display.implementation===sampleImpl
      && display.commandMs===65 && display.agentMs===null && display.latestTest==='clear'
      && !summarizeEdit({},null,0).implementation);
    const plan={...rec,runId:'console-live-plan',kind:'planned',intentId:'release'};
    const accepted={...plan,kind:'running',at:'2026-01-01T00:00:01Z'};
    const orphan=(extra=[],ms=60000)=>taskBoard(liveRows([plan,...extra],Date.parse(plan.at)+ms),{runId:plan.runId}).current;
    const uncertain=t=>t?.state==='planned' && t.launchState==='unconfirmed' && t.elapsedMs===null
      && t.commandMs===null && t.dispatchMs===null && t.agentMs===null && t.tokens==null;
    ck('仅有计划不计时，不推定停止，孤立命令读数不作启动凭据',uncertain(orphan([],1))
      && uncertain(orphan([{...details,runId:plan.runId,intentId:plan.intentId}],86400000)));
    ck('串单、跨项目、错意图及时间倒挂的接单不能启动计时',[
      {taskId:'other'},{project:'wrong'},{intentId:'machine'},{at:'2025-12-31T23:59:59Z'},{at:'2026-01-02T00:00:00Z'}
    ].every(change=>uncertain(orphan([{...accepted,...change}]))));
    const sibling={...plan,runId:'console-live-sibling'};
    const live=taskBoard(liveRows([plan,sibling,{...accepted,runId:sibling.runId},
      {...accepted,runId:sibling.runId,repairWriter:rec.runId,at:'2026-01-01T00:00:02Z'}],Date.parse(plan.at)+3000));
    const siblingLive=live.history.find(t=>t.runId===sibling.runId);
    ck('并发和原派发续接保留真实计时，不代另一计划确认启动',live.history.length===2
      && siblingLive?.state==='running' && siblingLive.elapsedMs===3000 && uncertain(live.history.find(t=>t.runId===plan.runId)));
    const mixed=taskBoard([...b,...liveRows([plan])]);
    ck('同任务另单有实测用量也不销计划缺证，原计划有终态可结算',mixed.coverage.runs===2
      && mixed.history.filter(r=>r.sampleId).length===1 && mixed.total.agentMs===null && !('tokens' in mixed.total)
      && orphan([{...accepted,kind:'completed'}]).dispatchMs===1000);
    const refused=rows=>{try {taskBoard(rows);return false;}catch{return true;}};
    ck('旧窗口错起点、跨根缓存分歧、分叉及不连续的累计区间均拒绝',
      refused([...b,{...oldWindow[0],from:'2026-01-02T00:00:00Z'}]) && refused([historic,changed])
      && refused([seg1,{...seg2,interval:link('b','d')}]) && refused([seg1,{...seg2,interval:link('e','f')}]));
    ck('同轮不同值和样本跨派发均拒绝',refused([...b,{...b[0],wallMs:90}])
      && refused([...b,{...b[0],runId:'console-live-03',host:{...b[0].host,runId:'console-live-03'}}]));
  }
  const dispatch=(runId,intentId,machine)=>({project:'p',taskId:'t',actor:'console',runId,intentId,machine});
  const source=dispatch('console-draft','draft','tenonrail-draft-machine');
  const writer=dispatch('console-write','machine','lib/tenonrail-machine-edit');
  const parent=dispatch('console-release','release','tenonrail-release-auto');
  const base={project:'p',taskId:'t',actor:'tenonrail-evolution-machine',sourceRunId:source.runId};
  const issue={...base,kind:'workflow-evolution',action:'takeover',stage:'ask',code:3,plan:'docs/wip/_drafts/old.md',
    receiver:base.actor,runId:'evo-'+source.runId,owner:'scripts/lib/tenonrail-draft-ask.cjs'};
  const proof={kind:'task-readings',runId:writer.runId,machine:'tenonrail-machine-edit',path:issue.owner,
    readings:{directChecks:1,latestTest:'clear',sha:'123abcd'}};
  const link={...base,kind:'workflow-resume',repairRunId:writer.runId,runId:'resume-'+writer.runId};
  const trial=[{...source,kind:'dry'},issue,{...source,kind:'failed',exitCode:3},{...writer,kind:'dry'},proof,
    {...writer,kind:'completed',exitCode:0},link,{...parent,kind:'planned',input:'发版'},{...parent,kind:'completed',exitCode:0}]
    .map((r,i)=>({...r,at:new Date(1700000000000+i).toISOString()}));
  const profile=rows=>{
    const indexed=new Map(projectRows(rows).map(v=>[v.runId,v]));
    return workflowSupervision(rows,indexed,indexed.get(parent.runId),new Set(),new Set());
  };
  const change=(i,fields)=>trial.map((r,j)=>i===j?{...r,...fields}:r);
  const rejected=rows=>{const result=profile(rows);return !result.evidence.size && result.missing.size>0;};
  {
    const body={...issue,fingerprint:'fixture',text:'handoff',reason:'failed'};
    const raw={...body,at:trial[1].at,type:'workflow-takeover'};
    const restored={...body,at:trial[3].at,diagnosedAt:raw.at,restoredFrom:'evolution'};
    const summons={...body,runId:source.runId,at:raw.at,source:'workflow',summon:body.text,receiver:'supervisor'};
    const proofOf=(events,receipts)=>restoredTicket(restored,trial[0],trial[2],events,receipts);
    ck('原单重送须有唯一诊断和召唤，时间、项目、内容缺一不可',proofOf([raw],[summons])
      && !proofOf([raw],[]) && !proofOf([raw,raw],[summons]) && !proofOf([raw],[{...summons,project:'other'}])
      && !proofOf([{...raw,at:trial[4].at}],[summons]) && !proofOf([{...raw,owner:'wrong'}],[summons]));
  }
  const confirmed=profile(trial);
  ck('监督修机只认已交接的原红和直写者，未复验仍保留消耗',
    !confirmed.missing.size && confirmed.evidence.size===1 && confirmed.evidence.get(writer.runId)?.sourceRunId===source.runId
    && confirmed.evidence.get(writer.runId)?.sha===proof.readings.sha);
  ck('无进化交接不按时间或同名零件补绑，原单缺件及事后倒签留待核',
    !profile(trial.filter(r=>r.actor!==base.actor)).evidence.size
    && [1,4,6].every(i=>rejected(trial.filter((r,j)=>j!==i))) && rejected([...trial.filter((r,i)=>i!==6),trial[6]]));
  ck('错任务、跨项目、错零件、原轮未红、施工未绿和无提交不计为监督',
    rejected(change(6,{taskId:'other'})) && rejected(change(1,{project:'other'})) && rejected(change(4,{path:'scripts/x.cjs'}))
    && rejected(change(2,{kind:'completed',exitCode:0})) && rejected(change(5,{kind:'failed',exitCode:1}))
    && ['latestTest','directChecks','sha'].every(k=>rejected(change(4,{readings:{...proof.readings,[k]:null}}))));
  ck('重复认领、倒序读数、交接前已撤销和串用发版施工单均拒绝',
    [1,4,6].every(i=>rejected([...trial.slice(0,7),trial[i],...trial.slice(7)]))
    && rejected(change(4,{at:trial[2].at})) && rejected(change(5,{repairOrder:'other'}))
    && rejected([...trial.slice(0,6),{...base,kind:'skill-cancelled',at:trial[5].at},...trial.slice(6)]));
  const swap={...base,kind:'draft-superseded',at:trial[6].at,previousPlan:issue.plan,
    repair:{sourceRunId:source.runId,runId:writer.runId,owner:issue.owner,sha:proof.readings.sha}};
  const withSwap=(row,all=trial)=>[...all.slice(0,7),row,...all.slice(7)];
  ck('已有撤稿凭据须同原单、同提交、同零件，不能用其补绑缺失的工作单',
    profile(withSwap(swap)).evidence.size===1 && !profile(withSwap(swap)).missing.size
    && rejected(withSwap({...swap,previousPlan:'wrong.md'}))
    && rejected(withSwap(swap,change(4,{readings:{...proof.readings,sha:'badcafe'}})))
    && ['sha','runId','sourceRunId','owner'].every(k=>rejected(withSwap({...swap,repair:{...swap.repair,[k]:'wrong'}})))
    && rejected(withSwap(swap).filter(r=>!['workflow-evolution','workflow-resume'].includes(r.kind))));
  {
    const literal=[
      {...source,kind:'dry'},
      {runId:source.runId,kind:'draft-accepted',project:'p',taskId:'t',actor:'console',plan:issue.plan,waitingLiteral:true,delivered:false},
      {runId:source.runId,kind:'task-readings',actor:'console',intentId:'draft',path:'--ask',machine:'tenonrail-draft-machine',readings:{exitCode:3}},
      {...source,kind:'failed',exitCode:3}
    ].map((r,i)=>({...r,at:trial[i].at}));
    const stage={runId:source.runId,kind:'draft',project:'p',taskId:'t',state:'failed',exitCode:3,from:trial[0].at,to:trial[3].at};
    const alter=(list,i,fields)=>list.map((r,j)=>j===i?{...r,...fields}:r);
    ck('待补字只认同一受理与 --ask 原读数，退出 3 本身不是证明',
      literalWait(literal,stage) && [{waitingLiteral:false},{delivered:true},{taskId:'x'},{project:'x'},{actor:'x'}]
        .every(p=>!literalWait(alter(literal,1,p),stage))
      && !literalWait(alter(literal,2,{readings:{exitCode:3,latestTest:'red'}}),stage)
      && !literalWait([...literal,issue],stage) && !literalWait([...literal,literal[1]],stage)
      && !literalWait(literal.filter((r,i)=>i!==2),stage) && !literalWait(literal,{...stage,exitCode:2}));
    const order={...parent,at:trial[0].at,snapshot:'b'.repeat(40),anchor:'e'.repeat(64),
      groups:[{key:'x',step:'qa_local',gate:'counterproof-all'}]};
    const engine={...writer,runId:'console-upgrade',taskId:'verify-counterproof-'+order.anchor};
    const upgrade={...engine,path:'scripts/tenonrail-evolution-machine.cjs',commit:'c'.repeat(40),at:trial[3].at,
      reproduced:[{key:'x',observed:'a'.repeat(64)}]};
    const positive={...order,groups:[{step:'qa_local',gate:'suite:heart-anchor-fresh'}]};
    ck('行号复验单与反证复验单分开，混单不能认领',
      upgradeTask(positive)==='verify-heart-anchor-'+order.anchor && upgradeTask(order)===upgrade.taskId
      && !isAnchorOrder({...order,groups:order.groups.concat(positive.groups)}));
    const report={added:4,proof:{verifierUpdate:upgrade,commit:'d'.repeat(40),writers:[{...writer,path:'scripts/test.cjs'}],
      evidence:[{key:'x',head:order.snapshot,observed:'a'.repeat(64),ok:false},
        {key:'x',head:'d'.repeat(40),observed:'b'.repeat(64),ok:true}]}};
    const readings={kind:'task-readings',actor:'console',machine:'tenonrail-machine-edit',path:upgrade.path,runId:upgrade.runId,
      readings:{paths:1,changes:{added:4,removed:0},latestTest:'clear',directChecks:1,sha:'c'.repeat(7)}};
    const log=[order,{...engine,kind:'dry'},readings,{...engine,kind:'completed',exitCode:0},{...writer,kind:'dry'},
      {...writer,kind:'completed',exitCode:0,repairOrder:order.anchor,repairDispatch:parent.runId,repairPath:'scripts/test.cjs'},
      {...parent,kind:'completed'}].map((r,i)=>({...r,at:trial[i].at}));
    const binds=(items,proof=report)=>matchVerifier(items,items[0],{...parent,state:'completed',at:trial[6].at},proof);
    ck('独立升级须先于原单交件，凭证同例同红，串单、撤换、旧时间补记均不计',
      binds(log) && [[1,{taskId:'x'}],[2,{project:'x'}],[2,{readings:{...readings.readings,sha:'a'.repeat(7)}}],
        [3,{repairOrder:order.anchor}],[3,{exitCode:3}],[4,{at:trial[1].at}],[5,{repairDispatch:'foreign'}]]
        .every(([i,p])=>!binds(alter(log,i,p))) && !binds([...log,readings])
      && !binds(log,{...report,added:5})
      && !binds(log,{...report,proof:{...report.proof,evidence:report.proof.evidence.slice(1)}}));
    const co={...order,before:'1'.repeat(40),productHead:'2'.repeat(40),
      groups:[{key:'x',step:'qa_local',gate:'suite:contract-registry'}]};
    const path='scripts/lib/tenonrail-domain-book-output.cjs', ticket=upgradeTask(co);
    const owner={...writer,path,commit:'3'.repeat(40)};
    const u={...upgrade,taskId:ticket,reproduced:[{...upgrade.reproduced[0],head:upgrade.commit,ok:false}]};
    const evidence={...report,proof:{...report.proof,verifierUpdate:u,writers:[owner]}};
    const events=alter(alter(alter(log,1,{taskId:ticket}),3,{taskId:ticket}),5,{repairPath:path});
    events[0]={...co,at:events[0].at};
    events.splice(5,0,{...readings,runId:owner.runId,path,at:trial[4].at,readings:{...readings.readings,sha:'3'.repeat(7)}});
    ck('复验只挂单组契约原单，拒绝旧升级名、错误提交、混组和缺写者回执',
      ticket==='verify-contract-registry-'+co.anchor && binds(events,evidence) && !binds(events,report)
      && !binds(alter(events,5,{readings:readings.readings}),evidence)
      && !binds(alter(events,0,{groups:co.groups.concat(order.groups)}),evidence)
      && !binds(events.filter((_,i)=>i!==5),evidence)
      && !verificationWork([],{},parent,[]).upgrades.size);
    const reg={...dispatch('console-register','part','tenonrail-part-catalog'),taskId:'register-domain-book-'+co.anchor,
      at:co.at,commit:'7'.repeat(40)};
    const firstUpgrade={...engine,taskId:ticket,runId:'console-first',commit:'6'.repeat(40),path:u.path,at:co.at};
    const prep={...firstUpgrade,registration:reg,registry:{red:firstUpgrade.commit,green:reg.commit}};
    const final={...u,preparation:prep,taskId:upgradeTask(co,prep)};
    const red={...readings,runId:firstUpgrade.runId,at:co.at,
      readings:{...readings.readings,sha:'6'.repeat(7),latestTest:'red',impactChecks:2,remaining:1,recheckSuites:['part-registry']}};
    const prepared={...evidence,proof:{...evidence.proof,verifierUpdate:final},prepared:{first:{added:4,removed:0}}};
    const batch=alter(alter(events,1,{taskId:final.taskId}),3,{taskId:final.taskId});
    batch.splice(1,0,{...firstUpgrade,kind:'dry'},red,{...firstUpgrade,kind:'completed',exitCode:0},
      {...reg,kind:'dry'},{...reg,kind:'completed',exitCode:0});
    ck('预备升级只认登记单红，登记在先，最终复验在后。错项、串单、改量或改绿不计',
      final.taskId==='verify-contract-catalog-'+co.anchor && binds(batch,prepared)
      && projectRows(batch).some(r=>r.kind==='part' && r.runId===reg.runId)
      && !binds(batch, evidence) && !binds(batch.filter(r=>r.runId!==reg.runId),prepared)
      && !binds(alter(batch,4,{taskId:'foreign'}),prepared) && !binds(alter(batch,5,{exitCode:1}),prepared)
      && !binds(batch,{...prepared,prepared:{first:{added:5}}})
      && [{latestTest:'clear'},{remaining:2},{recheckSuites:['other']},{sha:'1234567'}]
        .every(p=>!binds(alter(batch,2,{readings:{...red.readings,...p}}),prepared)));
    const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
    const bytes=new Map();
    const changes=['app-shell','play'].map((domain,i)=>{
      const file='regression/domains/'+domain+'/contracts.json';
      const row={writer:'content/js/r'+(i+1)+'.js',reader:'content/js/r'+i+'.js',symbol:'Thing'};
      const edge={...row,sourceSha:String(4+i).repeat(40),parentSha:String(5+i).repeat(40)};
      const body=inbound=>JSON.stringify({domain,schema:'tenonrail-contract-v1',other:1,inbound},null,2)+'\n';
      const source=body(i?[]:[row]), result=body(i?[row]:[]);
      bytes.set(owner.commit+':'+file,source); bytes.set(report.proof.commit+':'+file,result);
      return {file,source:hash(source),result:hash(result),removed:i?[]:[edge],added:i?[edge]:[]};
    });
    const derived={anchor:co.anchor,product:co.productHead,before:co.before,base:owner.commit,
      commit:report.proof.commit,producer:'contract-autofill',changes};
    const git=([,cmd,...args])=>({status:0,stdout:cmd==='show'?bytes.get(args[0]):cmd==='ls-tree'?'100644 blob x':
      args.at(-1)===owner.commit?path+'\0':changes.map(c=>c.file+'\0').join('')});
    const product=args=>{
      const i=args.at(-1)==='content/js/r0.js'?0:1;
      return {status:0,stdout:[String(4+i).repeat(40),String(5+i).repeat(40),'落刀产品：原稿'].join('\n')};
    };
    const accepts=(patch={},app=product)=>contractProof(co,{...evidence.proof,derivation:{...derived,...patch}},git,app);
    ck('入边一增一删，生成器和两个域的实物都对应原件。拒绝替换来源、丢文件及改动旁项',
      accepts() && !accepts({producer:'other'}) && !accepts({base:co.before}) && !accepts({changes:changes.slice(1)})
      && !accepts({},()=>({status:0,stdout:'foreign'}))
      && !accepts({changes:changes.map(c=>({...c,source:c.result}))})
      && !accepts({changes:changes.map(c=>({...c,removed:c.added,added:c.removed}))}));
    const first=changes[0], old=bytes.get(owner.commit+':'+first.file);
    const other=bytes.get(derived.commit+':'+first.file).replace('"other": 1','"other": 2');
    ck('即使重算摘要，同一提交夹带改动仍须拒绝',!contractDelta({...first,result:hash(other)},old,other));
  }
  {
    const at=n=>new Date(n).toISOString(), sha='a'.repeat(64), revision='007';
    const stage=(kind,from,to)=>({kind,runId:kind,from:at(from),to:at(to),state:'completed',exitCode:0});
    const profile={taskId:'t',project:'p',state:'completed',runId:'release',from:at(0),to:at(2100000),releaseDispatches:1,branch:'direct',
      supervision:[],verificationUpgrades:[],unpaired:[],openBindings:[],
      stages:[stage('chain',0,2100050),stage('debug',0,20),stage('debug',20,21),stage('draft',20,40),
        stage('cut',40,300000),stage('release',300000,2100000)],
      rounds:[{roundId:'r',revision,product:'p',machine:'m',packageSha256:sha,apkSha256:sha,
        coverage:{head:'m',rail:'ship',receiptId:'f'.repeat(32),scopeDigest:sha,selectionDigest:sha,startedAt:at(350000),at:at(350010),wallMs:10,productCommit:'p',complete:true,uncovered:0,failed:0,missingProofs:0,executed:3,
          reused:1,total:4,waived:[],reportDigest:sha}}]};
    const evidence={taskId:'t',project:'p',at:at(2099000),runId:'r',consoleRunId:'release',ok:true,revision,
      steps:'preflight,ship_ready,qa_local,assert_oss_apk,publish_ota,deploy_pack,upload_fast,verify,prune_ota'
        .split(',').map(id=>({id,status:'ok'})),
      shipIdentity:{revision,onlineRevision:revision,nativeRevision:revision,otaRevision:revision,productHead:'p',snapshotHead:'m'},
      effects:{verify:{phase:'confirmed',receipt:{revision,checked:true,apkSha256:sha,apkBytes:1}},
        assert_oss_apk:{phase:'confirmed',receipt:{sha256:sha,bytes:1}},publish_ota:{phase:'confirmed',request:{revision},receipt:{revision,oss:true}},
        upload_fast:{phase:'confirmed',request:{sha256:sha,revision},receipt:{revision,packageSha256:sha}}}};
    evidence.preset=evidence.steps.map(s=>s.id).join(',');
    const get=(item=profile,row=evidence,n=1)=>performanceReadings(item,[row],{productFiles:n,cutCommit:'p',deliveredBy:'draft'});
    const bad=(kind,patch)=>get({...profile,stages:profile.stages.map(t=>t.kind===kind?{...t,...patch}:t)});
    ck('补字待办不能代交付，倒序落刀、额外技术操作不能做首发直达凭据',
      !bad('draft',{state:'waiting-literal',exitCode:3}).firstDispatchDirect
      && !bad('cut',{from:at(18)}).firstDispatchDirect
      && !get({...profile,stages:[...profile.stages,stage('machine',1,10)]}).firstDispatchDirect);
    const qa=delta=>get({...profile,rounds:[{...profile.rounds[0],coverage:{...profile.rounds[0].coverage,...delta}}]});
    ck('拒绝复用上轮观测、未确认 APK、缺身份或覆盖摘要',
      !qa({startedAt:at(300),at:at(310)}).archivedCoverage && !qa({selectionDigest:''}).archivedCoverage
      && !get(profile,{...evidence,taskId:'other'}).archiveIdentity
      && !get(profile,{...evidence,effects:{...evidence.effects,assert_oss_apk:{...evidence.effects.assert_oss_apk,phase:'planned'}}}).receiptsAgree);
    ck('单件与内测预算含边界，未知负载及缺步骤不套用预算',
      get().firstDispatchDirect && get().cutWithinBudget && get().releaseWithinBudget
      && get(profile,evidence,2).cutBudgetMs===600000 && get(profile,evidence,null).cutWithinBudget===null
      && get(profile,{...evidence,steps:evidence.steps.slice(1)}).releaseWithinBudget===null);
    ck('超时、重派、监督施工和独立升级不充当首发达标',
      get({...profile,to:at(2100001)}).releaseWithinBudget===false && [ {releaseDispatches:2},
        {rounds:[...profile.rounds,...profile.rounds]}, {supervision:[{}]}, {verificationUpgrades:[{}]},
        {openBindings:['unknown']}, {stages:profile.stages.slice(1)} ]
        .every(delta=>!get({...profile,...delta}).firstDispatchDirect));
    ck('覆盖缺证、版本错配、回读未核对均保留缺口',
      get().receiptsAgree && get().archivedCoverage && !get({...profile,rounds:[{...profile.rounds[0],coverage:null}]}).archivedCoverage
      && !get(profile,{...evidence,revision:'wrong'}).receiptsAgree
      && !get(profile,{...evidence,effects:{...evidence.effects,verify:{phase:'planned'}}}).receiptsAgree);
  }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
