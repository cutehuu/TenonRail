'use strict';
// 验收方先从机器实物取范围。脚本清单只表示应当核对的身份，不能证明已经调用。
const fs=require('node:fs');
const path=require('node:path');
const A=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const custody=require('./tenonrail-observation-custody.cjs');
function unique(values,label) {
  A.ok(values.length>0&&values.every(x=>typeof x==='string'&&x.trim()),label+' 为空');
  A.equal(new Set(values).size,values.length,label+' 重复');
  return values;
}
function registrations(read,add) {
  const book=name=>JSON.parse(read('regression/manifests/'+name+'.json'));
  const intents=book('console-intents').intents;
  const parts=book('arch-parts').parts;
  const tools=book('tenonrail-tools').tools;
  unique(intents.map(r=>r.id),'意图');
  unique(parts.map(r=>r.id),'零件');
  for(const row of intents)add('intent',row.id,'scripts/'+row.machine+'.cjs');
  for(const row of parts) {
    const files=String(row.entry).match(/(?:scripts|adapters)\/[\w./-]+\.cjs/g);
    A.ok(files?.length,'未识别零件入口 '+row.id);
    for(const rel of new Set(files))add('part',row.id,rel);
  }
  for(const [rel,tool] of Object.entries(tools)){
    A.ok(['active','removed'].includes(tool.status),'工具状态不明 '+rel);
    if(tool.status==='active')add('tool',rel,rel);
  }
  return intents.map(r=>r.id);
}
function sources(dir,add,adapters,read=rel=>fs.readFileSync(path.join(dir,rel))) {
  for(const top of ['scripts','adapters']){
    const walk=base=>{
      for(const entry of fs.readdirSync(path.join(dir,base),{withFileTypes:true})){
        const rel=base+'/'+entry.name;
        if(entry.isDirectory()&&entry.name!=='node_modules')walk(rel);
        if(!entry.isFile()||!rel.endsWith('.cjs'))continue;
        add('source',rel,rel);
        const bytes=read(rel);
        if(adapters && top==='adapters')adapters.set(rel,bytes);
        const source=bytes.toString('utf8');
        // 记录显式直调线索。新文件即使使用别名也要单独复核，不能把静态零命中当成无调用。
        const calls=source.matchAll(/\.\s*(machineEdit(?:Batch)?|retireFile|applyPlan)\s*\(/g);
        const counts=new Map();
        for(const [,op] of calls)counts.set(op,(counts.get(op)||0)+1);
        for(const [op,count] of counts)add('direct',op+'@'+count,rel);
      }
    };
    walk(top);
  }
}
function inventory(dir=root,adapters) {
  const keys=[],registered=new Set(),counts={};
  const add=(kind,id,rel)=>{
    A.ok(fs.statSync(path.join(dir,rel)).isFile(),'缺入口 '+rel);
    keys.push([kind,id,rel].join(':'));
    counts[kind]=(counts[kind]||0)+1;
    if(['intent','part','tool'].includes(kind))registered.add(rel);
  };
  const files={};
  // 从解析入口、识别直调所用的原始字节取摘要，同一路径的多个登记只留一份。
  const read=rel=>{
    const bytes=fs.readFileSync(path.join(dir,rel));
    files[rel]=digest(bytes);
    return bytes;
  };
  const ids=registrations(read,add);
  sources(dir,add,adapters,read);
  const pkg=require('../../scripts/tenonrail-machine-pack.cjs');
  const user=unique(pkg.USER_INTENTS.slice(),'用户版意图');
  for(const id of user)A.ok(ids.includes(id),'用户版意图无来源 '+id);
  const hosts=unique([...pkg.OTHER_HOST_ADAPTERS,'workbuddy-hooks.cjs'],'宿主');
  for(const [edition,actions] of [['full',ids],['user',user],['workbuddy',user]]){
    for(const id of actions)add('edition',edition+'/'+id,'scripts/tenonrail-machine-pack.cjs');
    for(const adapter of hosts){
      if(edition!=='workbuddy'||!pkg.OTHER_HOST_ADAPTERS.includes(adapter))
        add('adapter',edition,'adapters/'+adapter);
    }
  }
  for(const rel of require('../../scripts/tenonrail-publish.cjs').REPO_FILES)add('skill','machine',rel);
  const suites=JSON.parse(read('regression/ci-subset.json')).incloud;
  const run=read('regression/run.cjs').toString('utf8');
  for(const name of ['release-selfheal-verify','crash-log-accept','red-lab',
    'tenonrail-reader','tenonrail-decision','tenonrail-draft-recovery','tenonrail-machine-intake','tenonrail-first-body']){
    const rel='regression/local/'+name+'.cjs';
    A.ok(suites.includes(rel)&&run.includes("require('./local/"+name+".cjs')"),'事故对照未挂接 '+rel);
    add('regression',name,rel);
  }
  const local=require('../../scripts/tenonrail-publish-sync.cjs').LOCAL_ONLY;
  const unknown=[],excluded=[];
  for(const key of keys.filter(k=>k.startsWith('source:adapters/'))){
    const rel=key.split(':')[1];
    if(hosts.includes(path.basename(rel)))continue;
    if(local.includes(rel)){
      excluded.push({rel,reason:'tenonrail-publish-sync.LOCAL_ONLY'});
      add('excluded','publish',rel);
    }else unknown.push(rel);
  }
  for(const rel of coveredPaths(keys))if(!Object.hasOwn(files,rel))read(rel);
  return Object.freeze({format:2,files:Object.freeze(files),counts:Object.freeze(counts),registered:registered.size,
    unknown:Object.freeze(unknown),excluded:Object.freeze(excluded),
    keys:Object.freeze(unique(keys,'应验范围').sort())});
}
function coveredPaths(keys) {
  return new Set(['regression/ci-subset.json','regression/run.cjs',
    ...keys.map(k=>k.slice(k.lastIndexOf(':')+1))]);
}
function keyDelta(before,now) {
  for(const scope of [before,now]){
    A.ok(scope.format===1 || scope.format===2,'未知盘点格式');
    unique(scope.keys,'应验范围');
  }
  const left=new Set(before.keys),right=new Set(now.keys);
  const added=now.keys.filter(k=>!left.has(k)),removed=before.keys.filter(k=>!right.has(k));
  return {unchanged:!added.length&&!removed.length,added,removed};
}
function difference(before,now) {
  const keys=keyDelta(before,now);
  // 旧存档只能回读增删。不能拿现在的内容补签当时的字节。
  if(before.format===1 || now.format===1)return {...keys,unchanged:false,contentVerified:false};
  for(const scope of [before,now]){
    const paths=coveredPaths(scope.keys);
    A.ok(scope.files && Object.keys(scope.files).length===paths.size,'盘点摘要数量不符');
    for(const rel of paths)A.match(scope.files[rel],/^[a-f0-9]{64}$/,'缺文件摘要 '+rel);
  }
  const modified=Object.keys(before.files).filter(rel=>
    Object.hasOwn(now.files,rel) && before.files[rel]!==now.files[rel]).sort();
  return {...keys,unchanged:keys.unchanged && !modified.length,modified};
}

function scopeProof(sandbox,check) {
  check('新增调用者与既有文件新增直调均列出，恢复后范围一致',()=>{
    const probe=path.join(sandbox,'wiring');
    for(const dir of ['scripts','adapters'])fs.mkdirSync(path.join(probe,dir),{recursive:true});
    const capture=()=>{
      const keys=[];
      sources(probe,(...row)=>keys.push(row.join(':')));
      return {format:1,keys};
    };
    const f=path.join(probe,'scripts/helper.cjs');
    fs.writeFileSync(f,'module.exports = {};');
    const before=capture();
    fs.writeFileSync(f,'module.exports = e => e.machineEdit({});');
    const newly=keyDelta(before,capture());
    A.equal(newly.unchanged,false);
    A.deepEqual(newly.added,['direct:machineEdit@1:scripts/helper.cjs']);
    fs.writeFileSync(f,'module.exports = {};');
    A.equal(keyDelta(before,capture()).unchanged,true);
    fs.writeFileSync(path.join(probe,'scripts/extra.cjs'),'module.exports = e => e.machineEditBatch({});');
    A.ok(keyDelta(before,capture()).added.includes('direct:machineEditBatch@1:scripts/extra.cjs'));
  });
  check('三册、宿主、安装变体及事故样本分别取证，同数换项不能抵扣',()=>{
    const initial=inventory();
    A.equal(difference(initial,initial).unchanged,true);
    const legacy=difference({format:1,keys:initial.keys},initial);
    A.equal(legacy.unchanged,false);
    A.equal(legacy.contentVerified,false);
    A.throws(()=>difference({...initial,files:{}},initial),/摘要/);
    for(const kind of ['part','tool','intent','edition','adapter','skill','regression']){
      const lost=initial.keys.find(k=>k.startsWith(kind+':'));
      A.ok(lost,kind);
      const keys=initial.keys.map(k=>k===lost?k+'-other':k);
      A.deepEqual(keyDelta(initial,{format:1,keys}),{unchanged:false,added:[lost+'-other'],removed:[lost]});
    }
    A.throws(()=>keyDelta(initial,{format:1,keys:[]}),/为空/);
    A.throws(()=>keyDelta(initial,{format:1,keys:['twice','twice']}),/重复/);
  });
}
// 用冻结前的原话与真实读数对照，错误样本不能靠重写观察清单自证。
function coverageProof(sandbox,pass) {
  const api=require('../../scripts/tenonrail-chain-run.cjs');
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  const clauses=['只改网页端和原生端','保持页面切换不变','验证离线恢复'];
  const request=clauses.join('，');
  const origin={project:'local',taskId:'coverage',runId:'probe',request,version:hash(request),writer:'proposal'};
  const rules=['web','native','switch','offline'].map((id,i)=>({
    id,clause:clauses[Math.max(0,i-1)],target:i===1?'native':'web',entry:'start',trigger:id,
    source:'final artifact',operator:'independent',version:'release-2',role:'required',
    expected:{value:i+1},protect:['unrelated']
  }));
  const reg=items=>({project:'local',revision:'fixed',describe:()=>({mode:'deliver',items})});
  const plan=api.observationPlan(origin,reg(rules));
  const bound={...origin,observationIdentity:plan.identity};
  const check=(name,test)=>{try{test();}catch(e){pass(name,false,e.message);return;}pass(name,true);};
  scopeProof(sandbox,check);
  const reject=(items,pattern,source=origin)=>A.throws(()=>api.observationPlan(source,reg(items)),pattern);
  check('原话漏句，即使两端都在也不能受理',()=>reject(rules.slice(0,3),/验证离线恢复/));
  check('保护项降成对照仍算漏验',()=>reject(rules.map(r=>r.id==='switch'?{...r,role:'control'}:r),/保持页面切换不变/));
  check('缺少点名端',()=>reject(rules.filter(r=>r.id!=='native'),/目标端/));
  check('同数重复项顶替',()=>reject([...rules.slice(0,3),rules[0]],/同名/));
  check('换标识并照抄原话冒充原登记',()=>reject([...rules.slice(0,3),{...rules[0],id:'other',clause:request}],/冻结/,bound));
  check('复验前缩小原预期',()=>reject(rules.map(r=>r.id==='offline'?{...r,expected:{value:0}}:r),/冻结/,bound));
  check('空样本',()=>reject([],/必需项/));
  receiptProof({api,plan,bound,registration:reg(rules),hash},check);
  bookProof(sandbox,check);
}
function receiptProof({api,plan,bound,registration,hash},check) {
  const contract=require('../../scripts/lib/tenonrail-observation-contract.cjs');
  function run(overrides={}) {
    const readers=new Map();
    for(const [i,id] of ['web','native','switch','offline'].entries()){
      const input=overrides[id]||{};
      if(input.skip)continue;
      const binding={...contract.binding(plan,id),...input.replace};
      const raw=Buffer.from(JSON.stringify({binding,at:1,end:i===3?81:3,data:{value:input.value??(i+1)}}));
      readers.set(id,{operator:'independent',started:1,closed:81,read:()=>raw,sha256:hash(raw),
        measure:data=>data,...input.metadata});
    }
    return api.observedTask(bound,registration,readers,[]);
  }
  check('跳过慢项和缺工具不能缩小分母',()=>{
    for(const metadata of [{}, {status:'not-applicable',reason:'tool missing'}]){
      const {report,taskResult}=run({offline:metadata.status?{metadata}:{skip:true}});
      A.equal(taskResult.state,'unverified');
      A.deepEqual(report.missing,['offline']);
      A.deepEqual(report.coverage,{required:4,measured:3,passed:3,elapsedMs:6});
    }
  });
  check('启动成功但原行为没变',()=>{
    const r=run({offline:{value:0}});
    A.deepEqual(r.report.failed,['offline']);
    A.equal(r.taskResult.state,'failed');
  });
  check('回执来自错误版本',()=>{
    const r=run({offline:{replace:{artifact:'release-1'}}});
    A.deepEqual(r.report.missing,['offline']);
    A.equal(r.taskResult.state,'unverified');
  });
  check('恢复后全部实测且可重算耗时',()=>{
    const r=run();
    A.equal(r.taskResult.state,'completed');
    A.deepEqual(r.report.coverage,{required:4,measured:4,passed:4,elapsedMs:86});
    A.equal(r.report.coverage.elapsedMs,r.report.facts.reduce((sum,f)=>sum+f.end-f.at,0));
  });
}
function bookProof(sandbox,check) {
  const landing=require('../../scripts/lib/tenonrail-requirement-landing.cjs');
  const a={id:'a',text:'回读原件',kind:'file',locator:'before.txt'};
  const b={...a,id:'b',text:'回读另一件',locator:'after.txt'};
  const root=path.join(sandbox,'coverage');
  fs.mkdirSync(root,{recursive:true});
  fs.writeFileSync(path.join(root,a.locator),'before');
  const judge=rows=>landing.judgeStaged(['docs/test.md'],{root,rows,readBlob:()=>'收口：是\n需求id：probe'});
  check('登记拒绝空集和同名',()=>{
    A.equal(landing.register('empty',[],{root}).ok,false);
    A.equal(landing.register('dup',[a,a],{root}).ok,false);
  });
  check('已存空集、同名与重复需求不得签收',()=>{
    for(const items of [[],[a,a]])A.equal(judge([{id:'probe',items}]).ok,false);
    A.equal(judge([{id:'probe',items:[a,b]},{id:'probe',items:[a]}]).ok,false);
  });
  check('原账缺失项不能被覆盖删掉，原件恢复才通过',()=>{
    const register=items=>landing.register('probe',items,{root});
    A.equal(register([a,b]).ok,true);
    A.equal(judge().ok,false);
    A.equal(register([a]).ok,false);
    A.equal(register([a,{...b,locator:a.locator}]).ok,false);
    A.equal(judge().ok,false);
    fs.writeFileSync(path.join(root,b.locator),'after');
    A.equal(judge().ok,true);
  });
}

// 身份取自派发账。账里只保留引用，清单由观察端独占创建，不能从验收时的现状补建。
const crypto=require('node:crypto');
const digest=text=>crypto.createHash('sha256').update(text).digest('hex');
function namespace(book) {
  const local=path.resolve(book)===path.join(root,'docs','_机器账本','册','console-dispatch.jsonl');
  return local?path.join(root,'.tenonrail','coverage'):path.resolve(book)+'.coverage';
}
function owner(row,book) {
  A.ok(row.runId && row.orderHash,'缺受理身份');
  return {book:digest(path.resolve(book)),project:row.project||'',taskId:row.taskId||row.runId};
}
function sameTask(a,b){
  return (a.project||'')===(b.project||'') && (a.taskId||a.runId)===(b.taskId||b.runId);
}
function anchor(rows,row){
  return rows.find(x=>x.kind==='dry' && ['machine','draft'].includes(x.intentId) &&
    sameTask(x,row) && x.orderHash);
}
function snapshotFile(book,identity){
  return path.join(namespace(book),digest(JSON.stringify(identity))+'.json');
}
function loadFrozen(book,first){
  const key=owner(first,book);
  const ref=first.coverageBase;
  A.ok(ref?.sha256 && ref.start===first.runId,'缺改前清单引用');
  const bytes=fs.readFileSync(snapshotFile(book,key),'utf8');
  A.equal(digest(bytes),ref.sha256,'改前清单内容已变');
  const saved=JSON.parse(bytes);
  A.deepEqual(saved.owner,key,'改前清单归属不符');
  A.ok(saved.start===first.runId && saved.orderHash===first.orderHash,'原派发不符');
  return saved;
}
function freeze(book,rows,row){
  const first=anchor(rows,row);
  if(first){
    const saved=loadFrozen(book,first);
    if(saved.materials)custody.load(namespace(book),saved);
    return first.coverageBase;
  }
  const key=owner(row,book);
  const adapters=new Map(),initial=inventory(root,adapters);
  const files=custody.originals(root,initial,adapters);
  const materials=custody.preserve(namespace(book),files);
  const data=JSON.stringify({owner:key,start:row.runId,orderHash:row.orderHash,
    intent:row.intentId,at:new Date().toISOString(),node:process.version,
    observer:files[0].sha256,inventory:initial,materials});
  const file=snapshotFile(book,key);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,data,{flag:'wx',mode:0o600});
  A.equal(digest(fs.readFileSync(file)),digest(data),'改前清单回读不符');
  return {start:row.runId,sha256:digest(data)};
}
// 只从派发者保留的原引用取件。待测进程不接收保护文件路径或控制句柄。
function during(book,row,invoke) {
  const {runId,taskId,project,orderHash}=row;
  return custody.during({runId,taskId,project,orderHash},()=>{
    const key=owner(row,book),file=snapshotFile(book,key),bytes=fs.readFileSync(file);
    A.equal(digest(bytes),row.coverageBase.sha256);
    const saved=JSON.parse(bytes);
    A.deepEqual(saved.owner,key);
    A.equal(saved.start,row.coverageBase.start);
    const sha256=saved.materials.sha256;
    return [{kind:'scope',file,sha256:row.coverageBase.sha256},
      {kind:'sources',file:custody.archivePath(namespace(book),sha256),sha256},
      require('../../scripts/lib/tenonrail-task-baseline.cjs').acceptedInput(book,row)];
  },invoke);
}

function compare(book,rows,runId,dir=root){
  const starts=rows.filter(x=>x.runId===runId && x.kind==='dry' && ['machine','draft'].includes(x.intentId));
  A.equal(starts.length,1,'未找到唯一原派发');
  const row=starts[0],first=anchor(rows,row);
  A.ok(first && row.coverageBase?.sha256,'本轮无可信改前清单');
  A.deepEqual(row.coverageBase,first.coverageBase,'任务清单引用不符');
  const saved=loadFrozen(book,first);
  const adapters=new Map(),current=inventory(dir,adapters);
  const delta=difference(saved.inventory,current);
  const evidence=saved.materials ? custody.review(saved,custody.load(namespace(book),saved),
    current,custody.originals(dir,current,adapters),difference) : {authority:'legacy',reason:'受理时未保存验证原件'};
  if(saved.materials) evidence.hold=custody.readHold(rows,row,saved.materials.sha256);
  const observerChanged=saved.observer!==digest(fs.readFileSync(__filename)) || !!evidence.rulesChanged?.length;
  const changed=delta.added.length || delta.removed.length || delta.modified?.length || evidence.localChanged?.length;
  const missing=delta.contentVerified===false;
  return {runId,start:first.runId,sha256:first.coverageBase.sha256,
    state:observerChanged?'unverified':changed?'changed':missing||current.unknown.length?'unverified':'unchanged',
    ...(missing?{reason:'改前清单未保存文件摘要，内容未验'}:
      delta.modified?.length?{reason:'文件内容变化 '+delta.modified.join('、')}:{}),
    delta,unknown:current.unknown,observerChanged,evidence};
}


// 收工原件按派发号定位，派发账只能给出摘要，不能指定要读的路径。
// 只保留两份原始读数和绑定摘要。两个存放点都在本机，不能证明独立验收。
function closeFile(book,runId){
  A.ok(typeof runId==='string' && runId);
  return path.join(namespace(book)+'.closed',digest(runId)+'.json');
}
function closeRecord(book,page,runId,ending){
  A.ok(!page.readError && !page.damagedLines.length,'派发账不完整');
  const rows=page.rows.filter(r=>r.runId===runId);
  const starts=rows.filter(r=>r.kind==='dry');
  const ends=rows.filter(r=>['completed','failed','preview','unconfirmed'].includes(r.kind));
  if(ending)ends.push(ending);
  A.ok(starts.length===1 && ends.length===1,'受理与收工须一一对应');
  const start=starts[0],{closeRef,...end}=ends[0];
  A.ok(['machine','draft'].includes(start.intentId) && start.intentId===end.intentId &&
    start.orderHash && end.coverage && end.baseline,'缺本次收工依据');
  // 旧调用方只交运行号。归属始终从唯一受理取得，显式传入的身份必须逐项相符。
  for(const key of ['project','taskId'])if(end[key]!==undefined)
    A.equal(end[key],start[key],'收工身份与原派发不符');
  const inputs=rows.filter(x=>['task-readings','draft-first','decision-issued'].includes(x.kind));
  const binding=digest(JSON.stringify([start,inputs,end]));
  const data={format:1,authority:'local',...owner(start,book),runId,orderHash:start.orderHash,
    binding,coverage:end.coverage,baseline:end.baseline};
  return {file:closeFile(book,runId),bytes:Buffer.from(JSON.stringify(data)),closeRef};
}
function readCloseBytes(file){
  const stat=fs.lstatSync(file);
  A.ok(stat.isFile() && stat.nlink===1 && !path.relative(file,fs.realpathSync.native(file)),'收工原件路径不符');
  return fs.readFileSync(file);
}
function preserveClose(book,page,end){
  const {file,bytes}=closeRecord(book,page,end.runId,end);
  const parent=path.dirname(file);
  fs.mkdirSync(parent,{recursive:true});
  A.equal(path.relative(parent,fs.realpathSync.native(parent)),'','收工目录不符');
  fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600,flush:true});
  A.ok(readCloseBytes(file).equals(bytes),'收工原件落盘不符');
  return {format:1,authority:'local',sha256:digest(bytes)};
}
function readClose(book,page,runId){
  const {file,bytes,closeRef}=closeRecord(book,page,runId);
  A.ok(closeRef?.format===1 && closeRef.authority==='local','缺本机收工引用，历史任务不补签');
  const raw=readCloseBytes(file);
  A.ok(digest(raw)===closeRef.sha256 && raw.equals(bytes),'收工原件与派发账不符');
  const {coverage,baseline}=JSON.parse(raw);
  return {coverage,baseline};
}

function copyStation(dir) {
  A.ok(!fs.existsSync(dir),'每组复验须从独立机器副本开始');
  const files=new Set(['regression/ci-subset.json','regression/run.cjs','regression/lib/tenonrail-observation-scope.cjs',
    'regression/lib/tenonrail-observation-custody.cjs','regression/lib/probe-behavior.cjs','regression/lib/suite-runner.cjs',
    'regression/lib/product-root.cjs','regression/local/writing-machine.cjs',
    'regression/manifests/console-intents.json','regression/manifests/arch-parts.json','regression/manifests/tenonrail-tools.json']);
  for(const key of inventory().keys)files.add(key.slice(key.lastIndexOf(':')+1));
  for(const rel of files){
    const target=path.resolve(dir,rel);
    A.ok(target.startsWith(dir+path.sep));
    fs.mkdirSync(path.dirname(target),{recursive:true});
    // 只在空测试目录创建独立文件。Windows 复制整件会继承源文件的只读属性，导致无法做断线对照。
    fs.writeFileSync(target,fs.readFileSync(path.join(root,rel)),{flag:'wx',mode:0o600});
  }
}
function isolated(check,pass) {
  const box=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-real-'));
  try{
    copyStation(path.join(box,'scope-replay'));
    const read=rel=>fs.readFileSync(path.join(root,rel)).equals(fs.readFileSync(path.join(box,'scope-replay',rel)));
    check(box,pass,read);
  }catch(error){pass('独立机器副本复验',false,error.stack);}
  finally{fs.rmSync(box,{recursive:true,force:true});}
}

module.exports={preserveClose,readClose,during,copyStation,isolated,inventory,difference,coverageProof,freeze,compare};
