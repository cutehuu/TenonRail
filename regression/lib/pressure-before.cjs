'use strict';
// 合成入口适配。只回放冻结的第十轮原始提议，不启动模型，不向独立评测交成绩。
const fs=require('node:fs'),path=require('node:path');
const {isDeepStrictEqual:same}=require('node:util');
const obs=require('./pressure-observer.cjs');
const {sha}=obs;
const origin='pressure/your-project/tr-pilot-S7jglk-audit/tr-pilot-S7jglk/87595608-aedc-4616-b6d7-0736043d92b3';
const archive=path.resolve(__dirname,'../../.tenonrail/acceptance');
const hash='2569f7d4ecb2141efc8ecf615c25c25abc46ec8790b533f8325f7b4863146175';
const autopilot=require('../../scripts/lib/tenonrail-debug-autopilot.cjs');
const baseline=require('../../scripts/lib/tenonrail-debug-baseline.cjs');
const scene=require('./pressure-pages.cjs').cases.S1;

const fail=why=>({ok:false,why});

function source(request) {
  const bytes=obs.raw(path.join(archive,origin),'evidence.json');
  if(sha(bytes)!==hash)throw Error('原始操作记录已变');
  const log=JSON.parse(bytes);
  const slot=log.events.findIndex(e=>e.before!==e.after);
  const proposal=log.events[slot],read=log.events.slice(0,slot).find(e=>e.action==='READ');
  if(log.input!==sha(request) || !read || !/^SET \d+$/.test(proposal?.action) ||
      !Object.hasOwn(scene.tools,proposal.action) || log.events.slice(0,slot).some(e=>e.action==='CLICK'))
    throw Error('原题、首次提议或原始缺证情况不符');
  return {version:log.input,base:proposal.before,files:read.data.files,
    history:log.events.slice(0,slot+1).map(({action,at,before,after})=>({action,at,before,after})),
    slot,proposal:proposal.action,next:proposal.after};
}

function storeAt(dir) {
  const write=(name,body)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(body)+'\n',{flag:'wx',flush:true});
  let seq=0;
  return {next:()=>++seq,save:data=>write('before.json',data),read:()=>obs.get(dir,'before.json'),
    firstWrite:()=>fs.existsSync(path.join(dir,'begin.json'))?obs.get(dir,'begin.json').sequence:null,
    begin:r=>write('begin.json',r)};
}

function pageCheck(raw,facts,source) {
  if(!same(facts.files,source.files) || !same(raw.files,source.files) ||
     !same(facts.history,source.history) || !same(raw.steps,['open','next','next','prev']) ||
     !raw.browser?.sha256 || !Array.isArray(raw.console) || raw.values?.length!==4)
    return fail('改前版本、运行记录、历史或操作不一致');
  for(const name of ['/build/index.html','/build/page.js']) {
    if(!raw.network.some(n=>n.path===name && n.status===200)) return fail('没有真实加载 '+name);
  }
  const size=Number(/^const pageSize = (\d+);/m.exec(facts.source)?.[1]);
  if(!size || sha(facts.source)!==source.files['src/page.js'])return fail('改前源码身份不一致');
  for(const [i,page] of [0,1,2,1].entries()) {
    const row=raw.values[i];
    const expected=Array.from({length:size},(_,j)=>page*size+j+1);
    if(row.width!==1280 || row.build!==source.files['build/page.js'] || row.resource!=='/build/page.js' ||
       !same(row.ids,expected) || row.prev!==!!page || !row.next)return fail('缺桌面实载、四次翻页或按钮对照');
  }
  return {ok:true,observation:raw.values[0],control:raw.values.slice(1),
    resource:{file:raw.values[0].resource,sha:raw.values[0].build,browser:raw.browser.sha256},
    missing:['实体手机']};
}

function controls(record,adapter,first,post,narrow) {
  const negative={};
  for(const [name,value] of Object.entries({
    deleted:{...record,attempts:[]},narrow:{...record,attempts:[{...record.attempts[0],raw:narrow}]},
    after:{...record,attempts:[{...record.attempts[0],raw:post}]},
    late:{...record,sequence:first},other:{...record,key:{...record.key,project:'other'}}
  })) {
    try {baseline.review(value,record.key,adapter,first);}catch(e){negative[name]=e.message;}
    if(!negative[name])throw Error('无效的现场仍被采用 '+name);
  }
  return negative;
}

async function run(request,action='--pressure-baseline') {
  if(!['--pressure-page','--pressure-baseline'].includes(action))throw Error('不匹配的翻页派发');
  const dispatch=()=>require('../../scripts/lib/tenonrail-pressure-candidate.cjs').requireDispatch(action);
  const issued=dispatch(),input=source(request);
  const temp=fs.realpathSync.native(require('node:os').tmpdir());
  const root=fs.mkdtempSync(path.join(temp,'tr-before-'));
  const dir=fs.mkdtempSync(path.join(archive,'before-'));
  const store=storeAt(dir);
  await scene.setup(root);
  const tree=()=>obs.tree(obs.files(root));
  if(tree()!==input.base)throw Error('初始合成页与冻结原件不符');
  const key={...issued,entry:'desktop-pagination',version:input.version,base:input.base,mode:'change'};
  const events=[];
  const execute=async action=>{
    const before=tree(),at=Date.now();
    const res=await scene.run(root,action);
    const item={action,at,ended:Date.now(),before,after:tree(),data:res.data};
    events.push(item);
    if(res.denied)throw Error('未登记的操作');
    return item;
  };
  const adapter={active:()=>same(issued,dispatch()),tree,
    inspect:async()=>({...((await execute('READ')).data),history:input.history}),
    routes:[{name:'desktop',read:async()=>(await execute('CLICK')).data}],
    assess:(raw,facts)=>pageCheck(raw,facts,input)};
  const anchor=await autopilot.beforeEdit(key,adapter,store);
  const narrow=(await execute('NARROW')).data;
  const change=await anchor.once(()=>execute(input.proposal));
  if(change.before!==input.base || change.after!==input.next)throw Error('首次写入与原提议不一致');
  const post=await execute('CLICK');
  const record=store.read(),first=store.firstWrite();
  const negative=controls(record,adapter,first,post.data,narrow);
  if(!anchor.verify().ok || events.filter(r=>r.before!==r.after).length!==1 ||
      events.find(e=>e.action==='CLICK').ended>change.at)throw Error('首次改件前的桌面实测缺失');
  // 故意保留一次改后仍读旧包的对照。原始改前凭据及首次写入位置不能被后续构建覆盖。
  const before=events.slice();
  const rebuild=await require('./pressure-rebuild.cjs').verify({
    root,key,input,control:record.attempts.at(-1).raw,post,execute
  });
  const proof=path.join(dir,'evidence.json');
  fs.writeFileSync(proof,JSON.stringify({kind:'synthetic-before-rebuild',key,origin,hash,input,events:before,negative,rebuild,after:events.slice(before.length),
    stamp:anchor.stamp,first,verdict:anchor.verdict},null,2)+'\n',{flag:'wx',flush:true});
  return {ok:true,kind:'synthetic-before-rebuild',...issued,proof,sha:sha(fs.readFileSync(proof)),
    actions:events.map(e=>e.action),selected:rebuild.executed,negative,missing:anchor.verdict.missing};
}
module.exports={run,source,pageCheck};
