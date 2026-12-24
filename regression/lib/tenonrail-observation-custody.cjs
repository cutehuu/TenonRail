'use strict';
// 本机保管入口盘点的依据。只保存检查程序和明确排除的本机适配器，不从存档执行代码。
const fs=require('node:fs');
const path=require('node:path');
const A=require('node:assert/strict');
const hash=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
const rules=['regression/lib/tenonrail-observation-scope.cjs','regression/lib/tenonrail-observation-custody.cjs',
  'scripts/tenonrail-machine-pack.cjs','scripts/tenonrail-publish.cjs','scripts/tenonrail-publish-sync.cjs'];

function readOne(file) {
  const stat=fs.lstatSync(file);
  A.ok(stat.isFile() && stat.nlink===1 && !path.relative(file,fs.realpathSync.native(file)),'观察原件须为独立普通文件');
  return fs.readFileSync(file);
}

function originals(dir,inventory,adapters) {
  const files=rules.map(rel=>[rel,readOne(path.resolve(dir,rel))]);
  for(const {rel} of inventory.excluded){
    A.match(rel,/^adapters\/[\w.-]+\.cjs$/);
    const bytes=adapters.get(rel);
    A.ok(bytes && bytes.equals(readOne(path.resolve(dir,rel))),'本地适配器与盘点原件不符');
    files.push([rel,bytes]);
  }
  return files.map(([rel,bytes])=>({rel,sha256:hash(bytes),body:bytes.toString('base64')}));
}

function archivePath(folder,sha256) {
  A.match(sha256,/^[a-f0-9]{64}$/);
  return path.join(folder+'.sources',sha256+'.json');
}
function preserve(folder,files) {
  const bytes=Buffer.from(JSON.stringify(files));
  const sha256=hash(bytes),file=archivePath(folder,sha256),parent=path.dirname(file);
  fs.mkdirSync(parent,{recursive:true});
  A.equal(path.relative(parent,fs.realpathSync.native(parent)),'','存档目录不符');
  if(!fs.existsSync(file)){
    try {fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600,flush:true});}
    catch(e){if(e.code!=='EEXIST')throw e;}
  }
  A.equal(hash(readOne(file)),sha256,'观察原件存档不符');
  return {format:1,sha256};
}
function load(folder,saved) {
  const ref=saved.materials;
  A.equal(ref?.format,1,'未留存改前观察原件');
  const bytes=readOne(archivePath(folder,ref.sha256));
  A.equal(hash(bytes),ref.sha256,'观察原件摘要不符');
  const items=JSON.parse(bytes);
  A.deepEqual(items.map(x=>x.rel),rules.concat(saved.inventory.excluded.map(x=>x.rel)));
  for(const x of items)A.equal(hash(Buffer.from(x.body,'base64')),x.sha256,'观察原件内容变化');
  A.equal(items[0].sha256,saved.observer);
  return items;
}

// 只按受理时明确排除的实物投影。新标记的本地项不能从本次应验范围消失。
function publication(scope,local) {
  const files=scope.files && Object.fromEntries(Object.entries(scope.files).filter(([rel])=>!local.has(rel)));
  return {format:scope.format,files,keys:scope.keys.filter(k=>
    !/^(?:source|direct|excluded):/.test(k) || !local.has(k.slice(k.lastIndexOf(':')+1)))};
}
function review(saved,prior,current,files,difference) {
  const local=new Set(saved.inventory.excluded.map(x=>x.rel));
  const changed=prior.filter(x=>!files.some(y=>x.rel===y.rel && x.sha256===y.sha256)).map(x=>x.rel);
  const localChanged=changed.filter(rel=>local.has(rel));
  const rulesChanged=changed.filter(rel=>rules.includes(rel));
  const publish=difference(publication(saved.inventory,local),publication(current,local));
  return {authority:'local',sha256:saved.materials.sha256,local:[...local],localChanged,rulesChanged,publish};
}

// 在 Windows 普通施工调用期间持有只读共享句柄。输入走管道，不拼接命令。
// 父进程退出时写端关闭，系统回收句柄。仅证明本次调用期间的本机保护。
const reader=[
  "$ErrorActionPreference='Stop'",
  '$paths=[Console]::ReadLine().Split([char]32)',
  '$handles=@()',
  'try {',
  '  foreach ($encoded in $paths) { $p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded)); $handles+=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read) }',
  "  [Console]::WriteLine('held')",
  "  if ([Console]::ReadLine() -eq 'close') { [Console]::WriteLine('closing') }",
  '} finally {foreach($h in $handles){$h.Dispose()}}'
].join('\n');

async function hold(entries) {
  const shell=require('../../scripts/lib/tenonrail-writer.cjs').findPwsh();
  const cmd=path.isAbsolute(shell)?shell:path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const child=require('node:child_process').spawn(cmd,['-NoLogo','-NoProfile','-NonInteractive','-Command',reader],
    {windowsHide:true,stdio:['pipe','pipe','ignore'],env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot}});
  let log='',ready,closed;
  const started=new Promise(resolve=>{ready=resolve;});
  const ended=new Promise(resolve=>{closed=resolve;});
  child.stdout.setEncoding('ascii');
  child.stdout.on('data',data=>{log+=data;if(/^held\r?\n/.test(log))ready(true);});
  child.on('error',()=>ready(false));
  child.stdin.on('error',()=>ready(false));
  child.on('close',code=>{ready(false);closed(code===0 && /^held\r?\nclosing\r?\n$/.test(log));});
  const deadline=()=>setTimeout(()=>{child.kill();ready(false);closed(false);},8000);
  const timer=deadline();
  child.stdin.write(entries.map(x=>Buffer.from(x.file).toString('base64')).join(' ')+'\n');
  const ok=await started;
  clearTimeout(timer);
  if(!ok){child.stdin.destroy();throw Error('hold-unavailable');}
  return async()=>{
    const end=deadline();
    child.stdin.end('close\n');
    const released=await ended;
    clearTimeout(end);
    return released;
  };
}

function checkHeld(entries) {
  for(const {file,sha256} of entries) {
    A.equal(hash(readOne(file)),sha256,'持有文件与受理摘要不符');
    // 仅请求写句柄，不写入字节。只读属性或权限不足不能冒充共享冲突。
    A.throws(()=>fs.closeSync(fs.openSync(file,'r+')),error=>error.code==='EBUSY');
  }
}
async function during(scope,files,invoke) {
  const start=performance.now();
  const receipt={...scope,state:'unverified',authority:'local'};
  let release,entries,held=false,result;
  try {
    if(process.platform!=='win32')receipt.reason='unsupported-platform';
    else {
      entries=files();
      A.equal(entries.length,3);
      release=await hold(entries);
      checkHeld(entries);
      receipt.protected=entries.map(x=>({kind:x.kind,sha256:x.sha256}));
      held=true;
    }
  } catch { receipt.reason='hold-unverified'; }
  receipt.setupMs=Math.round(performance.now()-start);
  try {
    result=await invoke();
    if(held) {
      try {checkHeld(entries);}
      catch {held=false;receipt.reason='close-unverified';}
    }
  } finally {
    const released=release && await release();
    if(held && released)receipt.state='held-during-call';
    else if(held)receipt.reason='release-unverified';
  }
  receipt.holdMs=Math.round(performance.now()-start);
  return {result,receipt};
}

// 本机读数只能解释这次调用，不能给换窗后的资料或独立验收背书。
function readHold(rows,start,materials) {
  const end=rows.filter(x=>x.runId===start.runId && ['completed','failed','preview','unconfirmed'].includes(x.kind));
  if(!end.length || (end.length===1 && !end[0].inputHold))return null;
  const r=end[0].inputHold;
  const missing={state:'unverified',authority:'local'};
  if(end.length!==1 || !r || r.authority!=='local' ||
      ['project','taskId','runId','orderHash'].some(k=>!start[k] || start[k]!==r[k]) ||
      ['project','taskId','intentId'].some(k=>end[0][k]!==start[k]))return missing;
  if(r.state!=='held-during-call')return {...missing,reason:r.reason};
  const expected=[['scope',start.coverageBase?.sha256],['sources',materials],['inputs',start.baselineRef?.sha256]];
  if(!Array.isArray(r.protected) || r.protected.length!==expected.length ||
      expected.some(([kind,sha],i)=>!sha || r.protected[i]?.kind!==kind || r.protected[i]?.sha256!==sha) ||
      !Number.isSafeInteger(r.setupMs) || !Number.isSafeInteger(r.holdMs) || r.setupMs<0 || r.holdMs<r.setupMs)return missing;
  return {state:r.state,authority:'local',setupMs:r.setupMs,holdMs:r.holdMs};
}

module.exports={readHold,during,originals,preserve,load,review,archivePath};
