'use strict';
/* @forge-generated level=1 — 判据锻造机生成；登记时 suite-count 核此标记 */

// 鲁班锁独立安装：从签名包进入，在两个项目核对写稿、交付凭据与冻结输入。
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

// 仅供本套件的隔离子进程。签发材料走一次性内存管道，测试不落私钥文件。
function memoryBuild(root,installer,args,key,env) {
  const marker=path.join(root,'memory-only.test');
  const loader=path.join(root,'read-test-pipe.cjs');
  assert.equal(args[3],marker);
  assert.ok(!fs.existsSync(marker));
  if(!fs.existsSync(loader)) fs.writeFileSync(loader,[
    "'use strict';",
    "const fs=require('node:fs'),read=fs.readFileSync;",
    "fs.readFileSync=function(file,...args){",
    "  if(file!=="+JSON.stringify(marker)+")return read(file,...args);",
    "  fs.readFileSync=read;",
    "  return read(0);",
    "};"
  ].join('\n'),{flag:'wx'});
  const input=key.export({type:'pkcs8',format:'pem'});
  try {
    return spawnSync(process.execPath,['--require',loader,installer,...args],{
      input,cwd:root,env,encoding:'utf8',timeout:30000,windowsHide:true
    });
  } finally { if(Buffer.isBuffer(input)) input.fill(0); }
}

// 真实安装器、一次性测试身份和完全合成的两个版本。没有外部 Skill、账号、配置或任务。
function verifySkillInstall(root,lines) {
  const box=fs.mkdtempSync(path.join(root,'skill-test-'));
  const at=f=>path.join(box,f);
  const machine=at('machine'),home=at('host/tenonrail'),registry=at('machine/config/projects/registry.json');
  const task='fixture-'+crypto.randomUUID(),userMark=crypto.randomUUID();
  const env={HOME:box,USERPROFILE:box,TEMP:box,TMP:box,TMPDIR:box,LOCALAPPDATA:box,APPDATA:box,
    TENONRAIL_STATION:at('external-station'),TENONRAIL_ACL_SCOPE:at('external-acl.json'),
    TENONRAIL_SKILL_SOURCE:at('source-new'),TENONRAIL_SKILL_INSTALLED:home};
  for(const name of ['SystemRoot','WINDIR','SYSTEMDRIVE'])if(process.env[name])env[name]=process.env[name];
  const write=(f,data)=>{
    assert.ok(path.resolve(f).startsWith(box+path.sep));
    fs.mkdirSync(path.dirname(f),{recursive:true});
    fs.writeFileSync(f,data,{flag:'wx'});
  };
  const digest=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const snap=files=>Object.fromEntries(files.filter(f=>fs.existsSync(f)).map(f=>[
    path.relative(box,f),[digest(f),String(fs.statSync(f,{bigint:true}).mtimeNs)]]));
  function tree(dir) {
    if(!fs.existsSync(dir))return [];
    return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
      assert(!e.isSymbolicLink());
      const file=path.join(dir,e.name);return e.isDirectory()?tree(file):[file];
    });
  }
  const host=()=>snap(tree(at('host')));
  const repo=path.resolve(__dirname,'../..');
  for(const rel of ['scripts/tenonrail-package.cjs','scripts/tenonrail-publish.cjs',
      'regression/manifests/tenonrail-skill-baselines.json','scripts/lib/tenonrail-skill-deploy.cjs'])
    write(path.join(machine,rel),fs.readFileSync(path.join(repo,rel)));
  const cli=path.join(machine,'scripts/tenonrail-package.cjs'),pub=path.join(machine,'scripts/tenonrail-publish.cjs');
  const deploy=require(path.join(machine,'scripts/lib/tenonrail-skill-deploy.cjs'));
  const {managed}=require(path.join(machine,'regression/manifests/tenonrail-skill-baselines.json'));
  const owned=[...managed,'skill-manifest.json','skill-manifest.sig'];
  assert.equal(new Set(owned).size,owned.length);
  assert.ok(owned.every(f=>/^(?:SKILL\.md|package\.json|icon\.svg|(?:docs|references)\/[\w.-]+\.md|locale\/[\w.-]+\.json|(?:machines\/)?scripts\/(?:lib\/)?[\w.-]+\.cjs|machines\/regression\/manifests\/[\w.-]+\.json|skill-manifest\.(?:json|sig))$/.test(f)));
  const material=src=>Object.fromEntries(owned.map(f=>[f,path.join(src,f)]).filter(([,p])=>fs.existsSync(p)).map(([f,p])=>[f,digest(p)]));
  const owner=crypto.generateKeyPairSync('ed25519');
  write(path.join(machine,'issuer-public.pem'),owner.publicKey.export({type:'spki',format:'pem'}));
  const shadow=at('ledger/tasks.jsonl');
  write(shadow,JSON.stringify({task,project:'sample',status:'pending'})+'\n');
  write(registry,JSON.stringify({projects:[{project:'sample',projectHome:at('project'),takenOver:true}]}));
  const keep=[registry,shadow];
  for (const f of ['_user_meta.json','config/projects/registry.json','config/machine-root.json','options.json',
    'machines/config/projects/registry.json','notes/local.md','unmanaged.cjs','.backup-existing/user.txt']) {
    const file=path.join(home,f);
    write(file,JSON.stringify({marker:userMark,projects:[],machineRoot:machine}));
    keep.push(file);
  }
  const baseline=snap(keep);
  const unchanged=()=>{
    assert.deepEqual(snap(keep),baseline);
    const receipt=JSON.parse(fs.readFileSync(shadow,'utf8'));
    assert.deepEqual(receipt,{task,project:'sample',status:'pending'});
  };
  const invoke=(entry,args,expected=0)=>{
    const result=spawnSync(process.execPath,[entry,...args],{env,cwd:box,encoding:'utf8',timeout:30000,windowsHide:true});
    assert.ifError(result.error);
    assert.equal(result.status,expected,entry+' '+args[0]+' '+result.stderr);
    return expected?result.stderr:JSON.parse(result.stdout);
  };
  const command=(args,expected)=>invoke(cli,args,expected);
  const source=(name,version,health=true)=>{
    const src=at('source-'+name);
    const files={
      'package.json':JSON.stringify({name:'tenonrail-skill',version,engines:{node:'>=18'},tenonrailProtocol:'tenonrail-console.skill-request.v1'}),
      'SKILL.md':"---\nversion: '"+version+"'\n---\nsynthetic install fixture",
      'scripts/smoke-test.cjs':[
        "const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');",
        "const p=require('node:path'),env=process.env,room=env.TENONRAIL_STATION;",
        "assert(room && p.isAbsolute(room));",
        "assert.equal(p.dirname(room),"+JSON.stringify(box)+");",
        "assert.match(p.basename(room),/^tr-health-/);",
        "for(const k of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TMP','TEMP','TMPDIR'])assert.equal(env[k],room);",
        "assert.equal(env.TENONRAIL_ACL_SCOPE,p.join(room,'acl-scope.json'));",
        "assert.equal(env.TENONRAIL_PROJECTS_FILE,undefined);assert.equal(env.TENONRAIL_ARCHON_HOME,undefined);",
        "assert.deepEqual(fs.readdirSync(room),[]);",
        "const m=require('../skill-manifest.json');",
        "assert.equal(require('../package.json').version,m.version);",
        "for(const [f,d] of Object.entries(m.files)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'),d);",
        health?"console.log('[smoke-test] 全绿 '+Object.keys(m.files).length+' 项');":"process.exit(1);"
      ].join('\n')
    };
    for (const f of managed)write(path.join(src,f),files[f]||('synthetic '+name+' '+f+'\n'));
    return src;
  };
  const pack=(src,dest,key=owner.privateKey)=>memoryBuild(box,cli,['skill-build',src,dest,at('memory-only.test')],key,env);
  const old=at('signed-old'),next=at('signed-new'),bad=at('signed-failure');
  const a=source('old','9.0.1'),b=source('new','9.0.2'),c=source('bad','9.0.3',false);
  // 发行时的公钥、清单和分离签名。下列验证不需要签发机、私钥或运行中的宿主。
  const record=JSON.parse(fs.readFileSync(path.join(repo,'regression/manifests/tenonrail-skill-0.1.5.json'),'utf8'));
  const rootKey=crypto.createPublicKey(fs.readFileSync(path.join(repo,'issuer-public.pem')));
  const localKey=crypto.createPublicKey(record.publicKey);
  const scope=deploy.localScope(rootKey,localKey);
  const document=Buffer.from(JSON.stringify(record.manifest,null,2)+'\n');
  const signature=Buffer.from(record.signature,'base64');
  assert.deepEqual(scope,{version:'0.1.5',
    manifest:'133d5b82677246a750026648c11fff0cd758bd1197c57afb31e91f0deaef4973',
    issuer:'0333bef66491780287c05dab35ba94142df13d8efb43de0090038aeba9052c7b'});
  assert.equal(crypto.createHash('sha256').update(document).digest('hex'),scope.manifest);
  assert(crypto.verify(null,document,localKey,signature));
  assert(!crypto.verify(null,document,rootKey,signature));
  assert.equal(deploy.localScope(owner.publicKey,localKey),null);
  assert.equal(deploy.localScope(rootKey,owner.publicKey),null);
  const altered=source('unregistered-content',scope.version);
  const localOut=at('unregistered-out');
  assert.throws(()=>deploy.build(altered,localOut,owner.privateKey,{primary:rootKey,expected:scope.manifest}),/未登记/);
  assert(!fs.existsSync(localOut));
  const manifestFile=path.join(altered,'skill-manifest.json'),sigFile=path.join(altered,'skill-manifest.sig');
  write(manifestFile,document);write(sigFile,signature);
  const preview=key=>deploy.dispatch(['skill-preview',altered],key);
  // 原签名正确，包内字节不同，必须在实件比对失败。换根、错签或换清单须更早在验签失败。
  assert.throws(()=>preview(rootKey),/清单与实件不符/);
  assert.throws(()=>preview(owner.publicKey),/验签失败/);
  fs.writeFileSync(sigFile,crypto.sign(null,document,owner.privateKey));
  assert.throws(()=>preview(rootKey),/验签失败/);
  fs.writeFileSync(sigFile,signature);
  fs.appendFileSync(manifestFile,'\n');
  assert.throws(()=>preview(rootKey),/验签失败/);
  unchanged();
  lines.push('[OK] 本机签发只认 0.1.5 固定清单，换根、错签、同版换件及改清单分别拒绝');
  const wrong=pack(a,at('wrong'),crypto.generateKeyPairSync('ed25519').privateKey);
  assert.equal(wrong.status,2,wrong.stderr);assert.match(wrong.stderr,/签发身份/);
  assert(!fs.existsSync(at('wrong')));
  const unsigned=at('unsigned');
  const stage=command(['skill-stage',b,unsigned]);
  assert.equal(stage.signed,false);
  const before=host();
  assert.match(command(['skill-install',unsigned,home,'--apply'],2),/签名/);
  for(const [src,dest] of [[a,old],[b,next],[c,bad]]) {
    const result=pack(src,dest);
    assert.equal(result.status,0,result.stderr);
    assert.equal(JSON.parse(result.stdout).signed,true);
    assert.deepEqual(command(['skill-preview',dest]).files,material(src));
  }
  assert.deepEqual(stage.files,material(b));
  assert.ok(!fs.existsSync(at('memory-only.test')));
  assert.deepEqual(host(),before);unchanged();
  lines.push('[OK] Skill 无签、签发身份错配均拒绝，签发前清单与受管实件一致');

  for(const rel of owned) {
    const file=path.join(next,rel),original=fs.readFileSync(file);
    fs.appendFileSync(file,'\n');
    try {assert.throws(()=>deploy.dispatch(['skill-install',next,home,'--apply'],owner.publicKey),/签名|验签|清单|版本/);}
    finally {fs.writeFileSync(file,original);}
    assert.deepEqual(host(),before);
  }
  // 尚未签装的旧副本只有整档匹配才可迁移。档号本身不赋予签发权。
  const {legacy,legacy014}=require(path.join(machine,'regression/manifests/tenonrail-skill-baselines.json'));
  const archives=legacy014.map(row=>({id:row.id,files:row.files||legacy[row.version]}));
  assert.deepEqual(archives.slice(0,2).map(row=>row.id),['source-014','codex-014']);
  for(const {id,files} of archives) {
    assert.equal(deploy.legacyArchive({...files}),id);
    assert.equal(deploy.legacyArchive({...files,'extra.md':files['SKILL.md']}),null);
    assert.equal(Object.keys(files).length,managed.length);
    assert.equal(Object.keys(files).filter(f=>!managed.includes(f)).length,5);
    for(const f of Object.keys(files)) {
      assert.equal(deploy.legacyArchive({...files,[f]:'0'.repeat(64)}),null);
      const short={...files};delete short[f];
      assert.equal(deploy.legacyArchive(short),null);
    }
  }
  const [original,earlier]=archives.map(row=>row.files);
  const variants=Object.keys(original).filter(f=>original[f]!==earlier[f]);
  assert.equal(deploy.legacyArchive(Object.fromEntries(Object.entries(original)
    .map(([file,digest])=>[file.replace('/sdy-','/tenonrail-'),digest]))),null);
  assert.equal(variants.length,8);
  for(let n=1;n<(1<<variants.length)-1;n++){
    const mixed={...original};
    variants.forEach((f,i)=>{if(n&(1<<i))mixed[f]=earlier[f];});
    assert.equal(deploy.legacyArchive(mixed),null);
  }
  const sameTarget=at('host/same-old'),custom=at('host/custom-old');
  for(const dir of [sameTarget,custom])for(const f of managed)
    write(path.join(dir,f),fs.readFileSync(path.join(a,f)));
  fs.appendFileSync(path.join(custom,'SKILL.md'),'\nlocal-only');
  const beforeLegacy=host();
  for(const dir of [sameTarget,custom])
    assert.throws(()=>deploy.dispatch(['skill-install',old,dir,'--apply'],owner.publicKey),/旧安装/);
  assert.throws(()=>deploy.dispatch(['skill-install',old,home,'--apply'],crypto.generateKeyPairSync('ed25519').publicKey),/验签/);
  assert.deepEqual(host(),beforeLegacy);
  lines.push('[OK] 旧版整档识别、254 种拼装、同件未授权、未知定制和异签拒绝');
  const collision=at('host/user-files');
  write(path.join(collision,'SKILL.md'),'independent');
  const snapshot=host();
  assert.match(command(['skill-install',old,collision,'--apply'],2),/旧安装/);
  assert.match(invoke(pub,['--deploy='+old,'--apply'],2),/发行源/);
  assert.deepEqual(host(),snapshot);
  lines.push('[OK] 逐项篡改 '+owned.length+' 件、同名用户文件、发布源与签装包不符均保持原状');
  const first=command(['skill-install',old,home,'--apply']);
  assert.equal(first.changes.length,owned.length);assert.deepEqual(material(home),material(old));unchanged();
  const prior=host();
  const dry=invoke(pub,['--deploy='+next,'--dry-run']);
  assert.deepEqual(host(),prior);assert.equal(dry.from,'9.0.1');assert.equal(dry.to,'9.0.2');
  assert.equal(dry.changes.at(-1),'SKILL.md');
  const oldState=material(home);
  // 在独立子进程中制造替换中断，不向被测安装器添加故障后门。
  function interrupt(method,target) {
    const shim=at('interrupt-'+method+'.cjs');
    write(shim,[
      "const fs=require('node:fs'),method="+JSON.stringify(method)+",apply=fs[method];",
      "fs[method]=function(from,to,...args){apply(from,to,...args);if(to.startsWith("+JSON.stringify(target+path.sep)+"))process.exit(19);};"
    ].join('\n'));
    const result=spawnSync(process.execPath,['--require',shim,cli,'skill-install',next,target,'--apply'],
      {env,cwd:box,encoding:'utf8',timeout:30000,windowsHide:true});
    assert.equal(result.status,19,result.stderr);
  }
  const fresh=at('host/fresh');
  interrupt('linkSync',fresh);
  command(['skill-recover',fresh,'--apply']);
  assert.deepEqual(tree(fresh),[]);
  interrupt('renameSync',home);
  assert.notDeepEqual(material(home),oldState);
  assert.match(command(['skill-install',next,home,'--apply'],2),/skill-recover/);
  const interrupted=host();
  assert.equal(command(['skill-recover',home,'--dry-run']).to,'9.0.1');
  assert.deepEqual(host(),interrupted);
  command(['skill-recover',home,'--apply']);
  assert.deepEqual(material(home),oldState);unchanged();
  assert.equal(command(['skill-health',home]).version,'9.0.1');
  lines.push('[OK] 新装独占建件和升级替换中断后，待恢复状态挡住重试，预演无副作用且原版恢复');
  assert.match(command(['skill-install',bad,home,'--apply'],2),/健康检查失败.*已恢复原件/);
  assert.deepEqual(material(home),oldState);unchanged();
  const applied=invoke(pub,['--deploy='+next,'--apply']);
  assert.deepEqual(applied.changes,dry.changes);
  assert.deepEqual(material(home),material(next));unchanged();
  const after=host();
  assert.deepEqual(invoke(pub,['--deploy='+next,'--apply']).changes,[]);
  assert.deepEqual(host(),after);unchanged();
  assert.match(command(['skill-install',old,home,'--apply'],2),/降版/);
  assert.deepEqual(host(),after);
  assert.equal(command(['skill-rollback',old,home,'--apply']).to,'9.0.1');
  assert.deepEqual(material(home),oldState);unchanged();
  lines.push('[OK] 健康失败自动恢复、重复升级零写、隐式降版拒绝、显式旧签发包回退');
  assert(!fs.readdirSync(box).some(f=>f.startsWith('tr-health-')));
  lines.push('[OK] 安装、回退和独立体检使用全新空目录，未继承宿主身份、写入站或 ACL 登记');
  const withdrawal=command(['skill-uninstall',home,'--dry-run']);
  assert.equal(withdrawal.changes[0],'SKILL.md');
  assert.deepEqual([...withdrawal.changes].sort(),[...owned].sort());
  assert.deepEqual(command(['skill-uninstall',home,'--apply']).changes,withdrawal.changes);
  assert.deepEqual(material(home),{});unchanged();
  command(['skill-install',next,home,'--apply']);
  assert.deepEqual(material(home),material(next));
  assert.equal(command(['skill-health',home]).version,'9.0.2');unchanged();
  const edited=path.join(home,'references/INTENTS.md');
  fs.appendFileSync(edited,'local change');
  const local=host();
  for(const args of [['skill-uninstall',home,'--apply'],['skill-install',next,home,'--apply']])
    assert.match(command(args,2),/清单/);
  assert.deepEqual(host(),local);
  for (const f of tree(at('host/.tenonrail-backups'))) {
    assert.ok(owned.some(rel=>f.endsWith(path.sep+path.normalize(rel)))||path.basename(f)==='transaction.json'||f.endsWith('.part'));
    assert.ok(!fs.readFileSync(f).includes(userMark));
  }
  unchanged();
  lines.push('[OK] 只撤清单文件，重装恢复，定制冲突拒绝，备份无用户标志，登记与原在途回执内容和修改时间不变');
}

// 两项目故意同号、同相对路径。只在本套件新建的临时机器根生成账和恢复副本。
function verifyTaskRoots(root,projects) {
  const box=path.join(root,'binding-proof');
  const reg=path.join(box,'registry.json'), book=path.join(box,'source.jsonl'), copy=path.join(box,'restored.jsonl');
  fs.mkdirSync(box,{recursive:true});
  require('../lib/fixture-tree.cjs').copyRuntime(path.resolve(__dirname,'../..'),box,[
    'scripts/tenonrail-continue.cjs','scripts/lib/tenonrail-machine-books.cjs','scripts/lib/tenonrail-project-config.cjs',
    'scripts/lib/tenonrail-project-imaging.cjs']);
  fs.writeFileSync(reg,JSON.stringify({projects:projects.map(p=>({...p,productDirs:['content']}))}),{flag:'wx'});
  const env={TENONRAIL_MAIN_ROOT:box,TENONRAIL_PROJECTS_FILE:reg,TENONRAIL_CONTINUE_SHADOW:book,TMP:box,TEMP:box,
    USERPROFILE:box,HOME:box,PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,
    GIT_CEILING_DIRECTORIES:root,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(box,'empty')};
  const go=(args,cwd=box,extra={})=>spawnSync(process.execPath,['--no-warnings','--permission','--allow-child-process',
    '--allow-fs-read='+root,'--allow-fs-write='+box,...args],{env:{...env,...extra},cwd,windowsHide:true,encoding:'utf8',timeout:12000});
  const first=projects[0],second=projects[1],cli=path.join(box,'scripts/tenonrail-continue.cjs');
  const read=[cli,'--task=same','--json'];
  const prepare=()=>{
    const tasks=require('./scripts/tenonrail-continue.cjs'),books=require('./scripts/lib/tenonrail-machine-books.cjs');
    const config=require('./scripts/lib/tenonrail-project-config.cjs'),image=require('./scripts/lib/tenonrail-project-imaging.cjs');
    const projects=config.registry().projects;
    for(const {project} of projects){
      tasks.taskEvent({project,taskId:'same',from:'fixture',kind:'request',text:project,eventId:'test-'+project,evidence:'stage-'+project});
      if(!books.append('work-log',{project,files:['content/title.md'],what:project,at:new Date().toISOString()}).ok)
        throw Error('隔离工作账写入失败');
    }
    const rows=projects.map(p=>image.captureFull(p,config.registryFile(),projects,{}).runChanges.map(e=>e.what));
    const owner=projects[1].project;
    const history=tasks.checkpointFor({project:owner,taskId:'same'}).history;
    for(const row of history)tasks.write(row,require('node:path').resolve('restored.jsonl'));
    console.log(JSON.stringify(rows));
  };
  const setup=go(['-e','('+prepare.toString()+')()']);
  assert.equal(setup.status,0,setup.stderr);
  assert.deepEqual(JSON.parse(setup.stdout),[[first.project],[second.project]]);
  const snapshot=fs.readFileSync(book);
  const selected={TENONRAIL_PROJECT:second.project};
  assert.equal(JSON.parse(go(read,box,selected).stdout).checkpoint.project,second.project);
  assert.equal(JSON.parse(go(read,second.projectHome).stdout).checkpoint.project,second.project);
  assert.equal(JSON.parse(go(read,box,{TENONRAIL_PROJECT_HOME:second.projectHome}).stdout).checkpoint.project,second.project);
  assert.equal(go(read,box,{TENONRAIL_PROJECT_HOME:box}).status,2);
  assert.equal(JSON.parse(go(read,box,{...selected,TENONRAIL_CONTINUE_SHADOW:copy}).stdout).checkpoint.evidence,'stage-'+second.project);
  assert.equal(JSON.parse(go(read,box,{TENONRAIL_PROJECT:first.project,TENONRAIL_CONTINUE_SHADOW:copy}).stdout).checkpoint,null);
  assert.equal(go(read).status,2);
  assert.equal(go(read,box,{...selected,TENONRAIL_PROJECT_HOME:first.projectHome}).status,2);
  assert.equal(go([cli,'--task=same','--write','--stage=probe'],box,{TENONRAIL_PROJECT:'unknown'}).status,2);
  assert.deepEqual(fs.readFileSync(book),snapshot);
}

// 两项目使用相同相对路径。仅复制判据和公开域清单，所有产品、账和登记在本套件新临时根内创建。
function verifyGraphScope(root,projects) {
  const box=path.join(root,'graph-scope'), registry=path.join(box,'config/projects/registry.json');
  const rel='content/player-shell/playerCore.js';
  // 隔离执行完整入库入口。只列本用例直接启动的模块，嵌套依赖交运行树递归装配。
  fs.mkdirSync(box,{recursive:true});
  const dataRoot=path.resolve(__dirname,'../..');
  require('../lib/fixture-tree.cjs').copyRuntime(dataRoot,box,[
    'scripts/tenonrail-dep-graph.cjs','scripts/tenonrail-seal-commit.cjs','scripts/tenonrail-commit.cjs','scripts/lib/tenonrail-project-config.cjs','scripts/lib/tenonrail-draft.cjs',
    'scripts/lib/tenonrail-plan-commit.cjs','scripts/lib/tenonrail-project-imaging.cjs','scripts/lib/tenonrail-machine-books.cjs',
    'scripts/lib/tenonrail-machine-ledger.cjs']);
  const names=[...['home','messages','player'].map(s=>'regression/domains/'+s+'/deps-slice.json'),
    ...['builtin-globals','path-map','dep-baseline'].map(s=>'regression/domains/'+s+'.json')];
  for(const name of names){
    const file=path.join(box,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.copyFileSync(path.resolve(__dirname,'../..',name),file,fs.constants.COPYFILE_EXCL);
  }
  const registered=projects.map((p,i)=>({...p,project:i?'listdemo':'your-project',productDirs:['content'],
    projectHome:path.join(root,'graph-'+i)}));
  for (const p of registered) {
    const file=path.join(p.projectHome,rel);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,'function total(items) { return items.length; }\n',{flag:'wx'});
  }
  fs.mkdirSync(path.dirname(registry),{recursive:true});
  fs.writeFileSync(registry,JSON.stringify({projects:registered}),{flag:'wx'});
  const env={TENONRAIL_MAIN_ROOT:box,TENONRAIL_PROJECTS_FILE:registry,TMP:box,TEMP:box,USERPROFILE:box,HOME:box,
    PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,
    GIT_CEILING_DIRECTORIES:root,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(box,'empty')};
  function verify(rel) {
    const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
    const config=require('./scripts/lib/tenonrail-project-config.cjs'),registry=config.registryFile();
    const [a,b]=config.registry().projects, profile={
      schema:'tenonrail-dependency.v1',project:b.project,domains:[{id:'list',paths:['content/']}],
      patches:{fetch:[],Audio:[]},baseline:{unmappedFiles:0,crossDomainEdges:0,sccNodes:0,maxScc:0,multiWriterSymbols:0}
    };
    const dep=require.resolve('./scripts/tenonrail-dep-graph.cjs');
    const normal='function total(items) { return items.filter(Boolean).length; }\n';
    function preview(index,graph,text=normal) {
      const pair=[a,b].map(p=>({...p}));
      if(graph!==undefined)pair[index].dependencyGraph=graph;
      fs.writeFileSync(registry,JSON.stringify({projects:pair}));
      process.env.TENONRAIL_PROJECT=pair[index].project;
      delete require.cache[dep];
      return require(dep).previewCut(pair[index].projectHome,{[rel]:{dirty:true,text}});
    }
    assert.throws(()=>preview(0),/补丁注解校验失败/);
    assert.throws(()=>preview(1),/补丁注解校验失败/);
    assert.throws(()=>preview(0,{...profile,project:a.project}),/依赖图项目与登记根不符/);
    assert.throws(()=>preview(1,{...profile,project:a.project}),/依赖图项目与登记根不符/);
    const ok=preview(1,profile);
    assert.ok(ok.ok&&ok.summary.files===1&&ok.summary.unmappedFiles===0);
    const switched=preview(1,profile,'function total(items) { return window.ListSize; }');
    assert.equal(switched.summary.edges,ok.summary.edges);
    assert.match(ok.summary.contractSha256,/^[a-f0-9]{64}$/);
    assert.notEqual(switched.summary.contractSha256,ok.summary.contractSha256);
    assert.throws(()=>preview(1,{...profile,baseline:{}}),/五项非负整数基线/);
    assert.throws(()=>preview(1,{...profile,domains:[{id:'list',paths:['content/../']}]}),/产品路径/);
    assert.throws(()=>preview(1,{...profile,patches:{}}),/补丁符号/);
    const patch='// @patch-global: fetch — retained test annotation\nwindow.fetch = original;\n';
    assert.throws(()=>preview(1,profile,patch),/补丁注解校验失败/);
    const declared={...profile,patches:{...profile.patches,fetch:[rel]}};
    assert.throws(()=>preview(1,declared),/补丁注解校验失败/);
    assert.equal(preview(1,declared,patch).ok,true);
    const bad=preview(1,{...profile,domains:[{id:'missing',paths:['content/other/']}]});
    assert.ok(!bad.ok&&bad.violations.some(v=>v.key==='unmappedFiles'&&v.now===1&&v.base===0));
    assert.throws(()=>preview(0),/补丁注解校验失败/);
    // 收口入口直接调用时也须在提交前拒绝串项目变化。
    preview(1,profile);
    const root=b.projectHome,git=(...args)=>require('node:child_process').execFileSync('git',
      ['-c','user.name=fixture','-c','user.email=local@invalid.test','-c','core.autocrlf=false',...args],{cwd:root,windowsHide:true});
    git('init','-q');git('config','user.name','fixture');git('config','user.email','fixture@localhost');git('add','--',rel);git('commit','--only','-qm','list input','--',rel);
    const file=path.join(root,rel),old=fs.readFileSync(file,'utf8'),title='docs/wip/isolated.md';
    const run=text=>{
      fs.writeFileSync(file,old);
      const reg=config.registry(),project=reg.projects[1],fence=String.fromCharCode(96).repeat(3);
      const ask=['产品文件 '+rel+' 原文：',fence,old.trimEnd(),fence,'换成：',fence,text.trimEnd(),fence].join('\n');
      const preview=require('./scripts/lib/tenonrail-draft.cjs').draftPreview(project,reg,ask);
      fs.mkdirSync(path.dirname(title),{recursive:true});
      fs.writeFileSync(title,['状态：已开刀','本刀产品文件清单：'+rel,'## 落刀正文',...preview.blocks].join('\n'));
      fs.writeFileSync(file,text);
      return require('./scripts/lib/tenonrail-plan-commit.cjs').assertProductFilesForCut(title,[rel]);
    };
    const allowed=run(normal);
    assert.ok(allowed.ok,JSON.stringify(allowed));
    assert.match(run('function total(items) { return window.ListSize; }\n').why,/依赖或契约变化/);
    assert.match(run('function total(items) {\n  return items.filter(Boolean).length; }\n').why,/质量或行号变化/);
    fs.writeFileSync(file,old);
    assert.equal(git('status','--porcelain','--',rel).length,0);

    const image=require('./scripts/lib/tenonrail-project-imaging.cjs'),books=require('./scripts/lib/tenonrail-machine-books.cjs');
    const ledger=require('./scripts/lib/tenonrail-machine-ledger.cjs');
    process.env.TENONRAIL_PROJECT=b.project;
    const record=ledger.record(a.projectHome,'apply',rel);
    assert.equal(record.project,a.project);
    assert.throws(()=>ledger.record(a.projectHome,'apply',rel,{project:b.project}),/写账项目与产品根不一致/);
    for(const dir of [process.cwd(),a.projectHome]){
      const target='scripts/lib/tenonrail-ownership-example.cjs',file=path.join(dir,target);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,'module.exports = true;\n',{flag:'wx'});
      assert.equal(ledger.record(dir,'apply',target,{machine:'tenonrail-machine-edit'}).project,undefined);
    }
    for (const p of [null,a,b]) {
      const tag=p?{project:p.project}:{};
      assert.equal(books.append('work-log',{...tag,what:p?.project||'legacy',files:[rel],head:'fixture'}).ok,true);
      assert.equal(books.append('machine-write',{...tag,action:'apply',machine:p?.project||'legacy',path:rel,hash:'fixture'}).ok,true);
    }
    const before=books.read({sub:'work-log'}).length;
    for (const project of [a,b]) for (const list of [[a,b],[project]]) {
      const changes=image.captureFull(project,registry,list).runChanges;
      const cut=changes.filter(r=>r.source==='machine-write'&&/^apply tenonrail-knife-line [a-f0-9]{12}$/.test(r.what));
      assert.equal(cut.length,project===a?1:0);
      assert.ok(cut.every(r=>r.project===project.project));
      const seeded=changes.filter(r=>!cut.includes(r));
      assert.deepEqual(seeded.map(r=>r.what).sort(),[project.project,'apply '+project.project+' fixture'].sort());
      assert.equal(seeded.find(r=>r.source==='work-log').head,'fixture');
    }
    assert.equal(books.read({sub:'work-log'}).length,before);
    // 本项目提交已落，暂时无法写工作册。只有点名原提交的续接才能补记。
    const machineGit=(...args)=>require('node:child_process').execFileSync('git',
      ['-c','user.name=fixture','-c','user.email=local@invalid.test','-c','core.autocrlf=false',...args],{windowsHide:true});
    const pc=require('./scripts/lib/tenonrail-plan-commit.cjs');
    assert.ok(run(normal).ok);
    const track=[title,'scripts/lib/tenonrail-plan-commit.cjs','scripts/lib/tenonrail-machine-ledger.cjs',ledger.LEDGER_REL];
    machineGit('init','-q');machineGit('config','user.name','fixture');machineGit('config','user.email','local@invalid.test');machineGit('add','--',...track);
    machineGit('commit','--only','-qm','isolated plan','--',...track);
    const apply=ledger.record(root,'apply',rel,{machine:'tenonrail-knife-line'});
    assert.equal(apply.project,b.project);
    git('commit','--only','-qm','落刀产品：isolated','--',rel);
    const head=git('rev-parse','HEAD').toString().trim();
    for(const tag of [{project:a.project},{}])assert.ok(books.append('work-log',{...tag,auto:true,head,files:[rel],commitMsg:'落刀产品：isolated'}).ok);
    const book=books.bookFile('work-log'),data=fs.readFileSync(book);
    const resume=expectedProductSha=>pc.commitAfterKnife(title,{expectedProductSha});
    const marker=(project,pid)=>path.join(books.BOOK_DIR,'.work-log-'+require('node:crypto').createHash('sha256')
      .update(JSON.stringify([project,head])).digest('hex')+'.'+pid+'.'+'a'.repeat(24)+'.lock');
    const busy=marker(b.project,process.pid);
    fs.writeFileSync(busy,'',{flag:'wx'});
    const blocked=resume(head);
    assert.ok(!blocked.ok&&blocked.worklogPending&&blocked.productSha===head,JSON.stringify(blocked));
    assert.match(blocked.why,/正在记账/);
    fs.unlinkSync(busy);
    const foreign=marker(a.project,process.pid);
    const pid=Number(require('node:child_process').execFileSync(process.execPath,['-e','console.log(process.pid)'],{encoding:'utf8'}));
    assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');
    const stale=marker(b.project,pid);
    for(const f of [foreign,stale])fs.writeFileSync(f,'fixture',{flag:'wx'});
    assert.equal(resume(git('rev-parse','HEAD^').toString().trim()).ok,false);
    assert.equal(resume().ok,false);
    assert.deepEqual(fs.readFileSync(book),data);
    const recovered=resume(head);
    assert.ok(recovered.ok&&recovered.sync.resumed&&recovered.sync.complete,JSON.stringify(recovered));
    const own=books.read({sub:'work-log'}).filter(row=>row.raw.auto&&row.raw.project===b.project);
    assert.deepEqual(own.map(r=>[r.raw.head,r.raw.files]),[[head,[rel]]]);
    const written=fs.readFileSync(book);
    assert.ok(written.subarray(0,data.length).equals(data));
    const again=resume(head);assert.equal(again.ok,true);assert.equal(again.productSha,head);
    for(const f of [foreign,stale])assert.equal(fs.readFileSync(f,'utf8'),'fixture');
    assert.equal(git('rev-parse','HEAD').toString().trim(),head);
    assert.deepEqual(fs.readFileSync(book),written);
  }
  const result=spawnSync(process.execPath,['--no-warnings','--permission','--allow-child-process',
    '--allow-fs-read='+root,'--allow-fs-write='+root,'-e','('+verify.toString()+')('+JSON.stringify(rel)+')'],
    {env,cwd:box,windowsHide:true,encoding:'utf8',timeout:60000});
  assert.equal(result.status,0,result.stderr);
}

function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-package-test-'));
  const pkg = path.join(root, 'package');
  const home = path.join(root, 'install');
  const registry = path.join(root, 'projects.json');
  const issuer = path.join(root, 'public.pem');
  const signer = path.join(root, 'memory-only.test');
  let key;
  const installer = path.resolve(__dirname, '../../scripts/tenonrail-package.cjs');
  const lines = [];
  const cmd = (args,input) => args[0]==='build' ? memoryBuild(root,installer,args,key)
    : spawnSync(process.execPath, [installer,...args], {input, encoding:'utf8',windowsHide:true});
  function pass(result) { assert.equal(result.status, 0, result.stderr); return result.stdout.trim(); }
  function invoke(project,action,arg,input) {
    const args=['run',home,issuer,registry,action,'--workspace='+project.projectHome];
    if(arg) args.push(arg);
    return cmd(args,input);
  }
  try {
    const keys=crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(issuer,keys.publicKey.export({type:'spki',format:'pem'}));
    key=keys.privateKey;
    // 用安装器实际公开的子命令逐词查询。包名可检索不等同于每个命令可检索。
    const catalog=require('../../scripts/lib/tenonrail-part-catalog.cjs');
    const operations=[...pass(cmd(['--help'])).matchAll(/tenonrail-package\.cjs (skill-[a-z|-]+)/g)]
      .flatMap(m=>m[1].split('|'));
    assert(operations.includes('skill-build')&&operations.includes('skill-stage')&&operations.includes('skill-health'));
    for(const action of operations){
      const registered=catalog.matchQuery(action).find(p=>p.id==='package');
      assert(registered&&registered.entry.includes(action),'签装命令查无登记 '+action);
    }
    assert(!catalog.matchQuery('skill-stage-MUTANT').some(p=>p.id==='package'));
    lines.push('[OK] 安装器公开的 '+operations.length+' 个技能命令可按真名查册，伪命令不命中');
    verifySkillInstall(root,lines);
    const projects=['app','site'].map((dir,i)=>({
      project:'demo'+i,productName:'验收 '+i,takenOver:true,projectHome:path.join(root,dir),
      productDirs:[dir],workflows:['draft-preview','cut-readiness','release-preflight']
    }));
    const heads = [];
    for (const p of projects) {
      const dir=p.productDirs[0];
      fs.mkdirSync(path.join(p.projectHome,dir),{recursive:true});
      fs.writeFileSync(path.join(p.projectHome,dir,'title.md'),'first\nold\n');
      const git=(args)=>pass(spawnSync('git',['-c','user.name=fixture','-c','user.email=fixture@localhost',...args],
        {cwd:p.projectHome,env:require('../../scripts/lib/tenonrail-project-git.cjs').gitTargetEnv(),encoding:'utf8',windowsHide:true}));
      git(['init','-q']);git(['add','--',dir]);git(['commit','-qm','baseline']);heads.push(git(['rev-parse','HEAD']));
    }
    fs.writeFileSync(registry,JSON.stringify({projects}));
    verifyTaskRoots(root,projects);
    verifyGraphScope(root,projects);
    lines.push('[OK] 工作账暂不可写保留原提交，拒绝无主与异项替代，同一提交只补一次');
    lines.push('[OK] 同路径产品依赖图独立，原注解、补丁表、五项基线和历史归属均保持约束');
    lines.push('[OK] 同号跨项目造影、备份恢复、环境错根与歧义入口');
    pass(cmd(['build','1.2.3',pkg,signer]));
    const packageManifest=JSON.parse(fs.readFileSync(path.join(pkg,'manifest.json'),'utf8'));
    assert.ok(!fs.existsSync(signer));
    const inputs=['scripts/tenonrail-package.cjs','scripts/tenonrail-package.cjs','scripts/tenonrail-publish.cjs',
      'scripts/lib/tenonrail-skill-deploy.cjs','regression/manifests/tenonrail-skill-baselines.json',
      ...[packageManifest.entry,...Object.keys(packageManifest.files)].map(name=>'scripts/lib/'+name)];
    const labels=require('../lib/suite-labels.cjs').loadSuiteLabels(path.resolve(__dirname,'../..'));
    const scope=require('../../scripts/lib/tenonrail-machine-scope.cjs');
    for (const input of inputs) assert.ok(scope.directReadSuites([input],labels).includes('tenonrail-package'),'签名输入不触发安装验收 '+input);
    pass(cmd(['install',pkg,home,issuer,registry]));
    const profileApi=require(path.join(pkg,'tenonrail-project-imaging.cjs'));
    fs.mkdirSync(path.join(projects[0].projectHome,'docs'));
    fs.writeFileSync(path.join(projects[0].projectHome,'docs/鲁班锁-行为表.md'),'必须在当前项目内核对\n');
    assert.equal(profileApi.behaviorProfile(projects[0].projectHome).must,1);
    assert.equal(profileApi.behaviorProfile(projects[1].projectHome).exists,false);
    assert.throws(()=>profileApi.behaviorProfile(''));
    lines.push('[OK] 逐项核对签名清单触发安装测试，包内只读取选中项目的行为表');
    fs.copyFileSync(installer,path.join(home,'tenonrail-package.cjs'));
    fs.copyFileSync(issuer,path.join(home,'issuer-public.pem'));
    const checkInstalled = require('../../scripts/tenonrail-console.cjs').checkInstalledWorkflow;
    const station = { TENONRAIL_HOME:home, TENONRAIL_PROJECTS_FILE:registry };

    for (const [i,p] of projects.entries()) {
      const file=p.productDirs[0]+'/title.md';
      const fence=String.fromCharCode(96).repeat(3);
      const ask=['产品文件 '+file,'原文：',fence,'old',fence,'换成：',fence,'new',fence].join('\n');
      const result=JSON.parse(pass(invoke(p,'--draft-preview','',ask)));
      assert.equal(result.anchors[0].line,2);
      assert.equal(result.project,p.project);
      assert.equal(result.anchors[0].file,file);
      const precheck = checkInstalled(p.projectHome,'draft',['--ask='+ask],station);
      assert.equal(precheck.project,p.project);
      assert.equal(precheck.version,'1.2.3');
      assert.ok(fs.existsSync(path.join(p.projectHome,'.tenonrail','outbox',precheck.id+'.json')));
      assert.throws(()=>checkInstalled(path.join(p.projectHome,p.productDirs[0]),'draft',['--ask='+ask],station));
      assert.throws(()=>checkInstalled(p.projectHome,'draft',['--fill'],station));

      const denied=invoke(p,'--draft-preview','',ask.replace(file,'../site/site/title.md'));
      assert.notEqual(denied.status,0);
      assert.notEqual(invoke(p,'--cut-readiness','docs/absent.md').status,0);
      assert.equal(JSON.parse(pass(invoke(p,'--release-preflight',heads[i]))).head,heads[i]);
      assert.notEqual(invoke(p,'--release-preflight',heads[1-i]).status,0);
      lines.push('[OK] '+p.project+' 独立写稿锚点、越界拒绝及本项目冻结提交');
    }
    const [a,b]=projects;
    const rows=JSON.parse(pass(invoke(a,'--export-draft-receipts')));
    assert.ok(rows.every(r=>r.project===a.project && r.version==='1.2.3'));
    assert.ok(rows.some(r=>r.reason==='delivery-check' && r.outcome==='rejected'));
    const event=rows.find(r=>r.workflow==='draft-preview' && r.outcome==='ok');
    const json=JSON.stringify(event);
    for(let i=0;i<2;i++) pass(invoke(a,'--receive-draft-receipt','',json));
    assert.deepEqual(JSON.parse(pass(invoke(a,'--received-draft-receipts'))),[event]);
    assert.notEqual(invoke(b,'--receive-draft-receipt','',json).status,0);
    assert.notEqual(invoke(a,'--receive-draft-receipt','',JSON.stringify({...event,code:'不准上传'})).status,0);
    lines.push('[OK] 项目回执保留红因，拒绝跨项目和多余字段，重复接收只落一笔');
    const knife = require('../../scripts/lib/tenonrail-knife-machine.cjs');
    const flow = require('../../scripts/lib/tenonrail-draft.cjs');
    const source = new Map([['manuals/title.md','old\n']]);
    const fence = String.fromCharCode(96).repeat(3);
    const plan = ['状态：已开刀','## 落刀正文','块 1：' + String.fromCharCode(96) + 'manuals/title.md' + String.fromCharCode(96) + '。原文：',
      fence,'old',fence,'换成：',fence,'new',fence].join('\n');
    const replay = knife.replayReplacements(plan,source,['manuals']);
    assert.equal(replay.products.get('manuals/title.md'),'new\n');
    assert.equal(source.get('manuals/title.md'),'old\n');
    assert.throws(()=>knife.replayReplacements(plan,source,['other']));
    assert.throws(()=>knife.replayReplacements(plan.replace('已开刀','未开刀'),source,['manuals']));
    assert.throws(()=>knife.replayReplacements(plan,new Map([['manuals/title.md','different\n']]),['manuals']));
    const review = require('../../scripts/lib/tenonrail-knife-review.cjs');
    const delivery = require('../../scripts/lib/tenonrail-deliver-receipt.cjs');
    const lastSection = 'docs/wip/_drafts/review-at-end.md';
    const fixture = path.join(a.projectHome,lastSection);
    fs.mkdirSync(path.dirname(fixture),{recursive:true});
    for (const ending of ['', '\n', '\n\n']) {
      const prior = plan + ending;
      fs.writeFileSync(fixture,prior);
      review.syncPreReview(a.projectHome,lastSection);
      const amended = fs.readFileSync(fixture,'utf8');
      assert.ok(amended.includes('## 对抗项'));
      assert.equal(delivery.landBodyOf(amended),delivery.landBodyOf(prior));
    }
    lines.push('[OK] 审结追加到稿尾时，已签落刀正文及其末尾换行保持一致');
    const evidence = crypto.createHash('sha256').update('test-replay').digest('hex');
    const replayReceipt = flow.receiptData(a.project,crypto.randomUUID(),'1.2.3','ok','cut-replay','passed',evidence);
    a.workflows.push('cut-replay');
    fs.writeFileSync(registry,JSON.stringify({projects}));
    pass(invoke(a,'--receive-draft-receipt','',JSON.stringify(replayReceipt)));
    assert.notEqual(invoke(a,'--receive-draft-receipt','',JSON.stringify({...replayReceipt,evidence:'1'.repeat(64)})).status,0);
    assert.notEqual(cmd(['run',home,issuer,registry,'--cut-replay','--workspace='+a.projectHome,'docs/missing.md',heads[0]]).status,0);
    lines.push('[OK] 在第二种目录结构重放原落刀替换，拒绝错范围、未开刀和成品摘要被改的回执');

    for (const p of projects) {
      const readme = path.join(p.projectHome,'README.md');
      fs.writeFileSync(readme, '定位：' + p.project + ' 独立项目\n当前开发阶段：成员测试\n');
      pass(cmd(['run',home,issuer,registry,'--takeover',p.project]));
      const profile = JSON.parse(pass(invoke(p,'--project-profile')));
      assert.equal(profile.hits.length,9);
      assert.equal(profile.consulted.length,9);
      assert.ok(profile.hits.every(hit => hit.project === p.project && hit.source));
      assert.match(profile.hits.find(hit => hit.field === '定位').source,/README\.md:1/);
      assert.match(profile.hits.find(hit => hit.field === '能力边界').text,/未造影/);
    }
    const changedFile = path.join(a.projectHome,'README.md');
    fs.writeFileSync(changedFile, fs.readFileSync(changedFile,'utf8').replace('成员测试','独立验收'));
    pass(cmd(['run',home,issuer,registry,'--takeover',a.project]));
    const history = JSON.parse(pass(invoke(a,'--project-profile','--history'))).hits;
    const stages = history.filter(hit => hit.field === '当前开发阶段');
    assert.equal(stages.length,2);
    assert.ok(stages.some(hit => stages.some(old => old.id === hit.supersedes)));
    assert.equal(JSON.parse(pass(invoke(b,'--project-profile','--history'))).hits.length,9);
    const archive = path.join(path.dirname(registry),'docs','_机器记忆');
    const nativeLookup = spawnSync(process.execPath,[path.resolve(__dirname,'../../scripts/lib/tenonrail-takeover.cjs'),'--project-profile',a.project],{
      env:{...process.env,TENONRAIL_PROJECTS_FILE:registry},encoding:'utf8',windowsHide:true
    });
    assert.deepEqual(JSON.parse(pass(nativeLookup)).hits.map(hit=>hit.id).sort(),
      JSON.parse(pass(invoke(a,'--project-profile'))).hits.map(hit=>hit.id).sort());
    const memory = require('../../scripts/lib/tenonrail-machine-memory.cjs');
    assert.equal(memory.query('独立项目',{file:path.join(archive,'_机器记忆.jsonl'),consult:false}).hits.length,0);
    const index = JSON.parse(fs.readFileSync(path.join(archive,'_索引.json'),'utf8'));
    assert.deepEqual(Object.keys(index.projects).sort(),projects.map(p => p.project).sort());
    assert.ok(memory.readRows(path.join(archive,'_使用痕迹.jsonl')).some(use => use.project === a.project));
    lines.push('[OK] 正常签名安装接管即建九项，未造影与出处可查，刷新保留前版，两个项目与机器记忆隔离');

    const hook = path.resolve(__dirname,'../../scripts/tenonrail-entrance-hook.cjs');
    const context = event => JSON.parse(pass(spawnSync(process.execPath,[hook],{
      input:JSON.stringify(event), encoding:'utf8', windowsHide:true,
      env:{...process.env,TENONRAIL_PROJECTS_FILE:registry}
    }))).additional_context || '';
    for (const event of [{cwd:a.projectHome},{workspace_roots:[b.projectHome],prompt:'继续'}]) {
      const ctx = context(event);
      assert.match(ctx,/一念起即正确/);
      assert.match(ctx,/tenonrail-console\.cjs/);
      assert.ok(!ctx.includes('当前目标任务 · 开工认领'));
    }
    assert.equal(context({workspace_roots:[a.projectHome,b.projectHome]}),'');
    const hand = require('../../scripts/tenonrail-hand-knife-hook.cjs');
    const writer = require('../../scripts/tenonrail-single-writer.cjs');
    const ledger = require('../../scripts/lib/tenonrail-machine-ledger.cjs');
    const rel = 'scripts/lib/tenonrail-local-control-sample.cjs';
    const sample = path.join(a.projectHome,rel);
    fs.mkdirSync(path.dirname(sample),{recursive:true});
    const stage = () => pass(spawnSync('git',['add','--',rel],{cwd:a.projectHome,encoding:'utf8',
      env:require('../../scripts/lib/tenonrail-project-git.cjs').gitTargetEnv()}));
    for (let i=0;i<2;i++) {
      assert.match(hand.judgeTool({tool_name:'Write',tool_input:{path:rel}}),/直写者/);
      fs.writeFileSync(sample,'module.exports = 1;\n');
      stage();
      assert.ok(writer.machineJudge(a.projectHome).fails.some(fail => fail.includes(rel)));
      fs.unlinkSync(sample);
    }
    fs.writeFileSync(sample,'module.exports = 2;\n');
    stage();
    ledger.record(a.projectHome,'apply',rel,{machine:'tenonrail-machine-edit'});
    assert.ok(!writer.machineJudge(a.projectHome).fails.some(fail => fail.includes(rel)));
    fs.writeFileSync(sample,'module.exports = 3;\n');
    stage();
    fs.writeFileSync(sample,'module.exports = 2;\n');
    assert.ok(writer.machineJudge(a.projectHome).fails.some(fail => fail.includes(rel)));
    lines.push('[OK] 两处宿主工作区在思考起点读到中控真名，裸写新件和删除后重建被拦，只认可本次暂存内容');

    fs.appendFileSync(path.join(home,'releases','1.2.3','tenonrail-ship-frozen-source.cjs'),'\n//changed');
    assert.notEqual(cmd(['health',home,issuer,registry]).status,0);
    lines.push('[OK] 篡改冻结检查模块后体检拒绝');
    return {ok:true,lines};
  } catch (err) {
    return {ok:false,lines:lines.concat('[FAIL] '+err.message)};
  } finally {
    // 仅清理本次 mkdtemp 隔离目录，签发私钥未落盘。
    fs.rmSync(root,{recursive:true,force:true});
  }
}
module.exports={name:'local/tenonrail-package',run};
