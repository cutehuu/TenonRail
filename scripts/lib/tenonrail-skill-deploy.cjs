'use strict';
/**
 * 鲁班锁 · 对照签发清单验收技能包，按受管路径安装、升级、恢复和撤除
 */
// A fixed ownership list prevents a manifest or an unpacked directory from claiming user data.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {managed,legacy,legacy014}=require('../../regression/manifests/tenonrail-skill-baselines.json');
const doc='skill-manifest.json', sig='skill-manifest.sig';
// 旧版发行时的五个路径保留原名。安装包不能自行声明托管范围。
const originalNames = new Set(['machines/regression/manifests/tenonrail-tools.json',
  'machines/scripts/lib/tenonrail-writer.cjs','machines/scripts/tenonrail-lock-boot.cjs',
  'machines/scripts/tenonrail-project-edit.cjs','machines/scripts/tenonrail-takeover.cjs']);
const previous=managed.map(f=>originalNames.has(f)?f.replace('/tenonrail-','/sdy-'):f);
const owned=[...new Set([...managed,...previous]),doc,sig];
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=obj=>Buffer.from(JSON.stringify(obj,null,2)+'\n');
const check=(ok,message)=>{if(!ok) throw Error(message);};
const same=(a,b)=>path.relative(a,b)==='';
const has=(p)=>!!fs.lstatSync(p,{throwIfNoEntry:false});
function safe(p,leaf=false) {
  const full=path.resolve(p);
  for(let n=full;;n=path.dirname(n)){
    const st=fs.lstatSync(n,{throwIfNoEntry:false});
    if(st)check(!st.isSymbolicLink() && (leaf&&n===full?st.isFile()&&st.nlink===1:st.isDirectory()),'路径含链接或类型异常 '+n);
    if(path.dirname(n)===n)break;
  }
  return full;
}
function read(dir,f) {
  const p=safe(path.join(dir,f),true);
  return has(p)?fs.readFileSync(p):null;
}
const sha=b=>b===null?null:digest(b);
function snapshot(dir,files=owned) {
  return Object.fromEntries(files.map(f=>[f,read(dir,f)]));
}
function manifest(data, historical=false) {
  const paths=historical?previous:managed;
  const protocol=historical?'sdy-console.skill-request.v1':'tenonrail-console.skill-request.v1';
  const pkg=JSON.parse(data['package.json']);
  const version=pkg.version;
  check(pkg.name==='tenonrail-skill' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version) &&
    data['SKILL.md'].toString().split(/\r?\n/).some(line=>line.trim()==="version: '"+version+"'"),'Skill 名称或版本不一致');
  for(const f of paths)check(data[f]?.length,'Skill 清单与实件不符，缺少发行件 '+f);
  if(!Object.hasOwn(legacy,version) || pkg.tenonrailProtocol!==undefined || pkg.engines!==undefined)
    check(pkg.tenonrailProtocol===protocol&&pkg.engines?.node==='>=18',
      'Skill 声明的请求协议或 Node.js 版本与安装器不符');
  return {schema:'tenonrail-skill.v1',version,minimumNodeMajor:18,protocol,
    files:Object.fromEntries(paths.map(f=>[f,digest(data[f])]))};
}
function stage(dir) {
  const data=snapshot(dir,managed);
  const info=manifest(data);
  return {info,data:{...data,[doc]:json(info)}};
}
// 2026-12-16 用户指定另建 Skill 发行身份。仅登记本次确认的 0.1.5 清单。
// 键与摘要来自可信安装器。候选目录、用户环境、待装元数据都不能增加发行者。
// 机器包仍只走原有独立验证；此处不读取本机密钥目录。
const skill015=Object.freeze({
  root:'08815d7bffcbfe1dbba1ca2107eed8a00af03c2fc2d2949842c52786e9c5391f',
  publicKey:"-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEABeER6oZyBKiLclwzgvbvMQp883XucBnKdtMWlEshK20=\n-----END PUBLIC KEY-----\n",
  keyId:'0333bef66491780287c05dab35ba94142df13d8efb43de0090038aeba9052c7b',
  manifest:'133d5b82677246a750026648c11fff0cd758bd1197c57afb31e91f0deaef4973'
});
function identify(key){
  check(key?.asymmetricKeyType==='ed25519'&&key.type==='public','需要 Ed25519 公钥');
  return digest(key.export({format:'pem',type:'spki'}));
}
function localRelease(primary,document){
  if(identify(primary)!==skill015.root||digest(document)!==skill015.manifest)return null;
  const key=crypto.createPublicKey(skill015.publicKey);
  check(identify(key)===skill015.keyId,'技能发行公钥登记损坏');
  return key;
}
function localScope(primary,key){
  return identify(primary)===skill015.root&&identify(key)===skill015.keyId
    ? {version:'0.1.5',manifest:skill015.manifest,issuer:skill015.keyId} : null;
}
function build(source,out,privateKey,scope) {
  const prepared=stage(source);
  if(scope){
    const registered=localRelease(scope.primary,prepared.data[doc]);
    check(registered&&prepared.info.version==='0.1.5'&&scope.expected===digest(prepared.data[doc])&&
      registered.equals(crypto.createPublicKey(privateKey)),'本机签发身份或候选清单未登记，未签发');
  }
  if(privateKey)prepared.data[sig]=crypto.sign(null,prepared.data[doc],privateKey);
  check(!has(safe(out)),'目标必须是新目录');
  const work=fs.mkdtempSync(path.join(safe(path.dirname(out)),'.skill-stage-'));
  for(const [f,b] of Object.entries(prepared.data)) putNew(work,f,b);
  fs.renameSync(work,out);
  return {...prepared.info,signed:!!privateKey};
}
function verify(data,publicKey) {
  check(data[doc]?.length && data[sig]?.length,'Skill 缺少签名清单，请获取完整签发包');
  if(!crypto.verify(null,data[doc],publicKey,data[sig])){
    const key=localRelease(publicKey,data[doc]);
    check(key&&crypto.verify(null,data[doc],key,data[sig]),'Skill 验签失败，请重新获取签发包');
  }
  // 先按原信任根验签。只有已登记的原始清单能选用旧协议、文件名和版本。
  const historical=!!localRelease(publicKey,data[doc]);
  const names=historical?previous:managed;
  check(owned.every(f=>f===doc || f===sig || names.includes(f) || data[f]===null),'Skill 清单与实件不符，发现混装路径');
  const info=manifest(data,historical);
  check(data[doc].equals(json(info)),'Skill 清单与实件不符，请重新获取签发包');
  check(Number(process.versions.node.split('.')[0])>=info.minimumNodeMajor,'请升级 Node.js 至 18 或以上');
  return {data,version:info.version,info};
}
// Hashes are an exact target identity, not a way to authorize an incoming package.
const archivePins=Object.freeze({
  "source-014": "09b64f556fcc3f5fc6a07601a3294345cb9ba054b48f563fd5b22f3e013d9513",
  "codex-014": "6d5659dd477e365f2b026d66a476aeb84b1f855e7cf6f02103b6d8556bbb437f",
  "workbuddy-014": "72b3aa0678f70975e4c48088ac734c59e152bf60ef8ca54daacfb7cadc90cbaa"
});
function legacyArchive(hashes) {
  const valid=files=>files && Object.keys(files).length===25 && previous.every(f=>
    Object.hasOwn(files,f) && typeof files[f]==='string' && /^[a-f0-9]{64}$/.test(files[f]));
  if(previous.length!==25||new Set(previous).size!==25||!valid(hashes))return null;
  for(const {id,version,producer,files} of legacy014) {
    if(version!=='0.1.4'||!Object.hasOwn(archivePins,id))continue;
    const expected=id==='source-014'?legacy[version]:files;
    if(!valid(expected)||!previous.every(f=>hashes[f]===expected[f]))continue;
    const row=[id,version,producer,previous.map(f=>[f,expected[f]])];
    if(digest(JSON.stringify(row))===archivePins[id])return id;
  }
  return null;
}
function classify(data,key) {
  if(data[doc]||data[sig])return verify(data,key);
  if(owned.every(f=>data[f]===null))return {data,version:null};
  // Legacy digests identify existing installations only. They never qualify a new release for installation.
  check([...originalNames].every(f=>data[f]===null),'旧安装含有改名后路径，拒绝覆盖');
  const actual=Object.fromEntries(previous.map(f=>[f,sha(data[f])]));
  const archive=legacyArchive(actual);
  if(archive)return {data,version:'0.1.4',legacy:true,archive};
  if(previous.every(f=>actual[f]===(legacy['0.1.2'][f]||null)))return {data,version:'0.1.2',legacy:true};
  throw Error('旧安装或同名文件与已核实样本不符。保留现状，先核对定制文件和原包');
}
function putNew(dir,f,b) {
  const file=path.join(dir,f);
  fs.mkdirSync(safe(path.dirname(file)),{recursive:true,mode:0o700});
  fs.writeFileSync(safe(file,true),b,{flag:'wx',mode:0o600});
  check(read(dir,f)?.equals(b),'写后核验失败 '+f);
}
function state(dir) {
  const target=safe(dir);
  check(path.dirname(target)!==target,'不能以根目录为目标');
  const name=process.platform==='win32'?target.toLowerCase():target;
  const store=safe(path.join(path.dirname(target),'.tenonrail-backups',digest(name)));
  return {target,store,lock:safe(path.join(store,'pending.json'),true)};
}
function assertState(dir,data) {
  for(const f of owned)check(sha(read(dir,f))===sha(data[f]),'已装件发生变化 '+f);
}
function checkHealth(dir,after) {
  assertState(dir,after.data);
  if(!after.version)return;
  // Smoke uses a private, empty registry. Never pass real accounts or machine bindings to a check.
  const scratch=fs.mkdtempSync(path.join(safe(require('node:os').tmpdir()),'tr-health-'));
  const env={};
  try {
    for(const k of ['SystemRoot','WINDIR','SYSTEMDRIVE'])if(process.env[k])env[k]=process.env[k];
    for(const k of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TMP','TEMP','TMPDIR','TENONRAIL_STATION'])env[k]=scratch;
    env.TENONRAIL_ACL_SCOPE=path.join(scratch,'acl-scope.json');
    const proc=spawnSync(process.execPath,[path.join(dir,'scripts/smoke-test.cjs')],
      {cwd:dir,env,encoding:'utf8',timeout:60000,windowsHide:true});
    check(!proc.error&&proc.status===0&&/\[smoke-test\].*全绿/.test(proc.stdout),'启用后健康检查失败');
  } finally {
    // 仅移除本次独占创建的空目录，异常遗留留供核验。
    try {fs.rmdirSync(scratch);} catch { /* never remove files left by the child */ }
  }
  assertState(dir,after.data);
}
function replace(dir,f,old,b,work) {
  const file=path.join(dir,f);
  const tmp=crypto.randomUUID()+'.part';
  if(b!==null)putNew(work,tmp,b);
  fs.mkdirSync(safe(path.dirname(file)),{recursive:true});
  check(sha(read(dir,f))===sha(old),'切换前发生变化 '+f);
  if(b===null)fs.unlinkSync(file);
  else if(old===null) {
    // Exclusive create prevents replacing an unrelated file introduced after the snapshot.
    fs.linkSync(path.join(work,tmp),file);
    fs.unlinkSync(path.join(work,tmp));
  } else fs.renameSync(path.join(work,tmp),file);
  check(sha(read(dir,f))===sha(b),'切换后核验失败 '+f);
}
function delta(a,b) {
  // Activate SKILL.md last. Remove it first when withdrawing this skill from the host.
  const list=owned.filter(f=>sha(a.data[f])!==sha(b.data[f])&&f!=='SKILL.md');
  if(sha(a.data['SKILL.md'])!==sha(b.data['SKILL.md'])) list[b.version?'push':'unshift']('SKILL.md');
  return list;
}
function undo(state,work,before,after,files) {
  const conflicts=[];
  for(const f of [...files].reverse()) {
    // A hard interruption between exclusive publication and unlink may leave our own two links.
    // Detach only a transaction-local temp entry that is demonstrably the same approved payload.
    const file=path.join(state.target,f);
    const st=fs.lstatSync(file,{throwIfNoEntry:false});
    if(st?.isFile()&&!st.isSymbolicLink()&&st.nlink===2){
      safe(path.dirname(file));safe(work);
      for(const name of fs.readdirSync(work).filter(n=>/^[a-f0-9-]{36}\.part$/.test(n))){
        const temp=path.join(work,name),info=fs.lstatSync(temp);
        if(info.isFile()&&!info.isSymbolicLink()&&info.nlink===2&&info.dev===st.dev&&info.ino===st.ino&&
           [sha(before.data[f]),sha(after.data[f])].includes(digest(fs.readFileSync(temp)))) {
          fs.unlinkSync(temp);
          break;
        }
      }
    }
    let current;
    try { current=sha(read(state.target,f)); } catch{conflicts.push(f);continue;}
    if(current===sha(before.data[f]))continue;
    if(current!==sha(after.data[f])){conflicts.push(f);continue;}
    try {replace(state.target,f,after.data[f],before.data[f],work);}
    catch {conflicts.push(f);}
  }
  check(!conflicts.length,'恢复时检测到第三方更改或写入失败，已保留备份 '+work+' '+conflicts.join(' '));
  assertState(state.target,before.data);
}
function transition(s,before,after,apply) {
  const changes=delta(before,after);
  const result={target:s.target,from:before.version,to:after.version,changes,apply};
  if(before.archive)result.archive=before.archive;
  check(!has(s.lock),'存在未结束操作，核实原进程已退出后使用 skill-recover');
  if(!apply||!changes.length)return result;
  fs.mkdirSync(s.store,{recursive:true,mode:0o700});
  const id=crypto.randomUUID(),work=path.join(s.store,id);
  fs.mkdirSync(work,{mode:0o700});
  for(const [name,obj] of Object.entries({before,after})) {
    const d=path.join(work,name);
    fs.mkdirSync(d,{mode:0o700});
    for(const f of owned)if(obj.data[f]!==null)putNew(d,f,obj.data[f]);
    assertState(d,obj.data);
  }
  const note=json({id,target:s.target,pid:process.pid});
  putNew(work,'transaction.json',note);
  fs.writeFileSync(s.lock,note,{flag:'wx',mode:0o600});
  const attempted=[];
  try {
    assertState(s.target,before.data);
    for(const f of changes) {
      attempted.push(f);
      replace(s.target,f,before.data[f],after.data[f],work);
    }
    checkHealth(s.target,after);
  } catch(e) {
    undo(s,work,before,after,attempted);
    fs.unlinkSync(s.lock);
    throw Error(e.message+'。已恢复原件，备份 '+work);
  }
  fs.unlinkSync(s.lock);
  return {...result,backup:work};
}
function recover(s,key,apply) {
  const note=read(s.store,'pending.json');
  check(note,'没有待恢复的操作');
  const {id,target,pid}=JSON.parse(note);
  check(/^[0-9a-f-]{36}$/.test(id)&&same(target,s.target)&&Number.isSafeInteger(pid)&&pid>0,'操作记录不符');
  try{process.kill(pid,0);throw Error('原进程尚在运行');}catch(e){if(e.code!=='ESRCH')throw e;}
  const work=safe(path.join(s.store,id));
  check(read(work,'transaction.json')?.equals(note),'备份与操作记录不符');
  const before=classify(snapshot(path.join(work,'before')),key);
  const after=classify(snapshot(path.join(work,'after')),key);
  check([before,after].some(x=>x.version&&!x.legacy),'没有对应的签发包');
  const changes=delta(before,after);
  if(apply){undo(s,work,before,after,changes);fs.unlinkSync(s.lock);}
  return {target:s.target,to:before.version,changes,apply,backup:work};
}
function dispatch(argv,publicKey) {
  const release=argv[0]==='skill-deploy';
  const source=release?argv[1]:null;
  const normalized=release?['skill-install',...argv.slice(2)]:argv;
  const [action,src,dest,opt]=normalized;
  const status=['skill-health','skill-preview'].includes(action);
  const one=['skill-uninstall','skill-recover'].includes(action);
  const flag=one?dest:opt;
  check(src&&(!release||source)&&(status?normalized.length===2:(one||['skill-install','skill-rollback'].includes(action))&&
    normalized.length===(one?3:4)&&['--dry-run','--apply'].includes(flag)),'Skill 参数不完整，先看 --help');
  const apply=flag==='--apply';
  if(status){
    const bundle=verify(snapshot(src),publicKey);
    if(action==='skill-health')checkHealth(path.resolve(src),bundle);
    return bundle.info;
  }
  const s=state(one?src:dest);
  if(action==='skill-recover')return recover(s,publicKey,apply);
  check(!has(s.lock),'请核实上次操作并使用 skill-recover');
  const current=classify(snapshot(s.target),publicKey);
  let desired;
  if(action==='skill-uninstall') {
    check(current.version&&!current.legacy,'仅可撤除通过验签的已装包');
    desired={version:null,data:Object.fromEntries(owned.map(f=>[f,null]))};
  } else {
    check(!same(src,s.target),'来源不能是已装目录');
    desired=verify(snapshot(src),publicKey);
    if(release)check(stage(source).data[doc].equals(desired.data[doc]),'发行源与签发包实件不一致，已停止部署');
    if(action==='skill-rollback')check(current.version&&!current.legacy,'请先核对已装签发包');
    if(current.version){
      const diff=desired.version.split('.').map((x,i)=>Number(x)-Number(current.version.split('.')[i])).find(x=>x!==0)||0;
      check(action==='skill-rollback'?diff<0:diff>=0,'降版必须明确指定 skill-rollback 并使用旧签发包');
      check(diff!==0||!delta(current,desired).length,'同版不同件，请先核对来源');
    }
  }
  return transition(s,current,desired,apply);
}
module.exports={build,dispatch,legacyArchive,localScope};

