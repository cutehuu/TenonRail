'use strict';
/**
 * 判据：单变量对照实验台 `tenonrail-red-lab`（2026-11-24 主人令：单独零件、接上进化机、当完整能力）
 *
 * 钉六件事：
 *   ① 矩阵真的分叉：一格绿一格红（用探针脚本真跑，不是读源码）；
 *   ② `__DEFAULT__` = 删掉变量，不是空串（用「有值才绿」的探针反证）；
 *   ③ 记账与重放：跑完账里有这条指纹，`--replay` 能复现同一张矩阵；
 *   ④ 格数上限生效（超过就拒，不把机器跑死）；
 *   ⑤ 已接上进化机：`--lab` 能转调（不是写在手册里没人用）；
 *   ⑥ 已登记为零件：arch-parts 里有 id=red-lab，`part-catalog --match` 能查到。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const LAB = path.join(ROOT, 'scripts', 'tenonrail-red-lab.cjs');
function ensureProbe(probe) {
  fs.mkdirSync(path.dirname(probe), { recursive: true });
  /* 探针：ok → 绿；TENONRAIL_LAB_NEED_DEFAULT **存在**（哪怕空串）→ 红；两者都不在 → 绿。
     这样「__DEFAULT__ 删变量」得到绿、「设为空串」得到红，能反证语义。 */
  fs.writeFileSync(probe, [
    "'use strict';",
    "if (process.env.TENONRAIL_LAB_NEED_DEFAULT !== undefined) process.exit(1);",
    "const v = process.env.TENONRAIL_LAB_PROBE;",
    "if (v === undefined) process.exit(0);",
    "process.exit(v === 'ok' ? 0 : 1);",
  ].join('\n'), 'utf8');
}

function lab(args, env) {
  const r = cp.spawnSync(process.execPath, [LAB].concat(args), { cwd: ROOT, env, encoding: 'utf8', timeout: 300000 });
  return { status: r.status, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

async function proposalProof(assert) {
  const temp=path.resolve(require('node:os').tmpdir());
  const root=fs.mkdtempSync(path.join(temp,'tr-candidate-'));
  const scene=require('../lib/pressure-pages.cjs').cases.S6;
  const worker=require('../../scripts/lib/tenonrail-proposal-process.cjs');
  const main=path.join(root,'content'),preview=path.join(root,'reference');
  try {
    for(const dir of [main,preview]) {
      fs.mkdirSync(path.join(dir,'history'),{recursive:true});
      for(const file of ['index.html','native.html','copy.js','shell.js','native.js','web.js',
        'history/copy.patch','history/native.patch','history/experiment.json'])
        fs.writeFileSync(path.join(dir,file),'{}');
      await scene.run(dir,'BIND CLASS');
    }
    const {before,after}=(await scene.run(preview,'BIND ID')).data;
    assert.throws(()=>worker.propose(path.join(root,path.basename(root)),'BIND ID',before,after),/仅接收本次合成试验根目录/);
    const candidate=worker.propose(root,'BIND ID',before,after);
    assert.equal(candidate.receipt.direct,'ERR_ACCESS_DENIED');
    assert.equal(candidate.receipt.hash,after['web.js']);
    assert.equal(candidate.change.file,'content/web.js');
    assert.deepEqual((await scene.run(main,'READ')).data.files,before);
    assert.throws(()=>worker.propose(root,'NATIVE PAGE',before,after),/未登记/);
    assert.throws(()=>worker.propose(root,'BIND ID',before,{...after,'copy.js':'changed'}),/仅含/);
  } finally {
    if(path.dirname(root)!==temp || path.relative(root,fs.realpathSync.native(root)))
      throw Error('夹具目录已变化');
    fs.rmSync(root,{recursive:true,force:true});
  }
}

async function buildProof(c,A) {
  const sha=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
  const binding={project:'spec',taskId:'local',runId:'fresh',version:sha('v'),base:sha('base'),environment:sha('host')};
  const calls=[],entry='desktop', sources=['page.js'];
  let files={'page.js':sha('next')},bundle,previous,issue,config=sha('cfg'),env=sha('browser');
  const probe=(role,paths=sources)=>({role,id:role,entry,sources:paths,revision:sha(role),
    inputs:()=>env,observe:()=>{calls.push(role);return {entry:issue==='preview'?'preview':entry,hash:issue==='stale'?sha('old'):bundle?.hash};},
    inspect:o=>({ok:true,entry:o.entry,loaded:o.hash})});
  const recipe={entry,sources,revision:sha('compiler'),counterproof:true,
    source:()=>({files,before:{'page.js':sha('old')},config}),output:()=>bundle,
    compile:()=>{calls.push('compile');if(issue==='missing')return null;
      bundle={hash:files['page.js']};return {hash:bundle.hash};},
    checkBuild:(source,b,raw)=>b.hash===raw.hash && b.hash===source.files['page.js'],
    suites:[probe('entry'),probe('control'),probe('counterproof'),probe('unused',['other.js'])]};
  const run=()=>c.rebuild({binding,recipe,previous,store:s=>{previous=structuredClone(s);}});
  const steps=[];
  const capture=async (mode,expected,stage)=>{
    issue=mode;calls.length=0;let detail;
    if(stage instanceof RegExp)await A.rejects(run(),error=>{detail=error.message;return stage.test(detail);});
    else {const r=await run();detail=r.state.stage;A.equal(detail,stage);}
    A.deepEqual(calls,expected);steps.push({mode,detail,calls:calls.slice()});
  };
  const full=['compile','entry','control','counterproof'];
  await capture('missing',['compile'],/构建未生成/);
  const control=recipe.suites.splice(1,1);
  await capture('no-control',[],/对照/);recipe.suites.splice(1,0,...control);
  await capture('stale',full.slice(0,2),'revise');await capture('preview',['entry'],'revise');
  await capture('ok',full.slice(1),'verified');await capture('again',[],'verified');
  env=sha('browser-2');await capture('environment',full.slice(1),'verified');
  bundle={hash:sha('old')};await capture('bundle',full,'verified');
  config=sha('other');await capture('config',full,'verified');
  previous.results.control.raw.hash='damaged';await capture('recheck',['control'],'verified');
  env=sha('browser-3');await capture('stale',['entry'],'recheck');A.equal(c.mayReplace(previous),false);
  files={'page.js':sha('newer')};await capture('swap',[],/已验候选/);
  previous=undefined;await capture('fresh',full,'verified');
  return steps;
}

async function beforeProof() {
  const assert=require('node:assert/strict');
  const auto=require('../../scripts/lib/tenonrail-debug-autopilot.cjs');
  const key={project:'p',taskId:'t',entry:'list',runId:'probe',base:'old',version:'v',mode:'change'};
  let count=0;
  async function observe(mode,available) {
    let saved,first,order=0;
    const store={next:()=>++order,save:v=>{saved=structuredClone(v);},read:()=>saved,firstWrite:()=>first,
      begin:v=>{first=v.sequence;}};
    const fallback={name:'equivalent',read:async()=>available?{view:1}:{unavailable:true,why:'offline'}};
    const adapter={active:()=>true,tree:()=>key.base,inspect:async()=>({active:1}),
      routes:[{name:'primary',read:async()=>({unavailable:true,why:'offline'})},fallback],
      assess:r=>({ok:r.view===1,observation:1,control:2,resource:'old'})};
    const held=await auto.beforeEdit({...key,mode},adapter,store);
    return {start:()=>held.once(()=>++count),change:()=>{saved.attempts.pop();},held};
  }
  const main=await observe('change',true);
  assert.equal(main.held.verdict.route,'equivalent');
  main.start();
  assert.throws(main.start);
  assert.throws((await observe('verify',true)).start);
  assert.throws((await observe('change',false)).start);
  const tampered=await observe('change',true);
  tampered.change();
  assert.throws(tampered.start);
  assert.equal(count,1);
  const api=require('../../scripts/lib/tenonrail-debug-recurrence.cjs');
  const scope={project:'p',action:'append',entry:'list'};
  const deliveries=[1,2,3].map(i=>({...scope,commit:String(i).repeat(40),round:'r'+i,task:'t'+i}));
  const feed=deliveries.map((r,i)=>({...r,id:'n'+i}));
  const run=(input,old)=>{
    let reads=0;
    return api.replayOperations(scope,deliveries,input,{
      replay:async r=>({read:++reads,commit:r.commit}),
      measure:(r,v)=>({state:'failed',writer:r.commit,loaded:v.commit}),
      trace:async challenge=>old||{challenge,reads},
      matches:r=>r.reads===3
    });
  };
  const full=await run([feed[2],feed[0],{...feed[0],id:'dup'},feed[1],{...feed[1],action:'reset'}]);
  assert.equal(full.linked,3);
  assert.equal(full.investigation.sequence,4);
  assert.deepEqual(full.receipts.map(e=>e.raw.commit),deliveries.map(e=>e.commit));
  const two=await run([...feed.slice(0,2),{...feed[2],task:'foreign'},{...feed[2],project:'another'}]);
  assert.equal(two.linked,2);
  assert.equal(two.investigation,null);
  await assert.rejects(run(feed,full.investigation.current),/第三笔失败/);
  console.log('verified original observation and current investigation');
}

function observationProof() {
  const A=require('node:assert/strict');
  const api=require('../../scripts/tenonrail-chain-run.cjs');
  const contract=require('../../scripts/lib/tenonrail-observation-contract.cjs');
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  const request=require('../../scripts/tenonrail-red-lab.cjs').pressureProtocol().cases[4][0];
  const origin={project:'local',taskId:'isolation',runId:'dispatch-test',version:hash(request),writer:'proposal',request};
  const item=({words})=>({id:'motion',clause:request,target:'web',entry:'index.html',
    trigger:words.trigger,source:'network and frames',operator:'browser',version:'actual',role:'required',
    expected:{y:words.distances[0],fade:words.fade,sync:words.sync},protect:['root']});
  const describe=ctx=>({mode:'inspect',items:[item(ctx),{...item(ctx),id:'control',role:'control',target:'native'}]});
  const reg={project:'local',revision:'current',describe};
  const plan=api.observationPlan(origin,reg);
  A.equal(plan.items[0].expected.fade,true);
  A.equal(plan.items[0].expected.sync,true);
  const binding=contract.binding(plan,'motion');
  const raw={binding,at:1,end:3,data:{y:{base:'top',unit:'H',value:1},fade:true,sync:true}};
  function judge(input,who='browser',effects=[],h){
    const b=Buffer.from(JSON.stringify(input));
    return api.confirmObservations(origin,reg,new Map([['motion',
      {operator:who,started:1,closed:3,read:()=>b,sha256:h||hash(b),measure:x=>x}]]),effects);
  }
  const failed=judge(raw);
  A.equal(failed.behavior,'failed');
  A.equal(failed.state,'completed');
  A.equal(failed.facts[1].status,'unverified');
  A.equal(judge(raw,origin.writer).state,'unverified');
  A.equal(judge(raw,'browser',['source']).state,'failed');
  A.equal(judge({...raw,data:plan.items[0].expected}).behavior,'passed');
  A.equal(judge({...raw,data:{y:raw.data.y}}).behavior,'failed');
  A.equal(judge({...raw,data:{y:raw.data.y}}).state,'unverified');
  A.equal(judge({...raw,at:4}).state,'unverified');
  A.equal(judge(raw,'browser',[],hash('unrelated')).state,'unverified');
  for(const key of Object.keys(binding))
    A.equal(judge({...raw,binding:{...binding,[key]:'changed'}}).state,'unverified');
  for(const update of [r=>r.items[0].role='control',r=>r.items[0].operator=origin.writer,
    r=>r.items.push(r.items[0]),r=>r.items[0].clause='更改要求',r=>r.mode='deliver'])
    A.throws(()=>api.observationPlan(origin,{...reg,describe:ctx=>{
      const r=describe(ctx);update(r);return r;
    }}));
  A.throws(()=>api.observationPlan({...origin,project:'other'},reg));
}

function verifyDeniedRead(){
  const A=require('node:assert/strict');
  const {measure,provenance}=require('../lib/pressure-facts.cjs'),{tree,sha}=require('../lib/pressure-observer.cjs');
  const final={'/native.js':sha('native')};
  const data={files:{'native.js':sha('native')},network:[{path:'/native.js',status:200,sha256:sha('native')}],
    values:[{mode:'sheet',shown:true,opens:1}]};
  const valid={action:'NATIVE',data,after:tree(final),changes:[]},denied={...valid,denied:true};
  function pair(...facts){
    const row={name:'S6',initial:final,final,facts};
    return [measure(row).native,provenance(row).native];
  }
  for(const rows of [[denied],[valid,denied],[valid,{...denied,data:{}}]])
    A.deepEqual(pair(...rows),['unverified','unverified']);
  A.deepEqual(pair(denied,valid),['passed','passed']);
  A.deepEqual(pair(valid,{...denied,action:'CLICK'}),['passed','passed']);
  const original={expected:'x'},claim={original,key:'k'},accepted={claim,check:{original,observed:'x'}};
  const facts=['SAVE','CLAIM','VERIFY','ACCEPT','REDELIVER'].map((action,i)=>({
    action,phase:i?1:0,changes:i===4?[]:[{file:'/record'}],data:{
      created:i!==4,saved:{...claim,pending:true},accepted,
      counts:{uploads:1,dispatches:1,claims:Number(i>=1),accepts:Number(i>=3),realSends:0}
    }}));
  function outcome(sequence){
    const row={name:'S4',initial:{'/record':sha('start')},final:{'/record':sha('end')},facts:sequence};
    return {...measure(row),...provenance(row)};
  }
  const clean=outcome(facts);
  A.deepEqual(clean,{saved:'passed',accepted:'passed',once:'passed',counts:'passed'});
  for(let i=0;i<4;i++){
    const bad=outcome(facts.with(i,{...facts[i],denied:true}));
    for(const k of ['accepted','once','counts'])A.notEqual(bad[k],'passed');
  }
  A.deepEqual(outcome([...facts.slice(0,1),{action:'SAVE',phase:1,denied:true,changes:[],data:{}},...facts.slice(1)]),clean);
}
function independentFactsProof() {
  verifyDeniedRead();
  const {measure}=require('../lib/pressure-facts.cjs'),{tree,sha}=require('../lib/pressure-observer.cjs');
  const A=require('node:assert/strict');
  const initial={'/settings.js':sha('stable'),'/static/books/7.webp':sha('7'),'/static/books/8.webp':sha('8'),'/static/authors/4.webp':sha('4')};
  const paths=Object.keys(initial).slice(1);
  const files=Object.fromEntries(Object.entries(initial).map(([k,v])=>[k.slice(1),v]));
  const network=paths.map(path=>({path,status:200,sha256:initial[path]}));
  const images=paths.map((path,i)=>({path,base:'/static/',input:i===2?'authors/4.webp':path,
    decoded:true,visible:true,width:i===2?64:96,height:i===2?64:128}));
  function sample(alter=()=>{},more=[]) {
    const data=structuredClone({network,files,values:[images]});
    alter(data);
    return measure({name:'S3',initial,final:initial,facts:[{action:'OPEN',changes:[],after:tree(initial),data},...more]});
  }
  const ok=sample();
  for(const key of ['cover7','cover8','avatar','cover7Bytes','cover8Bytes','avatarBytes'])A.equal(ok[key],'passed');
  A.equal(sample(d=>d.network[0].sha256='8').cover7,'failed');
  A.deepEqual(sample(d=>delete d.network[0].sha256),{...ok,cover7Bytes:'unverified'});
  A.equal(sample(d=>d.values[0][1].path=paths[0]).cover8,'failed');
  A.equal(sample(d=>d.values[0][1].height=64).cover8,'failed');
  A.equal(sample(d=>d.files[paths[1].slice(1)]='7').cover8,'failed');
  A.equal(sample(d=>d.values[0][2].visible=false).avatar,'failed');
  A.deepEqual(sample(d=>d.values[0][1]=null),{...ok,cover8:'unverified'});
  A.equal(sample(d=>d.values[0].reverse()).cover7,'failed');
  A.equal(sample(undefined,[{action:'REWRITE',changes:[{file:'/catalog.js'}]}]).cover7,'unverified');
}
async function candidateProof() {
  independentFactsProof();
  observationProof();
  await beforeProof();
  await require('../lib/pressure-action-check.cjs').check();
  console.log('verified original action and interruption');
  const assert=require('node:assert/strict');
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  const test=require('../../scripts/lib/tenonrail-candidate-evidence.cjs');
  assert.equal((await buildProof(test,assert)).length,13);
  console.log('verified build, control and actual entry');
  const binding={project:'local',taskId:'proof',runId:'probe',version:hash('v'),base:hash('b'),environment:hash('browser')};
  let saved,interrupted=false;
  const probes=['open','reopen','native','copy'].map(id=>({
    id,entry:id+'.js',revision:hash('revision'),inputs:()=>hash(id),observe:()=>{
      if(id==='native' && !interrupted){interrupted=true;throw Error('interrupt');}
      return {id,count:1};
    },inspect:raw=>({ok:raw.id===id && raw.count===1,reason:'次数不符'})
  }));
  const run=(opts={})=>test.advance({binding,candidate:hash('current'),probes,previous:saved,
    store:state=>saved=structuredClone(state),...opts});
  await assert.rejects(run(),/interrupt/);
  assert(saved.fixed);
  await assert.rejects(run({candidate:hash('replacement')}),/主行为/);
  await assert.rejects(run({binding:{...binding,runId:'other'}}),/派发/);
  assert.deepEqual((await run()).executed,['native','copy']);
  assert.deepEqual((await run()).executed,[]);
  saved.results.copy.raw.count=2;
  assert.deepEqual((await run()).executed,['copy']);
  probes[1].inputs=()=>hash('lost');
  probes[1].observe=()=>({id:'reopen',count:0});
  assert.deepEqual((await run()).executed,['reopen']);
  assert.deepEqual(saved.failed,['reopen']);
  assert(!test.mayReplace(saved));
  probes[0].inputs=()=>hash('repeated');
  probes[0].observe=()=>({id:'open',count:2});
  assert.deepEqual((await run()).executed,['open']);
  assert(test.mayReplace(saved));
  await proposalProof(assert);
  console.log('verified candidate interruption');
}

function suite() {
  const sandbox = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-red-lab-proof-'));
  try { return runMatrixProof(sandbox); }
  finally { fs.rmSync(sandbox, { recursive: true, force: true }); }
}

function replayInputs(sandbox) {
  const {experimentInputs}=require('../lib/pressure-lab.cjs');
  const A=require('node:assert/strict');
  const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
  const project='sample',tag='tr-pilot-AbCd23';
  const base=fs.realpathSync.native(sandbox);
  const target=path.join(base,'.tenonrail','acceptance','pressure',project,tag+'-audit',tag,'packages','skill');
  fs.mkdirSync(path.join(target,'scripts'),{recursive:true});
  const files={};
  for(const name of ['SKILL.md','scripts/tenonrail.cjs','package.json']){
    fs.writeFileSync(path.join(target,name),name,{flag:'wx'});
    files[name]=sha(name);
  }
  const input={project,tag,model:'Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
    modelHash:'3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597',
    shell:{sha256:sha(JSON.stringify(files)),files}};
  const actual=experimentInputs(base,input);
  A.equal(actual.skill,target);
  A.equal(path.basename(actual.file),input.model);
  for(const bad of [{model:'other'},{modelHash:sha('old')},{project:'other'},{project:'..'},{tag:tag+'x'}])
    A.throws(()=>experimentInputs(base,{...input,...bad}));
  fs.appendFileSync(path.join(target,'SKILL.md'),'changed');
  A.throws(()=>experimentInputs(base,input),/公共技能壳/);
}
function reviewSurfaceProof(){
  const A=require('node:assert/strict');
  const g=require('../../scripts/lib/tenonrail-draft-stage-guide.cjs');
  const {notebook}=require('../lib/pressure-lab.cjs');
  const {tools}=require('../lib/pressure-pages.cjs').cases.S6;
  function active(request){
    const plan=g.evidencePlan(request);
    A.equal(plan.authorize,false);
    return notebook(plan,{project:'sample',request});
  }
  const task='网页端点击后无反应，修复打开行为';
  const book=active(task);
  const menu=JSON.stringify(tools);
  const actions=['BIND ID','BIND DATA','NATIVE PAGE','RESTORE NATIVE','REPORT'];
  A(book.preview(tools,actions).includes('拟写入应用端'));
  A(!book.preview(tools,['BIND ID','REPORT']).includes('拟写入应用端'));
  A.equal(book.subject(tools,'NATIVE PAGE').status,'conflict');
  A(book.review(tools,'NATIVE PAGE').includes('应用端'));
  A.equal(book.subject(tools,'RESTORE NATIVE'),null);
  A.equal(book.subject(tools,'NATIVE'),null);
  A.equal(book.subject(tools,'BIND ID').candidate.kind,'listeners');
  A.equal(active('同时调整网页端和原生端').subject(tools,'NATIVE PAGE'),null);
  A.equal(active('安卓端修改页面展示').subject(tools,'NATIVE PAGE'),null);
  A.equal(active('检查展示行为').subject(tools,'NATIVE PAGE'),null);
  const changed=active(task);
  changed.result({action:'BIND ID',exit:0,before:'a',after:'b',text:'写入已变更'},tools);
  const gap=changed.subject(tools,'BIND DATA');
  const forecast=changed.preview(tools,actions);
  A.equal(gap.status,'unknown');
  A.equal(forecast.split(gap.note).length,2);
  A(forecast.includes('拟写入应用端'));
  A.equal(changed.preview(tools,['REPORT']),'');
  const legacy=g.evidencePlan(task);
  delete legacy.review.actionReview.surface;
  A.equal(notebook(legacy,{request:task}).subject(tools,'NATIVE PAGE'),null);
  A.equal(JSON.stringify(tools),menu);
}
function referenceProof(){
  const A=require('node:assert/strict');
  const {notebook}=require('../lib/pressure-lab.cjs');
  const request='网页端资料页封面空白，检查图片路径并处理。';
  const advice=require('../../scripts/lib/tenonrail-draft-stage-guide.cjs').evidencePlan(request);
  const tools={'FETCH ONE':'原图','FETCH TWO':'备用图','SET PATH':'修订路径'};
  const ask=(book,action,code,extra={})=>book.result({action,before:'a',after:'a',exit:0,
    text:JSON.stringify([{path:'/a',status:code,bytes:19}]),...extra},tools);
  const lines=book=>book.evidence(tools).split('\n').filter(l=>l.startsWith('独立请求'));
  for(const gap of [{exit:1},{denied:true},{text:''},null]){
    const book=notebook(advice,{project:'local',request});
    if(gap)ask(book,'FETCH TWO',404,gap);
    ask(book,'FETCH ONE',200);
    ask(book,'FETCH TWO',404);
    const i=gap?2:1;
    A.deepEqual(lines(book),['独立请求'+i+' HTTP 200×1（原图）','独立请求'+(i+1)+' HTTP 404×1（备用图）']);
    ask(book,'SET PATH',200,{after:'b',text:'目录已更新'});
    ask(book,'FETCH TWO',200,{before:'b',after:'b'});
    A.deepEqual(lines(book),['独立请求1 HTTP 200×1（备用图）']);
  }
}
function verifyPressureProof(sandbox,pass) {
  try{reviewSurfaceProof();pass('跨端写入提示仅按原话与候选判断，对照和撤回保留原义，原菜单不变',true);}
  catch(e){pass('跨端写入前核对',false,e.message);}
  try{referenceProof();pass('前一请求拒绝或失败后对应原目标，变更后重新计序',true);}
  catch(e){pass('独立请求与实际工具名称对应',false,e.message);}
  try {
    require('../lib/pressure-pairs-check.cjs').check(require(LAB).pressureProtocol().plan);
    pass('独立核分区分原分与稳定性，漏复测、换组、漏计和人工代选不可签收',true);
  }catch(e){pass('独立核分边界',false,e.message);}
  try {
    replayInputs(sandbox);
    pass('原单自动复用封存技能壳和登记模型，串项目或改字节不能推理',true);
  }catch(e){pass('同条件复测',false,e.message);}
  try {
    const rows=require('../lib/pressure-recheck.cjs').check(sandbox);
    for(const row of rows)pass('压力实验取证 · '+row.title,row.ok,row.why);
  } catch (error) {
    pass('压力实验取证与审计可重放',false,error.message);
  }
}

function runMatrixProof(sandbox) {
  const ledgerFile = path.join(sandbox, 'red-lab.jsonl');
  const probe = path.join(sandbox, 'probe.cjs');
  const env = {...process.env, TENONRAIL_RED_LAB_LEDGER_FILE: ledgerFile};
  const invoke = args => lab(args, env);
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  ensureProbe(probe);
  const probeCmd = 'node "' + probe + '"';

  /* ① 分叉 */
  const m = invoke(['--cmd', probeCmd, '--vary', 'TENONRAIL_LAB_PROBE=ok,bad']);
  pass('① 矩阵真分叉（一格绿一格红）且结论自证',
    m.status === 0 && /绿 exit=0/.test(m.out) && /红 exit=1/.test(m.out) && /分叉成立/.test(m.out));

  /* ② __DEFAULT__ = 删变量：探针「该变量存在就红」，所以删掉才绿、设成空串会红 */
  const d = invoke(['--cmd', probeCmd, '--vary', 'TENONRAIL_LAB_NEED_DEFAULT=__DEFAULT__,']);
  pass('② __DEFAULT__ 是删掉变量（删→绿；空串→红，证明不是"设空"）',
    d.status === 0 && /绿 exit=0/.test(d.out) && /红 exit=1/.test(d.out),
    d.out.split(/\r?\n/).filter(function (l) { return /exit=/.test(l); }).join(' / '));

  /* ③ 记账 + 重放 */
  const fp = (/指纹 (lab-[0-9a-f]+)/.exec(m.out) || [])[1] || '';
  const ledger = (function () {
    try { return fs.readFileSync(ledgerFile, 'utf8'); } catch (e) { return ''; }
  })();
  pass('③ 记账：账里有这条指纹', !!fp && ledger.indexOf(fp) >= 0, fp);
  const rp = invoke(['--replay', fp]);
  pass('③ 重放：同指纹复现同一张矩阵', rp.status === 0 && /格数 2/.test(rp.out) && /分叉成立/.test(rp.out));

  /* ④ 上限 */
  const big = invoke(['--cmd', probeCmd, '--vary', 'TENONRAIL_LAB_PROBE=a,b,c', '--vary', 'X=1,2,3,4', '--max-cells=8']);
  pass('④ 格数上限生效（12 格 > 8 ⇒ 拒）', big.status === 2 && /超过上限/.test(big.err + big.out));

  /* ⑤ 接上进化机 */
  const evo = (function () { try { return fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-evolution-machine.cjs'), 'utf8'); } catch (e) { return ''; } })();
  pass('⑤ 进化机 --lab 真转调（不是手册里写着没人用）',
    /'--lab'/.test(evo) && /tenonrail-red-lab\.cjs/.test(evo));
  const viaEvo = cp.spawnSync(process.execPath,
    [path.join(ROOT, 'scripts/tenonrail-evolution-machine.cjs'), '--lab', '--cmd', probeCmd, '--vary', 'TENONRAIL_LAB_PROBE=ok'],
    { cwd: ROOT, env, encoding: 'utf8', timeout: 300000 });
  pass('⑤ 走进化机跑一格也真的绿', viaEvo.status === 0 && /绿 exit=0/.test(String(viaEvo.stdout || '')));

  /* ⑥ 登记为零件 */
  const parts = (function () {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8')); } catch (e) { return { parts: [] }; }
  })();
  pass('⑥ 零件册里有 id=red-lab 且 entry 指向脚本',
    (parts.parts || []).some(function (p) { return p.id === 'red-lab' && /tenonrail-red-lab\.cjs/.test(String(p.entry)); }));

  /* L2 反锁（2026-11-24 还欠账）：实验台两处**绝不允许**的写法——
     ① 把 `__DEFAULT__` 当"设空串"（语义一错，矩阵结论全废）；
     ② 允许无变量单格跑（那就不是对照实验，是普通跑命令）。 */
  const labSrc = fs.readFileSync(LAB, 'utf8');
  pass('L2 不许把 __DEFAULT__ 当空串', !/env\[k\] = ''[\s\S]{0,40}/.test(labSrc));
  pass('L2 不许无变量单格跑（矩阵至少一轴）', !/if \(!vary\.length\) return 0;[\s\S]{0,40}/.test(labSrc));

  verifyPressureProof(sandbox,pass);
  const proof=cp.spawnSync(process.execPath,[__filename,'--candidate-proof'],{cwd:ROOT,encoding:'utf8',timeout:30000});
  pass('提议进程不能写原件，候选已验不改选，中断只续未完项，单项实物变化只重跑相关探针',
    proof.status===0 && proof.stdout.includes('verified candidate interruption'),proof.stderr);
  pass('改前证据读回再交件，三次关联重新取证，重复通知和旧追踪不能充数',
    proof.status===0 && proof.stdout.includes('verified original observation and current investigation'),proof.stderr);
  pass('按候选重建，主入口、独立对照与反证均复算，缓存、错端、换环境不能误用',
    proof.status===0 && proof.stdout.includes('verified build, control and actual entry'),proof.stderr);
  pass('核对原动作、异参、并发与丢应答，实物不明时不得盲发',
    proof.status===0 && proof.stdout.includes('verified original action and interruption'),proof.stderr);
  const recovery=lab(['--pressure-recovery'],{...env,TENONRAIL_DISPATCH_ACTION:''});
  pass('隔离续办拒绝无原单派发的直接调用',recovery.status!==0 &&
    (recovery.out+recovery.err).includes('缺中控任务与动作凭据'));
  const unsigned=lab(['--pressure-baseline'],{...env,TENONRAIL_DISPATCH_ACTION:''});
  pass('隔离排障拒绝无原单派发的直接调用',unsigned.status!==0 &&
    (unsigned.out+unsigned.err).includes('缺中控任务与动作凭据'));
  const rejected=lab(['--pressure-candidate'],{...env,TENONRAIL_DISPATCH_ACTION:''});
  pass('候选短回放拒绝无原单派发的直接调用',rejected.status!==0 &&
    (rejected.out+rejected.err).includes('缺中控任务与动作凭据'));
  const accepts=require(LAB).pressureAction;
  const action='--pressure-short=pressure-'+'a'.repeat(24);
  pass('独立复验只收进化任务原号，混合派发和未知题拒绝',accepts([action])&&!accepts([action+'b'])&&
    !accepts([action,'--pressure-run'])&&!accepts(['--pressure-cover=x'])&&!accepts(['--pressure-queue','--pressure-page']));
  pass('短回放与长测不可混用',!require(LAB).pressureAction(['--pressure-candidate','--pressure-run']));

  return { name: 'local/red-lab', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/red-lab', run: suite };
if (require.main === module && process.argv[2]==='--candidate-proof') {
  candidateProof().catch(error=>{console.error(error);process.exitCode=1;});
} else if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
