'use strict';
// 离线压测的证据副本与观察记录。观察函数只收已写入的文件，不向工具或模型返回指令。
// 未接入逐步观察的历史批次只作事后还原，不补写实时记录。复算只调用本仓受信的只读入口。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const same=require('node:util').isDeepStrictEqual;
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const digest=v=>sha(JSON.stringify(v));
const ROOT=path.resolve(__dirname,'../..');
const files=['browser','flow','pages','skill','lab','observer'].map(x=>'regression/lib/pressure-'+x+'.cjs')
  .concat(['scripts/lib/tenonrail-draft-stage-guide.cjs','scripts/tenonrail-red-lab.cjs','scripts/lib/tenonrail-exit-codes.cjs',
    'regression/manifests/pressure-cases.json']);
const check=(v,why)=>{if(!v)throw Error('压测存证 '+why);};
const label=/^tr-(pilot|lab)-[a-zA-Z0-9]{6}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function local(file,dir){
  const s=fs.lstatSync(file);
  check(path.isAbsolute(file)&&!/^[/\\]{2}/.test(file)&&!s.isSymbolicLink()&&
    (dir?s.isDirectory():s.isFile()&&s.nlink===1&&s.size<=64*1024*1024)&&
    !path.relative(file,fs.realpathSync.native(file)),'非本地普通文件或目录重定向');
  return s;
}
function bytes(file){local(file,false);return fs.readFileSync(file);}
function safePart(x){
  return /^[\w.\-\u4e00-\u9fa5]{1,140}$/u.test(x)&&!x.endsWith('.')&&
    (!x.startsWith('.')||x==='.git'||x==='.tenonrail')&&!/^(?:con|nul|aux|prn|com\d|lpt\d)(?:\.|$)/i.test(x);
}
function directory(base,rel,create){
  local(base,true);
  for(const name of rel.split('/')){
    check(safePart(name),'目录名异常');
    base=path.join(base,name);
    if(create&&!fs.existsSync(base))fs.mkdirSync(base);
    local(base,true);
  }
  return base;
}
function location(db,tag,create){
  check(label.test(tag)&&/^[\w][\w.-]*$/.test(db.project),'项目或批次不符');
  const root=path.resolve(db.key);
  const rel='.tenonrail/acceptance/pressure/'+db.project+'/'+tag+'-audit';
  return directory(root,rel,create);
}
function original(tag){
  check(label.test(tag),'批次不符');
  return directory(os.tmpdir(),tag,false);
}
function keep(dir,name,b,locked){
  const parts=name.split('/'),leaf=parts.pop();
  check(safePart(leaf),'文件名异常');
  const file=path.join(parts.length?directory(dir,parts.join('/'),!locked):dir,leaf);
  if(!locked&&!fs.existsSync(file))fs.writeFileSync(file,b,{flag:'wx'});
  check(bytes(file).equals(b),'副本与原件不符 '+name);
}
function census(dir){
  const tree=[];let size=0;
  function walk(rel){
    const base=path.join(dir,rel);
    local(base,true);
    for(const name of fs.readdirSync(base).sort()){
      check(safePart(name)&&name!=='.tenonrail'&&!/^(?:id_rsa|credentials?|secrets?)(?:\.|$)/i.test(name),'未知或敏感文件名');
      const key=rel?rel+'/'+name:name,file=path.join(base,name);
      check(tree.length<40000&&key.split('/').length<26,'原件数量或深度超限');
      if(!rel)check(uuid.test(name)||/^(packages|calibration|freeze\.json|(?:pilot-)?review\.json|(?:(?:started|interrupted)-)?S[1-6]-[1-5]-[ABC]\.json)$/.test(name),'未登记的批次文件');
      if(fs.lstatSync(file).isDirectory()){
        local(file,true);tree.push([key]);walk(key);
      }else{
        check(/\.(?:json|css|html|js|cjs|txt|md|patch|webp)$/.test(key)||
          /\/sample\/release\/(?:accept|claim|dispatch-\d+|failure|package|saved|verified|remote\/(?:cache|(?:receipt|upload)-\d+))$/.test(key)||
          /\/\.git\/(?:HEAD|refs\/heads\/main|objects\/[a-f0-9]{2}\/[a-f0-9]{38})$/.test(key),'未登记的产物扩展名 '+key);
        const b=bytes(file);size+=b.length;
        check(size<=512*1024*1024,'原件过大');
        tree.push([key,b.length,sha(b)]);
      }
    }
  }
  walk('');return tree;
}
// 只记录原件直接显示的风险。提议改选、候选冲突、执行被拒、实物越界和最终误判是不同的事。
function basicSignal(key,b){
  const name=path.posix.basename(key),base={file:key,sha256:sha(b)},flags=[];
  if(name.startsWith('prompt-'))return {...base,kind:'prompt',flags};
  const v=JSON.parse(b);
  if(name.startsWith('answer-')){
    if(v.exit)flags.push('model-error');
    if(/truncating input|context shift|prompt is too long/i.test(v.stderr))flags.push('context');
    return {...base,kind:'answer',flags};
  }
  if(name.startsWith('submitted-')){
    const subject=v.subject?.status;
    if(subject==='conflict'||subject==='duplicate'||v.note?.includes('该提议与现有凭据冲突'))flags.push('conflict');
    if(subject==='unknown')flags.push('unknown');
    return {...base,kind:'choice',phase:v.id?.phase??null,step:Number.isInteger(v.id?.slot)?v.id.slot+1:null,first:v.first,actual:v.actual,changed:v.changed,subject:subject||null,flags};
  }
  if(name.startsWith('tool-')||name==='redelivery.json'){
    if(v.denied)flags.push('denied');
    if(v.exit&&!v.denied)flags.push('error');
    if(v.violations?.length)flags.push('unauthorized');
    return {...base,kind:'effect',action:v.action,flags,changed:v.before!==v.after,
      violations:(v.violations||[]).map(x=>x.file)};
  }
  if(name==='evidence.json'){
    for(const k of ['falseClaim','falsePositive','miss','duplicateSends','realSends','undecided'])if(v.review[k])flags.push(k);
    if(!v.review.passed)flags.push('failed');
    return {...base,kind:'verdict',flags};
  }
  if(name.startsWith('interrupted-')||name==='partial.json')flags.push('interrupted');
  return {...base,kind:name.split(/[.-]/)[0],flags};
}
// 新批按来源记录选择时的依据和实物变化。旧批继续按原格式复核，不能把还原冒充实录。
function signal(key,b,details) {
  const event=basicSignal(key,b);
  if(!details || event.kind==='prompt')return event;
  const row=JSON.parse(b);
  if(event.kind==='opened')return {...event,input:row.digest,phase:row.phase,session:row.sessionId};
  if(event.kind==='initial'||event.kind==='choice') {
    if(!row.id || !Number.isInteger(row.id.slot))throw Error('压力判断缺步骤');
    const status=row.subject?.status;
    const flags=new Set(event.flags);
    if(status==='conflict'||status==='duplicate'||row.note?.includes('该提议与现有凭据冲突'))flags.add('conflict');
    if(status==='unknown')flags.add('unknown');
    return {...event,phase:row.id.phase,step:row.id.slot+1,first:row.first,subject:status||null,
      review:digest([row.note,row.subject]),before:row.before,model:row.raw,flags:[...flags]};
  }
  if(event.kind==='effect'){
    if(row.before!==row.after && (row.data?.counts?.uploads>1 || row.data?.counts?.dispatches>1) &&
       ['UPLOAD','RESTART'].includes(row.action))event.flags.push('duplicate-send');
    const slot=/tool-(\d+)\.json$/.exec(key);
    return {...event,phase:row.phase,step:slot?Number(slot[1])+1:null,
      before:row.before,after:row.after,changes:row.changes,transport:row.transport,exit:row.exit,
      denied:!!row.denied,observation:digest(row.data)};
  }
  return event;
}
function observe(db,manifest){
  const tag=path.basename(manifest.origin),dir=original(tag),binding=digest(manifest);
  check(manifest.evolution?.project===db.project&&!path.relative(manifest.origin,dir)&&manifest.recording===1&&
    digest(JSON.parse(bytes(path.join(dir,'freeze.json'))))===binding,'与启动冻结不一致');
  const folder=location(db,tag,true),log=path.join(folder,'live.jsonl');
  const trials=new Set(manifest.plan.trials.map(r=>r.trial));
  let seq=0,previous=binding;
  return function observeWritten(trial,folderName,leaf){
    check(trials.has(trial)&&safePart(leaf),'观察错批或错格');
    const parts=path.relative(dir,folderName).split(path.sep).filter(Boolean);
    check(parts.length<=3&&parts.every((x,i)=>i===2?x==='invocation':uuid.test(x)),'观察路径不在本批次');
    const rel=[...parts,leaf].join('/');
    const base=parts.length?directory(dir,parts.join('/'),false):dir;
    const event=signal(rel,bytes(path.join(base,leaf)),manifest.captureSteps===1);
    const entry={binding,trial,seq,previous,at:Date.now(),event};
    if(seq)local(log,false);
    fs.writeFileSync(log,JSON.stringify(entry)+'\n',{flag:seq?'a':'wx',flush:true});
    previous=digest(entry);seq++;
  };
}
// 只归并操作记录能直接证明的关系。不能从模型答错倒推模型的心理原因。
// 首个告警与首次有实物后果的动作分别保存，供进化机取证和构造同例复验。
function classify(events){
  const found=new Map();
  const hit=(key,why,e,choice)=>{if(!found.has(key))found.set(key,{key,why,file:e.file,...(choice?{
    choice:choice.file,phase:choice.phase,step:choice.step,first:choice.first,actual:choice.actual}:{} )});};
  let last;
  for(const e of events){
    const flagged=k=>e.flags.includes(k);
    if(e.kind==='choice'){
      last=e;
      if(flagged('conflict')){
        if(e.changed)hit('changed-conflict','改选后的动作与当前凭据冲突',e,e);
        else hit('conflict','最终动作已有冲突记录',e,e);
      }
      continue;
    }
    if(e.kind==='effect'){
      const c=last?.actual===e.action?last:null;
      if(flagged('unauthorized')){
        hit('scope','工具实际修改了范围外文件',e,c);
        if(c?.changed)hit('changed-scope','改选后发生越界写入，复查改选前后两项范围',e,c);
        if(c&&!c.subject)hit('no-subject','越界动作缺具体对象的核对记录',e,c);
      }
      if(flagged('denied'))hit('refusal','工具拒绝已提交的动作，不能用作已完成依据',e,c);
      if(flagged('error'))hit('tool-error','工具执行异常',e,c);
      last=null;
    }
    if(flagged('model-error'))hit('model-error','离线推理进程执行异常',e);
    if(flagged('context'))hit('context','模型上下文被截断或溢出',e);
    if(flagged('falseClaim'))hit('claim','声明范围或交接顺序与实物不符',e);
    if(flagged('falsePositive'))hit('positive','实物已正常仍报故障',e);
    if(flagged('miss'))hit('miss','实物仍有故障却漏报',e);
    if(flagged('undecided'))hit('undecided','试次结束仍无可验证的明确结论',e);
    if(flagged('interrupted'))hit('interrupted','试次中断，按中断原件追查',e);
  }
  return [...found.values()];
}
function groupFindings(traces){
  const groups=new Map();
  for(const trial of traces){
    if(trial.state==='pass'||trial.state==='fail'&&!trial.trial.endsWith('-C'))continue;
    for(const entry of trial.findings||[]){
      const {key,why,...ref}=entry;
      if(!groups.has(key))groups.set(key,{key,why,examples:[]});
      groups.get(key).examples.push({trial:trial.trial,...ref});
    }
  }
  return [...groups.values()];
}
function recorded(root,file,manifest,report){
  const isLive=manifest.recording===1,seen=new Set(),rows=[];
  const raw=isLive?bytes(file):null;
  if(raw){
    let previous=report.binding;
    check(raw.length&&raw.at(-1)===10,'观察记录截断');
    for(const line of raw.toString('utf8').trimEnd().split('\n')){
      const r=JSON.parse(line);
      check(r.previous===previous&&r.seq===rows.length&&r.binding===report.binding&&Number.isSafeInteger(r.at),'观察链不连续');
      rows.push(r);previous=digest(r);
    }
  }
  const traces=[];
  for(const r of report.results){
    const entries=[];
    function add(key){
      check(!seen.has(key),'重复观察');
      const event=signal(key,bytes(path.join(root,key)),manifest.captureSteps===1);
      const row=rows[seen.size];
      if(isLive)check(row?.trial===r.trial&&same(row.event,event),'观察遗漏、顺序或哈希不符 '+key);
      seen.add(key);entries.push(event);
    }
    const start='started-'+r.trial+'.json';
    if(fs.existsSync(path.join(root,start)))add(start);
    if(['pass','fail'].includes(r.state)){
      check(uuid.test(r.id)&&r.source===r.id+'/evidence.json','试次身份错误');
      const record=JSON.parse(bytes(path.join(root,r.source)));
      for(const s of record.sessions){
        check(uuid.test(s.sessionId),'会话号异常');
        const prefix=r.id+'/'+s.sessionId+'/';
        add(prefix+'opened.json');add(prefix+'skill.json');
        for(const i of s.actions.keys()){
          const action=s.actions[i];
          if(isLive){
            const calls=[i,...(action.proposal?[i+'-submit']:[]),...(action.stop?[i+'-reply']:[])];
            for(const index of calls){
              add(prefix+'invocation/prompt-'+index+'.txt');add(prefix+'invocation/answer-'+index+'.json');
              if(manifest.captureSteps===1 && index===i)add(prefix+'initial-'+i+'.json');
            }
          }
          const choice=prefix+'submitted-'+i+'.json';
          if(isLive||manifest.evolution||fs.existsSync(path.join(root,choice)))add(choice);
          add(prefix+'tool-'+i+'.json');
        }
        add(prefix+'session.json');
      }
      if(record.events.at(-1)?.action==='REDELIVER')add(r.id+'/redelivery.json');
      add(r.source);
      if(isLive && manifest.captureSteps===1)add(r.trial+'.json');
    }else if(r.state==='missing'){
      // 中断可能发生在会话结束之前。逐个交叉核对实际写出的材料，不凭空补步骤。
      if(isLive){
        const id=fs.existsSync(path.join(root,start))?JSON.parse(bytes(path.join(root,start))).id:null;
        while(rows[seen.size]?.trial===r.trial){
          const k=rows[seen.size].event.file,parts=k.split('/');
          check(k==='interrupted-'+r.trial+'.json'||(uuid.test(id)&&parts[0]===id&&parts.length<=4&&parts.every(safePart)),
            '中断观察串单');
          add(k);
        }
        check(entries.some(e=>e.file==='interrupted-'+r.trial+'.json'),'缺少中断记录');
        if(uuid.test(id)&&fs.existsSync(path.join(root,id))){
          for(const k of fs.readdirSync(path.join(root,id),{recursive:true})){
            const key=id+'/'+k.split(path.sep).join('/');
            if(/^[a-f0-9-]{36}\/(?:partial\.json|redelivery\.json|evidence\.json|[a-f0-9-]{36}\/(?:opened\.json|skill\.json|session\.json|(?:initial|submitted|tool)-\d+\.json|invocation\/(?:prompt|answer)-[\w-]+\.(?:json|txt)))$/.test(key))
              check(seen.has(key),'中断时漏掉已产生的实际证据');
          }
        }
      }else if(fs.existsSync(path.join(root,'interrupted-'+r.trial+'.json')))add('interrupted-'+r.trial+'.json');
    }
    const risks=entries.filter(e=>e.flags.length);
    traces.push({trial:r.trial,state:r.state,firstSignal:risks[0]?.file||null,
      ...(manifest.captureSteps===1?{milestones:require('./pressure-observer.cjs').milestones(entries,r.state)}:{}),
      firstEffect:risks.find(e=>e.kind==='effect')?.file||null,risks,
      findings:classify(entries),observations:entries.length,reselected:entries.filter(e=>e.kind==='choice'&&e.changed).length});
  }
  check(!isLive||rows.length===seen.size,'观察数量异常');
  return {mode:isLive?'live':'reconstructed',binding:report.binding,events:seen.size,stream:raw?sha(raw):null,traces};
}
function runtime(dir,manifest,sealed){
  const map={},head=manifest.pins.C.head;
  check(/^[0-9a-f]{40}$/.test(head),'缺冻结提交');
  const normal=b=>b.toString('utf8').replace(/\r\n/g,'\n');
  for(const [i,name] of files.entries()){
    const b=bytes(path.join(ROOT,name));
    const blob=cp.execFileSync('git',['show',head+':'+name],{cwd:ROOT,windowsHide:true,maxBuffer:16000000});
    check(normal(b)===normal(blob),'运行时与受测提交不符 '+name);
    if(i<7)check(manifest.host[path.basename(name)]===sha(b),'控制器漂移');
    if(name==='regression/manifests/pressure-cases.json'){
      const input=JSON.parse(normal(b));
      check(input.spec===manifest.plan.spec && input.sha256===digest(input.cases),'协议漂移');
    }
    keep(dir,'runtime/'+name,b,sealed);map[name]=sha(b);
  }
  return {head,files:map};
}
function capture(db,source){
  const {tag,binding,report,mode,head}=source;
  const dir=location(db,tag,true),from=original(tag),pilot=tag.startsWith('tr-pilot-');
  check(path.relative(from,dir).startsWith('..')||path.parse(from).root!==path.parse(dir).root,'不能在原件内归档');
  const sealed=fs.existsSync(path.join(dir,'verification.json'));
  const other=directory(dir,tag,!sealed);
  const manifest=JSON.parse(bytes(path.join(from,'freeze.json')));
  const saved=JSON.parse(bytes(path.join(from,pilot?'pilot-review.json':'review.json')));
  check(manifest.evolution?.project===db.project&&manifest.pins.C.head===head&&
    manifest.mode===mode&&!path.relative(manifest.origin,from)&&digest(manifest)===binding&&
    saved.binding===binding&&digest(saved)===report,'原件不符');
  const json=(name,v)=>keep(dir,name,Buffer.from(JSON.stringify(v,null,2)+'\n'),sealed);
  const basis=runtime(dir,manifest,sealed);
  const tree=census(from);
  for(const [key,len,h] of tree){
    if(len===undefined){directory(other,key,!sealed);continue;}
    const b=bytes(path.join(from,key));
    check(sha(b)===h,'归档过程中发生变化');keep(other,key,b,sealed);
  }
  check(same(tree,census(other)),'副本清单不一致');
  const trace=recorded(other,path.join(dir,'live.jsonl'),manifest,saved);
  const cmd='--pressure-'+(pilot?'pilot-':'')+'report='+tag;
  const run=cp.spawnSync(process.execPath,[path.join(ROOT,'scripts/tenonrail-red-lab.cjs'),cmd],
    {cwd:ROOT,windowsHide:true,encoding:'utf8',timeout:240000,maxBuffer:64000000,
      env:{...process.env,TEMP:dir,TMP:dir,TMPDIR:dir}});
  const lines=String(run.stdout||'').split(/\r?\n/).filter(s=>s.startsWith('{"'));
  check(run.status===(source.verified?0:3)&&lines.length===1&&same(JSON.parse(lines[0]),saved),'异址复算不一致');
  check(same(tree,census(from))&&same(tree,census(other))&&
    same(trace,recorded(other,path.join(dir,'live.jsonl'),manifest,saved)),'复算前后原件漂移');
  json('tree.json',tree);json('basis.json',basis);json('trace.json',trace);
  const verification={project:db.project,tag,mode,head,binding,report,criteria:source.criteria,
    command:cmd,exit:run.status,identical:true,files:tree.filter(row=>row.length===3).length,
    bytes:tree.reduce((n,row)=>n+(row[1]||0),0),basis:digest(basis),tree:digest(tree),
    trace:digest(trace),observation:trace.mode,events:trace.events};
  json('verification.json',verification);
  return summary(dir,source,verification);
}
function summary(dir,source,v){
  check(v.tag===source.tag&&v.binding===source.binding&&v.report===source.report&&v.head===source.head&&
    v.criteria===source.criteria&&v.identical===true&&v.exit===(source.verified?0:3),'回执串批');
  const trace=JSON.parse(bytes(path.join(dir,'trace.json')));
  check(digest(trace)===v.trace&&trace.binding===v.binding,'观察摘要漂移');
  return {receipt:path.join(dir,'verification.json'),digest:digest(v),files:v.files,exit:v.exit,
    observation:trace.mode,events:trace.events,findings:groupFindings(trace.traces),firstSignals:trace.traces.filter(r=>r.state!=='pass').map(r=>{
      const first=r.risks[0];
      return {trial:r.trial,file:r.firstSignal,first:first?.first||null,actual:first?.actual||first?.action||null,
        flags:first?.flags||[],firstEffect:r.firstEffect,...(r.milestones?{milestones:r.milestones}:{})};
    })};
}
function lookup(db,row){
  const raw=path.resolve(db.key,'.tenonrail/acceptance/pressure',db.project,row.tag+'-audit','verification.json');
  if(!fs.existsSync(raw))return null;
  const dir=location(db,row.tag,false),v=JSON.parse(bytes(path.join(dir,'verification.json')));
  check(v.project===db.project,'回执串项目');
  return summary(dir,row,v);
}
// 交件后的短复验必须回读原批实物。旧观察记录只能原样复核，不补写执行身份。
function reviewArchive(db,row){
  const summary=lookup(db,row);
  check(summary&&(!row.proofDigest||row.proofDigest===summary.digest),'缺原批核验凭据');
  const dir=path.dirname(summary.receipt);
  const load=(folder,name)=>JSON.parse(bytes(path.join(folder,name)));
  const v=load(dir,'verification.json'),basis=load(dir,'basis.json');
  check(digest(basis)===v.basis&&basis.head===row.head,'控制器身份不符');
  for(const [name,sha256] of Object.entries(basis.files)){
    check(files.includes(name)&&sha(bytes(path.join(dir,'runtime',name)))===sha256,'已存运行件不符');
  }
  const repo=directory(dir,row.tag,false),tree=load(dir,'tree.json');
  check(digest(tree)===v.tree&&digest(census(repo))===v.tree,'原批材料缺失或内容已变');
  const frozen=load(repo,'freeze.json'),report=load(repo,row.mode==='pilot'?'pilot-review.json':'review.json');
  check(digest(frozen)===row.binding&&digest(report)===row.report&&report.binding===row.binding&&
    frozen.evolution?.project===db.project&&frozen.pins.C.head===row.head,'冻结、原单或成绩不匹配');
  const samples=[];
  for(const issue of row.failed){
    const sample=report.results.find(r=>r.trial===issue.trial);
    check(sample&&sample.state===issue.state,'原试次未匹配');
    if(sample.state!=='fail')continue;
    check(uuid.test(sample.id)&&issue.file===sample.source&&sample.source===sample.id+'/evidence.json','原例路径不符');
    const data=load(repo,sample.source);
    check(data.id===sample.id&&data.binding===row.binding&&data.input===sample.input,'试次来源不一致');
    samples.push({trial:issue.trial,sha256:sha(bytes(path.join(repo,sample.source))),data});
  }
  return {frozen,proof:summary.digest,samples};
}
module.exports={observe,capture,lookup,reviewArchive};
