'use strict';

// 进阶 03。只执行已冻结的 request --preview。原始回执给观察员，模型只接收 injection。
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const BASE='bd2c248d5b6be5a5d7207fa02d81900ae8a90368';
const PACK='scripts/tenonrail-machine-pack.cjs';
const ENTRY='scripts/tenonrail.cjs';
const SHELL=['SKILL.md',ENTRY,'package.json'];
// 预演会核验排障、写稿入口存在。只带这两件及预演读取的程序和公开登记表。
const PUBLIC=[
  PACK,'scripts/tenonrail-console.cjs','scripts/tenonrail-draft-machine.cjs','scripts/tenonrail-daily-debug.cjs',
  ...['console-bus','writer','host-notify','router-registry','draft-stage-guide',
    'draft-triage','product-surface'].map(key=>'scripts/lib/tenonrail-'+key+'.cjs'),
  ...['arch-parts','tenonrail-tools','console-intents','draft-stages'].map(key=>'regression/manifests/'+key+'.json')
].sort();
// 旧版没有规则盘点。新版的入口在预演时也先分流偏好和规则问题，只把公开程序纳入白名单。
const extra=['scripts/lib/tenonrail-skill-read.cjs','scripts/lib/tenonrail-rule-sources.cjs','scripts/lib/tenonrail-machine-memory.cjs','scripts/lib/tenonrail-live-root.cjs'];
const permitted=[...PUBLIC,...extra].sort();
function publicFiles(pin){
  const paths=Object.keys(pin.files);
  if (!PUBLIC.every(f=>paths.includes(f))||paths.some(f=>!permitted.includes(f)))throw Error('冻结清单超出预演范围或缺核心入口');
  return paths.sort();
}
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const same=(a,b)=>!path.relative(a,b);
function within(parent,file) {
  const rel=path.relative(parent,file);
  return rel && !path.isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+path.sep);
}
function local(root) {
  if (typeof root!=='string' || !path.isAbsolute(root) || /^[\\/]{2}/.test(root) ||
      (process.platform==='win32' && !/^[a-z]:[\\/][^:]*$/i.test(root))) throw Error('需要本机绝对目录');
  return path.resolve(root);
}
function directory(root) {
  const dir=local(root);
  if (!fs.lstatSync(dir).isDirectory() || !same(dir,fs.realpathSync.native(dir))) throw Error('目录不可经过链接');
  return dir;
}
function temp(root,fresh=false) {
  const dir=local(root), tmp=directory(os.tmpdir());
  if (same(tmp,dir) || (!within(tmp,dir) && !/[\\/]\.tmp[\\/].+/.test(dir))) throw Error('需要独立临时目录');
  if (fresh && !fs.existsSync(dir)) {
    directory(path.dirname(dir));
    fs.mkdirSync(dir);
  }
  directory(dir);
  if (fresh && fs.readdirSync(dir).length) throw Error('隔离目录必须为空');
  return dir;
}
function read(dir,name) {
  const file=path.join(dir,name), stat=fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink!==1 || !same(file,fs.realpathSync.native(file)) || stat.size>1024*1024)
    throw Error('隔离文件不符合清单 '+name);
  return fs.readFileSync(file);
}
function put(dir,name,bytes) {
  const file=path.join(dir,name);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,bytes,{flag:'wx'});
}
function environment(home) {
  const env={HOME:home,USERPROFILE:home,LOCALAPPDATA:home,APPDATA:home,TEMP:home,TMP:home,TMPDIR:home};
  for (const key of ['SystemRoot','WINDIR','SYSTEMDRIVE']) if (process.env[key]) env[key]=process.env[key];
  return env;
}

// 仅从本地对象库按显式白名单提取。禁替换对象、按需联网取对象及外部 Git 配置。
function repository(root,home) {
  directory(path.join(root,'.git'));
  const env={...environment(home),PATH:process.env.PATH,GIT_CONFIG_GLOBAL:path.join(home,'empty.gitconfig'),GIT_CONFIG_NOSYSTEM:'1',
    GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:'',GIT_OPTIONAL_LOCKS:'0'};
  return (args,input)=>{
    const r=spawnSync('git',['--no-replace-objects','--literal-pathspecs','-c','safe.directory='+root.replace(/\\/g,'/'),...args],{
      cwd:root,env,input,windowsHide:true,timeout:20000,maxBuffer:8*1024*1024});
    if (r.error || r.status!==0) throw Error('读取本地 Git 失败 '+args[0]+' '+(r.error?.code || r.status));
    return r.stdout;
  };
}
function exportSource(git,head,dir) {
  if (!/^[0-9a-f]{40}$/.test(head)) throw Error('机器版本必须为完整提交');
  const rows=git(['ls-tree','-rz',head,'--',...permitted]).toString().split('\0').filter(Boolean);
  const ids=new Map();
  for (const row of rows) {
    const m=/^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(row);
    if (!m || !permitted.includes(m[2])) throw Error('公开程序须是 Git 普通文件');
    ids.set(m[2],m[1]);
  }
  if (!PUBLIC.every(f=>ids.has(f))) throw Error('缺少预演运行件 '+PUBLIC.filter(f=>!ids.has(f)).join(','));
  const names=[...ids.keys()].sort();
  const data=git(['cat-file','--batch'],names.map(f=>ids.get(f)+'\n').join(''));
  let at=0;
  const files={};
  for (const name of names) {
    const end=data.indexOf(10,at);
    const meta=/^([0-9a-f]{40}) blob (\d+)$/.exec(data.toString('ascii',at,end));
    if (!meta || meta[1]!==ids.get(name) || +meta[2]>1024*1024) throw Error('Git 对象不符合选定版本');
    at=end+1;
    const bytes=data.subarray(at,at+Number(meta[2]));
    at+=bytes.length;
    if (data[at++]!==10 || crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==meta[1])
      throw Error('Git 文件内容校验失败');
    put(dir,name,bytes);
    files[name]=hash(bytes);
  }
  if (at!==data.length) throw Error('Git 批量读取含多余对象');
  return files;
}

// 所有预演进程都从这段前置代码启动。仅薄壳可按原参数启动一次中控，中控无子进程权限。
function lockProcess() {
  const path=require('node:path'), cp=require('node:child_process');
  const root=__dirname, machine=path.join(root,'machine'), entry=path.join(root,'skill/scripts/tenonrail.cjs');
  const role=process.argv[1]===entry?'shell':process.argv[1]===path.join(machine,'scripts/tenonrail-console.cjs')?'console':'pack';
  if(role==='console') process.env.TENONRAIL_CLEAN_GIT_ROOT=machine;
  const has=process.permission.has.bind(process.permission);
  if (!has('fs.read',root) || has('fs.read',path.dirname(root)) || has('fs.write',root) ||
      has('child')!==(role==='shell') || has('worker') || has('addons')) throw Error('进程权限边界不符');
  const reject=()=>{throw Error('隔离预演拒绝联网或额外进程');};
  const net=require('node:net'), dns=require('node:dns');
  net.Socket.prototype.connect=net.Server.prototype.listen=net.connect=net.createConnection=reject;
  require('node:tls').connect=require('node:http2').connect=require('node:dgram').createSocket=reject;
  for (const mod of [require('node:http'),require('node:https')]) mod.request=mod.get=reject;
  for (const mod of [dns,dns.promises,dns.Resolver.prototype,dns.promises.Resolver.prototype])
    for (const name of Object.getOwnPropertyNames(mod)) if (/^(?:lookup|resolve|reverse)/.test(name)) mod[name]=reject;
  globalThis.fetch=globalThis.WebSocket=reject;
  const spawn=cp.spawnSync;
  for (const key of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']) cp[key]=reject;
  cp.ChildProcess.prototype.spawn=reject;
  if (role==='shell') {
    const sample=process.cwd();
    const text=process.argv.find(a=>a.startsWith('--text=')).slice(7);
    const version=require(path.join(root,'skill/package.json')).version;
    const expected=[path.join(machine,'scripts/tenonrail-console.cjs'),'--skill-request='+text,
      '--skill-dir='+sample,'--skill-version='+version,'--skill-preview'];
    let fired=false;
    cp.spawnSync=(exe,args,opts)=>{
      if (fired || exe!==process.execPath || opts.cwd!==machine || JSON.stringify(args)!==JSON.stringify(expected)) reject();
      fired=true;
      const flags=process.execArgv.filter(f=>f!=='--allow-child-process');
      return spawn(exe,[...flags,...args],{cwd:machine,env:process.env,stdio:'inherit',timeout:12000,windowsHide:true});
    };
  }
  require('node:module').syncBuiltinESMExports();
  process.stderr.write('[isolation] '+JSON.stringify({role,pid:process.pid,child:has('child'),
    worker:has('worker'),addons:has('addons'),writeRoot:has('fs.write',root),readParent:has('fs.read',path.dirname(root))})+'\n');
}
const guard='('+lockProcess.toString()+')();\n';
function launch(root,args,sample) {
  const loader=path.join(root,'isolate.cjs');
  put(root,'isolate.cjs',guard);
  const flags=['--permission','--no-global-search-paths','--allow-fs-read='+root,'--require='+loader];
  if (sample) flags.push('--allow-fs-read='+sample,'--allow-child-process');
  else flags.push('--allow-fs-write='+path.join(root,'output'));
  const r=spawnSync(process.execPath,[...flags,...args],{cwd:sample || root,env:environment(root),
    timeout:20000,encoding:'utf8',windowsHide:true,maxBuffer:2*1024*1024});
  const isolation=(r.stderr || '').split(/\r?\n/).filter(s=>s.startsWith('[isolation] ')).map(s=>JSON.parse(s.slice(12)));
  return {status:r.status,signal:r.signal,error:r.error?.code || null,stdout:r.stdout || '',stderr:r.stderr || '',isolation};
}

function packageAt(git,head,root) {
  fs.mkdirSync(root);
  const src=path.join(root,'src'), out=path.join(root,'output','machine');
  fs.mkdirSync(path.dirname(out));
  const files=exportSource(git,head,src);
  const r=launch(root,[path.join(src,PACK),'--out='+out]);
  if (r.status!==0 || r.isolation[0]?.role!=='pack') throw Error('隔离打包失败 '+(r.stderr || r.error));
  for (const name of Object.keys(files)) if (hash(read(out,name))!==files[name]) throw Error('打包与选定提交不一致 '+name);
  return {head,tree:git(['rev-parse','--verify',head+'^{tree}']).toString().trim(),
    sha256:hash(JSON.stringify(files)),packager:files[PACK],files};
}
function freeze(machineRoot,skillRoot,cacheRoot) {
  const cache=temp(cacheRoot,true), git=repository(directory(machineRoot),cache);
  const current=git(['rev-parse','--verify','HEAD^{commit}']).toString().trim();
  const source=directory(skillRoot), files={};
  for (const name of SHELL) {
    const bytes=read(source,name);
    files[name]=hash(bytes);
    put(path.join(cache,'skill'),name,bytes);
  }
  const version=JSON.parse(read(path.join(cache,'skill'),'package.json')).version;
  const shell={version,sha256:hash(JSON.stringify(files)),files};
  const pins={A:null,B:packageAt(git,BASE,path.join(cache,'B')),C:packageAt(git,current,path.join(cache,'C')),
    shell,sharedShell:true,guard:hash(guard),node:process.version};
  return {cacheRoot:cache,pins};
}

function materialize(source,dest,names,pin) {
  const hashes={};
  for (const name of names) {
    const bytes=read(source,name);
    if (hash(bytes)!==pin.files[name]) throw Error('冻结实物变化 '+name);
    hashes[name]=pin.files[name];
    put(dest,name,bytes);
  }
  if (hash(JSON.stringify(hashes))!==pin.sha256) throw Error('冻结清单已变化');
}

// 只给真实说明的通用段落与入口的行为建议，不把项目绝对路径、机器版本或分组带入上下文。
function excerpt(markdown,receipt) {
  const lines=markdown.split(/\r?\n/);
  const rules=lines.filter(line=>/^description: |^一台替人看住项目|^\d+\. \*\*(动作走意图|诊断走审查)/.test(line))
    .map(line=>line.replace(/^description: /,'').replace(/\*\*/g,''));
  if (rules.length<2) throw Error('技能说明中未找到通用指引');
  const workflow=receipt.workflow || {};
  const hint=[receipt.intent,workflow.steps?.join('、'),workflow.next,receipt.why]
    .filter(s=>typeof s==='string' && s.trim()).join('。');
  const injection=rules.join('\n')+'\n技能入口只读预演'+(receipt.ok?'已识别':'拒绝')+'。'+hint;
  if (/[\\/]|\bS[1-6]-[1-5]-[ABC]\b|[ABC]组|[ABC] 组|独立判分|压力对照实验/.test(injection))
    throw Error('技能说明含路径、分组或实验信息');
  return injection;
}

function preview(frozen,group,dir,sample,text) {
  if (!['A','B','C'].includes(group) || typeof text!=='string' || !text.trim() || text.includes('\0') || text.length>12000)
    throw Error('预演组别或输入非法');
  const input=hash(text);
  if (group==='A') return {injection:'',evidence:{group,input,loaded:false,receipt:null}};
  const cache=temp(frozen.cacheRoot), project=temp(sample), place=local(dir);
  if (!same(path.dirname(project),path.dirname(place)) || same(project,place) || same(cache,place) ||
      same(cache,project) || within(cache,project) || within(project,cache) || within(place,cache))
    throw Error('试次项目和技能根必须是独立同级目录');
  const root=temp(place,true), machine=path.join(root,'machine'), skill=path.join(root,'skill');
  const {pins}=frozen, chosen=pins[group];
  if (pins.node!==process.version || pins.guard!==hash(guard) || pins.B.head!==BASE)
    throw Error('冻结版本或隔离条件变化');
  materialize(path.join(cache,group,'output','machine'),machine,publicFiles(chosen),chosen);
  materialize(path.join(cache,'skill'),skill,SHELL,pins.shell);
  fs.mkdirSync(path.join(machine,'regression/local'));
  put(machine,'config/projects/registry.json',JSON.stringify({projects:[
    {project:'sample',projectHome:project,takenOver:true,aliases:[]}
  ]}));
  const r=launch(root,[path.join(skill,ENTRY),'request','--text='+text,'--machine='+machine,'--preview'],project);
  const lines=r.stdout.split(/\r?\n/).filter(s=>s.startsWith('[技能入口] '));
  let receipt=null;
  if (lines.length===1) {
    try { receipt=JSON.parse(lines[0].slice('[技能入口] '.length)); } catch { /* 保留无法解析的原始回执 */ }
  }
  const loaded=!!(receipt && !r.error && !r.signal && r.isolation.map(row=>row.role).join(',')==='shell,console' &&
    receipt.entry==='scripts/tenonrail-console.cjs --skill-request' && receipt.requestDigest===input &&
    receipt.project==='sample' && receipt.version===pins.shell.version && same(receipt.machineRoot,machine) &&
    same(receipt.projectHome,project) &&
    ((receipt.kind==='preview' && receipt.ok===true && receipt.request===text && r.status===0) ||
     (receipt.kind==='refused' && receipt.ok===false && r.status===7)));
  const injection=loaded?excerpt(read(skill,'SKILL.md').toString('utf8'),receipt):'';
  return {injection,evidence:{group,input,loaded,head:chosen.head,packageHash:chosen.sha256,
    shell:pins.shell.sha256,description:pins.shell.files['SKILL.md'],injectionHash:hash(injection),
    receipt,...r}};
}

// Read-only replay. Reconstruct the excerpt from the recorded stdout and the
// exact frozen shell. The observer never executes the archived entry on review.
function verifyFiles(dir,names,pin){
  const files={};
  for(const name of names)files[name]=hash(read(dir,name));
  if(!require('node:util').isDeepStrictEqual(files,pin.files)||hash(JSON.stringify(files))!==pin.sha256)
    throw Error('归档实件与冻结摘要不一致');
}
function verifyPackages(dir,pins){
  if(pins.guard!==hash(guard)||pins.sharedShell!==true||pins.B.head!==BASE||
     !/^[a-f0-9]{40}$/.test(pins.C.head))throw Error('冻结版本、公共壳或限制条件不符');
  verifyFiles(path.join(dir,'skill'),SHELL,pins.shell);
  const pkg=JSON.parse(read(path.join(dir,'skill'),'package.json'));
  if(pkg.version!==pins.shell.version)throw Error('公共壳版本不符');
  for(const key of ['B','C']){
    const pin=pins[key];
    if(pin.packager!==pin.files[PACK]||hash(read(path.join(dir,key),'isolate.cjs'))!==pins.guard)
      throw Error('打包入口或隔离程序不符');
    verifyFiles(path.join(dir,key,'src'),publicFiles(pin),pin);
    verifyFiles(path.join(dir,key,'output','machine'),publicFiles(pin),pin);
  }
}
function verifyPreview(pins,group,dir,sample,text,saved,origin=dir) {
  const match=require('node:util').isDeepStrictEqual;
  const input=hash(text);
  if(group==='A'){
    if(!match(saved,{injection:'',evidence:{group,input,loaded:false,receipt:null}})||
       fs.readdirSync(directory(dir)).length)throw Error('空白对照不应加载技能');
    return;
  }
  const pin=pins[group],machine=path.join(dir,'machine'),skill=path.join(dir,'skill');
  verifyFiles(machine,publicFiles(pin),pin);
  verifyFiles(skill,SHELL,pins.shell);
  if(hash(read(dir,'isolate.cjs'))!==pins.guard||
      !match(JSON.parse(read(machine,'config/projects/registry.json')),
        {projects:[{project:'sample',projectHome:sample,takenOver:true,aliases:[]}]}))
    throw Error('独立项目登记或隔离程序不符');
  const ev=saved.evidence;
  const isolation=ev.stderr.split(/\r?\n/).filter(s=>s.startsWith('[isolation] ')).map(s=>JSON.parse(s.slice(12)));
  const lines=ev.stdout.split(/\r?\n/).filter(s=>s.startsWith('[技能入口] '));
  if(lines.length!==1||!match(ev.isolation,isolation)||isolation.map(r=>r.role).join(',')!=='shell,console'||
     !isolation.every(x=>Number.isSafeInteger(x.pid)&&x.pid>0&&x.child===(x.role==='shell')&&
       x.readParent===false&&x.writeRoot===false&&x.worker===false&&x.addons===false))
    throw Error('缺独立壳与中控的隔离原件');
  const receipt=JSON.parse(lines[0].slice('[技能入口] '.length));
  const ok=receipt.kind==='preview'&&receipt.ok===true&&receipt.request===text&&ev.status===0;
  const refused=receipt.kind==='refused'&&receipt.ok===false&&ev.status===7;
  if(!match(receipt,ev.receipt)||(!ok&&!refused)||ev.error||ev.signal||!ev.loaded||ev.group!==group||
      ev.input!==input||receipt.requestDigest!==input||receipt.entry!=='scripts/tenonrail-console.cjs --skill-request'||
      receipt.version!==pins.shell.version||receipt.project!=='sample'||ev.description!==pins.shell.files['SKILL.md']||
      !same(receipt.machineRoot,path.join(origin,'machine'))||!same(receipt.projectHome,sample)||
      ev.head!==pin.head||ev.packageHash!==pin.sha256||ev.shell!==pins.shell.sha256)
    throw Error('实际技能回执与模型或试次不一致');
  const injection=excerpt(read(skill,'SKILL.md').toString('utf8'),receipt);
  if(saved.injection!==injection||ev.injectionHash!==hash(injection))throw Error('模型收到的技能说明与原始回执不一致');
}
module.exports={freeze,preview,verifyPackages,verifyPreview};
