'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 打壳自动升号：store从零起轮前ensureShellBumped，bumpShell+机器账record(apply（判据锻造机生成；等级 4）
 * 契约：打壳自动升号：store从零起轮前ensureShellBumped，bumpShell+机器账record(apply
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function releaseOwnership(pass) {
  const os = require('os'), cp = require('child_process');
  const source = path.join(repoRoot(),'scripts/lib/tenonrail-shell-version.cjs');
  const v = require(source), root = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-shell-git-'));
  const previousProjectHome=process.env.TENONRAIL_PROJECT_HOME;
  process.env.TENONRAIL_PROJECT_HOME=root;
  const {gitAt} = require('../../scripts/tenonrail-island-onboard.cjs');
  const git = args => {
    const r = gitAt(root,args);
    if (r.status !== 0) throw Error(r.stderr || r.error?.message);
    return r.stdout.trim();
  };
  const put = (rel,body) => {
    const file = path.join(root,rel);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,body);
  };
  const read = rel=>fs.readFileSync(path.join(baseFor(root, rel), rel),'utf8');
  const checkpoint = path.join(root,'.build/shell-version-checkpoint.json');
  const child = [
    "const [source,root,mode]=process.argv.slice(1),path=require('path');",
    "const sv=require(source),git=require(path.join(path.dirname(source),'../tenonrail-island-onboard.cjs')).gitAt;",
    "const result=sv.bumpShell(root,{finishRelease(scope){",
    " if(mode==='before')process.exit(83);",
    " if(!scope.commit && git(root,['commit','-qm','fixture shell','--only','--',...scope.members]).status!==0)throw Error('fixture commit failed');",
    " if(mode==='after')process.exit(84);",
    "}});if(!result.ok)process.exit(1);",
  ].join('\n');
  const run = mode=>cp.spawnSync(process.execPath,['-e',child,source,root,mode],{cwd:root,windowsHide:true,timeout:20000}).status;
  try {
    git(['init','-q']); git(['config','user.name','shell-fixture']); git(['config','user.email','shell@example.invalid']);
    const other='content/independent.php', php="'version_name' => '1.2.3',\n'version_code' => 700,\n";
    put(v.GRADLE_REL,'versionCode 700\nversionName "1.2.3"\n'); put(v.PHP_REL,php); put(other,'<?php return 1;\n');
    git(['add','--',v.GRADLE_REL,v.PHP_REL,other]); git(['commit','-qm','baseline']);
    put(v.PHP_REL,php+'// existing');
    pass('产生前已有的版本文件修改保留现场',run('before')===1 && !fs.existsSync(checkpoint) && v.gradleVersion(root).code==='700');
    put(v.PHP_REL,php);
    pass('版本文件已写但还未提交时退出，保留本轮目标',run('before')===83 && JSON.parse(fs.readFileSync(checkpoint)).next.code==='701');
    const expected=read(v.PHP_REL);
    const tx=JSON.parse(fs.readFileSync(checkpoint)).id;
    const env={...process.env};
    for (const key of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];
    const indexOK=()=>cp.spawnSync(process.execPath,['-e',
      "const [source,root,id]=process.argv.slice(1);try{require(source).verifyShellIndex(root,id)}catch{process.exit(1)}",source,root,tx],
      {cwd:root,env,windowsHide:true,timeout:20000}).status===0;
    git(['add','--',v.GRADLE_REL,v.PHP_REL]);
    pass('提交钩子接受精确成员及其实际暂存字节',indexOK());
    put(other,'<?php return 5;\n');git(['add','--',other]);
    pass('同笔多一件即拒绝提交',!indexOK());
    git(['restore','--staged','--',other]);
    put(v.PHP_REL,expected+'// staged');git(['add','--',v.PHP_REL]);put(v.PHP_REL,expected);
    pass('工作树正确而暂存字节已变，仍拒绝提交',!indexOK());
    git(['restore','--staged','--',v.GRADLE_REL,v.PHP_REL]);
    put(v.PHP_REL,expected+'// foreign');
    pass('恢复时同一版本文件被改，保留原字节与原提交',run('finish')===1 && read(v.PHP_REL).endsWith('// foreign') && git(['rev-list','--count','HEAD'])==='1');
    put(v.PHP_REL,expected);put(other,'<?php return 2;\n');git(['add','--',other]);
    pass('已入库而回执前掉电，别窗暂存仍在',run('after')===84 && git(['diff','--cached','--name-only'])===other && fs.existsSync(checkpoint));
    const commit=git(['rev-parse','HEAD']);
    pass('再启动回读同一提交，全件齐才退休原检查点',run('finish')===0 && !fs.existsSync(checkpoint)
      && git(['rev-parse','HEAD'])===commit && git(['diff','--name-only',commit+'^',commit]).split(/\r?\n/).sort().join('|')===[v.GRADLE_REL,v.PHP_REL].sort().join('|'));
  } finally {
    if (previousProjectHome===undefined) delete process.env.TENONRAIL_PROJECT_HOME;
    else process.env.TENONRAIL_PROJECT_HOME=previousProjectHome;
    fs.rmSync(root,{recursive:true,force:true});
  }
}

async function splitReleaseOwnership(pass) {
  const { gitAt, gitTargetEnv } = require('../../scripts/lib/tenonrail-project-git.cjs');
  const { spawnSync } = require('node:child_process');
  const source = repoRoot();
  const fixture = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-shell-split-'));
  const machine = path.join(fixture,'machine'), product = path.join(fixture,'product');
  const put = (base,rel,text) => {
    const file=path.join(base,rel);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,text);
  };
  const git = (base,...args) => {
    const result=gitAt(base,args);
    if (result.status!==0) throw Error(result.stderr || result.error?.message);
    return result.stdout.trim();
  };
  const init = (base,files) => {
    for (const [rel,text] of Object.entries(files)) put(base,rel,text);
    git(base,'init','-q');
    git(base,'-c','user.name=Fixture','-c','user.email=test@example.invalid','add','--',...Object.keys(files));
    git(base,'-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','base');
  };
  try {
    const gradle='mobile/android/app/build.gradle', php='includes/tenonrail_app_version.php';
    const lock='regression/local/iron-rules.cjs';
    const fakeGradle='versionCode 650\nversionName "1.2.0"\n';
    const srcGradle='versionCode 700\nversionName "1.2.3"\n';
    const srcPhp="'version_name' => '1.2.3',\n'version_code' => 700,\n";
    /* 2026-12-20：机器副本补接管登记表——现网脚本从 registry 解析项目根，夹具缺表会 ENOENT。 */
    init(machine,{[gradle]:fakeGradle,[lock]:"'APK versionName is 1.2.0 and versionCode is 650',\n" +
      '/versionCode\\s+650[\\s\\S]{0,40}versionName "1\\.2\\.0"/\n' +
      "/'version_name'\\s*=>\\s*'1\\.2\\.0'[\\s\\S]{0,80}'version_code'\\s*=>\\s*650/\n",
      'config/projects/registry.json':JSON.stringify({projects:[{project:'fixture',productName:'fixture',takenOver:true,projectHome:product,
        server:{host:'fixture.invalid',webBase:'/fixture'},paths:{webRoot:path.join(product,'content'),webBase:'/fixture'},
        oss:{endpoint:'oss-fixture.invalid'}}]})});
    init(product,{[gradle]:srcGradle,[php]:srcPhp,'README.md':'independent\n'});
    const script='scripts/lib/tenonrail-shell-version.cjs';
    const auto='scripts/tenonrail-release-auto.cjs';
    const rhythmFile='scripts/tenonrail-evolution-rhythm.cjs';
    const stubs={
      'scripts/lib/tenonrail-paths.cjs':'module.exports={currentProject:()=>({project:"fixture"}),projectHome:()=>'+JSON.stringify(product)+'};',
      'scripts/lib/tenonrail-console-bus.cjs':'exports.runStatus=()=>exports.view;'
    };
    // 交接、续发和任务读数共用本轮隔离副本。只在该副本替换前轮的产品核验结果。
    const {copyRuntime}=require('../lib/fixture-tree.cjs');
    const assembled=copyRuntime(source,machine,[
      script, auto, rhythmFile, ...Object.keys(stubs),'scripts/lib/tenonrail-project-git.cjs','scripts/lib/tenonrail-shell-fingerprint.cjs'
    ],{stubs});
    const rhythmCopy=assembled.receipt.files.find(row=>row.path===rhythmFile);
    pass('双仓交接使用同树节奏器实件，不借用宿主模块',rhythmCopy?.stub===false
      && fs.readFileSync(path.join(source,rhythmFile)).equals(fs.readFileSync(path.join(machine,rhythmFile))));
    const negative=fs.mkdtempSync(path.join(fixture,'outside-'));
    let refusedStub=false;
    try {
      copyRuntime(source,negative,[rhythmFile],{stubs:{
        [rhythmFile]:'module.exports=require('+JSON.stringify(path.join(source,rhythmFile))+');'
      }});
    } catch (error) { refusedStub=String(error.message).includes('隔离替身越界'); }
    pass('越界节奏器替身在写入前拒绝',refusedStub && !fs.readdirSync(negative).length);
    const child = [
      "const [source,machine,product,mode]=process.argv.slice(1);",
      "const v=require(source), {gitAt}=require(require('path').join(machine,'scripts/lib/tenonrail-project-git.cjs'));",
      "const git=(root,args)=>{const r=gitAt(root,args);if(r.status!==0)throw Error(r.stderr);};",
      "const result=v.bumpShell(machine,{finishRelease(scope,context){",
      " if(mode==='guard')throw Error('must fail before entering finishRelease');",
      " if(!scope.sides.machine.commit)git(machine,['-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','lock','--only','--',...scope.sides.machine.members]);",
      " if(mode==='interrupt')throw Error('test failure after first commit');",
      " scope=v.releaseShellScope(machine,context);",
      " git(product,['add','--',...scope.sides.product.members]);",
      " v.verifyShellIndex(machine,scope.transactionId,'product');",
      " git(product,['-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','version','--only','--',...scope.sides.product.members]);",
      "}});console.log(JSON.stringify(result));",
    ].join('\n');
    const run = mode => {
      const result=spawnSync(process.execPath,['-e',child,path.join(machine,script),machine,product,mode],{
        cwd:machine, env:{...gitTargetEnv(),TENONRAIL_PROJECT_HOME:product},encoding:'utf8',windowsHide:true,timeout:20000,
      });
      if (result.status!==0) throw Error(result.stderr || result.error?.message);
      return JSON.parse(result.stdout);
    };
    const checkpoint=path.join(machine,'.build/shell-version-checkpoint.json');
    put(product,php,srcPhp+'// foreign');
    const refused=run('guard');
    pass('双仓有产品脏版本时保留现场，不生成检查点',!refused.ok && !fs.existsSync(checkpoint)
      && fs.readFileSync(path.join(product,php),'utf8').endsWith('// foreign'));
    put(product,php,srcPhp);
    const partial=run('interrupt');
    const machineCommit=git(machine,'rev-parse','HEAD');
    pass('双仓从产品父提交升号，首仓已入库时保留可恢复检查点',!partial.ok && fs.existsSync(checkpoint)
      && JSON.parse(fs.readFileSync(checkpoint)).next.code==='701'
      && git(machine,'rev-list','--count','HEAD')==='2' && git(product,'rev-list','--count','HEAD')==='1',partial.error);
    const result=run('finish');
    pass('双仓原轮续完，分别核对正式锁与产品提交，机器旧副本保持不动',result.ok && result.recovered
      && git(machine,'rev-parse','HEAD')===machineCommit && !fs.existsSync(checkpoint)
      && git(product,'rev-list','--count','HEAD')==='2'
      && git(machine,'show','HEAD:'+gradle)===fakeGradle.trim()
      && git(product,'show','HEAD:'+gradle).includes('versionCode 701')
      && git(machine,'show','HEAD:'+lock).includes('versionCode is 701'),result.error);
    // 拆仓升号后，守望仍持有升号前的产品提交。只模拟派发状态投影和后继启动，实际读双仓与交接。
    const bus=require(path.join(machine,'scripts/lib/tenonrail-console-bus.cjs'));
    const release=require(path.join(machine,auto));
    const fp=require(path.join(machine,'scripts/lib/tenonrail-shell-fingerprint.cjs'));
    const previous=git(product,'rev-parse','HEAD^'), productHead=git(product,'rev-parse','HEAD');
    const base={version:2,head:machineCommit,productHead,fingerprint:fp.revisionFingerprint(product,productHead)};
    const stamp='regression/manifests/shell-built-fingerprint.json';
    put(machine,stamp,JSON.stringify(base));
    const failed={state:'failed',preset:'store',finishedAt:new Date().toISOString(),project:'fixture',taskId:'task',
      consoleRunId:'grant',runId:'failed-shell',shipReadHead:machineCommit,shipProductHead:productHead,effects:{},
      steps:[{id:'qa_local',status:'error'}],reds:[{step:'qa_local',gate:'suite:shell-probe'}]};
    put(machine,'repair.txt','isolated proof');
    git(machine,'add','--','repair.txt');
    git(machine,'-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','repair','--only','--','repair.txt');
    const head=git(machine,'rev-parse','HEAD'), before=machineCommit;
    const rhythm=require(path.join(machine,rhythmFile));
    const handoff=failed=>rhythm.dispatchFailedRound(failed,{dir:path.join(machine,'.tenonrail','release-repairs'),queue:r=>r,diagnose:r=>r,
      git:(...args)=>gitAt(machine,args),readProof(key,red,anchor){
        const proof={anchor,origin:failed.runId,product:productHead,before,commit:head,groups:[key]};
        const proofDigest=require('node:crypto').createHash('sha256').update(JSON.stringify(proof)).digest('hex');
        put(machine,'.tenonrail/release-repairs/'+failed.runId+'/source-proof.json',JSON.stringify(proof));
        return {key,anchor,proof:{gate:red.gate,before,commit:head,command:['regression/run.cjs','local','--only=shell-probe'],
          producer:'source-proof',proofDigest}};
      }});
    const ticket=handoff(failed);
    const bump={fromProductHead:previous,productHead};
    const round={runId:failed.runId,snapshot:before,productHead,ok:false,recordedInGit:true};
    const outcome={project:failed.project,taskId:failed.taskId,roundId:failed.runId,state:'running'};
    const view={runId:failed.consoleRunId,runs:[round],shellBumps:[bump],outcome,digest:null,
      lifecycle:['planned','running','release-shell-bump-verified'].map(kind=>({kind})),
      dispatchProblems:{damagedLines:[]},archiveProblems:{damagedLines:[]}};
    let starts=0;
    const retry=async (change={},pinned=previous)=>{
      bus.view={...view,...change};
      const outcome=await release.startRepairRound(ticket.retry,failed.runId,failed.consoleRunId,'store',{ok:true,head},{
        expectedProductHead:pinned,state:()=>failed,cancelled:()=>false,git:(cwd,...args)=>gitAt(cwd,args),
        start(mode,id,sha,env){
          starts++;
          if (mode!=='store' || id!==failed.consoleRunId || sha!==head || env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD!==productHead)
            throw Error('原轮重启参数偏离');
          return 0;
        }});
      return outcome.ok;
    };
    const green=ticket.ready && await retry();
    pass('升号后持原落刀提交的发版机和守望仅沿本轮已验升号续发',green && starts===1 && git(product,'rev-parse','HEAD')===productHead);
    const invalid=[{shellBumps:[]},{shellBumps:[bump,bump]},{shellBumps:[{...bump,productHead:previous}]},
      {runId:'other'},{outcome:{...outcome,taskId:'other'}},{outcome:{...outcome,project:'other'}},
      {runs:[{...round,runId:'other'}]},{runs:[{...round,recordedInGit:false}]},{runs:[{...round,snapshot:head}]},
      {digest:'closed'},{dispatchProblems:{damagedLines:[1]}},{lifecycle:[...view.lifecycle,{kind:'failed'}]}];
    const denied=[];
    for (const change of invalid) denied.push(await retry(change));
    denied.push(await retry({},'f'.repeat(40)));
    put(machine,stamp,JSON.stringify({...base,fingerprint:'0'.repeat(64)}));
    denied.push(await retry());
    pass('升号交接缺凭据、错派发、错任务、错产品、错失败轮或指纹变化均不启动',green && !denied.some(Boolean) && starts===1);

    // 复用两个真实产品提交作 P0 和 P1。前轮子刀验真结果隔离注入，第二轮交接、两仓 HEAD
    // 和守望从只有旧产品头的进程恢复均经正式入口。后继只记一次调用，不触发任何外发。
    const second={...failed,consoleRunId:'serial',runId:'serial-two',preset:'ota_fast'};
    const fixed=handoff(second);
    const two={...round,runId:second.runId,steps:second.steps};
    const one={...two,runId:'serial-one',productHead:previous,snapshot:git(machine,'rev-parse',before+'^')};
    const move={runId:one.runId,successor:two.runId,fromProductHead:previous,productHead};
    const serial={...view,runId:second.consoleRunId,runs:[one,two],shellBumps:[],
      lifecycle:['planned','running','release-product-assigned','running'].map(kind=>({kind})),
      outcome:{...outcome,roundId:two.runId}};
    let launches=0;
    const resume=async (change={},moves=[move],pinned=previous)=>{
      bus.view={...serial,...change};
      rhythm.checkedProductSequence=(rows,id)=>rows===bus.view.runs && id.consoleRunId===second.consoleRunId
        && id.project===second.project && id.taskId===second.taskId && id.preset===second.preset ? moves : null;
      let live=second;
      const state=()=>live, cancelled=()=>false;
      const result=await release.resumeInterruptedRepair(second.runId,second.consoleRunId,second.taskId,()=>fixed,{
        state,bus:{runStatus:bus.runStatus,releaseCancelled:cancelled},
        archive:{sealFailedRuns:()=>({ok:true}),sealTerminalRun:()=>({ok:true})},
        prepare:(_io,sha)=>({ok:true,head:sha}),settle:()=>[one.runId,two.runId],
        start:(proof,prior,grant,preset,admit)=>release.startRepairRound(proof,prior,grant,preset,admit,{
          state,cancelled,expectedProductHead:pinned,
          git:(cwd,...args)=>gitAt(cwd,args),start(mode,id,sha,env){
            launches++;
            if (mode!=='ota_fast' || id!==second.consoleRunId || sha!==head || env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD!==productHead)
              throw Error('恢复时丢失子刀产品提交');
            live={...second,state:'ok',runId:'serial-three'};
            return 0;
          }})});
      return result.ok;
    };
    const restored=fixed.ready && await resume();
    pass('子刀换头后第二轮交接处中断，守望从原派发两轮交接恢复到子刀提交',restored && launches===1);
    const refusals=[];
    for (const moves of [null,[],[move,move],[{...move,successor:'other'}],[{...move,productHead:previous}]])
      refusals.push(await resume({},moves));
    for (const prior of [{recordedInGit:false},{ok:true},{unverifiedEffects:['verify']},{onlineRevision:'991'},
      {steps:[...second.steps,{id:'upload_fast',status:'ok'}]}])
      refusals.push(await resume({runs:[{...one,...prior},two]}));
    refusals.push(await resume({runId:'foreign'}),await resume({outcome:{...serial.outcome,state:'cancelled'}}),
      await resume({},[move],'e'.repeat(40)));
    pass('子刀交接缺失、串轮、新旧头错误、前轮未归档或有外发、取消均不启动',restored && !refusals.some(Boolean) && launches===1);
  } catch (error) { pass('双仓升号隔离夹具',false,error.message); }
  finally { fs.rmSync(fixture,{recursive:true,force:true}); }
}

async function run() {
  try { require('../lib/product-root.cjs').productRoot(repoRoot()); } catch (e) {
    if (/产品根缺唯一接管项目/.test(e.message)) return { name: 'local/release-shell-bump-gate', ok: true, lines: ['[OK] 独立公开仓未接管产品：产品套件不适用，跳过'] };
    throw e;
  }
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  const src = fs.readFileSync(path.join(ROOT,'scripts/tenonrail-release-auto.cjs'),'utf8');
  const kernel = require(path.join(ROOT,'scripts/lib/tenonrail-shell-version.cjs'));
  releaseOwnership(pass);
  await splitReleaseOwnership(pass);
  const admitted = src.search(/repairAdmission\('shell-bump',\s*\(\) => bumpWithProjectWriter\(consoleRunId,admissionTask,admittedProductHead\),admissionIo\)/);
  pass('写者完成原任务升号并核对提交后方可起轮',admitted>=0 && admitted<src.indexOf('await startRound(')
    && /forceBump \|\| decision\.needShellBump === true/.test(src)
    && /!fingerprintCommitted \|\| productHead!==result\.productVersionCommit/.test(src)
    && /stamp\?\.head===result\.versionCommit[\s\S]*?paths\.stdout\.trim\(\)==='regression\/manifests\/shell-built-fingerprint\.json'/.test(src));
  pass('发版起跑时刻只在入口首次赋值',/if \(!process\.env\.TENONRAIL_RELEASE_T0\) process\.env\.TENONRAIL_RELEASE_T0 =/.test(src) && (src.match(/process\.env\.TENONRAIL_RELEASE_T0\s*=/g)||[]).length===1);
  pass('实际入口使用升号精确收口和基准归档',/--preset=shell-bump/.test(src) && /fp\.sealBuilt\(root,versionCommit(?:,productVersionCommit)?\)/.test(src) && typeof kernel.releaseShellScope==='function');
  pass('预检不接收强升旗标',/delete process\.env\.TENONRAIL_RELEASE_FORCE_SHELL/.test(src) && !/process\.env\.TENONRAIL_RELEASE_FORCE_SHELL\s*=\s*'1'/.test(src));
  return { name: 'local/release-shell-bump-gate', ok: ok, lines: lines };
}
module.exports = { name: 'local/release-shell-bump-gate', run: run };
