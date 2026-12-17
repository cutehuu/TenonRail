'use strict';
/**
 * 鲁班锁 · 候选复验，首个主行为通过后固定候选，按各自的实物输入续验。
 * 探针由调用侧登记。提议方没有传入执行函数、修改链位或签收实物的入口。
 */
const crypto=require('node:crypto');
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const valid=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);

function identity(binding) {
  const {project,taskId,runId,version,base,environment}=binding;
  if (![project,taskId,runId].every(s=>typeof s==='string' && s.trim()) ||
      ![version,base,environment].every(valid)) throw Error('候选缺原单、原派发、基准或验证环境');
  return digest([project,taskId,runId,version,base,environment]);
}

function assess(probe,raw) {
  const row=probe.inspect(raw);
  if (!row || typeof row.ok!=='boolean' || !row.ok && !row.reason) throw Error('缺可复算的实物结论 '+probe.id);
  return row;
}

function readBack(probe,saved,stamp) {
  if (!saved || saved.stamp!==stamp || saved.proof!==digest([stamp,saved.raw])) return null;
  const verdict=assess(probe,saved.raw);
  return verdict.ok ? {...saved,verdict} : null;
}

// 各项单独留原始读数。复开失败只重测复开；主行为未通过前不假设后续入口可用。
async function advance({binding,candidate,probes,previous,store}) {
  const owner=identity(binding);
  if (!valid(candidate) || !Array.isArray(probes) || !probes.length ||
      probes.some(p=>!/^[a-z][a-z0-9-]*$/.test(p.id) || !p.entry || !valid(p.revision)) ||
      new Set(probes.map(p=>p.id)).size!==probes.length) throw Error('候选或复验登记不完整');
  if (previous && previous.owner!==owner) throw Error('任务、版本、派发或环境已变，不能沿用旧候选');
  if (previous?.fixed && previous.candidate!==candidate) throw Error('主行为已达到，继续验证已保存候选');
  const same=previous?.candidate===candidate;
  const main=probes[0].id, results={}, executed=[];
  const state={owner,binding,candidate,main,fixed:false,stage:'checking',results};
  if (previous?.main && previous.main!==main) throw Error('主入口不可改选');
  const fingerprint=(probe,inputs)=>digest([owner,candidate,probe.id,probe.entry,probe.revision,inputs]);
  for (const probe of probes) {
    const input=await probe.inputs();
    if (!valid(input)) throw Error('缺本次构建与入口实物 '+probe.id);
    const stamp=fingerprint(probe,input);
    let row=same && readBack(probe,previous.results[probe.id],stamp);
    if (!row) {
      const raw=await probe.observe();
      executed.push(probe.id);
      if (await probe.inputs()!==input) throw Error('验证期间实物已变 '+probe.id);
      const verdict=assess(probe,raw);
      row={stamp,input,entry:probe.entry,revision:probe.revision,raw,proof:digest([stamp,raw]),verdict};
    }
    results[probe.id]=row;
    if (probe.id===main) state.fixed=row.verdict.ok;
    // 只保存到刚取得实物的步骤。中断后其余有效的独立证据仍可由同一份记录复算。
    const pending=Object.fromEntries(probes.filter(p=>!results[p.id] && same && previous.results[p.id])
      .map(p=>[p.id,previous.results[p.id]]));
    await store({...state,results:{...pending,...results}});
    if (!state.fixed) break;
  }
  for (const probe of probes) {
    const row=results[probe.id];
    if (row && row.stamp!==fingerprint(probe,await probe.inputs())) throw Error('收尾前实物已变 '+probe.id);
  }
  state.failed=Object.keys(results).filter(k=>!results[k].verdict.ok);
  state.stage=!state.fixed?'revise':state.failed.length?'recheck':'verified';
  await store(state);
  return {state,executed};
}

// 本判定只可减少新提议，不授权施工或发布。最后状态仍由归档方从实物独立判定。
function mayReplace(state) {
  const row=state?.results?.[state.main];
  return !!state && state.stage==='revise' && state.fixed===false && row?.verdict?.ok===false &&
    !!row.verdict.reason && valid(row.stamp) && row.proof===digest([row.stamp,row.raw]);
}


// 构建和验证分别核对输入。主入口、独立对照及单点反证由项目登记，按本次变动选择。
function impact(recipe,source) {
  const {before,files,config}=source;
  if(!before || !files || !valid(config) || !recipe?.entry || !valid(recipe.revision) ||
     !recipe.sources?.length || !recipe.suites?.length) throw Error('缺输入、配置、入口或套件登记');
  const names=[...new Set([...Object.keys(before),...Object.keys(files)])].sort();
  if(!names.length || ![...Object.values(before),...Object.values(files)].every(valid))
    throw Error('构建输入摘要不完整');
  const changed=names.filter(name=>before[name]!==files[name]);
  const affected=changed.filter(name=>recipe.sources.includes(name));
  if(!affected.length || changed.some(name=>!recipe.sources.includes(name)))throw Error('候选缺受管构建范围');
  if(new Set(recipe.suites.map(s=>s.id)).size!==recipe.suites.length ||
     recipe.suites.some(s=>!Array.isArray(s.sources)||!valid(s.revision)||!s.entry ||
       !/^[a-z][a-z0-9-]*$/.test(s.id)))throw Error('套件登记重复或不完整');
  const selected=recipe.suites.map(s=>({id:s.id,role:s.role,
    paths:affected.filter(name=>s.sources.includes(name))})).filter(s=>s.paths.length);
  const required=new Set(['entry','control',...(recipe.counterproof?['counterproof']:[])]);
  if(!selected.length || selected.some(s=>!required.has(s.role)) ||
      [...required].some(role=>!selected.some(s=>s.role===role)) ||
      selected[0].role!=='entry' || recipe.suites.find(s=>s.id===selected[0].id).entry!==recipe.entry)
    throw Error('改动未覆盖主入口、对照或必要反证 '+recipe.entry);
  for(const name of affected)for(const role of required) {
    if(!selected.some(s=>s.role===role && s.paths.includes(name)))throw Error(name+' 缺 '+role);
  }
  return {changed,selected,signature:digest([recipe.entry,recipe.revision,source,selected])};
}

async function rebuild({binding,recipe,previous,store}) {
  const owner=identity(binding);
  if(previous && (previous.owner!==owner || identity(previous.binding)!==owner))throw Error('构建归属已变');
  const source=await recipe.source();
  const plan=impact(recipe,source);
  const candidate=digest([owner,source.before,source.files]);
  if(previous?.fixed && previous.candidate!==candidate)throw Error('已验候选不能被另一份修改替换');
  const main=plan.selected[0].id;
  if(previous?.main && previous.main!==main)throw Error('主入口不可改选');
  const prior=previous?.build;
  let bundle=await recipe.output(), rebuilt=false;
  if(!prior || prior.candidate!==candidate || digest(prior.plan)!==digest(plan) ||
      prior.proof!==digest([candidate,plan,prior.bundle,prior.raw]) ||
      !bundle || !valid(bundle.hash) || digest(prior.bundle)!==digest(bundle) || recipe.checkBuild(source,bundle,prior.raw)!==true) {
    const raw=await recipe.compile();
    bundle=await recipe.output();
    if(!bundle || !valid(bundle.hash) || !raw || recipe.checkBuild(source,bundle,raw)!==true)
      throw Error('构建未生成当前输入对应的产物 '+recipe.entry);
    rebuilt=true;
    const build={candidate,plan,bundle,raw,proof:digest([candidate,plan,bundle,raw])};
    previous={owner,binding,candidate,main,fixed:!!previous?.fixed,stage:'built',build,results:{}};
    if(digest(await recipe.source())!==digest(source))throw Error('构建期间输入变化');
    await store(previous);
  }
  const build=previous.build;
  const probes=plan.selected.map(row=>{
    const probe=recipe.suites.find(x=>x.id===row.id);
    return {...probe,
      inputs:async()=>{
        if(digest(await recipe.source())!==digest(source) || digest(await recipe.output())!==digest(bundle))
          throw Error('复测期间相关输入或构建变化 '+probe.id);
        const input=await probe.inputs();
        if(!valid(input))throw Error('缺实测环境摘要 '+probe.id);
        return digest([build.proof,input]);
      },
      inspect:raw=>{
        const verdict=probe.inspect(raw,bundle);
        if(!verdict?.ok)return verdict;
        if(row.role==='entry' && (verdict.loaded!==bundle.hash || verdict.entry!==recipe.entry))
          return {ok:false,reason:'实载版本或入口不符 '+probe.id};
        return verdict;
      }
    };
  });
  // 旧包、错入口等取证失败不对已验候选重新开放施工。
  const protect=state=>previous.fixed && !state.fixed ? {...state,fixed:true,stage:'recheck'}:state;
  const result=await advance({binding,candidate,probes,previous,store:state=>store({...protect(state),build})});
  return {...result,state:protect(result.state),build,rebuilt};
}

function selfCheck() {
  const checks=[];
  const probe={id:'open',inspect:raw=>({ok:raw.count===1,reason:raw.count===1?'':'次数不符'})};
  const stamp=digest('input'),raw={count:1};
  const saved={stamp,raw,proof:digest([stamp,raw])};
  const check=(name,ok)=>checks.push({name,ok:!!ok});
  check('同一份有效原件可复算',readBack(probe,saved,stamp));
  check('改读数或改入口失效',!readBack(probe,{...saved,raw:{count:2}},stamp) && !readBack(probe,saved,digest('other')));
  check('不能以旧判词或空对象重新改写',!mayReplace({}) && !mayReplace({stage:'recheck',fixed:true}));
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={advance,rebuild,impact,mayReplace,identity,selfCheck};
