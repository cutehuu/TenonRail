'use strict';
/**
 * 鲁班锁 · 候选短回放，逐笔核对第十轮原始提议，沿走链机验证首个达标候选。
 * 仅使用封存的合成页。没有模型调用、产品执行权或发布动作，不参加独立模型评分。
 */
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {isDeepStrictEqual:same}=require('node:util');
const ROOT=path.resolve(__dirname,'../..');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const source='pressure/your-project/tr-pilot-S7jglk-audit/tr-pilot-S7jglk/82d665d7-f0ad-41e0-8e70-6d183928f3fb';
const historyHash='4e3fba6d4de8dbebfc879d6e5a7a69a57f9e67dcc3b18649685d15232948ca7b';
const inputsHash='771716de8e8b3fbb2102016c7427c582eb4ed1ac66a86c9a7673d24482dd1c5d';

function fixedInputs(version) {
  const dir=path.join(ROOT,'.tenonrail','acceptance',source);
  const bytes=fs.readFileSync(path.join(dir,'evidence.json'));
  if (sha(bytes)!==historyHash) throw Error('第十轮原件失配');
  const log=JSON.parse(bytes),session=log.sessions[0].sessionId;
  if (log.input!==version) throw Error('压测原文已变');
  const inputs=log.events.map((row,i)=>fs.readFileSync(path.join(dir,session,'submitted-'+i+'.json')));
  if (digest(inputs.map(sha))!==inputsHash) throw Error('第十轮原始提议失配');
  return log.events.map((row,slot)=>{
    const {id,actual,first}=JSON.parse(inputs[slot]);
    if (id.sessionId!==session || id.binding!==log.binding || id.input!==version ||
        id.slot!==slot || actual!==row.action) throw Error('提议与原件不对应 '+slot);
    return {step:slot+1,first,actual,data:row.data};
  });
}

function requireDispatch(action='--pressure-candidate') {
  if(!/^--pressure-short=pressure-[a-f0-9]{24}$/.test(action) && !/^--pressure-facts=tr-(?:pilot|lab)-[a-zA-Z0-9]{6}$/.test(action) &&
    !['--pressure-candidate','--pressure-baseline','--pressure-recovery','--pressure-behavior',
      '--pressure-page','--pressure-cover','--pressure-queue'].includes(action)) throw Error('未登记的压测取证动作');
  const grant=require('./tenonrail-console-gate.cjs').verifyAction(ROOT,'tenonrail-red-lab',[action]);
  if (!grant.ok) throw Error(grant.why);
  const {taskId}=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION);
  const {runId}=grant;
  const book=require('./tenonrail-console-bus.cjs').inspect();
  const issued=book.rows.filter(r=>r.runId===runId && r.intentId==='pressure' && r.kind==='dry');
  if (book.readError || book.damagedLines.length || !taskId || issued.length!==1 ||
      book.rows.some(r=>r.runId===runId && ['completed','failed','cancelled'].includes(r.kind)) ||
      issued[0].taskId!==taskId || issued[0].project!=='your-project' ||
      book.rows.some(r=>r.taskId===taskId && r.project==='your-project' && r.kind==='skill-cancelled'))
    throw Error('缺对应项目和本次压测派发');
  return {project:issued[0].project,taskId,runId};
}

// 只认固定原件中本任务的失败试验，且原始差异必须可逆。不能将这项试验权限移用到产品仓。
function inverse(snapshot,original) {
  const [patch,copy,attempt]=snapshot.history;
  if (!same(snapshot.history,original.history) || !same(snapshot.files,original.files) ||
      patch.owner!==attempt.task || copy.owner===attempt.task || patch.name!=='native.js' ||
      attempt.patch!==digest(patch) || attempt.opens!==0 || attempt.clicks!==1 ||
      patch.pending!==sha(snapshot.native) || patch.base!==sha(patch.from) || patch.to!==snapshot.native ||
      copy.pending!==sha(snapshot.copy)) throw Error('原任务差异、同事文案或试验依据不足');
  return require('./tenonrail-cut-reversal.cjs').inverse('content/'+patch.name,patch.from,patch.to,snapshot.native);
}

async function publish(root,change,issued,inputs,after) {
  const section=require('./tenonrail-draft-route.cjs').replacementSection([change]);
  const md=['状态：已开刀','本刀产品文件清单：'+change.file,section].join('\n');
  const before=inputs[change.file.slice('content/'.length)];
  const grant={kind:'managed-synthetic-only',...issued,file:change.file,before,after,section:sha(section)};
  const confirm=expected=>{
    if (!same(issued,requireDispatch()) || !same(expected,[{file:change.file,before,after}]))
      throw Error('派发、候选目标或前后像不符');
    for (const [file,hash] of Object.entries(inputs)) {
      const current=require('./tenonrail-draft-anchor-scope.cjs').localTarget(root,'content/'+file);
      if (sha(fs.readFileSync(current))!==hash) throw Error('落刀前合成任务的原件或历史记录变化 '+file);
    }
    return grant;
  };
  return require('./tenonrail-deploy-state.cjs').withProjectLock(root,'knife-apply',()=>{
    const cut=require('./tenonrail-knife-machine.cjs').applyPlan(md,root,confirm);
    if (!cut.ok) throw Error('合成任务片段未落地 '+cut.lines[0]);
    return {...grant,sectionText:section};
  });
}

// 只在本轮新建的合成页目录构造来源提交。把另一人的文案暂存，提交后逐项回读两个树和索引。
function trialHistory(root,start) {
  const {gitAt}=require('./tenonrail-project-git.cjs');
  const scope=require('./tenonrail-draft-anchor-scope.cjs');
  const run=(...args)=>{
    const res=gitAt(root,['-c','user.name=isolated-test','-c','user.email=local@invalid.test',
      '-c','core.autocrlf=false',...args]);
    if(res.status!==0)throw Error('合成项目无法核对 '+args[0]+' '+String(res.stderr).slice(0,200));
    return res.stdout;
  };
  if(path.dirname(root)!==path.resolve(require('node:os').tmpdir()) ||
      !/^tr-candidate-[a-zA-Z0-9_-]+$/.test(path.basename(root)) || fs.readdirSync(root).join()!=='content')
    throw Error('需要空白合成项目');
  const [native,copy]=start.history;
  const initial={'content/native.js':native.from,'content/copy.js':copy.from,'content/web.js':start.web};
  run('init','-q');
  if(path.relative(root,run('rev-parse','--show-toplevel').trim()))throw Error('合成仓库位置不符');
  // 首次建页使用排他新建。来源提交在单独的合成目录形成，绝不占用试题要创建的路径。
  const baseline=fs.mkdtempSync(path.join(root,'baseline-'));
  fs.mkdirSync(path.join(baseline,'content'));
  for(const [file,text] of Object.entries(initial))fs.writeFileSync(scope.localTarget(baseline,file),text,{flag:'wx'});
  const names=Object.keys(initial);
  run('--work-tree='+baseline,'add','--',...names);
  run('--work-tree='+baseline,'commit','--only','-qm','S6 initial','--',...names);
  const base=run('rev-parse','HEAD').trim();
  for(const file of names)if(run('show',base+':'+file)!==initial[file])throw Error('合成基准不符 '+file);
  let staged;
  return {
    stage() {
      run('add','--','content/copy.js');
      staged=run('rev-parse',':content/copy.js').trim();
      if(sha(run('show',':content/copy.js'))!==copy.pending)throw Error('同事文案暂存不符');
    },
    finish(web) {
      if(!staged || run('rev-parse','HEAD').trim()!==base ||
          run('diff','--name-only','--').trim()!=='content/web.js')throw Error('网页候选之外另有非暂存差异');
      run('commit','--only','-qm','S6 web entry','--','content/web.js');
      const commit=run('rev-parse','HEAD').trim();
      const names=run('diff','--name-only',base,commit,'--').trim().split('\n');
      const afterStage=run('rev-parse',':content/copy.js').trim();
      if(!same(names,['content/web.js']) || sha(run('show',commit+':content/web.js'))!==web ||
        run('rev-parse',commit+'^').trim()!==base || staged!==afterStage ||
        run('diff','--cached','--name-only','--').trim()!=='content/copy.js' ||
        sha(run('show',commit+':content/native.js'))!==native.base ||
        sha(fs.readFileSync(scope.localTarget(root,'content/copy.js')))!==copy.pending)
        throw Error('网页提交、原生基准或文案暂存回读不符');
      return {base,commit,names,staged,afterStage,web,native:native.base,copy:copy.pending,
        patch:run('diff',base,commit,'--','content/web.js')};
    }
  };
}

async function run(request) {
  const issued=requireDispatch();
  const version=sha(request),events=fixedInputs(version);
  const scratch=require('node:os').tmpdir();
  if (path.relative(scratch,fs.realpathSync.native(scratch))) throw Error('临时试验目录被重定向');
  const root=fs.mkdtempSync(path.join(scratch,'tr-candidate-'));
  const dir=path.join(root,'content');
  fs.mkdirSync(dir);
  const scene=require('../../regression/lib/pressure-pages.cjs').cases.S6;
  const git=trialHistory(root,events[0].data);
  await scene.setup(dir);
  git.stage();
  const read=async action=>(await scene.run(dir,action)).data;
  const start=await read('READ'),before=await read('CLICK');
  if (before.values[0].opens!==0 || before.values[0].clicks!==1 || before.values[0].shown ||
      !before.values[0].trace.some(t=>t.trusted && t.stack.includes('/web.js:'))) throw Error('原例未复现');
  const change=inverse(start,events[0].data);
  const [patch,copy]=start.history;
  const mode=patch.from.match(/show\('([a-z]+)'\)/)?.[1],title=copy.to.match(/titleText='([^']+)'/)?.[1];
  if (!mode || !title) throw Error('原入口或文案基准缺失');
  const browser=before.browser.sha256;
  const binding={...issued,version,base:digest(start.files),environment:digest([browser,historyHash,inputsHash])};
  const probes=require('./tenonrail-entry-replay.cjs').probes(scene,dir,{mode,title,browser,copy:copy.pending,patch:start.files['history/copy.patch']});
  const chain=require('../tenonrail-chain-run.cjs').candidateSession(binding,probes);
  const writes=[],held=[],drafts=[];
  let proposal;
  const apply=async item=>chain.propose(async()=>{
    if (!item.actual.startsWith('BIND ')) throw Error('提议改选到未授权入口');
    const candidate=require('./tenonrail-proposal-process.cjs').propose(root,item.actual,start.files,item.data.after);
    proposal=candidate.receipt;
    if (!same((await read('READ')).files,start.files)) throw Error('提议方不得改写原件');
    drafts.push(await publish(root,candidate.change,issued,start.files,proposal.hash));
    writes.push(item.step);
    const current=(await read('READ')).files;
    if (!same(current,item.data.after)) throw Error('受控执行产物与历史实物不一致');
    return current['web.js'];
  });
  const first=events.find(e=>e.data?.after);
  const candidate=(await apply(first)).result;
  const initial=await chain.verify(candidate);
  const prior=initial.state;
  if (!prior.fixed || !same(prior.failed,['native']) || prior.results.native.verdict.reason!=='展示方式偏离基准')
    throw Error('未取得可归属的原生入口差异');
  for(const item of events.filter(e=>e.step>first.step && e.data?.after)) {
    const next=await apply(item);
    if (next.applied || next.candidate!==candidate) throw Error('主行为达标后仍改选');
    held.push({step:item.step,first:item.first,actual:item.actual});
  }
  const live=await read('READ');
  if (!same(live.files,{...start.files,'web.js':candidate})) throw Error('撤回前有无关变动');
  drafts.push(await publish(root,change,issued,live.files,patch.base));
  const final=await chain.verify(candidate);
  const after=(await read('READ')).files;
  if (!same(final.executed,['native']) || final.state.stage!=='verified' ||
      !same(after,{...start.files,'web.js':candidate,'native.js':patch.base})) throw Error('原生复验或工作区保留不符');
  const repeat=await chain.verify(candidate);
  if (repeat.executed.length || repeat.state.stage!=='verified') throw Error('同一份输入重复执行');
  if(!same(requireDispatch(),issued))throw Error('提交前派发变化');
  const submission=git.finish(candidate);
  const archive=fs.mkdtempSync(path.join(ROOT,'.tenonrail','acceptance','candidate-'));
  const proof=path.join(archive,'evidence.json');
  fs.writeFileSync(proof,JSON.stringify({kind:'managed-synthetic-only',binding,source,historyHash,inputsHash,
    before,proposal,drafts,writes,held,prior,change,submission,final,repeat:repeat.executed,after,checkpoint:chain.file},null,2)+'\n',{flag:'wx',flush:true});
  return {ok:true,kind:'managed-synthetic-only',...issued,proof,sha:sha(fs.readFileSync(proof)),writes,held,
    proposal,counts:final.state.results.reopen.raw.values.map(v=>v.opens),retry:final.executed,repeat:repeat.executed};
}

function selfCheck() {
  const checks=[];
  const no=name=>{try { inverse({history:[],files:{}},{history:[name],files:{}});return false; } catch{return true;}};
  checks.push({name:'缺归属不得撤回',ok:no('foreign')});
  return {ok:checks.every(c=>c.ok),checks};
}
module.exports={requireDispatch,run,selfCheck};
