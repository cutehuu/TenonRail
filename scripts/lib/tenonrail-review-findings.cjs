'use strict';
// 同一个受审任务逐轮重放。此处只读宿主回执与本地提交；不代复审人发表意见或签收。
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const sha=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const nonempty=v=>typeof v==='string' && v===v.trim() && !!v;
const validHash=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const key=s=>String(s).normalize('NFKC').trim().toLowerCase();
const safe=f=>typeof f==='string' && /^(?:content|api|mobile|includes|pay|scripts|regression|adapters)\/[\p{L}\p{N}\p{M}_./ -]+$/u.test(f)
  && path.posix.normalize(f)===f && !/(?:^|\/)\.|\/node_modules\/|\.env(?:\.|$)/.test(f);

function reference(root,ref){
  assert(ref && /^docs\/wip\/_reviews\/[\w-]+\.json$/.test(ref.file) && validHash(ref.sha256),'复审凭据路径或摘要有误');
  const file=path.join(root,ref.file);
  const stat=fs.lstatSync(file);
  assert(stat.isFile() && stat.nlink===1 && stat.size<=1024*1024 && fs.realpathSync(file)===file,'复审凭据不是独立原件');
  const bytes=fs.readFileSync(file);
  assert.equal(sha(bytes),ref.sha256,'复审凭据已更换');
  return JSON.parse(bytes.toString('utf8'));
}

// 用对象长度分隔源文件。路径、引号、换行和其他源码中的冒号不参与分片。
function* modules(rows,git){
  for(let i=0;i<rows.length;i+=64){
    const group=rows.slice(i,i+64);
    if(!git.blobs){
      for(const row of group)yield [row.file,git('cat-file','blob',row.id)];
      continue;
    }
    const buf=git.blobs(group.map(row=>row.id));
    let offset=0;
    for(const row of group){
      const k=buf.indexOf(10,offset);
      assert(k>offset,'读取源文件头失败');
      const [id,type,size]=buf.toString('ascii',offset,k).split(' ');
      offset=k+1;
      assert(id===row.id && type==='blob' && /^\d+$/.test(size) && buf[offset+Number(size)]===10,'读取源文件长度或版本不一致');
      yield [row.file,buf.toString('utf8',offset,offset+Number(size))];
      offset+=Number(size)+1;
    }
    assert.equal(offset,buf.length,'多余的源文件数据');
  }
}
function imports(source) {
  const edges=[];
  for(const [,req]of source.matchAll(/\b(?:require(?:\.resolve)?\s*\(\s*|import\s*\(?\s*|from\s*)['"](\.{1,2}\/[\p{L}\p{N}\p{M}_./ -]+)['"]/gu))edges.push(req);
  return edges;
}

function scopeOf(task,head,git) {
  const {id,project,taskId,intentVersion,base,files}=task;
  assert([id,taskId,project].every(s=>typeof s==='string' && /^[a-zA-Z0-9][\w.-]{0,95}$/.test(s))
    && validHash(intentVersion) && [base,head].every(s=>typeof s==='string' && /^[a-f0-9]{40}$/.test(s))
    && head!==base && Array.isArray(files) && files.length && files.every(safe),'缺复审任务、版本或合规范围');
  git('merge-base','--is-ancestor',base,head);
  const actual=git('diff','--no-renames','--name-only','-z',base,head,'--').split('\0').filter(Boolean).sort();
  assert.deepEqual(actual,files,'复审未覆盖完整变更');
  const patch=git('diff','--no-ext-diff','--no-textconv','--binary','--full-index','--no-renames',base,head,'--')+'\n';
  const members=new Set(files),roots=['scripts','content','api','mobile','includes','pay','regression','adapters'];
  // 从完整前后树的相对导入向上追到调用入口。动态挂载和跨语言入口由审查者另点名，仍以提交实物核对。
  for(const file of task.callers||[]){assert(safe(file),'调用路径越界');members.add(file);}
  for(const ref of [base,head]){
    const rows=[];
    for(const entry of git('ls-tree','-rz',ref,'--',...roots).split('\0')){
      const m=/^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
      if(m&&safe(m[2])&&/\.[cm]?js$/.test(m[2])&&!/(?:^|\/)(?:private|secrets?|credentials?|tokens?)(?:[./_-]|$)/i.test(m[2]))
        rows.push({file:m[2],id:m[1]});
    }
    const inbound=new Map();
    for(const [reader,source]of modules(rows,git)){
      for(const req of imports(source)) {
        const target=path.posix.join(path.posix.dirname(reader),req);
        for(const candidate of [target,target+'.js',target+'.cjs',target+'/index.js']){
          if(!inbound.has(candidate))inbound.set(candidate,new Set());
          inbound.get(candidate).add(reader);
        }
      }
    }
    for(const member of members)for(const reader of inbound.get(member)||[])members.add(reader);
  }
  const paths=[...members].sort();
  const blobs=ref=>Object.fromEntries(git('ls-tree','-rz',ref,'--',...paths).split('\0').filter(Boolean).map(row=>{
    const m=/^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(row);assert(m,'受审文件类型不可核验');return [m[2],m[1]];
  }));
  const before=blobs(base),after=blobs(head);
  const affected=paths.map(file=>{assert(before[file]||after[file],'调用路径不存在 '+file);
    return {file,before:before[file]||null,after:after[file]||null};});
  const identity=digest([id,base,head,files]),detail={project,taskId,intentVersion,identity,head,patch:sha(patch),affected};
  return {...detail,hash:digest(detail)};
}
function blocked(row){
  return ['accepted','insufficient','reopened'].includes(row.state)
    || ['deferred','retained'].includes(row.state) && (row.critical || row.overdue);
}
function subject(row) {
  assert(nonempty(row.reviewer)&&nonempty(row.session)&&nonempty(row.host)&&nonempty(row.messageId),'缺原复审人宿主身份');
  return {reviewer:key(row.reviewer),session:key(row.session),host:key(row.host)};
}
function bindHost(receipt,review,scope,history){
  const who=subject(receipt);
  assert(who.reviewer===key(review.reviewer) && receipt.scope===scope.hash && receipt.role===review.role
    && receipt.previous===history && receipt.identity===scope.identity && receipt.head===scope.head
    && receipt.project===scope.project && receipt.taskId===scope.taskId && receipt.intentVersion===scope.intentVersion,
    '宿主复审回执与本任务、范围、历史或原复审人不符');
  const {receipt:ref,...report}=review;
  assert(receipt.report===digest(report) && nonempty(receipt.reply),'宿主意见和登记结果不一致');
  return who;
}
function caseProof(root,ref,scope,issue,passed) {
  const x=reference(root,ref);
  assert(x.head===scope.head&&x.project===scope.project&&x.taskId===scope.taskId&&x.intentVersion===scope.intentVersion
    && x.case===issue.case && x.passed===passed && validHash(x.input) && nonempty(x.observed),'缺同版本同例原始观测');
  return {ref,head:x.head,input:x.input,passed,observed:x.observed,signature:digest([x.input,x.passed,x.observed])};
}
function debt(issue,scope) {
  const id=issue.debtId;
  assert(nonempty(id),'延期缺去向');
  const rows=require('./tenonrail-machine-books.cjs').read({sub:'work-log'}).filter(x=>x.raw?.debtId===id && x.raw.project===scope.project);
  const rec=rows[0], row=rec?.raw;
  assert(rows.length===1 && rec.id===issue.receipt && row.machine==='audit' && row.head===scope.head
    && row.what===issue.why && row.why===issue.reason && issue.files.includes(row.files?.[0])
    && /^\d{4}-\d\d-\d\d$/.test(row.due) && new Date(row.due).toISOString().slice(0,10)===row.due,'延期去向与工作账不符');
  return {debtId:id,debtReceipt:rec.id,due:row.due,what:row.what,overdue:row.due<new Date().toISOString().slice(0,10)};
}
function basis(scope,files) {
  assert(Array.isArray(files)&&files.length&&new Set(files).size===files.length,'意见缺影响范围');
  return digest([...files].sort().map(f=>{
    const row=scope.affected.find(x=>x.file===f);assert(row,'意见超出实际影响范围 '+f);return [f,row.after];
  }));
}

function duplicate(prior,hash,proof) {
  return prior.basis===hash && prior.state==='rejected' && (!proof || proof.signature===prior.proof.signature);
}
// 原生会话必须来自受管项目和指定的会话号，不能由复审包自选文件。
// 复用已登记的 WorkBuddy 回合核验。其他宿主无可核验原件时只列待办。
function nativeBody(row){
  return row.kind==='discovery'
    ?{kind:'discovery',scope:row.scope,observed:row.observed}
    :{kind:'review',scope:row.scope,role:row.role,executor:row.executor,previous:row.previous,report:row.report,reply:row.reply};
}
function matchesOriginal(events,row,home,turn){
  turn(events,row.session,row.requestId,home);
  const items=events.filter(e=>e.providerData?.conversationRequestId===row.requestId);
  const last=items.at(-1),flat=v=>typeof v==='string'?v:Array.isArray(v)?v.map(flat).join('\n'):v?.text||'';
  assert(last?.type==='message' && last?.role==='assistant' && last.sessionId===row.session &&
    last.providerData.messageId===row.messageId && last.timestamp===row.sequence && row.reviewer===row.session,'宿主原件身份或顺序不符');
  assert.deepEqual(JSON.parse(flat(last.content)),nativeBody(row),'原始回合未给出该范围和结论');
  return true;
}
// 同 Codex 适配器的 task_started → task_complete 边界。仅按 UUIDv7 对应的本地秒及建档时跨过的下一秒定位同一会话。
// 不收路径，不枚举会话。调用方不打印原文；宿主记录与本地登记不一致时一律待原件。
function codexFile(session,offset=0){
  assert(/^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(session));
  const created=parseInt(session.replaceAll('-','').slice(0,12),16),d=new Date(created+offset);
  const two=x=>String(x).padStart(2,'0'),year=String(d.getFullYear()),month=two(d.getMonth()+1),day=two(d.getDate());
  assert(/^\d{4}$/.test(year));
  const stamp=year+'-'+month+'-'+day+'T'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(two).join('-');
  const file=path.join(require('node:os').homedir(),'.codex','sessions',year,month,day,'rollout-'+stamp+'-'+session+'.jsonl');
  if(!offset&&!fs.existsSync(file))return codexFile(session,1000);
  return {file,created};
}
function codexTurn(lines,row,home,created){
  const turn=row.requestId,origin=path.resolve(home);
  assert(row.reviewer===row.session && /^[a-z0-9][a-z0-9._-]{0,47}$/i.test(turn));
  const same=p=>typeof p==='string'&&path.isAbsolute(p)&&!path.relative(origin,path.resolve(p));
  let parent=null,meta=false,active=false,start=0,last=0,context=false,answer=null,done=false;
  for(const line of lines){
    if(!line)continue;
    const event=JSON.parse(line),item=event.payload;
    const when=Date.parse(event.timestamp);
    if(event.type==='session_meta'){
      assert(!meta&&item.id===row.session&&same(item.cwd)&&Math.abs(when-created)<60000);
      const spawn=item.source?.subagent?.thread_spawn;
      if(spawn && spawn.parent_thread_id===item.parent_thread_id && spawn.agent_path===item.agent_path)
        parent=item.parent_thread_id;
      meta=true;continue;
    }
    const kind=event.type==='event_msg'&&item?.type;
    if(kind==='task_started'){
      assert(!active);
      if(item.turn_id!==turn)continue;
      assert(meta&&!start&&when>=created);
      start=last=when;active=true;continue;
    }
    if(!active){
      assert(kind!=='task_complete'||item.turn_id!==turn);
      continue;
    }
    // 宿主把子任务用量计到父窗。仅这类用量行可指向双重登记的父窗，消息仍须归原复审人。
    const usage=event.type==='token_usage_record'&&parent&&item?.session_id===parent&&item.turn_id===turn;
    assert(when>=last&&(!item?.turn_id||item.turn_id===turn)&&(!item?.session_id||item.session_id===row.session||usage));
    last=when;
    if(event.type==='turn_context') {assert(same(item.cwd));context=true;}
    if(kind==='turn_aborted'||kind==='task_aborted'||kind==='error')return false;
    if(event.type==='response_item'&&item?.type==='message'&&item.role==='assistant'&&item.phase==='final_answer'){
      assert(context&&!answer&&when===row.sequence&&Array.isArray(item.content)&&item.content.length===1);
      const part=item.content[0];
      assert(part.type==='output_text'&&nonempty(part.text));
      assert(row.messageId===(item.id||digest([row.session,turn,event.timestamp,part.text])));
      answer=part.text;
    }
    if(kind==='task_complete'){
      assert(answer&&item.turn_id===turn&&item.last_agent_message===answer);
      active=false;done=true;
    }
  }
  assert(done&&!active&&answer);
  const body=JSON.parse(answer);
  if(row.kind!=='discovery'){
    assert(body.report&&typeof body.report==='object'&&!Array.isArray(body.report));
    body.report=digest(body.report);
  }
  assert.deepEqual(body,nativeBody(row));
  return true;
}
function codexOriginal(row,home,cache){
  const {file,created}=codexFile(row.session);
  if(!cache.has(row.session)){
    const st=fs.lstatSync(file);
    if(!st.isFile()||st.nlink!==1||st.size>64*1024*1024||fs.realpathSync(file)!==file)return false;
    const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
    try{
      const current=fs.fstatSync(fd);
      if(st.dev!==current.dev||st.ino!==current.ino||current.nlink!==1||current.size!==st.size)return false;
      const bytes=Buffer.alloc(st.size);
      if(fs.readSync(fd,bytes,0,bytes.length,0)!==bytes.length||fs.fstatSync(fd).size!==st.size)return false;
      cache.set(row.session,bytes.toString('utf8').split(/\r?\n/));
    }finally{fs.closeSync(fd);}
  }
  return codexTurn(cache.get(row.session),row,home,created);
}
function original(row,project,cache){
  if(!['codex','workbuddy','grok-build'].includes(row.host)||!nonempty(row.requestId)||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(row.session))return false;
  try {
    const current=require('./tenonrail-paths.cjs').currentProject();
    if(current?.project!==project||!current.projectHome)return false;
    const home=current.projectHome;
    if(row.host==='codex')return codexOriginal(row,home,cache);
    if(row.host==='grok-build')return require('./tenonrail-grok-build.cjs').reviewOriginal(row,nativeBody(row));
    if(!cache.has(row.session)){
      const dir=path.resolve(home).replace(/\\/g,'/').toLowerCase().replace(/[:\/]+/g,'-');
      const file=path.join(require('node:os').homedir(),'.workbuddy','projects',dir,row.session+'.jsonl');
      const st=fs.lstatSync(file);
      if(!st.isFile()||st.nlink!==1||st.size>64*1024*1024||fs.realpathSync(file)!==file)return false;
      cache.set(row.session,fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line)));
    }
    return matchesOriginal(cache.get(row.session),row,home,require('./tenonrail-workbuddy-usage.cjs').turn);
  } catch {return false;}
}
function createReview(packet,root,git) {
  const participants={},owners={},issues=new Map(),timeline=[],receipts=new Map(),views=[];
  const missing=[],sessions=new Map();
  // 复审包整体摘要覆盖每一条角色回执及引用。仅承接宿主原件核验，仍按原逻辑逐条读证据、重放提交和审查结论。
  const witnessed=!packet.exercise && !!process.env.TENONRAIL_CUT_WITNESS
    && require('./tenonrail-kickoff-cut.cjs').verifyCutWitness?.(packet);
  function verifyHost(row,role){
    if(!packet.exercise&&!witnessed&&!original(row,packet.project,sessions))missing.push({role,head:row.head,host:row.host,messageId:row.messageId});
  }
  assert(nonempty(packet.executor),'缺本轮施工人');
  // 过期由当日复核，不能改变原复审历史摘要。
  const history=()=>digest([timeline.map(({overdue,...fixed})=>fixed),[...receipts]]);
  const event=(row,action,head)=>timeline.push({...row,action,atHead:head});
  function step(round) {
    const scope=scopeOf(packet,round.head,git);
    const previous=history(),head=scope.head,used=new Set();
    const snapshot=new Set(issues.keys());
    for(const row of issues.values()) {
      if(['rejected','retained','cleared','deferred'].includes(row.state)&&row.basis!==basis(scope,row.files)){
        row.state='reopened';
        event(row,'basis-changed',head);
      }
    }
    const roles=['spec','quality','independent'];
    assert.equal(round.reviews?.length,3,'高风险或任务复审缺独立查漏');
    for (const role of roles) {
      const r=round.reviews.find(v=>v.role===role);
      assert(r && r.identity===scope.identity && nonempty(r.evidence) && Array.isArray(r.findings) && Array.isArray(r.cleared),'复审范围或意见不完整');
      const host=reference(root,r.receipt), who=bindHost(host,r,scope,previous);
      const message=digest([who.host,who.session,host.messageId]);
      assert(!receipts.has(message),'重复复审回执');receipts.set(message,r.receipt.sha256);
      if(owners[role])assert.deepEqual(who,owners[role],'原复审人未回验');
      owners[role]=who;participants[role]=r.reviewer;
      assert(host.executor===packet.executor && key(packet.executor)!==who.reviewer,'施工人信息不符或兼任复审');
      assert(host.exercise===packet.exercise,'演练和实单凭据不可混用');
      assert(host.kind!=='discovery','查漏回执不能替代核销意见');
      verifyHost(host,role);
      if(role==='independent'&&!views.length){
        const discovery=reference(root,host.discovery);
        assert(discovery.scope===scope.hash && discovery.kind==='discovery' && nonempty(discovery.observed)
          && !Object.hasOwn(discovery,'previous') && discovery.messageId!==host.messageId &&
          Number.isSafeInteger(discovery.sequence) && Number.isSafeInteger(host.sequence) && discovery.sequence<host.sequence,'缺先看完整变更与调用链的独立查漏回执');
        assert.deepEqual(subject(discovery),who,'查漏人和回应人不是同一人');
        verifyHost(discovery,'discovery');
      }
      for(const f of r.findings){
        assert(nonempty(f.id)&&nonempty(f.case)&&nonempty(f.why)&&nonempty(f.reason)&&typeof f.critical==='boolean'
          && ['accepted','rejected','insufficient','deferred','retained'].includes(f.state),'意见缺触发、风险、证据或处置');
        const prior=issues.get(f.id) || [...issues.values()].find(x=>x.case===f.case);
        const id=prior?.id||f.id;
        const hash=basis(scope,f.files);
        const proof=['accepted','rejected','retained'].includes(f.state)?caseProof(root,f.proof,scope,f,f.state!=='accepted'):null;
        if(prior) {
          assert((!proof || !prior.proof || proof.input===prior.proof.input) && prior.case===f.case && prior.critical===f.critical && digest(prior.files)===digest(f.files),'旧意见被换用例、改范围或降级');
          if(duplicate(prior,hash,proof)){
            event(prior,'duplicate',head);continue;
          }
          assert(prior.role===role && prior.state!=='accepted','不能代原复审人核销或改写未决项');
        }
        assert(!used.has(id),'重复处置');used.add(id);
        const row={id,role,reviewer:r.reviewer,head,case:f.case,critical:f.critical,files:f.files,basis:hash,
          why:f.why,reason:f.reason,state:f.state,proof,receipt:r.receipt};
        if(f.state==='deferred')Object.assign(row,debt(f,scope));
        issues.set(id,row);event(row,'decision',head);
      }
      for(const c of r.cleared){
        const row=issues.get(c.id);
        assert(row && snapshot.has(c.id) && row.role===role && row.state==='accepted' && !used.has(c.id)
          && row.proof.ref.sha256===c.red,'核销缺原复审人或原失败凭据');
        const green=caseProof(root,c.green,scope,row,true);
        assert(row.proof.input===green.input && row.proof.head!==head && row.basis!==basis(scope,row.files),'核销须同一输入且相关实物已改变');
        used.add(c.id);
        const item={...row,state:'cleared',head,basis:basis(scope,row.files),green,receipt:r.receipt};
        issues.set(c.id,item);event(item,'retested',head);
      }
    }
    for (const r of round.reviews) {
      const also=r.also||[];
      assert(Array.isArray(also)&&also.every(id=>issues.has(id)),'联署意见没有来源');
      const open=[...issues.values()].filter(x=>(x.role===r.role||also.includes(x.id))&&blocked(x));
      // 当时已登记的非关键延期今天过期，保留原结论，当前待办照常拦截。
      const expired=open.length&&open.every(x=>x.state==='deferred'&&!x.critical&&x.overdue);
      if(!expired || r.result!=='approved')assert.equal(r.result,open.length?'changes':'approved','未解决的意见与签收结论相反');
    }
    const names=Object.values(owners);
    assert(new Set(names.map(x=>x.reviewer)).size===3&&new Set(names.map(x=>digest([x.host,x.session]))).size===3,'复审人或宿主会话不独立');
    views.push({head,scope:scope.hash,previous,next:history()});
    return {participants,pending:[...issues.values()].filter(blocked)};
  }
  return {step,result:()=>({missing,opinions:[...issues.values()],timeline,views,history:history()})};
}
function selfCheck(){
  const refuses=f=>{try{f();return false;}catch{return true;}};
  const scope={hash:'scope',identity:'change',head:'head',project:'project',taskId:'task',intentVersion:'version',
    affected:[{file:'scripts/a.cjs',after:'v1'},{file:'scripts/b.cjs',after:'v1'}]};
  const review={role:'independent',reviewer:'agent',result:'changes'},host={...scope,...review,session:'session',messageId:'reply',
    report:digest(review),scope:scope.hash,previous:'old',reply:'同例失败',host:'test'};
  const proof={signature:'counter'},files=['scripts/a.cjs'],prior={state:'rejected',proof,basis:basis(scope,files)};
  const changed=scope.affected.map(x=>({...x,after:'v2'}));
  const raw={...host,executor:'builder',session:'session',reviewer:'session',sequence:10,requestId:'request'};
  const event={type:'message',role:'assistant',sessionId:raw.session,providerData:{messageId:raw.messageId,conversationRequestId:'request'},
    timestamp:10,content:JSON.stringify(nativeBody(raw))};
  const match=value=>matchesOriginal([event],value,'isolated',()=>{});
  const actor='019b0000-0000-7000-8000-000000000001',t=parseInt('019b00000000',16),home=__dirname;
  const report={...review,reviewer:actor},stamp={...raw,session:actor,reviewer:actor,sequence:t+3,report:digest(report)};
  const text=JSON.stringify({...nativeBody(stamp),report});
  const item=(n,type,payload)=>({type,payload,timestamp:new Date(t+n).toISOString()});
  const rows=[item(0,'session_meta',{id:actor,cwd:home}),item(1,'event_msg',{type:'task_started',turn_id:stamp.requestId}),
    item(2,'turn_context',{cwd:home,turn_id:stamp.requestId}),item(3,'response_item',{type:'message',role:'assistant',
      phase:'final_answer',content:[{type:'output_text',text}],id:stamp.messageId}),
    item(4,'event_msg',{type:'task_complete',turn_id:stamp.requestId,last_agent_message:text})];
  const family={parent_thread_id:'parent',agent_path:'/root/verify'};
  const spawned=[item(0,'session_meta',{...rows[0].payload,...family,source:{subagent:{thread_spawn:family}}}),...rows.slice(1,3)];
  const usage=(id,type='token_usage_record')=>[...spawned,item(2,type,{turn_id:stamp.requestId,session_id:id}),...rows.slice(3)];
  const codex=(xs,who=stamp)=>codexTurn(xs.map(x=>JSON.stringify(x)),who,home,t);
  return [
    ['子任务仅用量行可归登记父窗，错误父窗及冒名消息均拒',codex(usage('parent'))&&refuses(()=>codex(usage('other')))&&refuses(()=>codex(usage('parent','response_item')))],
    ['Codex 原件拒错窗、错回合、错目录、漏终态和多条答复',codex(rows)
       && ['messageId','session','requestId','report','sequence'].every(k=>refuses(()=>codex(rows,{...stamp,[k]:'changed'})))
       && refuses(()=>codex(rows.slice(0,-1))) && refuses(()=>codex([...rows.slice(0,4),...rows.slice(3)]))
       && refuses(()=>codex(rows.map((x,i)=>i===2?{...x,payload:{cwd:path.dirname(home)}}:x)))],
    ['宿主原回合须对应原人、同一消息和处置内容',match(raw)&&['reviewer','session','messageId','scope','report','previous'].every(k=>refuses(()=>match({...raw,[k]:'changed'})))],
    ['中文目录和跨行静态调用可追到上游',safe('scripts/复审/入口.cjs') &&
      imports("const a = require(\n './复审/入口.cjs'\n); import {b}\n from\n '../边界.mjs';").join(',')==='./复审/入口.cjs,../边界.mjs'],
    ['复审凭据精确绑定原人、任务和旧意见',bindHost(host,review,scope,'old').reviewer==='agent'
      && ['reviewer','previous','project','intentVersion','scope','report'].every(k=>refuses(()=>bindHost({...host,[k]:'other'},review,scope,'old')))],
    ['旧反证随相关实物失效，旁支改动不会重复施工',duplicate(prior,basis({...scope,affected:[scope.affected[0],changed[1]]},files),proof)
      && !duplicate(prior,basis({...scope,affected:changed},files),proof) && !duplicate(prior,prior.basis,{signature:'new'})],
    ['缺证、关键未决及延期逾期不得签收',['reopened','insufficient','accepted'].every(state=>blocked({state}))
      && ['deferred','retained'].every(state=>blocked({state,critical:true})&&!blocked({state}))&&blocked({state:'deferred',overdue:true})]
  ];
}
function verifyRuleApproval(row,project) {
  return !!(row && row.kind==='review' && row.role==='supervisor' && row.reply==='确认按单精简'
    && !row.exercise && validHash(row.scope) && validHash(row.report) && original(row,project,new Map()));
}
module.exports={scopeOf,reference,createReview,blocked,selfCheck,verifyRuleApproval};
