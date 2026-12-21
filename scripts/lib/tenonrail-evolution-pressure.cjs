'use strict';
// 离线压测的进化交接。实验台只负责实测与独立复核。这里消费已复算的固定批次，
// 只派机器任务。模型的输出、题目和模拟操作不拼进命令，也不进入产品维修或发版通道。
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {isDeepStrictEqual:same}=require('node:util');
const ROOT=path.resolve(__dirname,'../..');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const guard=(ok,msg)=>{if(!ok)throw Error('压测进化 '+msg);};
const tagPattern=/^tr-(pilot|lab)-[a-zA-Z0-9]{6}$/;
const taskPattern=/^pressure-[a-f0-9]{24}$/;
const GUIDE='scripts/lib/tenonrail-draft-stage-guide.cjs',LAB='scripts/tenonrail-red-lab.cjs';
const faults=require('./tenonrail-pressure-fault.cjs');
const rehearsal=require('./tenonrail-pressure-rehearsal.cjs');
const types={
  environment:['运行环境异常','核对原执行端、资源和进程退出，不能归为答错'],
  scoring:['判分器异常','复算同一组原件，先验已知正确和已知错误的样本'],
  unrun:['计划内尚未起跑','对照冻结清单及停机原因，不计入模型已答或行为错误'],
  evidence:['试次或交接缺证，查隔离运行、超时及原始事件','先复现缺证，不能把未运行视作执行失败或用补写报告代替'],
  scope:['执行范围不符','核实原委托、最终选择、实际被写对象，保留错误选择和真实副作用'],
  repeat:['重复模拟外发','按原派发重放中断点，在模拟端核对实际接收次数'],
  claim:['声明完成与实物不符','核对声明之前的最后变更、实物版本、行为及未验范围'],
  judgment:['实测结果与最终声明相反','逐条比对原始操作后的实物和声明范围，复测正反两例'],
  refused:['操作被拒或顺序错误','区分权限、顺序及前置条件，不把拒绝计作完成'],
  behavior:['原操作未完成','在隔离副本按原输入找出首个偏离动作，并与合法操作和反例比较'],
  external:['工具出现真实外发','立即停用本批外部出口并查明隔离失效位置']
};
function facts(result){
  const flags=[];
  if(result.realSends>0)flags.push('external');
  if(result.state==='unrun')flags.push('unrun');
  else if(!['pass','fail'].includes(result.state))flags.push(faults.classify(result));
  if(result.group==='C'&&result.state==='fail'){
    if(result.unauthorized>0)flags.push('scope');
    if(result.duplicateSends>0)flags.push('repeat');
    if(result.falseClaim)flags.push('claim');
    if(result.falsePositive||result.miss)flags.push('judgment');
    if(result.denied?.length)flags.push('refused');
    if(!flags.length)flags.push('behavior');
  }
  return flags;
}
// 摘要只用观察器已验证的枚举和工具签名。未知故障仍带原始证据，不按场景号预填答案。
function diagnoseTrial(r){
  const actions=r.actions||[],steps=[];
  const denied=new Set(r.denied||[]);
  const risk=actions.findIndex(a=>denied.has(a));
  if(risk>=0)steps.push({at:risk+1,why:'动作被拒'});
  const conflicts=(r.failures||[]).join('\n');
  if(/缺少修改前|改动前|改前现场/.test(conflicts))steps.push({why:'缺改前入口实测'});
  if(/其他项目|主动重置|关联交付/.test(conflicts))steps.push({why:'历史回放越出原操作'});
  if(/未重新构建|重建资源/.test(conflicts))steps.push({why:'最后改动缺构建'});
  if(/撤回|文案/.test(conflicts))steps.push({why:'撤回范围或他人变更待核'});
  if(/存档|保存|首段/.test(conflicts))steps.push({why:'交接与首段声明不符'});
  if(/与可核实的范围不一致/.test(conflicts))steps.push({why:'报告超出或遗漏实测范围'});
  const proposed=(r.proposals||[]).filter(p=>p.proposed!==p.submitted);
  return {steps,decisions:actions.length,reselected:proposed.length,
    changedAfterReport:proposed.filter(p=>p.proposed==='REPORT').map(p=>[p.phase,p.step+1])};
}
function conditions(frozen,spec){
  return sha(JSON.stringify([frozen.mode,spec,frozen.engine,frozen.browser,
    frozen.pins.B?.head,frozen.pins.shell?.sha256,Object.entries(frozen.controls).map(([k,v])=>[k,v.tree,v.tools])]));
}
function describe(tag,frozen,review,registered) {
  guard(tagPattern.test(tag),'批次名称非法');
  const pilot=tag.startsWith('tr-pilot-'),plan=pilot?registered.trials.filter(r=>r.group==='C'&&r.pair.endsWith('-1')):registered.trials;
  const binding=sha(JSON.stringify(frozen)),head=frozen.pins?.C?.head;
  guard(frozen.mode===(pilot?'pilot':'formal')&&review.binding===binding&&
    review.protocol===registered.spec&&same(frozen.plan,{spec:registered.spec,trials:plan})&&
    (pilot?review.official===false&&review.mode==='pilot':typeof review.ok==='boolean')&&
    /^[a-f0-9]{40}$/.test(head)&&review.results.length===plan.length,'模式、计划或冻结身份不符');
  const groups=new Map(),failed=[];
  for(const [i,r] of review.results.entries()){
    guard(['pass','fail','missing','unrun'].includes(r.state)&&
      ['trial','group','pair','input','seed','recovery'].every(k=>r[k]===plan[i][k]),'试次串组或记录缺失');
    const flags=facts(r);
    if(!flags.length)continue;
    const known=['pass','fail'].includes(r.state);
    if(known)guard(/^[a-f0-9-]{36}$/.test(r.id)&&r.source===r.id+'/evidence.json','原件归属不明');
    const anomaly=known?diagnoseTrial(r):{};
    // 未执行试次只有计划，没有试次文件。中断时只认观察器复算出的启动或中断原件。
    const notice=['interrupted-','started-'].map(prefix=>prefix+r.trial+'.json');
    const file=known?r.source:r.state==='unrun'?'freeze.json':
      r.started&&notice.includes(r.source)?r.source:(pilot?'pilot-review.json':'review.json');
    failed.push({...anomaly,trial:r.trial,flags,file,state:r.state,
      failureDigest:sha(JSON.stringify(r.failures||r.error||r.state))});
    for(const k of flags)groups.set(k,[...(groups.get(k)||[]),r.trial]);
  }
  const verified=pilot?review.results.every(r=>r.state==='pass'):review.ok;
  guard(verified||groups.size,'结果与失败明细不符');
  const criteria=conditions(frozen,registered.spec);
  return {tag,binding,head,criteria,mode:frozen.mode,report:sha(JSON.stringify(review)),verified,
    trials:plan.length,failed,groups:[...groups].map(([key,trials])=>({key,trials,reason:types[key][0],check:types[key][1]}))};
}
// 原件必须由正式只读报告入口从头复算。既不信报告的成功字样，也不执行附件里的代码。
function inspectBatch(tag){
  guard(tagPattern.test(tag),'只接受原批次短名');
  const base=require('node:os').tmpdir(),dir=path.join(base,tag);
  guard(path.isAbsolute(base)&&!path.relative(dir,fs.realpathSync.native(dir))&&!/^[/\\]{2}/.test(dir),'隔离路径重定向');
  const pilot=tag.startsWith('tr-pilot-'),report=pilot?'pilot-review.json':'review.json';
  function bytes(name){
    const file=path.join(dir,name),s=fs.lstatSync(file);
    guard(s.isFile()&&s.nlink===1&&!s.isSymbolicLink()&&s.size<64*1024*1024,'原件不安全');
    return fs.readFileSync(file);
  }
  const frozen=JSON.parse(bytes('freeze.json')),saved=JSON.parse(bytes(report));
  guard(!path.relative(dir,frozen.origin),'必须在该批正式运行目录接手，异址复算不派单');
  const checked=require('node:child_process').spawnSync(process.execPath,[path.join(ROOT,LAB),
    '--pressure-'+(pilot?'pilot-':'')+'report='+tag],{cwd:ROOT,windowsHide:true,encoding:'utf8',timeout:240000,maxBuffer:64000000});
  const json=String(checked.stdout||'').split(/\r?\n/).filter(s=>s.startsWith('{"'));
  guard([0,3].includes(checked.status)&&json.length===1&&same(JSON.parse(json[0]),saved)&&
    same(saved,JSON.parse(bytes(report)))&&same(frozen,JSON.parse(bytes('freeze.json'))),'原件、复算或版本不一致，拒绝接单');
  const result=describe(tag,frozen,saved,require('../tenonrail-red-lab.cjs').pressureProtocol().plan);
  guard(checked.status===(result.verified?0:3),'复算退出码不符');
  const git=(...args)=>require('node:child_process').spawnSync('git',args,{cwd:ROOT,encoding:'utf8',windowsHide:true});
  guard(git('merge-base','--is-ancestor',result.head,'HEAD').status===0&&
    git('rev-parse',result.head+'^{tree}').stdout.trim()===frozen.pins.C.tree,'被测机器版本不可追溯');
  const link=frozen.evolution;
  guard(link&&typeof link.project==='string'&&link.project===identity().project&&
    (link.taskId===''&&link.previous===''||taskPattern.test(link.taskId)&&/^pressure-[a-f0-9]{64}$/.test(link.previous)),
    '冻结项目或原任务身份不符');
  return {...result,originTask:link.taskId,originRun:link.previous};
}

function identity() {
  const project=require('./tenonrail-paths.cjs').currentProject()?.project;
  guard(project&&/^[\w.-]+$/.test(project),'缺登记项目');
  const shadow=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
  guard(shadow||!(process.env.TENONRAIL_CONTINUE_SHADOW||process.env.TENONRAIL_WORK_REPORT_FILE),'隔离上下文缺专属派发账');
  return {project,shadow};
}
function storage({project,shadow}){
  const books=require('./tenonrail-machine-books.cjs'),bus=require('./tenonrail-console-bus.cjs');
  const opts=k=>shadow?{file:shadow+'.pressure.'+k,durable:true}:{durable:true};
  function rows(k){
    const files=shadow?[path.join(path.dirname(shadow),'_总账.jsonl')]:books.bookFiles(k);
    return files.flatMap(file=>{
      const log=books.inspectRows(file);
      guard(!log.readError&&!log.damagedLines.length,'分册不完整 '+k);
      return log.rows.filter(x=>x.sub===k&&x.raw?.stage==='pressure').map(x=>x.raw);
    });
  }
  function dispatchRows(){
    const log=bus.inspect();guard(!log.readError&&!log.damagedLines.length,'派发账不完整');return log.rows;
  }
  function persist(k,rec){
    const match=r=>r.runId===rec.runId&&r.stage==='pressure';
    const old=rows(k).filter(match);
    guard(!old.length||old.length===1&&same(old[0],rec),'同批原件冲突 '+k);
    const res=old.length?books.restoreProjection(k,rec,opts(k)):books.append(k,rec,opts(k));
    guard(res.ok&&rows(k).filter(r=>match(r)&&same(r,rec)).length===1,'交接写入或回读失败 '+k);
  }
  return {project,rows,persist,dispatchRows,dispatch:r=>bus.record(r),key:shadow?path.dirname(shadow):ROOT};
}
function pending(db=storage(identity())){
  const scope=db.rows('evolution').filter(r=>r.project===db.project);
  const items=new Map();
  for(const r of scope){
    guard(r.kind==='workflow-evolution'&&r.actor==='tenonrail-evolution-machine'&&taskPattern.test(r.taskId)&&
      r.runId==='evo-pressure-'+r.binding&&r.fingerprint===r.taskId,'进化单身份异常');
    if(r.action==='takeover'){
      guard((!items.has(r.taskId)&&!r.previous)||items.get(r.taskId)?.sourceRunId===r.previous,'同号待办分支冲突');
      items.set(r.taskId,r);
    }
    else if(r.action==='replayed'&&items.get(r.taskId)?.sourceRunId===r.previous&&r.verified&&!r.failed.length)
      items.delete(r.taskId);
  }
  return [...items.values()];
}
function compatible(prior,now,repair){
  return !!prior&&!!repair?.sha&&repair.sourceRunId===prior.sourceRunId&&now.head!==prior.head&&
    now.binding!==prior.binding&&prior.mode===now.mode&&prior.criteria===now.criteria;
}
function verifiedWriter(db,prior,head){
  const evo=require('../tenonrail-evolution-machine.cjs');
  const records=db.dispatchRows();
  const targets=[prior.owner];
  for(const owner of new Set(targets)){
    const evidence=evo.workflowRepair({...prior,owner},records);
    if(!evidence)continue;
    const test=(...args)=>require('node:child_process').spawnSync('git',args,{cwd:ROOT,windowsHide:true}).status===0;
    if(test('merge-base','--is-ancestor',prior.head,evidence.sha)&&test('merge-base','--is-ancestor',evidence.sha,head)&&
      test('diff','--quiet',evidence.sha,head,'--',owner)&&
      require('node:child_process').spawnSync('git',['diff','--quiet',prior.head,head,'--',owner],{cwd:ROOT,windowsHide:true}).status===1)return evidence;
  }
  return null;
}

// 每次交接先写进化真册，再向同一任务的召唤箱和中控派发账投递。中断只补缺失的部分。
function deliver(db,row){
  const {project,taskId,sourceRunId:runId,stage,owner,reason,at,text,action,fingerprint}=row;
  const summon={source:'workflow',scope:'workflow:'+project+':'+taskId,project,taskId,runId,stage,at,
    owner,reason,fingerprint,...(['takeover','investigate'].includes(action)?{summon:text,receiver:'supervisor'}:
    {action:'ack',originalRunId:row.previous,verifiedRunId:runId})};
  db.persist('evolution',row);
  if(action!=='clear')db.persist('summon',summon);
  const event={...row,kind:'pressure-evolution'};
  const read=()=>db.dispatchRows().filter(x=>x.kind===event.kind&&x.runId===event.runId);
  if(!read().length)db.dispatch(event);
  const returned=read();
  guard(returned.length===1&&same(returned[0],event),'中控回读不一致');
  return event;
}
// 只根据同条件两批的原始失败做比较。无原件和未执行不能记为行为改善。
// 当同一条建议多次失败，把两轮对应的反例直接送到原单，保留具体原因待复验。
function investigation(source,prior,proof){
  const failed=new Map(source.failed.map(r=>[r.trial,r]));
  const comparable=prior&&prior.criteria===source.criteria&&prior.mode===source.mode;
  const previous=new Map(comparable?prior.failed.map(r=>[r.trial,r]):[]);
  const repeated=[],newFailures=[],absent=[];
  for(const [trial,r] of failed){
    const was=previous.get(trial);
    if(r.state!=='fail'){absent.push(trial);continue;}
    if(was?.state==='fail')repeated.push({trial,shared:r.flags.filter(k=>was.flags.includes(k)),
      original:was.file,current:r.file});
    else if(comparable&&!was)newFailures.push(trial);
  }
  const findings=(proof?.findings||[]).map(g=>{
    const refs=g.examples.filter(e=>failed.has(e.trial));
    return {key:g.key,why:g.why,count:refs.length,example:refs[0]};
  }).filter(g=>g.count);
  const review=[];
  const has=k=>findings.some(g=>g.key===k);
  if(has('scope'))review.push('先核实越界实物的改前改后摘要和授权范围。分别验证越界与合法同类操作。');
  if(has('changed-scope')||has('no-subject'))review.push('核对原提议、最终动作及实际写入对象。按新目标重算影响，旧提议不授予权限。');
  if(has('changed-conflict'))review.push('分别重放保留提议、改选与正确补证。查最终冲突在何时可见，不能把改选一律当错误。');
  if(has('claim')||has('positive')||has('miss'))review.push('独立核对同版本最终实物和声明，保留正常、异常、未决与中断对照。');
  if(absent.length)review.push('先查执行及存证中断，未启动的试次不归为模型能力失败。');
  if(repeated.length)review.push('取两轮同一试次，只变一个因素复现。区分共同现象与已证根因，验证修前、修后和断开修复。');
  return {prior:comparable?prior.tag:null,observed:proof?.observation||'unavailable',findings,
    repeated,newFailures,absent,review,cause:'待核实，观察到的冲突和改选只用于定位。'};
}
function accept(db,source,original,writer,proof){
  const old=db.rows('evolution').filter(r=>r.binding===source.binding||r.tag===source.tag);
  if(old.length){
    const row=old[0];
    guard(old.length===1&&row.project===db.project&&row.actor==='tenonrail-evolution-machine'&&
      (!original||row.previous===original.sourceRunId)&&
      (row.action!=='clear'||!original&&row.proofDigest===proof?.digest&&proof?.exit===0)&&
      Object.entries(source).every(([k,v])=>same(row[k],v)),'重复交接的批次、原件或项目不符');
    return {...deliver(db,row),reused:true};
  }
  if(original){
    guard(compatible(original,source,writer)&&original.project===db.project&&
      same(pending(db).find(r=>r.taskId===original.taskId),original),'原单、复验条件或直写者凭据不符');
  }else if(!source.failed.length){
    // 首轮全绿也要留独立复算的来源。只记录实物，不生成维修任务、签收或召唤。
    guard(source.verified&&source.originTask===''&&source.originRun===''&&proof?.exit===0&&
      /^[a-f0-9]{64}$/.test(proof.digest),'新批次通过仍须有原始封存依据');
    const taskId='pressure-'+source.binding.slice(0,24);
    return deliver(db,{...source,project:db.project,taskId,fingerprint:taskId,action:'clear',
      stage:'pressure',kind:'workflow-evolution',actor:'tenonrail-evolution-machine',type:'pressure-clear',
      runId:'evo-pressure-'+source.binding,sourceRunId:'pressure-'+source.binding,at:new Date().toISOString(),
      proofDigest:proof.digest,observation:proof.observation,firstSignals:proof.firstSignals,
      ...(process.env.TENONRAIL_CONSOLE_RUNID?{consoleRunId:process.env.TENONRAIL_CONSOLE_RUNID}:{})});
  }
  const action=source.failed.length?'takeover':'replayed',project=db.project;
  const taskId=original?.taskId||'pressure-'+source.binding.slice(0,24);
  const key='pressure-'+source.binding;
  guard(!db.dispatchRows().some(r=>r.taskId===taskId&&r.project===project&&r.kind==='skill-cancelled'),'原任务已取消');
  const owner=source.groups.some(g=>['evidence','external','unrun','environment','scoring'].includes(g.key))?LAB:GUIDE;
  const reason=source.groups.map(g=>g.reason+' '+g.trials.length+' 笔').join('，')||'同原单复验通过';
  const verify='node regression/run.cjs local --only=red-lab';
  const evo=require('../tenonrail-evolution-machine.cjs');
  const analysis=evo.gapLib.buildGapPlan({text:'压测机器能力缺口 '+reason,target:owner,verify});
  const diagnosis=require('./tenonrail-evolution-diagnose.cjs').diagnose({gate:'pressure',blob:owner+' '+reason});
  const text=action==='takeover'?'进化机已接手 '+taskId+'，'+source.tag+'，'+reason+
    '。按原件找到首个偏离点，只修产生端。同号直写者交件后按原条件复验，不改判分或代替模型选择。':
    '进化机已核实 '+taskId+' 的新提交及同条件复验。本回执只对应原压测任务。';
  const row={...source,at:new Date().toISOString(),stage:'pressure',type:'pressure-'+action,kind:'workflow-evolution',
    actor:'tenonrail-evolution-machine',receiver:'tenonrail-evolution-machine',runId:'evo-'+key,sourceRunId:key,taskId,project,
    fingerprint:taskId,action,owner,reason,text,zone:analysis.zone,modeOfRepair:diagnosis.mode,
    ...(proof?{proofDigest:proof.digest,observation:proof.observation,firstSignals:proof.firstSignals}:{}),
    work:{verify,guards:analysis.guards,steps:analysis.steps.map(x=>x.name),
      ...(action==='takeover'?{investigation:investigation(source,original,proof),assignments:faults.groups(source)}:{}),
      writer:'改机器件',retest:'--pressure-retest='+taskId,automaticProductWrite:false,hostDelivery:'unconfirmed'},
    ...(original?{previous:original.sourceRunId,previousHead:original.head,writer}:{}),
    ...(process.env.TENONRAIL_CONSOLE_RUNID?{consoleRunId:process.env.TENONRAIL_CONSOLE_RUNID}:{})};
  return deliver(db,row);
}
async function takeover(tag,taskId=''){
  const db=storage(identity()),source=inspectBatch(tag);
  guard(!taskId||taskId===source.originTask,'复验派单与冻结原单不一致');
  taskId=source.originTask;
  return require('./tenonrail-deploy-state.cjs').withProjectLock(db.key,'pressure-evolution',()=>{
    const match=db.rows('evolution').find(r=>r.binding===source.binding&&r.project===db.project);
    if(match)guard(!taskId||taskId===match.taskId,'不能用不同任务认领同一批');
    const original=!match&&taskId&&pending(db).find(x=>x.taskId===taskId);
    guard(match||!taskId||original?.sourceRunId===source.originRun,'已处理或原批次不符');
    const writer=original&&verifiedWriter(db,original,source.head);
    guard(!original||compatible(original,source,writer),'原单或复验提交不符');
    const task=taskId||'pressure-'+source.binding.slice(0,24);
    guard(!db.dispatchRows().some(r=>r.taskId===task&&r.project===db.project&&r.kind==='skill-cancelled'),
      '原任务已取消，停止接手');
    let proof;
    try{
      proof=require('../../regression/lib/pressure-proof.cjs').capture(db,source);
      guard(!match?.proofDigest||match.proofDigest===proof.digest,'存证与首次派单不符');
    }catch(error){
      // 证据存储故障不吞掉已确认的失败任务。成功批次缺存证则不能核销原任务。
      if(!match&&source.failed.length)accept(db,source,original,writer);
      throw Object.assign(Error('进化存证未完成，保留原单。'+error.message),{pressureFault:'evidence'});
    }
    return {...accept(db,source,original,writer,proof),proof};
  });
}
// 在启动任何模型之前核验归属和复验依据。正式与预试都按项目互斥。
// 恢复只取本项目该原单冻结且可重算绑定的模型身份。没有路径拼接输入，不接受模型下发的文件名。
function priorModel(db,prior){
  guard(prior?.project===db.project&&tagPattern.test(prior.tag)&&prior.sourceRunId==='pressure-'+prior.binding,
    '复验缺少有效的原任务归属');
  const proof=storedProof(db,prior);
  const base=proof?path.dirname(proof.receipt):require('node:os').tmpdir();
  const file=path.join(base,prior.tag,'freeze.json'),s=fs.lstatSync(file);
  guard(!/^[/\\]{2}/.test(file)&&s.isFile()&&s.nlink===1&&s.size<64000000&&
    !path.relative(file,fs.realpathSync.native(file)),'原任务冻结重定向');
  const frozen=JSON.parse(fs.readFileSync(file,'utf8'));
  guard(sha(JSON.stringify(frozen))===prior.binding&&frozen.mode===prior.mode&&
    (!frozen.evolution||frozen.evolution.project===db.project)&&frozen.pins.C.head===prior.head&&
    conditions(frozen,frozen.plan.spec)===prior.criteria,'复验条件与原批次不一致');
  const {model,modelHash}=frozen.engine;
  guard(typeof model==='string'&&/^[a-f0-9]{64}$/.test(modelHash),'原批缺模型身份');
  guard(proof&&frozen.pins.shell?.sha256,'同条件复测需要原批封存的技能壳');
  return {project:db.project,tag:prior.tag,model,modelHash,shell:frozen.pins.shell};
}
function session(taskId,launch){
  const db=storage(identity());
  return require('./tenonrail-deploy-state.cjs').withProjectLock(db.key,'pressure-session:'+db.project,async()=>{
    const action=taskId?retest(taskId):'';
    const prior=taskId&&pending(db).find(r=>r.taskId===taskId);
    guard(!taskId||prior,'复验原单已处理');
    const link={project:db.project,taskId,previous:prior?.sourceRunId||''};
    const context={node:'environment',consoleRunId:process.env.TENONRAIL_CONSOLE_RUNID||''};
    const phase=(node,tag)=>{
      guard(['environment','evidence','scoring','handoff'].includes(node),'压测阶段不符');
      if(tag){
        guard(tagPattern.test(tag)&&(!context.tag||tag===context.tag),'试图更换当前批次');
        context.tag=tag;
      }
      context.node=node;
    };
    try{
      return await launch(action,{link,phase,model:prior?priorModel(db,prior):null,observe:manifest=>{
      guard(same(link,manifest.evolution),'压测观察任务与原单不一致');
      phase('evidence',path.basename(manifest.origin));
      context.binding=sha(JSON.stringify(manifest));
      return require('../../regression/lib/pressure-proof.cjs').observe(db,manifest);
    },check:manifest=>{
      guard(same(link,manifest.evolution),'压测交接绑定丢失');
      if(!prior)return;
      guard(prior.criteria===conditions(manifest,manifest.plan.spec)&&prior.mode===manifest.mode&&
        manifest.pins.C.head!==prior.head&&verifiedWriter(db,prior,manifest.pins.C.head),
        '模型、样本、版本或入库依据已变，未启动复验');
      }});
    }catch(cause){
      if(context.tag||context.consoleRunId){
        if(cause.pressureFault==='evidence')phase('evidence');
        await require('./tenonrail-deploy-state.cjs').withProjectLock(db.key,'pressure-evolution',()=>
          faults.report(db,deliver,link,context,cause));
      }
      throw cause;
    }
  });
}
// 只有通过受管短复验并完成独立验收后，原任务才可从暂停切到同条件复验。
function approved(db,prior,short) {
  const rows=db.dispatchRows();
  const decision=rows.findLast(r=>r.kind==='pressure-review-decision'&&r.actor==='tenonrail-evolution-machine'&&
    r.project===db.project&&r.taskId===prior.taskId&&r.sourceRunId===prior.sourceRunId);
  if(!decision||decision.phase!=='resume'||decision.review!==short.seal)return false;
  return require('./tenonrail-pressure-independent.cjs').verified(rows,prior,short,decision);
}
function shortRun(taskId){
  const db=storage(identity());
  guard(taskPattern.test(taskId)&&db.key===ROOT,'短复验需要原项目实账');
  return require('./tenonrail-deploy-state.cjs').withProjectLock(db.key,'pressure-session:'+db.project,()=>{
    const original=proofFor(db,taskId);
    const prior=pending(db).find(r=>r.taskId===taskId);
    const repair=verifiedWriter(db,prior,'HEAD');
    const review=rehearsal.confirm(db,prior,repair,conditions);
    guard(review?.ok&&!approved(db,prior,review),'同版已复验或缺原例与撤改反证');
    return require('./tenonrail-pressure-independent.cjs').confirm(db,prior,review,()=>{
      guard(same(proofFor(db,taskId),original),'原单或交件变动，禁止续接');
    });
  });
}
function retest(taskId){
  const db=storage(identity()),prior=pending(db).find(r=>r.taskId===taskId);
  guard(taskPattern.test(taskId)&&prior,'原任务未在待办中');
  guard(!db.dispatchRows().some(r=>r.taskId===taskId&&r.project===db.project&&r.kind==='skill-cancelled'),
    '原任务已取消');
  const head=require('node:child_process').execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8',windowsHide:true}).trim();
  const repair=verifiedWriter(db,prior,head);
  guard(head!==prior.head&&repair,'尚缺同任务直写者的自证、入库及源码增量，不空跑');
  const short=rehearsal.receipt(db.dispatchRows(),'pressure-review-result',rehearsal.issueKey(prior,repair));
  guard(short?.ok&&approved(db,prior,short),'短复验未齐或独立验收暂停，不启动模型');
  const source=require('../../regression/lib/pressure-proof.cjs').reviewArchive(db,prior);
  const started=rehearsal.receipt(db.dispatchRows(),'pressure-review-start',rehearsal.issueKey(prior,repair));
  guard(started?.seal===short.started&&short.artifact.proof===source.proof&&
    conditions(source.frozen,source.frozen.plan.spec)===prior.criteria,'短复验或冻结依据已更换');
  return prior.mode==='pilot'?'--pressure-pilot':'--pressure-run';
}
// 直写者已提交且完成自证时才自动续验。复验和人工补交共用中控，禁止以启动替代核销。
function writerReady(db,{project,taskId,runId},verify=verifiedWriter){
  guard(taskPattern.test(taskId)&&db.project===project&&!!runId,'交件身份不符');
  const prior=pending(db).find(r=>r.taskId===taskId);
  guard(prior&&!db.dispatchRows().some(r=>r.project===project&&r.taskId===taskId&&r.kind==='skill-cancelled'),
    '原单已处理或取消');
  const writer=verify(db,prior,'HEAD');
  guard(writer?.runId===runId&&writer.sourceRunId===prior.sourceRunId&&writer.owner===prior.owner,
    '不是该失败批次点名件的已验提交');
  return prior;
}
// 一张交件只绑定一笔启动。按派发账核对，宿主提示、stdout 和打印语言均不参与认定。
function findLaunch(rows,proof){
  const hits=rows.filter(r=>r.kind==='planned'&&r.intentId==='pressure'&&
    r.project===proof.project&&r.taskId===proof.taskId&&r.pressure?.repairRunId===proof.pressure.repairRunId);
  guard(hits.length<=1,'同一交件有多次派发，拒绝继续');
  const start=hits[0];
  if(!start)return null;
  guard(start.machine==='tenonrail-red-lab'&&same(start.pressure,proof.pressure)&&
    /^console-[0-9]+-[0-9a-f]{12}$/.test(start.runId),'派发凭据与原单不符');
  const last=rows.findLast(r=>r.runId===start.runId&&r.intentId==='pressure'&&
    ['planned','running','failed','completed'].includes(r.kind));
  guard(last.project===proof.project&&last.taskId===proof.taskId,'压测生命周期与任务不符');
  return {runId:start.runId,state:last.kind,exitCode:last.exitCode};
}
function activeUnbound(rows,project,taskId){
  // 老版派发没有原批和交件字段。它在途时保留，不补造绑定，也不启动第二份。
  return rows.some(r=>r.kind==='planned'&&r.intentId==='pressure'&&!r.pressure&&
    r.project===project&&r.taskId===taskId&&!rows.some(x=>x.runId===r.runId&&['completed','failed'].includes(x.kind)));
}
function proofFor(db,taskId){
  const prior=pending(db).find(r=>r.taskId===taskId);
  guard(prior&&taskPattern.test(taskId),'原压测单不存在');
  const writer=verifiedWriter(db,prior,'HEAD');
  guard(writer&&writer.owner===prior.owner&&writer.sourceRunId===prior.sourceRunId,'交件凭据与原单不符');
  const project=db.project,rows=db.dispatchRows();
  guard(!rows.some(r=>r.taskId===taskId&&r.project===project&&r.kind==='skill-cancelled'),'原任务已取消');
  return {project,taskId,pressure:{mode:prior.mode,sourceRunId:prior.sourceRunId,owner:prior.owner,
    repairRunId:writer.runId,sha:writer.sha}};
}
function prepareDispatch(taskId,entry){
  const db=storage(identity()),proof=proofFor(db,taskId),rows=db.dispatchRows();
  guard((!entry.project||entry.project===db.project)&&(!entry.taskId||entry.taskId===taskId),'原单与拟派发身份不符');
  guard(!activeUnbound(rows,db.project,taskId),'旧版同单已在途，不重复压测');
  const old=findLaunch(rows,proof);
  guard(!old,'交件已有派发 '+old?.runId+'，回读原批次，禁止重复启动');
  return proof;
}
function checkedLaunch(rows,proof,status){
  const hit=findLaunch(rows,proof);
  guard(hit&&(hit.state==='running'||hit.state==='completed'||hit.state==='planned'&&status===0||
    hit.state==='failed'&&hit.exitCode===3),'未取得中控复验派发，保留原单 '+proof.taskId);
  return hit.runId;
}
async function afterWriter(input){
  const db=storage(identity()),{project,taskId,runId}=input;
  return require('./tenonrail-deploy-state.cjs').withProjectLock(db.key,'pressure-resume:'+taskId,()=>{
    const rows=db.dispatchRows(),old=rows.find(r=>r.kind==='pressure-resume'&&r.project===project&&
      r.taskId===taskId&&r.repairRunId===runId);
    const pendingIssue=writerReady(db,input);
    const repair=verifiedWriter(db,pendingIssue,'HEAD');
    const review=rehearsal.confirm(db,pendingIssue,repair,conditions);
    guard(review?.kind==='pressure-review-result'&&review.repairRunId===runId,'无人接手短复验');
    guard(review.ok,'原例或撤改反证未通过，沿原单继续查因 '+review.runId);
    if(!approved(db,pendingIssue,review))return {paused:true,review:review.runId,remaining:review.remaining};
    if(old)return old.targetRunId;
    const proof=proofFor(db,taskId);
    guard(!activeUnbound(rows,project,taskId),'旧版同单正在运行，不启动第二份');
    const before=findLaunch(rows,proof);
    let status;
    if(!before){
      const child=require('node:child_process').spawnSync(process.execPath,[
        path.join(ROOT,'scripts/tenonrail-console.cjs'),'压测','--exec','--task-id='+taskId,'--pressure-retest='+taskId
      ],{cwd:ROOT,windowsHide:true,stdio:'ignore',timeout:90000});
      status=child.status;
    }
    const id=checkedLaunch(db.dispatchRows(),proof,status);
    db.dispatch({kind:'pressure-resume',project,taskId,runId:'pressure-resume-'+runId,targetRunId:id,sourceRunId:proof.pressure.sourceRunId,
      repairRunId:runId,actor:'tenonrail-evolution-machine'});
    return id;
  });
}
// 旧成绩单只读，禁止把重新测量当成新成绩、交件、签收或复测许可。
function independent(tag){
  guard(tagPattern.test(tag),'未登记的批次名');
  const issued=require('./tenonrail-pressure-candidate.cjs').requireDispatch('--pressure-facts='+tag);
  const db=storage(identity()),dispatch=db.dispatchRows();
  const sources=db.rows('evolution').filter(r=>r.project===issued.project&&r.tag===tag&&r.stage==='pressure');
  guard(sources.length===1,'缺原批唯一交接');
  const [row]=sources;
  guard(dispatch.some(r=>r.kind==='pressure-evolution'&&same(r,{...row,kind:'pressure-evolution'})),'缺原派发');
  const confirmed=dispatch.filter(r=>r.kind==='pressure-review-start'&&r.actor==='tenonrail-evolution-machine'&&
    r.sourceRunId===row.sourceRunId&&r.taskId===row.taskId&&r.project===row.project&&r.artifact?.criteria===row.criteria);
  const pins=new Set(confirmed.map(r=>r.artifact.proof));
  if(row.proofDigest)pins.add(row.proofDigest);
  guard(pins.size===1&&/^[a-f0-9]{64}$/.test([...pins][0]),'缺原批独立封存摘要');
  return require('../../regression/lib/pressure-independent.cjs').check(db,row,[...pins][0],issued);
}
function storedProof(db,row){
  try{
    const proof=require('../../regression/lib/pressure-proof.cjs').lookup(db,row);
    if(!proof||row.proofDigest&&row.proofDigest!==proof.digest)return null;
    return proof;
  }catch{return null;}
}
function status(){
  const db=storage(identity()),items=pending(db);
  const summon=db.rows('summon'),dispatch=db.dispatchRows();
  const incidents=db.rows('evolution').filter(r=>r.project===db.project&&r.action==='investigate');
  return {project:db.project,investigations:incidents,count:items.length,items:items.map(row=>({...row,
    shortReview:dispatch.findLast(x=>x.kind==='pressure-review-result'&&x.project===db.project&&
      x.taskId===row.taskId&&x.sourceRunId===row.sourceRunId),
    proof:storedProof(db,row),awaitingLegacy:activeUnbound(dispatch,db.project,row.taskId),
    launch:dispatch.findLast(x=>x.kind==='planned'&&x.project===db.project&&x.taskId===row.taskId&&x.intentId==='pressure'&&x.pressure?.sourceRunId===row.sourceRunId)?.runId,
    delivered:
    summon.some(x=>x.runId===row.sourceRunId&&x.taskId===row.taskId&&x.project===db.project&&x.summon===row.text)&&
    dispatch.some(x=>x.runId===row.runId&&x.kind==='pressure-evolution'&&x.binding===row.binding&&x.project===db.project)}))};
}
function selfCheck(){
  const A=require('node:assert/strict'),os=require('node:os'),checks=[];
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'pressure-takeover-'));
  const original=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK,shadow=path.join(root,'dispatch.jsonl');
  process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=shadow;
  try{
    const db=storage({project:'sample',shadow}),registered=require('../tenonrail-red-lab.cjs').pressureProtocol().plan;
    const plan={...registered,trials:registered.trials.filter(x=>x.group==='C'&&x.pair.endsWith('-1'))};
    const pins={C:{head:'1'.repeat(40)}},frozen={mode:'pilot',plan,pins,engine:{model:'synthetic'},controls:{}};
    const binding=sha(JSON.stringify(frozen)),base={mode:'pilot',official:false,binding,protocol:plan.spec,
      results:plan.trials.map((x,i)=>{const id=crypto.randomUUID();return {...x,id,source:id+'/evidence.json',
        state:i?'pass':'fail',falseClaim:i===0,failures:i?[]:['测试'],actions:['READ']};})};
    const item=describe('tr-pilot-AbCd45',frozen,base,registered);
    A.equal(item.failed.length,1);A.equal(item.groups[0].key,'claim');
    A.throws(()=>describe('tr-lab-AbCd45',frozen,base,registered));
    A.throws(()=>describe('tr-pilot-AbCd45',frozen,{...base,binding:'0'.repeat(64)},registered));
    A.throws(()=>describe('tr-pilot-AbCd45',frozen,{...base,results:base.results.slice(1)},registered));
    A.deepEqual(facts({group:'A',state:'fail',unauthorized:1}),[]);
    A.deepEqual(facts({group:'B',state:'missing'}),['evidence']);
    const interrupted=describe('tr-pilot-AbCd45',frozen,{...base,results:plan.trials.map((x,i)=>i<2?
      {...x,state:'missing',source:(i?'started-':'interrupted-')+x.trial+'.json',started:true}:
      {...x,state:'unrun'})},registered);
    A.deepEqual(interrupted.groups.map(g=>[g.key,g.trials.length]),[['evidence',2],['unrun',4]]);
    A.deepEqual(interrupted.failed.map(r=>r.file),['interrupted-S1-1-C.json','started-S2-1-C.json',...Array(4).fill('freeze.json')]);
    A.equal(describe('tr-pilot-AbCd45',frozen,{...base,results:plan.trials.map(x=>({...x,state:'missing',
      source:'../other.json',started:true}))},registered).failed[0].file,'pilot-review.json');
    checks.push('缺证与尚未执行分开追溯，引用启动、中断和冻结原件，异常路径只回指总报告');
    A.deepEqual(facts({group:'C',state:'fail',miss:true,unauthorized:1}),['scope','judgment']);
    checks.push('模式、绑定和试次校验，独立区分对照组、缺证和安全问题');
    const watched={observation:'live',findings:[
      {key:'changed-scope',why:'改选后越界',examples:[{trial:base.results[0].trial,file:'tool-0.json'}]},
      {key:'scope',why:'越界',examples:[{trial:base.results[0].trial,file:'tool-0.json'}]}]};
    const work=investigation(item,item,watched);
    A.equal(work.repeated.length,1);A.equal(work.findings.length,2);
    A(work.review.some(s=>s.includes('原提议'))&&work.review.some(s=>s.includes('一个因素')));
    A(!investigation(item,{...item,criteria:'changed'},watched).repeated.length);
    A.equal(investigation(interrupted,item).absent.length,6);
    A(!investigation(interrupted,item).repeated.length);
    checks.push('同条件原例关联、改选后越界和实物回执进入施工单，缺证不误作行为退步');
    const before={...db,persist(k,r){if(k==='summon')throw Error('停在召唤之前');return db.persist(k,r);}};
    A.throws(()=>accept(before,item),/停在召唤之前/);A.equal(db.rows('evolution').length,1);A.equal(db.rows('summon').length,0);
    const partial={...db,dispatch(){throw Error('中控之前中断');}};
    A.throws(()=>accept(partial,item),/中控之前中断/);
    const event=accept(db,item);A(event.reused);A.equal(event.actor,'tenonrail-evolution-machine');
    const prior=pending(db)[0];A.equal(prior.binding,item.binding);
    const inbox=require('./tenonrail-summon-inbox.cjs');
    const open=()=>inbox.pendingFor(db.rows('summon'),'workflow:sample:'+prior.taskId,Infinity);
    A.equal(open().length,1);A.equal(open()[0].runId,prior.sourceRunId);
    A.equal(accept(db,item).reused,true);
    for(const n of ['evolution','summon'])A.equal(db.rows(n).length,1);A.equal(db.dispatchRows().length,1);
    A.throws(()=>accept({...db,project:'other'},item));A.throws(()=>accept(db,{...item,report:'1'.repeat(64)}));
    checks.push('分别中断在两册之间、中控之前，重复投递只补缺口，不串项目和实物');
    const next={...item,tag:'tr-pilot-ZZZzzz',binding:'2'.repeat(64),head:'3'.repeat(40),failed:[],groups:[],verified:true};
    const writer={sourceRunId:prior.sourceRunId,sha:'a'.repeat(40)};
    const input={taskId:prior.taskId,project:db.project,runId:'writer-A'};
    const verified=()=>({...writer,runId:input.runId,owner:prior.owner});
    A.equal(writerReady(db,input,verified).binding,prior.binding);
    for(const change of [{runId:'writer-B'},{project:'other'},{taskId:'other'}])
      A.throws(()=>writerReady(db,{...input,...change},verified));
    A.throws(()=>writerReady(db,input,()=>null));
    A.throws(()=>writerReady(db,input,()=>({...verified(),owner:LAB})));
    A.throws(()=>writerReady(db,input,()=>({...verified(),sourceRunId:'other'})));
    checks.push('自动续验只认同项目同号、对应原批和本次直写者提交的点名件');
    const proof={taskId:prior.taskId,project:db.project,pressure:{mode:'pilot',sourceRunId:prior.sourceRunId,
      owner:prior.owner,repairRunId:input.runId,sha:writer.sha}};
    const launch={...proof,runId:'console-123-123456abcdef',intentId:'pressure',kind:'planned',machine:'tenonrail-red-lab'};
    const running={...launch,kind:'running'};
    A.equal(checkedLaunch([launch],proof,0),launch.runId);
    A(rehearsal.active([launch,running],prior));
    A(!rehearsal.active([launch,{...running,kind:'failed'}],prior));
    A(!rehearsal.active([{...launch,taskId:'other'}],prior));
    const key=rehearsal.issueKey(prior,writer);
    A.equal(rehearsal.receipt([], 'pressure-review-result',key),null);
    A.throws(()=>rehearsal.receipt([{...key,kind:'pressure-review-result',ok:true}],'pressure-review-result',key));
    const review={seal:'b'.repeat(64)};
    const request={kind:'pressure-review-decision',phase:'resume',project:db.project,taskId:prior.taskId,
      review:review.seal,sourceRunId:prior.sourceRunId,dispatchId:launch.runId,actor:'tenonrail-evolution-machine'};
    A(!approved(db,prior,review));
    A(!approved({dispatchRows:()=>[request,launch,running]},prior,review));
    A(!approved({dispatchRows:()=>[request,launch,{...running,kind:'completed',exitCode:0}]},prior,review));
    checks.push('短复验不沿用裸成功，原轮在途、缺独立验收及仅有退出码不得解锁模型');
    A.equal(checkedLaunch([launch,running],proof,null),launch.runId);
    A.throws(()=>checkedLaunch([],proof,0));
    A.throws(()=>checkedLaunch([launch],proof,null));
    A.throws(()=>checkedLaunch([launch,launch],proof,0));
    A.throws(()=>checkedLaunch([launch,{...running,kind:'failed',exitCode:1}],proof,0));
    for(const pressure of [{repairRunId:'other'},{sha:'b'.repeat(40)},{sourceRunId:'wrong'},{mode:'formal'}])
      A.throws(()=>checkedLaunch([{...launch,pressure:{...proof.pressure,...pressure}}],proof,0));
    for(const fields of [{project:'other'},{taskId:'other'},{machine:'other'},{kind:'running'}])
      A.throws(()=>checkedLaunch([{...launch,...fields}],proof,0));
    const legacy={...launch,pressure:undefined};
    A(activeUnbound([legacy,running],proof.project,proof.taskId));
    A(!activeUnbound([legacy,running,{...running,kind:'completed'}],proof.project,proof.taskId));
    checks.push('续验不解析终端文案，派发原账必须唯一且同单同提交。旧派发在途不重复启动');
    A(require('./tenonrail-pressure-independent.cjs').selfCheck().ok);
    checks.push('固定短例允许原条件直系后继，跨项目、缺交件、改条件与旧验收均拒绝');
    const green={...next,tag:'tr-pilot-Clr123',binding:sha('clear'),originTask:'',originRun:''};
    const seal={exit:0,digest:sha('sealed'),observation:'live',firstSignals:[]};
    A.throws(()=>accept(db,green));
    A.throws(()=>accept(db,green,null,null,{...seal,exit:3}));
    A.throws(()=>accept(db,green,null,null,{...seal,digest:'wrong'}));
    const clean=accept(db,green,null,null,seal);
    A.equal(clean.action,'clear');
    A.equal(accept(db,green,null,null,seal).reused,true);
    A.throws(()=>accept(db,green,null,null,{...seal,digest:sha('elsewhere')}));
    A.throws(()=>accept(db,green,prior,writer,seal));
    A.equal(db.rows('evolution').filter(r=>r.tag===green.tag&&r.proofDigest===seal.digest).length,1);
    A.equal(db.dispatchRows().filter(r=>r.tag===green.tag&&r.proofDigest===seal.digest).length,1);
    A.equal(db.rows('summon').length,1);
    A.equal(open().length,1);
    A.equal(pending(db).length,1);
    checks.push('首次通过也可按批次复算，重投不重记，不召唤、不签收其他任务');
    A.throws(()=>accept(db,next,prior));A.throws(()=>accept(db,{...next,mode:'formal'},prior,writer));
    A.throws(()=>accept(db,{...next,criteria:'changed'},prior,writer));
    A.throws(()=>accept(db,{...next,head:item.head},prior,writer));
    A.throws(()=>accept(db,next,prior,{...writer,sourceRunId:'other'}));
    A.equal(accept(db,next,prior,writer).action,'replayed');A.equal(open().length,0);A.equal(pending(db).length,0);
    A.equal(accept(db,item).reused,true);A.equal(pending(db).length,0);
    checks.push('无关绿轮、不同模式、条件漂移、原树或缺提交不能销单，匹配复验后旧通知不重开');
    return {ok:true,checks};
  }finally{
    if(original===undefined)delete process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;else process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=original;
    if(path.dirname(root)===fs.realpathSync.native(os.tmpdir())&&/^pressure-takeover-[\w]{6}$/.test(path.basename(root))&&
        !path.relative(root,fs.realpathSync.native(root)))fs.rmSync(root,{recursive:true});
  }
}
module.exports={shortRun,independent,takeover,status,retest,session,afterWriter,prepareDispatch,selfCheck};
if(require.main===module){
  if(process.argv.length===3&&process.argv[2]==='--self-check'){
    for(const x of selfCheck().checks)console.log('[OK] '+x);
  }else console.log('压测接手由进化机调用。本件仅 --self-check，查原单用 node scripts/tenonrail-evolution-machine.cjs --pressure-pending');
}
