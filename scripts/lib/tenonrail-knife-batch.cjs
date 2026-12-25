'use strict';
/**
 * 鲁班锁 · 落刀批次恢复，按原单核对每件原文与备件，中断后只补未换入的件和缺账。
 * 发布入口在项目互斥内调用。进程重启后从同一份记录复核归属和现场。
 */
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const scope=require('./tenonrail-draft-anchor-scope.cjs');
const writer=require('./tenonrail-write-retry.cjs');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const digest=value=>hash(JSON.stringify(value));
const journal=root=>scope.localTarget(root,'.tenonrail/knife-flight.json');
const queued=root=>fs.existsSync(journal(root));
function inspect(file) {
  const stat=fs.lstatSync(file,{bigint:true});
  if(!stat.isFile() || stat.nlink!==1n)throw Error('落刀批次需要独立文件');
  return {id:String(stat.dev)+'/'+stat.ino,sha:hash(fs.readFileSync(file)),mode:Number(stat.mode&511n)};
}
const editKey=s=>s.op==='write-new'?[s.file,s.op,hash(s.body)]:[s.file,s.op,s.oldText,s.newText,s.count];
function previous(file,creation) {
  if (!creation || fs.lstatSync(file,{throwIfNoEntry:false})) return inspect(file);
  return {id:null,sha:null,mode:process.platform==='win32'?0o666:0o644};
}
function prepare(root,owner,expected,files,confirm,dispatch) {
  const nonce=crypto.randomBytes(16).toString('hex');
  const record=journal(root);
  fs.mkdirSync(path.dirname(record),{recursive:true});
  const rows=[],owned=[];
  try {
    for(const entry of expected) {
      const current=previous(scope.localTarget(root,entry.file),entry.before===null);
      if(current.sha!==entry.before)throw Error('准备批次时原件已变 '+entry.file);
      const bag=files[entry.file];
      const temp=scope.localTarget(root,'.tenonrail/knife-'+nonce+'-'+rows.length+'.part');
      fs.writeFileSync(temp,bag.text.split('\n').join(bag.nl),{flag:'wx',flush:true,mode:0o600});
      owned.push(temp);
      const staged=inspect(temp);
      if(staged.sha!==entry.after)throw Error('备件与原单不一致 '+entry.file);
      rows.push({...entry,initial:current.id,staged:staged.id,mode:current.mode});
    }
    // 首次施工派发随在途记录持久化。续接只认其原始身份，不能把补账进程认作写入者。
    const data={owner,nonce,rows,...(dispatch?{dispatch}:{})};
    const tmp=record+'.'+nonce;
    fs.writeFileSync(tmp,JSON.stringify({data,sha:digest(data)}),{flag:'wx',flush:true,mode:0o600});
    owned.push(tmp);
    // 同卷换名只发布已经完整写入的记录，避免中断时留下两个硬链接。
    confirm();
    if(queued(root))throw Error('项目已有落刀批次');
    fs.renameSync(tmp,record);
    owned.length=0;
  } finally {
    for(const name of owned)if(fs.existsSync(name))fs.unlinkSync(name);
  }
}
function load(root,owner,steps) {
  const record=journal(root);
  const {data,sha}=JSON.parse(fs.readFileSync(record,'utf8'));
  const allowed=new Set(steps.map(s=>s.file));
  if(!data || data.owner!==owner || sha!==digest(data) || !/^[0-9a-f]{32}$/.test(data.nonce) ||
    !Array.isArray(data.rows) || !data.rows.length || !data.rows.every(r=>allowed.delete(r.file)
      && (r.before===null ? r.initial===null && steps.some(s=>s.file===r.file && s.op==='write-new' && hash(s.body)===r.after)
        : /^[a-f0-9]{64}$/.test(r.before) && !steps.some(s=>s.file===r.file && s.op==='write-new'))
      && /^[a-f0-9]{64}$/.test(r.after)
      && r.before!==r.after && Number.isInteger(r.mode) && r.mode>=0 && r.mode<=0o777))
    throw Error('在途批次不属于当前项目、任务或已审差异，保留现场');
  return {record,sha,id:data.nonce,dispatch:data.dispatch,items:data.rows.map((r,i)=>({...r,
    target:scope.localTarget(root,r.file),temp:scope.localTarget(root,'.tenonrail/knife-'+data.nonce+'-'+i+'.part')}))};
}
// Windows 的只读属性是整件开关。放开写位时系统回读为三组可写。
const writableMode=mode=>mode | (process.platform==='win32' ? 0o222 : 0o200);
function state(r) {
  const current=previous(r.target,r.before===null);
  if(current.id===r.staged && current.sha===r.after && !fs.existsSync(r.temp))return 'landed';
  if(current.id===r.initial && current.sha===r.before && fs.existsSync(r.temp)) {
    const next=inspect(r.temp);
    if(next.id===r.staged && next.sha===r.after && (current.mode===r.mode ||
      (!(r.mode&0o222) && current.mode===writableMode(r.mode))))return 'pending';
  }
  throw Error('原文件或备件在中断期间被修改，保留现场 '+r.file);
}
function install(root,r) {
  const check=()=>{
    if(scope.localTarget(root,r.file)!==r.target || state(r)!=='pending')throw Error('落刀前像变化 '+r.file);
  };
  check();
  const locked=!(r.mode&0o222);
  const result=writer.writeFileRetry(r.target,null,{write:()=>{
    check();
    if (r.before===null) {
      // 同卷独占发布。备件已写完并核对，目标若被占用，link 会失败，绝不替换对方的文件。
      fs.mkdirSync(path.dirname(r.target),{recursive:true});
      check();
      fs.linkSync(r.temp,r.target);
      fs.unlinkSync(r.temp);
      return;
    }
    if(locked)fs.chmodSync(r.target,writableMode(r.mode));
    try {
      check();
      fs.renameSync(r.temp,r.target);
    } finally {
      const id=inspect(r.target).id;
      if(id===r.staged || (locked && id===r.initial))fs.chmodSync(r.target,r.mode);
    }
  }});
  if(!result.ok)throw result.error || Error('换入失败 '+r.file);
}
// 与恢复记录使用同一份签发身份。仅保存摘要和原稿位置，不在账中复制产品源码。
function originOf(identity,steps) {
  const grant=identity?.[0];
  if (!Array.isArray(grant) || grant.length!==5) return null;
  const [project,taskId,acceptedRunId,plan,base]=grant;
  if (![project,taskId,acceptedRunId,plan].every(v=>typeof v==='string' && v)
      || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base)) throw Error('签发缺原单身份或基准');
  return {project,taskId,acceptedRunId,plan,base,
    edits:digest(steps.map(editKey))};
}

function reversalOf(identity) {
  const grant=identity?.[0];
  if(grant?.kind!=='verified-reversal')return null;
  if(!/^[a-f0-9]{64}$/.test(grant.digest) || !/^[a-f0-9]{32}$/.test(grant.batch)
    || ![grant.project,grant.taskId,grant.runId].every(v=>typeof v==='string' && v))
    throw Error('撤回缺原派发与差异依据');
  return {project:grant.project,taskId:grant.taskId,runId:grant.runId,batch:grant.batch,digest:grant.digest};
}

function close(root,tx,origin,reversal) {
  const ledger=require('./tenonrail-machine-ledger.cjs');
  const previous=ledger.readLedger(root);
  for(const item of tx.items) {
    if(state(item)!=='landed')throw Error('批次尚未全部写完');
    if(inspect(item.target).mode!==item.mode)fs.chmodSync(item.target,item.mode);
    const prev=ledger.lastFor(previous,item.file);
    if(prev?.knifeBatch===tx.id && prev.hash===item.after.slice(0,16))continue;
    const extra={knifeBatch:tx.id};
    if(reversal) extra.knifeReversal={...reversal,before:item.before,after:item.after};
    if(origin) extra.knifeSource={...origin,before:item.before,after:item.after,
      ...(tx.dispatch?{dispatch:tx.dispatch}:{})};
    const saved=ledger.record(root,'apply',item.file,extra);
    if(saved?.hash!==item.after.slice(0,16) || (origin && digest(saved.knifeSource||null)!==digest(extra.knifeSource)))
      throw Error('批次凭据与写入实物不符 '+item.file);
  }
  const check=ledger.readLedger(root);
  for(const r of tx.items) {
    const proof=ledger.lastFor(check,r.file);
    if(state(r)!=='landed' || proof?.knifeBatch!==tx.id || proof.hash!==r.after.slice(0,16) ||
       reversal && digest(proof.knifeReversal||null)!==digest({...reversal,before:r.before,after:r.after}))
      throw Error('批次收尾读回失败 '+r.file);
  }
  const last=JSON.parse(fs.readFileSync(journal(root),'utf8'));
  if(last.sha!==tx.sha || digest(last.data)!==tx.sha)throw Error('批次记录已变');
  fs.unlinkSync(tx.record);
}
function ownerId(root,identity,steps) {
  const stable=Array.isArray(identity) && identity.length===3 ? identity.slice(0,2) : identity;
  return digest([fs.realpathSync.native(root),stable,steps.map(editKey)]);
}
function identityOf(grant,md) {
  const marker=md.match(/^<!-- tenonrail-intent .+ -->$/m)?.[0];
  if(grant?.kind!=='signed-cut') return [grant || null,marker];
  if(!Array.isArray(grant.order) || grant.order.length!==5 || typeof grant.dispatch!=='string' || !grant.dispatch)
    throw Error('签发缺原始施工派发');
  return [grant.order,marker,grant.dispatch];
}

// 只返回实物进度，中控负责核原单和派发。
function position(home,steps,identity) {
  const tx=load(home,ownerId(home,identity,steps),steps);
  const ledger=require('./tenonrail-machine-ledger.cjs');
  const proofs=ledger.readLedger(home);
  let landed=0,recorded=0;
  for(const item of tx.items) {
    const current=state(item);
    const receipt=ledger.lastFor(proofs,item.file);
    if(current==='landed')landed++;
    if(receipt?.knifeBatch===tx.id) {
      if(current!=='landed' || receipt.hash!==item.after.slice(0,16))throw Error('本批次写账与实物不符');
      recorded++;
    }
  }
  return {id:tx.id,total:tx.items.length,landed,recorded};
}

function publish(root,steps,expected,files,identity,confirm=()=>{}) {
  scope.matchWrites(expected,files);
  const origin=originOf(identity,steps),reversal=reversalOf(identity);
  const owner=ownerId(root,identity,steps);
  if(!queued(root))prepare(root,owner,expected,files,confirm,origin && identity[2]);
  else confirm();
  const tx=load(root,owner,steps);
  // 整笔先核一次，换入时逐件复核。避免每写一件都重读整批文件。
  const waiting=tx.items.filter(r=>state(r)==='pending');
  if(digest(waiting.map(({file,before,after})=>[file,before,after]))!==
     digest(expected.map(({file,before,after})=>[file,before,after])))throw Error('剩余差异与中断前不符');
  for(const item of waiting)install(root,item);
  close(root,tx,origin,reversal);
  return {id:tx.id,files:tx.items.map(r=>r.file),reused:tx.items.length-waiting.length};
}


function single(files, root, expected, readFile) {
  if(expected) scope.matchWrites(expected,files);
  const dirty = Object.keys(files).filter(function (rel) { return files[rel].dirty; });
  function assertUnchanged(rel) {
    if(expected) scope.localTarget(root,rel);
    const now = readFile(root, rel);
    const bag = files[rel];
    if (bag.seenExists) {
      if (!now || now.raw !== bag.raw || now.text !== bag.seen) throw new Error('目标文件在读入后变了 ' + rel);
    } else if (now) {
      throw new Error('目标文件在读入后出现了 ' + rel);
    }
  }
  dirty.forEach(assertUnchanged);
  const done = [];
  dirty.forEach(function (rel) {
    try {
      const bag = files[rel];
      const abs = scope.localTarget(root,rel);
      assertUnchanged(rel);
      const dir = path.dirname(abs);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const out = bag.nl === '\r\n' ? bag.text.replace(/\n/g, '\r\n') : bag.text;
      /* 2026-12-09 主人令：产品件按约定是 444，Windows 只读属性连写者也要先清写位，
         不清就 EPERM（实测产品刀 0/3 份全卡这）。写前放开、写完（含失败）立刻恢复原 mode。 */
      let origMode = null;
      try { origMode = fs.statSync(abs).mode & 0o777; } catch (eSt) { origMode = null; }
      let unlocked = false;
      if (origMode != null && (origMode & 0o222) === 0) {
        try { fs.chmodSync(abs, origMode | 0o200); unlocked = true; } catch (eCh) { /* 写失败会如实报 */ }
      }
      let w;
      try { w = require('./tenonrail-write-retry.cjs').writeFileRetry(abs, out); }
      finally { if (unlocked) { try { fs.chmodSync(abs, origMode); } catch (eRst) { /* 尽力恢复只读 */ } } }
      if (!w.ok) {
        const err = new Error('写出失败 ' + rel + '：' + String((w.error && w.error.message) || w.error || 'UNKNOWN'));
        err.partial = true;
        err.failed = rel;
        err.total = dirty.length;
        err.done = done.slice();
        throw err;
      }
      done.push(rel);
    } catch (e) {
      if (!e.partial) {
        e.partial = true;
        e.failed = rel;
        e.total = dirty.length;
        e.done = done.slice();
      }
      throw e;
    }
  });
}


// 在隔离根验证真实换名和读账。只在故障注入期间替换入口，并在 finally 中还原。
function selfCheck() {
  const os=require('node:os');
  const base=fs.realpathSync.native(os.tmpdir());
  const root=fs.mkdtempSync(path.join(base,'tenonrail-knife-batch-'));
  const ledger=require('./tenonrail-machine-ledger.cjs');
  const record=ledger.record, write=writer.writeFileRetry;
  const checks=[],check=(name,ok)=>checks.push({name,ok:!!ok});
  const names=['content/a.js','content/b.js'];
  const steps=names.map(file=>({file,op:'replace',oldText:'old',newText:'new',count:1}));
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  function submit(id='unit',change,confirm) {
    const files={},pending=steps.filter(s=>read(s.file).startsWith('old'));
    for(const {file} of pending) files[file]={seenExists:true,raw:read(file),nl:'\r\n',text:'new\n',dirty:true};
    const writes=scope.projectWrites(root,pending);
    if(change)change(files);
    try {return publish(root,steps,writes,files,id,confirm);}
    catch (error) {return {error:error.message};}
  }
  try {
    fs.mkdirSync(path.join(root,'content'));
    for(const f of names)fs.writeFileSync(path.join(root,f),'old\r\n');
    fs.chmodSync(path.join(root,names[1]),0o444);
    const order=['sample','case','draft','plan','a'.repeat(40)];
    const grant=dispatch=>identityOf({kind:'signed-cut',order,dispatch},'');
    check('复验派发可变，原任务和已审差异不变',ownerId(root,grant('first'),steps)===ownerId(root,grant('second'),steps)
      && grant('first')[2]==='first' && ownerId(root,grant('first'),steps)!==ownerId(root,grant('first'),steps.slice(1)));
    const operations=[];
    writer.writeFileRetry=function(target,...args) {
      operations.push(path.basename(target));
      if(operations.length===2)return {ok:false,error:new Error('模拟第二件写入中断')};
      return write(target,...args);
    };
    const bad=submit('unit',files=>{files[names[1]].text='other\n';});
    const revoked=submit('unit',null,()=>{throw Error('原单已撤');});
    check('夹带改动或备齐后撤单均为零写',bad.error && revoked.error && !operations.length &&
      !queued(root) && names.every(f=>read(f)==='old\r\n'));
    const first=submit();
    check('第二件中断保留原单与待换件',first.error && queued(root) && read(names[0])==='new\r\n' &&
      read(names[1])==='old\r\n' && operations.join()==='a.js,b.js');
    const partial=position(root,steps,'unit');
    check('从原件和批次读回真实写入进度',partial.total===2 && partial.landed===1 && partial.recorded===0);
    const wrong=submit('wrong');
    const altered=submit('unit',files=>{files[names[1]].text='other\n';});
    const file=path.join(root,names[0]);
    fs.appendFileSync(file,'colleague');
    const drift=submit();
    check('换单、换备件内容或同事改前件，均不写后件',wrong.error && altered.error && drift.error &&
      operations.length===2 && read(names[1])==='old\r\n' && read(names[0]).endsWith('colleague'));
    fs.writeFileSync(file,'new\r\n');
    ledger.record=function(root,kind,file,extra) {
      if(file===names[1])throw Error('记账中断');
      return record(root,kind,file,extra);
    };
    const second=submit();
    const rows=()=>ledger.readLedger(root).filter(r=>r.knifeBatch);
    check('只补第二件，记账中断仍留批次',second.error && rows().length===1 && queued(root) &&
      operations.join()==='a.js,b.js,b.js' && names.every(f=>read(f)==='new\r\n'));
    ledger.record=record;
    const waiting=position(root,steps,'unit');
    check('须区分缺凭据与缺写入',waiting.id===partial.id && waiting.landed===2 && waiting.recorded===1);
    const final=submit(),receipts=rows();
    check('换入后恢复目标只读属性',(fs.statSync(path.join(root,names[1])).mode & 0o222)===0);
    check('只补缺账，双件各一条凭据并清在途',final.reused===2 && !queued(root) && operations.length===3 &&
      receipts.length===2 && names.every(f=>receipts.some(r=>r.path===f && r.knifeBatch===final.id
        && r.hash===ledger.hashOfFile(root,f))));
    {
      const file='content/new.js',body='added();\n',creation=[{op:'write-new',file,body}];
      const expected=scope.projectWrites(root,creation);
      const fresh={[file]:{seenExists:false,nl:'\n',text:body,dirty:true}};
      const target=path.join(root,file);
      let refused=false;
      try { publish(root,creation,expected,fresh,'new',()=>fs.writeFileSync(target,'neighbor',{flag:'wx'})); }
      catch { refused=true; }
      check('新建准备期间被占用不覆盖，保留现场',refused && read(file)==='neighbor' && queued(root));
      fs.unlinkSync(target);
      let changed=false;
      try { position(root,[{...creation[0],body:'changed();\n'}],'new'); } catch { changed=true; }
      const created=publish(root,creation,expected,fresh,'new');
      check('新建按原正文恢复，拒换文，只记一次',changed && !queued(root) && read(file)===body &&
        ledger.lastFor(ledger.readLedger(root),file)?.knifeBatch===created.id);
    }
  } finally {
    writer.writeFileRetry=write;
    ledger.record=record;
    if(path.dirname(fs.realpathSync.native(root))===base)fs.rmSync(root,{recursive:true,force:true});
  }
  return {ok:checks.every(c=>c.ok),checks};
}
module.exports={originOf,publish,queued,single,selfCheck,position,identityOf};
if(require.main===module) {
  if(process.argv.indexOf('--self-check')>=0) {
    const result=selfCheck();
    for(const item of result.checks)console.log((item.ok?'[OK] ':'[FAIL] ')+item.name);
    process.exitCode=result.ok?0:1;
  } else console.log('落刀批次恢复，仅提供 --self-check。实际写入随原单落刀。');
}
