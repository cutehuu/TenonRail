'use strict';
// 同例重放以原始提交和实际读数为准。“修前复现”与“修后仍错”分栏，不能拿稿件标题凑次数。
const path = require('node:path');
const fs = require('node:fs');
const cp = require('node:child_process');
const root = path.resolve(__dirname,'..','..');
const sha = value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
const digest = value=>sha(JSON.stringify(value));
const full = s=>typeof s==='string' && /^[a-f0-9]{40}$/.test(s);
const source = 'content/js/tenonrailHomeWarmPull.js';
const example = {project:'your-project',platform:'web',action:'首页预热未回，随机页切至第二首并补队',
  expected:'保留用户接管的列表和索引',actual:'旧池回包覆盖随机格并重置索引',test:'home-sched/random-late'};

function identify(project,text) {
  // 关键词只选要运行的用例，不能作为失败证据。其他操作、端和项目不套用此取证器。
  return project===example.project && /网页|浏览器|\bweb\b/i.test(text) && !/安卓|客户端|\b(?:app|android|ios)\b/i.test(text)
    && /首页/.test(text) && /随机/.test(text) && /预热/.test(text) && /回包|迟到|返回|旧池回来/.test(text)
    && /第二首|第\s*2\s*首/.test(text) && /补队|补充(?:列表|队列)|追加/.test(text)
    && /列表|队列|索引|随机格|补队/.test(text) && /重置|归零|覆盖|第一首|挤回开头/.test(text)
    && !/清空|关闭再开|主动点(?:击)?第一首|从来没发生|并未发生|已经?修好/.test(text) ? example : null;
}

function git(cwd,args,input) {
  return cp.execFileSync('git',['--no-replace-objects',...args],{cwd,input,windowsHide:true,
    stdio:['pipe','pipe','pipe'],maxBuffer:48*1024*1024,timeout:15000});
}
const textAt=(cwd,...args)=>git(cwd,args).toString('utf8').trim();

// Git 按对象一次读取所需文件，不检出，不从活动工作区补丢失的输入。
function tree(cwd,head,files) {
  if (!full(head) || !files.length || files.some(f=>!/^content\/[\w/-]+\.js$/.test(f))) throw Error('非法提交或产品路径');
  const raw=git(cwd,['cat-file','--batch'],files.map(f=>head+':'+f+'\n').join(''));
  const items={}, blobs={};
  let pos=0;
  for (const f of files) {
    const end=raw.indexOf(10,pos);
    const m=/^([a-f0-9]{40}) blob (\d+)$/.exec(raw.toString('ascii',pos,end));
    if (end<0 || !m || !Number.isSafeInteger(+m[2]) || raw[end+1+Number(m[2])]!==10) throw Error('冻结输入缺失 '+f);
    pos=end+1;
    items[f]=raw.toString('utf8',pos,pos+Number(m[2]));
    blobs[f]=m[1]; pos+=Number(m[2])+1;
  }
  if (pos!==raw.length) throw Error('输入数量不符');
  return {items,blobs};
}

// 运行于独立受限进程。使用套件已有首页入口和随机播放入口，只有网络与设备是仿真件。
async function observe() {
  const live=warmSession('random-late');
  live.slots.seed(Array.from({length:6},(_,i)=>({id:301+i})));
  live.show(); await live.tick();
  const pending=live.count('pool')===1 && !live.queued.length;
  const opened=await live.openRandom();
  await live.core.playAt(1,{autoplay:true});
  await live.slots.afterStable(live.core);
  const snapshot=()=>({owner:live.slots.owner(),index:live.slots.slotRandom().index,slot:live.slot().map(t=>t.id),
    queue:live.core.getState().queue.map(t=>t.id),track:live.core.getState().track?.id,playing:live.core.getState().playing});
  const before=snapshot();
  live.release(); await live.tick();
  return {pending,opened,calls:live.count('pool'),before,after:snapshot()};
}

function measure(setup,items) {
  const script="'use strict';\nconst files=JSON.parse(require('node:fs').readFileSync(0,'utf8'));\n"
    +"const read=file=>{if(!Object.hasOwn(files,file))throw Error('missing');return files[file]};\n"
    +setup+'\n('+observe.toString()+')().then(o=>process.stdout.write(JSON.stringify(o)));';
  const p=cp.spawnSync(process.execPath,['--permission','--no-addons','--disallow-code-generation-from-strings',
    '--disable-proto=throw','--max-old-space-size=96','-e',script],
    {input:JSON.stringify(items),encoding:'utf8',maxBuffer:256*1024,timeout:5000,env:{},windowsHide:true});
  if (p.error || p.status!==0 || p.signal || p.stderr) throw Error('隔离同例复现中断');
  const result=JSON.parse(p.stdout);
  const correct={owner:'random',index:1,slot:[301,302,303,304,305,306,311,312,313,314,315,316,317,318,319,320]};
  const same=(a,b)=>require('node:util').isDeepStrictEqual(a,b);
  const stable={...correct,queue:correct.slot,track:302,playing:true};
  if (result.pending!==true || result.opened!==true || result.calls!==2 || !same(result.before,stable))
    throw Error('没有实际开播并补队，不能当作复现');
  if (same(result.after,stable)) return {status:'passed',result};
  if (!same(result.after,{...stable,index:0,slot:[82,83,84,85,86,87,88,89,90,91]}))
    throw Error('观测到其他症状，不能与原例合并');
  return {status:'failed',result};
}

function confirmed(row) {
  const s=row.shipIdentity, read=row.effects?.verify, web=row.effects?.upload_fast;
  return row.ok===true && row.consoleRunId && row.runId && full(s?.productHead) && full(s.snapshotHead)
    && web?.phase==='confirmed' && web.receipt?.revision===s.onlineRevision
    && /^[a-f0-9]{64}$/.test(web.request?.sha256 || '') && web.request.sha256===web.receipt.packageSha256
    && read?.phase==='confirmed' && read.receipt?.checked===true && !!s.onlineRevision && s.onlineRevision===read.receipt.revision
    && s.onlineRevision===s.revision && String(row.revision)===s.revision
    && /^[a-f0-9]{64}$/.test(s.apkSha256 || '') && s.apkSha256===read.receipt.apkSha256 && read.receipt.apkBytes>0;
}

function bind(archive,ledger,project,cwd,gaps,watch) {
  const result=[], rounds=new Set();
  for (const row of archive) {
    if ((row.project&&row.project!==project) || row.ok!==true || !row.consoleRunId || !full(row.shipIdentity?.productHead)) continue;
    try {
      const head=row.shipIdentity.productHead;
      const changed=textAt(cwd,'diff-tree','--no-commit-id','-r','--name-only',head,'--','content/js').split('\n');
      if (!watch.some(f=>changed.includes(f))) continue;
      if (!confirmed(row)) throw Error('缺对应的成功归档及线上读回');
      if (rounds.has(row.runId)) throw Error('重复轮次');
      rounds.add(row.runId);
      // 老归档可能没有任务号。只有原派发、入库终态、开刀收据和实际发布身份同时一致才认。
      const status=require('./tenonrail-console-bus.cjs').runStatus(row.consoleRunId), proof=status.outcome;
      const taskId=proof?.taskId;
      if (!taskId || (row.taskId && taskId!==row.taskId) || proof.project!==project || status.runId!==row.consoleRunId
          || proof.state!=='completed' || proof.evidence!=='committed-archive' || proof.roundId!==row.runId
          || proof.productHead!==head || proof.snapshot!==row.shipIdentity.snapshotHead || proof.onlineRevision!==row.shipIdentity.onlineRevision
          || !status.digest || status.runs.at(-1)?.recordedInGit!==true
          || [status.dispatchProblems,status.archiveProblems].some(p=>!p||p.readError||p.damagedLines.length)
          || ledger.filter(e=>e.intentId==='release' && e.kind==='planned' && e.runId===row.consoleRunId
            && e.taskId===taskId && e.project===project).length!==1) throw Error('缺同一派发的任务身份或已入库终态');
      const file='.tenonrail/chain/'+digest([project,taskId])+'.json';
      const chain=JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
      const id=chain.artifact?.runId;
      const checkpoint=require('../tenonrail-continue.cjs').checkpointFor({project,taskId});
      if (chain.project!==project || chain.taskId!==taskId || chain.artifact?.productHead!==head || !id
          || !ledger.some(e=>e.project===project&&e.taskId===taskId&&e.intentId==='cut'&&e.runId===id&&e.kind==='completed'&&e.exitCode===0)
          || ledger.some(e=>e.project===project&&e.taskId===taskId&&e.kind==='skill-cancelled')
          || !chain.history.some(e=>e.hop==='cut'&&e.act==='completed'&&e.runId===id)
          || !chain.history.some(e=>e.hop==='release'&&e.act==='completed'&&e.runId===row.consoleRunId)
          || checkpoint.reportProblems?.length || checkpoint.history.filter(e=>e.receipt?.consoleRunId===id
            && e.receipt.state==='cut-verified' && e.receipt.commit===head && e.receipt.draft===chain.artifact.plan).length!==1)
        throw Error('原任务、落刀、终态与冻结提交不一致');
      const parent=textAt(cwd,'show','-s','--format=%P',head);
      if (!full(parent)) throw Error('落刀没有唯一父提交');
      result.push({project,taskId,round:row.runId,dispatch:row.consoleRunId,cut:id,file,head,parent,
        web:row.effects.upload_fast.receipt.packageSha256,original:checkpoint.history.find(e=>e.kind==='request')?.text,
        origin:{evidence:proof.evidence,launcher:status.lifecycle.at(-1),digest:status.digest,draft:chain.artifact.plan},
        snapshot:row.shipIdentity.snapshotHead,revision:row.shipIdentity.onlineRevision,changed});
    } catch (e) { gaps.push({taskId:row.taskId,round:row.runId,why:e.message.slice(0,130)}); }
  }
  return result.sort((a,b)=>a.round.localeCompare(b.round));
}

// 一个已证提交只占一格。同轮重复投递、同一产品提交的多个任务、同一版本的重发不重复计数。
function observation(row,proof) {
  return {...row,head:proof.head,status:proof.status,proof:proof.digest,measurement:proof,binding:digest([row,proof.digest])};
}
function correlate(key,observations,investigate) {
  const used=new Set(), rounds=new Set(), versions=new Set(), gaps=[], escalations=[];
  let streak=[];
  for (const row of observations) {
    const {measurement,binding,head,status,proof,...bound}=row;
    const identity={...bound,head,status,proof,binding};
    const {digest:expected,...body}=measurement || {};
    if (row.phase!=='after' || binding!==digest([bound,expected]) || !expected || digest(body)!==expected || row.proof!==expected || body.head!==row.head || body.status!==row.status
        || !body.input || !body.result || row.key!==key || key!==body.key || !row.taskId || !row.round || !full(row.head) || !row.revision || !row.proof
        || !['failed','passed'].includes(row.status)) { gaps.push({...identity,why:'用例身份、原始结果或提交不完整'});continue; }
    if (used.has(row.head) || rounds.has(row.round) || versions.has(row.revision)) continue;
    used.add(row.head);rounds.add(row.round);versions.add(row.revision);
    if (row.status==='passed') { streak=[];continue; }
    streak.push(identity);
    if (streak.length>=3 && new Set(streak.map(r=>r.taskId)).size>=2
        && !escalations.some(e=>e.first===streak[0].head)) {
      escalations.push({first:streak[0].head,investigation:investigate(streak.slice())});
    }
  }
  return {streak,escalations:escalations.map(e=>e.investigation),gaps};
}

// 对同一项目的登记操作按来源提交顺序重放，通知编号只用于追踪投递。
// 可信交付表与通知分开提供。查不到交付绑定的通知，不推断任务、轮次或提交。
function linkOperations(scope,deliveries,notifications) {
  const valid=s=>typeof s==='string' && !!s.trim();
  if(![scope?.project,scope?.action,scope?.entry].every(valid) || !Array.isArray(deliveries) ||
      !deliveries.length || !Array.isArray(notifications))throw Error('缺登记操作或交付来源');
  const id=r=>digest([r.project,r.task,r.round,r.commit,r.entry,r.action]);
  const match=r=>r.project===scope.project && r.action===scope.action && r.entry===scope.entry;
  const bindings=new Map(),ignored=[],seen=new Set();
  for(const item of deliveries) {
    if(!match(item) || !valid(item.task) || !valid(item.round) || !full(item.commit) || bindings.has(id(item)) || seen.has(item.commit))
      throw Error('交付身份缺失、重复或跨域');
    seen.add(item.commit);
    bindings.set(id(item),{delivery:item,notices:[]});
  }
  for(const row of notifications) {
    const group=bindings.get(id(row));
    if(!group || !valid(row.id)) {
      ignored.push({id:row.id,reason:row.project!==scope.project?'other-project':!match(row)?'other-action':'unbound'});
      continue;
    }
    group.notices.push(row.id);
  }
  return {groups:[...bindings.values()],ignored};
}

async function replayOperations(scope,deliveries,notifications,driver) {
  const {groups,ignored}=linkOperations(scope,deliveries,notifications);
  const receipts=[],events=[];
  let streak=[],investigation=null;
  for(const {delivery,notices} of groups) {
    if(!notices.length){streak=[];continue;}
    const raw=await driver.replay(delivery);
    const verdict=driver.measure(delivery,raw);
    if(!['failed','passed'].includes(verdict?.state) || !verdict.writer || !verdict.loaded)
      throw Error('实际回放缺原操作、最后写入者或实载版本');
    const event={sequence:events.length+1,kind:'replay',delivery,raw,verdict};
    events.push(event);
    receipts.push({...event,digest:digest(event)});
    if(verdict.state==='passed'){streak=[];continue;}
    streak.push(event);
    if(streak.length===3) {
      const challenge={after:streak.map(e=>digest(e)),nonce:require('node:crypto').randomUUID()};
      const current=await driver.trace({...challenge,after:challenge.after.slice()});
      if(!current?.challenge || digest(current.challenge)!==digest(challenge) || !driver.matches(current,streak))throw Error('第三笔失败后的当前入口、版本或旧假设未重新核实');
      investigation={sequence:events.length+1,kind:'trace',current,
        observed:streak.map(e=>digest(e))};
      events.push(investigation);
    }
  }
  return {groups,ignored,receipts,events,investigation,linked:receipts.length,total:groups.length};
}

function investigateWarm(streak,{cwd,sample,attempts,setup,key}) {
  // 第三次一到即查真实入口、后续写入、首包挂载和发布留档，不按故障文字套固定答案。
  const third=streak.at(-1), broken=sample(third.head);
  const anchor=(file,re)=>{
    const lines=broken.items[file].split(/\r?\n/), i=lines.findIndex(l=>re.test(l));
    if (i<0) throw Error('入口或写入锚变化 '+file);
    return {file,line:i+1,text:lines[i].trim()};
  };
  const entry=anchor('content/js/homeShell.js',/SdyHomeWarm\.go\(/);
  const invoke=anchor('content/js/tenonrailHomeWarm.js',/warmPull.*\.run\(/);
  const write=anchor(source,/\.seed\(list\)/);
  const mounted=textAt(cwd,'grep','-nF','tenonrailHomeWarmPull.js',third.head,'--','content/version-lists');
  const oldMethods=attempts.filter(a=>streak.some(item=>item.head===a.head)).map(a=>a.changed);
  const build=attempts.find(a=>a.head===third.head);
  if (!build) throw Error('触发提交没有核过的发版身份');
  const retest=measure(setup,broken.items);
  const out={id:digest([key,streak.map(r=>r.head)]),at:third.head,streak,build:{machine:build.snapshot,product:build.head,web:build.web,revision:build.revision,release:build.round},entry,invoke,write,mounted,oldMethods,retest,
    revisions:streak.map(r=>r.revision),afterFailures:streak.filter(r=>r.phase==='after').length};
  if (retest.status!=='failed') throw Error('触发调查后未稳定重现');
  // 第三次即可做因果对照，不读取未来的修复。只改内存中的写入条件，复用同一开播、补队和迟到回包。
  out.experiment=challenge(broken.items,setup,write);
  // 只在隔离副本换回一个旧写入者。若错误没有复现，不能把同现象当同根因。
  const fixed=attempts.find(a=>a.round>third.round && a.before.status==='failed' && a.after.status==='passed');
  if (fixed) {
    const good=sample(fixed.head), old=sample(fixed.parent);
    const reversed=measure(setup,{...good.items,[source]:old.items[source]});
    out.comparison={hypothesis:'只限制首屏请求即可，或迟到回包仍能改写随机格',file:source,
      from:fixed.parent,to:fixed.head,old:old.blobs[source],replacement:good.blobs[source],
      before:old.proof.status,after:good.proof.status,reversed,
      located:old.blobs[source]!==good.blobs[source]&&reversed.status==='failed'};
  }
  return out;
}

function challenge(items,setup,write) {
  const call="global.SdyRandomRoomDoor.part('rand.slots')", operation=call+'.seed(list)';
  const code=items[source];
  if (!write || !write.text.includes(operation) || code.split(operation).length!==2)
    throw Error('不能隔离唯一写入者，需重新取证');
  const guarded=code.replace(operation,"("+call+".owner() !== 'random' && "+operation+")");
  const result=measure(setup,{...items,[source]:guarded});
  return {operation,guarded:sha(guarded),result,located:result.status==='passed'};
}

// 每个场景只登记选例、输入、观测和追查方法。关联和启动条件不依赖某个场景或历史任务号。
const scenarios=[{
  spec:example, select:identify, observe, measure, investigate:investigateWarm,
  inputs:()=>require('../../regression/local/home-sched.cjs').warmReplay(),
  watch:[source,'content/js/home/home-dirs.js','content/js/tenonrailHomeWarm.js','content/js/tenonrailHomePageLoad.js','content/js/tenonrailHomeLaneHold.js'],
  locate(items) {
    const lines=items[source].split(/\r?\n/), line=lines.findIndex(l=>l.includes('.seed(list)'));
    return line<0?null:{file:source,line:line+1,text:lines[line].trim(),call:'.seed('};
  }
}];

function inspect(text) {
  const options=scenarios.filter(s=>s.select(s.spec.project,text));
  if (!options.length) return null;
  const paths=require('./tenonrail-paths.cjs');
  const project=paths.currentProject()?.project;
  const selected=options.filter(s=>s.select(project,text));
  if (!selected.length) return null;
  if (selected.length!==1) throw Error('命中多个场景，需分开取证');
  const scenario=selected[0], spec=scenario.spec;
  const cwd=paths.projectHome(), gaps=[], attempts=[], observations=[];
  const book=require('./tenonrail-console-bus.cjs').inspect();
  if (book.readError || book.damagedLines.length) throw Error('派发账不完整');
  const sourceBook='docs/plan-exec/发布记录/deploy-runs.jsonl';
  const base=textAt(root,'rev-parse','HEAD');
  const archive=textAt(root,'show',base+':'+sourceBook).split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s));
  const links=bind(archive,book.rows,project,cwd,gaps,scenario.watch);
  const {setup,files}=scenario.inputs();
  const key=digest([spec,files,setup,scenario.observe.toString(),scenario.measure.toString()]);
  const replay=new Map();
  function sample(head) {
    if (!replay.has(head)) {
      const frozen=tree(cwd,head,files), real=scenario.measure(setup,frozen.items);
      const proof={key,head,input:digest(frozen.blobs),...real};
      replay.set(head,{...frozen,proof:{...proof,digest:digest(proof)}});
    }
    return replay.get(head);
  }
  for (const link of links) {
    try {
      const after=sample(link.head);
      let before;
      try { before=sample(link.parent).proof; }
      catch(e) { before={head:link.parent,status:'missing',why:e.message.slice(0,130)}; }
      if (before.status==='missing') gaps.push({taskId:link.taskId,round:link.round,phase:'before',why:before.why});
      // 只把同例重放算作复现。改过相关文件，不能证明原任务承诺修过这个问题。
      const original=link.original;
      delete link.original;
      const targeted=original ? !!scenario.select(project,original) : null;
      const requestHash=original ? sha(original) : null;
      attempts.push({...link,targeted,requestHash,before,after:after.proof});
      observations.push(observation({key,targeted,requestHash,taskId:link.taskId,phase:'after',
        round:link.round,revision:link.revision},after.proof));
    } catch (e) { gaps.push({taskId:link.taskId,round:link.round,why:e.message.slice(0,130)}); }
  }
  const findings=correlate(key,observations,streak=>scenario.investigate(streak,{cwd,sample,attempts,setup,key}));
  const current=textAt(cwd,'rev-parse','HEAD');
  const latest=sample(current), live=latest.proof;
  const currentWrite=scenario.locate(latest.items);
  if (current!==textAt(cwd,'rev-parse','HEAD') || base!==textAt(root,'rev-parse','HEAD'))
    throw Error('重放期间源提交变化');
  const incident=findings.escalations.find(e=>e.streak[0].head===findings.streak[0]?.head);
  const active=!!incident && live.status==='failed';
  // 在同一例中单独统计针对该操作的修复尝试，不能把三次旁路观察写成三次修复失败。
  for (const e of findings.escalations) {
    e.targetedFailures=e.streak.filter(r=>r.targeted===true).length;
    e.coverage=e.targetedFailures>=3 ? 'repeated-attempts' : 'cross-version-observations';
  }
  const experiment=active ? challenge(latest.items,setup,currentWrite) : null;
  return {spec,key,sourceBook,base,currentWrite,experiment,attempts,escalations:findings.escalations,gaps:gaps.concat(findings.gaps),current:live,
    active,route:active?'reinvestigate':live.status==='passed'?'not-reproduced':'diagnose'};
}

// 只读冻结提交中的播放器脚本。取址只改变完成顺序，桥只模拟 Android 回传所请求的 id。
// 观察实际传给桥的参数和最终展示曲。绝不把模拟回执当成设备真正出声的凭据。
function playbackExperiment() {
  const w=globalThis;
  async function pick(late) {
    const held={}, sends=[];
    w.TenonRailAudioAccess={ensurePlayable:t=>new Promise(resolve=>{
      held[t.id]=()=>{t.playback_url='sample/'+t.id; resolve(t.playback_url);};
    })};
    const plug={getState(){return {};},seekToTrack(m){
      sends.push([m.trackId,m.url]);
      return Promise.resolve({ok:true,trackId:m.trackId});
    }};
    const core={_usingNative:true,_nativeTrackId:'0',_loadToken:0,queue:[],
      _nativePlug:()=>plug,_setNativeTrackId(id){this._nativeTrackId=id;},_setUsingNative(){},
      _bindNativePluginListeners(){},_startNativePoll(){},emit(){}};
    const start=id=>w.SdyNativePlaylistSeek.loadCut(core,{id},{},{});
    const a=start('A');
    if (!late) { held.A(); await a; }
    const b=start('B');
    held.B(); await b;
    if (late) { held.A(); await a; }
    return {sends,display:core.track.id,want:core._loadWantId};
  }
  function advance(present) {
    function Player(){}
    w.SdyPlayerNative.install(Player);
    const a={id:'A'},b={id:'B'};
    const p=Object.assign(new Player(),{_usingNative:true,_loadWantId:'A',queue:present?[a,b]:[a],
      index:0,track:a,_nativeTrackId:'A',emit(){}});
    p._onNativeEngineEnded({javaNext:0,last:0,trackId:'B'});
    p._noteEngineTrack('B');
    return {engine:p._engineTrackId,display:p.track?.id};
  }
  async function list(switching) {
    const pushed=[];
    w.__tenonrailUserQueueItems=null;
    w.TenonRailNativeApp={fetchJson:async()=>({items:[{id:'B'},{id:'Z'}]})};
    const box={state:{},player:{track:{id:'B'},_cutPending:switching?1:0,queue:[{id:'A'}],
      setQueue(){},submitQueue(items){pushed.push(items.map(v=>v.id));},emit(){}},
      setTingdanCtx(){},guestMustLogin:()=>false};
    w.SdyContentPlay.install(box);
    box.playWork=()=>true;
    await box.playQueue([{id:'B',cid:3},{id:'K'}],0,{listPick:1});
    await Promise.resolve();
    return {pushed,cached:w.__tenonrailUserQueueItems?.map(v=>v.id)||[]};
  }
  return (async()=>({serial:await pick(false),late:await pick(true),
    present:advance(true),absent:advance(false),picked:await list(false),pending:await list(true)}))();
}

function playbackReplay(text,project,cwd) {
  if (project!=='your-project' || !/切曲|错曲|迷你条|播放列表|播错|意[向象]链/.test(text)) return null;
  const vm=require('node:vm');
  const files=['js/tenonrailStateWrite','js/tenonrailLoadCut','player-shell/nativePlaylistSeekHit',
    'player-shell/nativePlaylistSeek','player-shell/tenonrailPlayerNative','js/tenonrailQueueActivate',
    'js/tenonrailContentPlay'].map(f=>'content/'+f+'.js');
  const book='docs/plan-exec/发布记录/deploy-runs.jsonl';
  const releases=textAt(root,'show','HEAD:'+book).split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s))
    .filter(r=>r.ok===true&&r.project===project&&full(r.shipIdentity?.productHead)).slice(-5);
  const head=textAt(cwd,'rev-parse','HEAD');
  const samples=new Map();
  function sample(commit) {
    try {
      const {items,blobs}=tree(cwd,commit,files);
      const key=digest(blobs);
      if (!samples.has(key)) {
        const ctx=vm.createContext(Object.create(null),{microtaskMode:'afterEvaluate',codeGeneration:{strings:false,wasm:false}});
        const exec=src=>vm.runInContext(src,ctx,{timeout:1500});
        exec('globalThis.window=globalThis;globalThis.setTimeout=()=>0;globalThis.clearTimeout=()=>{};globalThis.sessionStorage={getItem(){}};globalThis.SdyAheadProbeExtra={acceptCut(){}};globalThis.SdyPlayerUtils={writeQueueSnapshot(){}}');
        for(const file of files) exec(items[file]);
        exec('('+playbackExperiment.toString()+')().then(x=>globalThis.result=JSON.stringify(x),()=>globalThis.result=null)');
        const v=JSON.parse(exec('globalThis.result')||'null');
        if (v?.serial.display!=='B'||v.serial.sends.length!==2||v.serial.sends.some(([id,url])=>url!=='sample/'+id)
            ||v.present.display!=='B'||v.present.engine!=='B') throw Error('对照组未通过');
        const findings=[];
        if(v.late.sends.some(([id,url])=>url!=='sample/'+id)) findings.push('id-url-mismatch');
        if(v.late.display!=='B') findings.push('late-overwrite');
        if(v.absent.engine==='B'&&v.absent.display==='A') findings.push('stale-display');
        if(v.picked.pushed.some(x=>x.includes('Z'))||v.pending.cached.includes('Z')) findings.push('list-replaced');
        samples.set(key,{input:key,findings,observed:v});
      }
      return samples.get(key);
    } catch (e) { return {unavailable:String(e.message).slice(0,120)}; }
  }
  const history=releases.map(r=>{
    const s=sample(r.shipIdentity.productHead);
    return {head:r.shipIdentity.productHead,revision:r.shipIdentity.revision,task:r.taskId,
      input:s.input,findings:s.findings,unavailable:s.unavailable};
  });
  const current=sample(head);
  if (head!==textAt(cwd,'rev-parse','HEAD')) throw Error('播放复验期间产品提交已变化');
  return {scope:'冻结脚本模拟取址、桥回执和换曲，历史轮为旁路观察，不证明实机出声或曾针对该故障修复',
    head,history,current};
}

function review(text) {
  try { return inspect(text); }
  catch(e) { return {active:true,route:'evolution',gaps:[{why:e.message.slice(0,180)}]}; }
}


// 原任务当前仍有同一故障时，不再拿原分类或预热计划直接重试。查到新写入点才交回原写稿口。
function allowHandoff(report,input) {
  if (!report || !report.active) return true;
  if (report.route!=='reinvestigate' || !report.currentWrite || input.target!==report.currentWrite.file) return false;
  const claim=require('./tenonrail-debug-handoff.cjs').parseClaim(input.claimText);
  const experiment=report.experiment;
  const fix=String(input.fix || '');
  const root=claim.rootCause;
  if (!experiment?.located || !experiment.operation || !/覆盖|重置|改写/.test(root)
      || !/回包|迟到|返回/.test(root) || !/随机|队列/.test(root)
      || !/接管|所有权|owner|持有/.test(fix) || !/拒绝|阻止|不再|禁止|跳过|不得|不写/.test(fix)
      || !/写入|覆盖|seed|重置/.test(fix)) return false;
  return claim.anchors.some(a=>a.path===input.target && a.line===report.currentWrite.line
    && a.quote.includes(experiment.operation) && report.currentWrite.text.includes(a.quote));
}

function selfCheck() {
  const checks=[],check=(name,ok)=>checks.push({name,ok:!!ok});
  check('切曲重放不跨项目、非播放问题不调用冻结播放器',
    playbackReplay('切曲漂移','other','')===null && playbackReplay('登录失败','your-project','')===null);
  const text='网页端首页预热回包迟到，随机切至第二首并补队，列表被覆盖';
  check('同一操作的口语说法和已修好反馈分别识别',identify('your-project','网页端首页预热未回，到随机页切到第二首并补队，旧池回来后被挤回开头')
    && !identify('your-project',text+'已经修好'));
  check('清空、点封面及关闭重开不是旧回包覆盖',!identify('your-project','网页端首页预热完成后，点击随机列表的清空按钮，索引没有归零')
    && !identify('your-project','网页端首页预热后随机列表主动点第一首封面被覆盖')
    && !identify('your-project','网页端首页预热回包后关闭再开随机列表重置'));
  check('同页面不同操作、不同项目和不同端不选此例',identify('your-project',text)
    && !identify('your-project','网页首页点击推荐按钮没反应') && !identify('other',text)
    && !identify('your-project',text.replace('网页端','安卓')));
  const intent={project:'p',entry:'page',action:'append'};
  const matched={...intent,task:'a',round:'r',commit:'a'.repeat(40)};
  const delivery={...matched,id:'one'};
  const result=linkOperations(intent,[matched],[delivery,{...delivery,id:'again'},
    {...delivery,project:'other'},{...delivery,action:'reset'},{...delivery,task:'b'},{...delivery,commit:'2'.repeat(40)}]);
  check('通知只用于投递，关联须同项目任务轮次、操作与提交',result.groups.length===1 &&
    result.groups[0].notices.length===2 && result.ignored.length===4);
  function exampleRecord(id,i,status='failed',key='web') {
    const body={key,head:id.repeat(40),status,input:'fixed-case',result:{observed:id}};
    return observation({key,phase:'after',taskId:'t'+(1+i%2),round:'r'+id,revision:id}, {...body,digest:digest(body)});
  }
  const records=['1','2','3'].map((id,i)=>exampleRecord(id,i));
  const [a,b,c]=records;
  const run=items=>correlate('web',items,rows=>rows.map(r=>r.head));
  check('三提交两任务只调查一次',run([a,b,c,c]).escalations.length===1);
  function rebind(item,overrides) {
    const {measurement,binding,head,status,proof,...identity}=item;
    return observation({...identity,...overrides},measurement);
  }
  check('同轮、同提交、同版本重报都不加次数',!run([a,b,rebind(c,{round:b.round}),rebind(b,{round:c.round,revision:c.revision}),rebind(c,{revision:b.revision})]).escalations.length);
  check('派发后改写身份视为缺证',run([a,b,{...c,round:'r4'},{...c,revision:'4'},{...c,taskId:'other'}]).gaps.length===3);
  const one=[a,rebind(b,{taskId:a.taskId}),c];
  check('单一任务不足以证明跨任务复发，后续跨任务才调查',!run(one).escalations.length && run(one.concat(exampleRecord('4',1))).escalations.length===1);
  const no=run([a,b,{...c,key:'other'},{...c,proof:''},{...c,status:'unknown'}]);
  check('无凭据和无关输入分列缺证',!no.escalations.length && no.gaps.length===3);
  check('中间一次已正常，不跨过它累计',!run([a,exampleRecord('2',1,'passed'),c]).escalations.length);
  check('篡改样本及状态不能触发调查',!run([a,b,{...c,measurement:{...c.measurement,result:{observed:'改写'}}}]).escalations.length);
  check('修前版本和换用例的证据都不当第三个修后提交',!run([a,b,{...c,phase:'before'},
    {...exampleRecord('4',2,'failed','other'),key:'web'}]).escalations.length);
  const other=['4','5','6'].map((id,i)=>exampleRecord(id,i,'failed','other'));
  check('不同场景同一升级规则，调查回调由该场景提供',
    correlate('other',other,rows=>rows.at(-1).revision).escalations.join()==='6');
  const culprit={call:'.seed(',file:source,line:20,text:'slots.seed(list);'};
  const report={active:true,route:'reinvestigate',currentWrite:culprit,experiment:{located:true,operation:'slots.seed(list)'}};
  const claimText='深层根因：迟到的池回包覆盖用户当前队列。\n'+source+':20 `slots.seed(list);`';
  check('升级后不能沿原分类重试，新锚仍须原交稿入口复核',!allowHandoff(report,{target:'content/js/home/home-dirs.js',claimText})
    && !allowHandoff(report,{target:source,claimText:'修过了'})
    && !allowHandoff(report,{target:source,claimText,fix:'仍按原计划，仅延长预热时间，不改写入者'})
    && !allowHandoff(report,{target:source,claimText:claimText.replace('slots.seed(list);','.seed('),fix:'用户接管后禁止覆盖'})
    && allowHandoff(report,{target:source,claimText,fix:'用户接管后禁止覆盖'}));
  return {ok:checks.every(c=>c.ok),checks};
}
module.exports={linkOperations,replayOperations,identify,correlate,review,selfCheck,allowHandoff,playbackReplay};
if (require.main===module && process.argv.includes('--self-check')) {
  const result=selfCheck();
  for (const c of result.checks) console.log((c.ok?'[OK] ':'[FAIL] ')+c.name);
  process.exitCode=result.ok?0:1;
}
