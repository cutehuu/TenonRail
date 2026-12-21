#!/usr/bin/env node
'use strict';
/* tenonrail:suite-machine repaired=2026-11-21T10:52:56.124Z */
/** 快照发版第二段：发版窗 startHead、cleanFresh 口径 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel.replace(/\//g, path.sep)), 'utf8');
}

function proveRunArchive(sealTerminalRun,sealFailedRuns) {
  const cp = require('node:child_process');
  const fs = require('node:fs');
  const path = require('node:path');
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-final-run-proof-'));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^GIT_/.test(key)) delete env[key];
  const git = args => cp.execFileSync('git', args, { cwd:tmp, env, encoding:'utf8', windowsHide:true }).trim();
  const rel = 'docs/plan-exec/发布记录/deploy-runs.jsonl';
  const file = path.join(tmp,rel);
  const revision = '314159', snapshot = 'b'.repeat(40), apk = 'a'.repeat(64), pack = 'e'.repeat(64);
  const effect = receipt => ({ phase:'confirmed', receipt });
  const steps = ['apk_upload','assert_oss_apk','publish_ota','upload_fast','verify'].map(id => ({id,status:'ok'}));
  const st = { state:'ok', runId:'fixture-run', consoleRunId:'fixture-console', shipReadHead:snapshot, steps,
    effects:{ apk_upload:effect({sha256:apk}), publish_ota:effect({revision,oss:true}),
      upload_fast:effect({revision,packageSha256:pack}), verify:effect({revision,checked:true}) } };
  const row = { runId:st.runId, consoleRunId:st.consoleRunId, ok:true, steps, shipIdentity:{
    snapshotHead:snapshot, apkSha256:apk, onlineRevision:revision, nativeRevision:revision, otaRevision:revision } };
  const history = '{"runId":"previous"}\n';
  const line = JSON.stringify(row)+'\n';
  try {
    fs.mkdirSync(path.dirname(file),{recursive:true}); fs.mkdirSync(path.join(tmp,'regression'));
    const baseRel='regression/ship-base.txt';
    fs.writeFileSync(path.join(tmp,baseRel),'c'.repeat(40)+'\n'); fs.writeFileSync(file,history);
    git(['init','-q']); git(['config','user.name','Archive proof']); git(['config','user.email','archive@example.invalid']);
    git(['add','--',rel,baseRel]); git(['commit','-qm','fixture previous release']);
    fs.writeFileSync(path.join(tmp,baseRel),snapshot+'\n');
    const previous = git(['rev-parse','HEAD']);
    let writes = 0;
    function intake(root,files) {
      const named = writes===0 ? [rel,baseRel] : [rel];
      if (root !== tmp || files.join()!==named.join()) throw Error('归档点名错误');
      git(['commit','--only','-qm','fixture archived','--',...files]); writes++;
      return {status:0};
    }
    fs.writeFileSync(file,history+JSON.stringify({...row,shipIdentity:{...row.shipIdentity,onlineRevision:'old'}})+'\n');
    const wrong = sealTerminalRun(st,tmp,intake);
    fs.writeFileSync(file,history+'{"runId":"another"}\n'+line);
    const foreign = sealTerminalRun(st,tmp,intake);
    fs.writeFileSync(file,history+line);
    git(['add','--',baseRel]);
    const stagedBase = sealTerminalRun(st,tmp,intake);
    const baseIntact = git(['show',':'+baseRel])===snapshot && git(['rev-parse','HEAD'])===previous;
    git(['restore','--staged','--',baseRel]);
    const refused = sealTerminalRun(st,tmp,()=>({status:0}));
    const kept = git(['rev-parse','HEAD'])===previous && fs.readFileSync(file,'utf8')===history+line;
    const landed = sealTerminalRun(st,tmp,intake);
    const head = git(['rev-parse','HEAD']);
    const repeat = sealTerminalRun(st,tmp,intake);
    const settledOk=!wrong.ok && !foreign.ok && !stagedBase.ok && baseIntact && !refused.ok && kept && landed.ok && repeat.ok && writes===1 &&
      git(['rev-parse','HEAD'])===head && head!==previous && git(['show','HEAD:'+rel])===(history+line).trim()
      && git(['show','HEAD:'+baseRel])===snapshot;
    const product='c'.repeat(40);
    const failed={state:'failed',runId:'original-failed',consoleRunId:'original-console',shipReadHead:snapshot,
      shipProductHead:product,finishedAt:'2026-12-10T12:00:00Z'};
    const red={runId:failed.runId,consoleRunId:failed.consoleRunId,ok:false,steps:[{id:'qa_local',status:'error'},
      {id:'publish_ota',status:'skipped'}],shipIdentity:{snapshotHead:snapshot,productHead:product}};
    const committed=history+line;
    fs.writeFileSync(file,committed+JSON.stringify({...red,effects:{publish_ota:{phase:'confirmed'}}})+'\n');
    const unsafe=sealFailedRuns(failed,tmp,intake);
    const failedLine=JSON.stringify(red)+'\n';
    const oldProduct='d'.repeat(40);
    const stopped={...failed,runId:'stopped-ota',consoleRunId:'stopped-console',shipProductHead:oldProduct};
    const stoppedRow={...red,runId:stopped.runId,consoleRunId:stopped.consoleRunId,
      steps:[{id:'preflight',status:'ok'},{id:'qa_local',status:'skipped'},{id:'publish_ota',status:'skipped'}],
      shipIdentity:{snapshotHead:snapshot,productHead:oldProduct}};
    const stoppedLine=JSON.stringify(stoppedRow)+'\n';
    const dispatchPath=path.join(tmp,'docs/_机器账本/册/console-dispatch.jsonl');
    fs.mkdirSync(path.dirname(dispatchPath),{recursive:true});
    const at='2026-12-10T11:00:00Z';
    const oldPlan={kind:'planned',intentId:'release',runId:stopped.consoleRunId,project:'your-project',taskId:'old-task',at};
    const newPlan={...oldPlan,runId:failed.consoleRunId,taskId:'store-task'};
    const cancel={kind:'skill-cancelled',taskId:oldPlan.taskId,project:oldPlan.project,at};
    const terminal={...oldPlan,kind:'failed',exitCode:6};
    const bumped={...newPlan,kind:'release-shell-bump-verified',fromProductHead:oldProduct,productHead:product};
    const setDispatch = rows => fs.writeFileSync(dispatchPath, rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
    fs.writeFileSync(file,committed+stoppedLine+failedLine);
    setDispatch([{...oldPlan,project:'other-project'},cancel,terminal,newPlan,bumped]);
    const foreignStop=sealFailedRuns(failed,tmp,intake);
    setDispatch([oldPlan,cancel,terminal,newPlan]);
    const missingParent=sealFailedRuns(failed,tmp,intake);
    setDispatch([oldPlan,cancel,terminal,newPlan,bumped]);
    fs.writeFileSync(file,committed+JSON.stringify({...stoppedRow,effects:{publish_ota:{phase:'confirmed'}}})+'\n'+failedLine);
    const externalStop=sealFailedRuns(failed,tmp,intake);
    const looseArchive=path.join(tmp,'docs/plan-exec/发布记录/deploy-recovered.jsonl');
    fs.writeFileSync(looseArchive,JSON.stringify({status:'archived',runId:stoppedRow.runId,originalSnapshot:snapshot,
      revision:'234',preset:'ota_fast',packageSha256:'c'.repeat(64),shipIdentity:{snapshotHead:snapshot,
        revision:'234',onlineRevision:'234',nativeRevision:'234',otaRevision:'234'}})+'\n');
    const borrowed=sealFailedRuns(failed,tmp,intake);
    fs.writeFileSync(file,committed+stoppedLine+failedLine);
    const failedWrite=sealFailedRuns(failed,tmp,intake);
    const failedRepeat=sealFailedRuns(failed,tmp,intake);
    if (foreignStop.ok || missingParent.ok || externalStop.ok || borrowed.ok) return false;
    const retry={...st,runId:'corrected-success',consoleRunId:failed.consoleRunId};
    const retryLine=JSON.stringify({...row,runId:retry.runId,consoleRunId:retry.consoleRunId})+'\n';
    fs.writeFileSync(file,committed+stoppedLine+failedLine+retryLine);
    const successor=sealTerminalRun(retry,tmp,intake);
    return settledOk && !unsafe.ok && failedWrite.ok && failedRepeat.ok && successor.ok && writes===3
      && git(['show','HEAD:'+rel])===(committed+stoppedLine+failedLine+retryLine).trim();
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}

function proveInheritedApkArchive() {
  const assert = require('node:assert/strict');
  const cp = require('node:child_process');
  const {committedApkForShell} = require('../../scripts/lib/tenonrail-release-decide.cjs');
  const orch = require('../../scripts/deploy-orchestrator.cjs');
  const stateLib = require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-inherited-apk-fixture-'));
  const proofFile = 'docs/plan-exec/发布记录/deploy-runs.jsonl';
  const stateFile = path.join(tmp,'state.json');
  const out = path.join(tmp,'output');
  const version = 'includes/tenonrail_app_version.php';
  const env = { ...process.env };
  for(const key of Object.keys(env)) if (/^GIT_/.test(key)) delete env[key];
  const git = (...args)=>cp.execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],
    {cwd:tmp,env,encoding:'utf8',windowsHide:true}).trim();
  const put = (rel,bytes)=>{
    const file = path.join(tmp,rel);
    fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file,bytes);
  };
  const code = 774, sha256 = 'a'.repeat(64), bytes = 24038866, revision = '1796196363';
  const confirmed = receipt => ({phase:'confirmed',receipt});
  const oldRow = (head,sha)=>({
    ok:true,runId:'verified-build-774',shipIdentity:{snapshotHead:head,apkSha256:sha,onlineRevision:'1796196362'},
    effects:{apk_upload:{...confirmed({sha256:sha,bytes}),request:{code}},
      verify:confirmed({checked:true,apkSha256:sha,apkBytes:bytes,revision:'1796196362'})},
  });
  try {
    git('init','-q'); put(version,"<?php return ['version_code' => 774];");
    git('add','--',version);git('commit','-qm','frozen apk build');
    const head = git('rev-parse','HEAD');
    const old = oldRow(head,sha256);
    put(proofFile,JSON.stringify(old)+'\n');git('add','--',proofFile);git('commit','-qm','verified prior release');
    const frozenHead = git('rev-parse','HEAD');
    put(proofFile,JSON.stringify(oldRow(head,'b'.repeat(64)))+'\n');
    const proof = committedApkForShell(tmp,frozenHead,code);
    assert.equal(proof.sha256,sha256);
    assert.throws(()=>committedApkForShell(tmp,frozenHead,775),/缺同壳号/);
    assert.throws(()=>committedApkForShell(tmp,head,code),/缺同壳号/);
    put(proofFile,[old,oldRow(head,'b'.repeat(64))].map(row=>JSON.stringify(row)).join('\n')+'\n');
    git('add','--',proofFile);git('commit','-qm','conflicting received APK');
    assert.throws(()=>committedApkForShell(tmp,git('rev-parse','HEAD'),code),/已有不同/);

    const product = path.join(tmp,'product-repo');
    fs.mkdirSync(path.join(product,'includes'),{recursive:true});
    const projectGit = (...args)=>cp.execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',
      '-c','core.hooksPath='+path.join(product,'fixture-hooks'),...args],
      {cwd:product,env,encoding:'utf8',windowsHide:true}).trim();
    projectGit('init','-q');
    fs.writeFileSync(path.join(product,version),"<?php return ['version_code' => 791];");
    projectGit('add','--',version);projectGit('commit','-qm','product code 791');
    const productHead=projectGit('rev-parse','HEAD');
    const recovered={runId:'recovered-791',consoleRunId:'console-791',productHead,preset:'store',status:'archived',
      originalSnapshot:head,revision,apkSha256:sha256,apkBytes:bytes,
      shipIdentity:{snapshotHead:head,onlineRevision:revision,apkSha256:sha256}};
    const origin={...old,ok:false,runId:recovered.runId,consoleRunId:recovered.consoleRunId,
      shipIdentity:{...old.shipIdentity,productHead}};
    const recoveredFile='docs/plan-exec/发布记录/deploy-recovered.jsonl';
    put(proofFile,JSON.stringify(origin)+'\n');
    put(recoveredFile,JSON.stringify(recovered)+'\n');
    git('add','--',proofFile,recoveredFile);git('commit','-qm','archived product-specific APK bytes');
    const split=git('rev-parse','HEAD');
    const scope={projectHome:product,productHead};
    assert.equal(committedApkForShell(tmp,split,791,scope).productHead,productHead);
    assert.throws(()=>committedApkForShell(tmp,split,791,{...scope,productHead:'e'.repeat(40)}),/缺同壳号/);
    assert.throws(()=>committedApkForShell(tmp,split,791),/缺同壳号/);

    const ctx = {shipReadRoot:tmp,runId:'next-hot-run',consoleRunId:'fixture-hot-run',inheritedApk:proof,expectedApkReadback:proof};
    const steps = ['assert_oss_apk','publish_ota','upload_fast','verify'].map(id=>({id,status:'ok'}));
    assert.throws(()=>orch.effectReceipt('assert_oss_apk',ctx,['HEAD 200']),/缺本轮/);
    const apkCheck = orch.effectReceipt('assert_oss_apk',ctx,['[OK] 既有 OSS APK 读回 sha256='+sha256+' bytes='+bytes]);
    assert.throws(()=>orch.effectReceipt('verify',ctx,['[OK] latest 腿已上线 rev='+revision]),/摘要读回/);
    const verify = orch.effectReceipt('verify',ctx,['[OK] latest 腿已上线 rev='+revision,
      '[OK] 本轮官方 APK 两路读回 sha256='+sha256+' bytes='+bytes]);
    ctx.effects = {assert_oss_apk:confirmed(apkCheck),publish_ota:confirmed({revision,oss:true}),
      upload_fast:confirmed({revision,packageSha256:'e'.repeat(64)}),verify:confirmed(verify)};
    const result = {ok:true,steps,archiveHead:frozenHead,localRevision:revision};
    const withoutRead = {...ctx,effects:{...ctx.effects,verify:confirmed({...verify,apkSha256:'b'.repeat(64)})}};
    assert.equal(orch.collectReleaseArtifacts(withoutRead,result).apkSha256,'');
    result.artifacts = orch.collectReleaseArtifacts(ctx,result);
    assert.equal(result.artifacts.apkSha256,sha256);
    assert.ok(orch.recordRun(result,steps.map(row=>row.id),null,ctx,out));
    const line = fs.readFileSync(path.join(out,'deploy-runs.jsonl'),'utf8');
    const identity = JSON.parse(line).shipIdentity;
    assert.deepEqual([identity.snapshotHead,identity.apkSha256,identity.otaRevision,identity.nativeRevision,identity.onlineRevision],
      [frozenHead,sha256,revision,revision,revision]);
    put(proofFile,line); put('regression/ship-base.txt',frozenHead+'\n');git('add','--',proofFile);git('commit','-qm','hot run archived');
    const st = {state:'ok',runId:ctx.runId,consoleRunId:ctx.consoleRunId,shipReadHead:frozenHead,steps,effects:ctx.effects,requireInheritedApk:true};
    assert.equal(stateLib.sealTerminalRun(st,tmp).ok,true);
    assert.equal(stateLib.sealTerminalRun({...st,effects:withoutRead.effects},tmp).ok,false);
  } finally {
    if(path.dirname(tmp)===require('node:os').tmpdir())fs.rmSync(tmp,{recursive:true,force:true});
  }
}

function verifyTerminalCustody(snap, release, state) {
  const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
  const ledger = require('../../scripts/lib/tenonrail-machine-ledger.cjs');
  const {gitAt} = require('../../scripts/tenonrail-island-onboard.cjs');
  const base = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-terminal-page-'));
  const root = path.join(base,'main'), tree = path.join(base,'read');
  const rel = 'regression/domains/page-build.json', other = 'content/js/other.js';
  function git(at,...args){const r=gitAt(at,args);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
  function put(at,rel,body){const dest=path.join(at,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,body);}
  const read = (at,rel) => fs.readFileSync(path.join(at,rel),'utf8');
  try {
    put(root,rel,'{"version":1}\n');put(root,other,'old\n');
    git(root,'init','-q','-b','main');git(root,'config','core.hooksPath',path.join(base,'fixture-hooks'));
    git(root,'config','user.name','Terminal proof');git(root,'config','user.email','terminal@example.invalid');
    git(root,'add','--',rel,other);git(root,'commit','-qm','before release');
    const head=git(root,'rev-parse','HEAD'),runId='terminal-proof-1';
    git(root,'worktree','add','--detach','--quiet',tree,head);
    const inherited=snap.pageMeasurement(root,tree,head,runId);
    put(root,other,'foreign preflight work\n');
    assert.deepEqual(release.terminalSelection(root,inherited).picked,[]);
    assert.throws(()=>snap.pageMeasurement(root,tree,'f'.repeat(40),runId));
    const before=read(root,rel),next=JSON.stringify({source_commit:head,build_id:'b'.repeat(64),mirror:{ok:true},c_source:'canonical',dual_product_touched:false},null,2)+'\n';
    put(tree,rel,next);
    assert.throws(()=>snap.pageMeasurement(root,tree,head,runId),/凭据/);
    ledger.record(tree,'apply',rel,{machine:'tenonrail-page-build'});
    const proof=snap.pageMeasurement(root,tree,head,runId);
    put(root,rel,before+' ');
    assert.throws(()=>snap.copyMeasuredPage(root,tree,proof),/其他工作/);
    assert.equal(read(root,rel),before+' ');
    put(root,rel,before);snap.copyMeasuredPage(root,tree,proof);
    assert.deepEqual(release.terminalSelection(root,proof).picked.map(x=>x.path),[rel]);
    assert.throws(()=>release.terminalSelection(root,{...proof,runId:'different-run'}));
    const encoded=Buffer.from(JSON.stringify(proof)).toString('base64url');
    git(root,'add','--',rel);release.verifyTerminalIndex(root,encoded);
    git(root,'add','--',other);assert.throws(()=>release.verifyTerminalIndex(root,encoded));
    git(root,'restore','--staged','--',other);
    put(root,rel,next+' ');git(root,'add','--',rel);put(root,rel,next);
    assert.throws(()=>release.verifyTerminalIndex(root,encoded));
    git(root,'add','--',rel);release.verifyTerminalIndex(root,encoded);
    git(root,'commit','-qm','page','--only','--',rel);
    assert.deepEqual(release.terminalSelection(root,proof).picked,[]);
    assert.equal(git(root,'show','HEAD:'+other),'old');
    assert.equal(read(root,other),'foreign preflight work\n');
    const file=path.join(root,'docs/plan-exec/发布记录/.deploy-state.json');
    const st={state:'ok',isolated:true,workRoot:tree,shipReadHead:head,runId,steps:[],localOutputs:{proof,frozen:tree,why:'fixture interruption'}};
    put(root,path.relative(root,file),JSON.stringify(st));
    // 仅有新锁的旧夹具会掩盖 B/C 漏回写。先证实缺件不能交付，再在同一冻结树中补齐实物。
    const b='mobile/www/app/tenonrail/',c='app/mobile/native/';
    const sha=text=>require('node:crypto').createHash('sha256').update(text).digest('hex');
    const asset=(name,text)=>({path:name,size:Buffer.byteLength(text),hash:sha(text)});
    const html='frozen page', revision='1797055192', build_id='b'.repeat(64);
    const index=JSON.stringify({builder:'tenonrail-page-build',build_id,revision,asset_count:1,files:[asset('index.html',html)]});
    const manifest=JSON.stringify({builder:'publish-mobile-native-ota',build_id,revision,
      file_count:2,files:[asset('index.html',html),asset('asset-index.json',index)],zip_bytes:3,zip_sha256:sha('zip')});
    assert.throws(()=>state.recoverLocalOutputs(st,root),/同轮镜像未成功/);
    assert.equal(JSON.parse(read(root,path.relative(root,file))).localOutputs.proof.page,proof.page);
    put(tree,c+'manifest.json',manifest);put(tree,c+'index.html',html);put(tree,c+'asset-index.json',index);
    put(tree,c+revision+'.zip','zip');put(tree,b+'asset-index.json',index);put(tree,b+'index.html','stale');
    assert.throws(()=>state.recoverLocalOutputs(st,root),/首包/);
    assert.equal(fs.existsSync(path.join(root,b,'index.html')),false);
    put(tree,b+'index.html',html);
    const fail=fs.renameSync;
    try {
      fs.renameSync=(src,dest)=>{
        if(dest===path.join(root,b,'asset-index.json') || dest===path.join(root,b.slice(0,-1))) throw Error('首包安装故障');
        return fail(src,dest);
      };
      assert.throws(()=>state.recoverLocalOutputs(st,root),/首包安装故障/);
    } finally { fs.renameSync=fail; }
    assert.equal(fs.existsSync(path.join(root,c,'manifest.json')),false);
    assert.equal(fs.existsSync(path.join(root,b,'index.html')),false);
    state.recoverLocalOutputs(st,root,()=>{throw Error('已经在 Git 中不能补第二笔');});
    assert.equal(read(root,b+'index.html'),html);
    assert.equal(read(root,c+'index.html'),html);
    assert.equal(read(root,'.page-history/'+build_id+'/b/asset-index.json'),index);
    assert.equal(read(root,'.page-history/'+build_id+'/c/manifest.json'),manifest);
    assert.equal(snap.activateFrozenPage(root,root,tree,build_id),true);
    const page = require('../../scripts/tenonrail-page-build.cjs');
    const registered = path.join(base, 'registered');
    assert.throws(()=>page.checkPair(root,registered,build_id),/首包/);
    put(registered,b+'asset-index.json',index);
    put(registered,b+'index.html',html);
    page.checkPair(root,registered,build_id);
    put(registered,b+'index.html','corrupted');
    assert.throws(()=>page.checkPair(root,registered,build_id),/首包/);
    assert.equal(read(root,b+'index.html'),html);
    put(registered,b+'index.html',html);
    page.checkPair(root,registered,build_id);
    put(root,b+'index.html','changed');
    assert.throws(()=>page.withStage(root,t=>page.archivePage(t,build_id,root)),/首包/);
    assert.equal(read(root,'.page-history/'+build_id+'/b/index.html'),html);
    put(root,b+'index.html',html);
    put(tree,c+revision+'.zip','bad');
    assert.throws(()=>snap.activateFrozenPage(root,root,tree,build_id),/ZIP/);
    assert.equal(read(root,c+revision+'.zip'),'zip');
    assert.equal(read(root,b+'index.html'),html);
    assert.equal(JSON.parse(read(root,path.relative(root,file))).localOutputs,null);
    assert.equal(read(root,other),'foreign preflight work\n');
    assert.notEqual(git(root,'rev-parse','HEAD'),head);
    assert.deepEqual(git(root,'diff','--cached','--name-only'),'');
  } finally {fs.rmSync(base,{recursive:true,force:true});}
}

function run() {
  const results = [];
  function pass(name, ok) {
    results.push({ name: name, ok: !!ok });
  }
  const snap = require(path.join(ROOT, 'scripts/lib/tenonrail-ship-snapshot.cjs'));
  const classifyFailure=require(path.join(ROOT,'scripts/lib/tenonrail-ship-read-snapshot.cjs')).mirrorFailure;
  const oom=classifyFailure({status:134,stderr:'FATAL ERROR: Allocation failed - JavaScript heap out of memory\n14: 00007FFD31342651\n13: 00007FFD2FD97034'});
  const refused=classifyFailure({status:1,stdout:"[FAIL] EPERM: index.html\nend"});
  pass('建树保留首条有效失败，遇明确资源耗尽只复验页面，权限和任意地址栈不能冒充内存故障',
    oom.resource && oom.why.includes('Allocation failed') && !refused.resource && refused.why.includes('index.html')
    && !classifyFailure({status:1,stderr:'14: 00007FFD31342651\n13: 00007FFD2FD97034'}).resource);
  const ready = require(path.join(ROOT, 'scripts/tenonrail-ship-ready.cjs'));
  const tmpState = path.join(ROOT, '.tmp-ship-snapshot-state-miss.json');
  try { fs.unlinkSync(tmpState); } catch (e) { /* 无则跳过 */ }
  pass('judgeWindowHead 无账时 skip', snap.judgeWindowHead({ stateFile: tmpState }).skip === true);
  pass('cleanFresh 红报告永鲜假', ready.cleanFresh('aaa', 'aaa', ['x']) === false);
  pass('cleanFresh 同 HEAD 且零 fail', ready.cleanFresh('deadbeef', 'deadbeef', []) === true);
  const pb = path.join(ROOT, 'regression/domains/page-build.json');
  pass('page-build.json 存在', fs.existsSync(pb));
  if (fs.existsSync(pb)) {
    const j = JSON.parse(fs.readFileSync(pb, 'utf8'));
    pass('page-build 有 build_id', typeof j.build_id === 'string' && j.build_id.length >= 8);
    pass('page-build 有 source_commit', typeof j.source_commit === 'string' && j.source_commit.length >= 7);
  }
  /* ship-base.txt 当前随机器仓记录；只有线上验收通过才推进基准。 */
  const orch = read('scripts/deploy-orchestrator.cjs');
  pass('ship-base 由 writeShipBase 在发版及线上验收成功后推进',
    orch.indexOf('function writeShipBase') > 0
    && orch.indexOf("regression', 'ship-base.txt'") > 0
    && /step\.id === 'verify' && step\.status === 'ok'/.test(orch.slice(orch.indexOf('function writeShipBase'))));
  /* 2026-11-22 防红：发版链自己的收口提交必须带 TENONRAIL_DEPLOY_COMMIT_DURING_SHIP=1，
     否则被 tenonrail-deploy-commit-guard 的「发版互斥」拦（发版跑着 + 碰 regression/ ⇒ 拒提交），
     变成「preflight 的收口被自己拦」，每轮白卡一条。 */
  const relCommit = read('scripts/tenonrail-release-commit.cjs');
  pass('发版收口提交带 TENONRAIL_DEPLOY_COMMIT_DURING_SHIP=1（过自己的发版互斥）',
    /TENONRAIL_DEPLOY_COMMIT_DURING_SHIP:\s*'1'/.test(relCommit));
  // 绑定关系属于产品提交，下面把真实读取入口与双仓冻结放在同一项验证。
  pass('发版只读快照库', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-ship-read-snapshot.cjs')));
  pass('repo-root 认 TENONRAIL_SHIP_READ_ROOT', read('regression/lib/repo-root.cjs').indexOf('TENONRAIL_SHIP_READ_ROOT') > 0);
  const rr = require(path.join(ROOT, 'regression/lib/repo-root.cjs'));
  const os = require('os');
  const sand = path.join(os.tmpdir(), 'tenonrail-sandbox-root-probe');
  pass('临时夹具不跟发版快照走', rr.rootFor(sand, { TENONRAIL_SHIP_READ_ROOT: ROOT }) === path.resolve(sand));
  pass('主树仍读快照', rr.rootFor(ROOT, { TENONRAIL_SHIP_READ_ROOT: ROOT }) === path.resolve(ROOT));
  pass('全量体检不继承快照变量', read('scripts/tenonrail-ci-clean-smoke.cjs').indexOf('delete childEnv.TENONRAIL_SHIP_READ_ROOT') > 0);
  /* 2026-11-21 夜：主树收口/五检也必须剥——复核在主树跑、断言读快照树，docs-fallback 的 log=[]
     与 queue-state 的 Q67/Q68 就是这两处漏剥。防回潮：删了任一条即红。 */
  pass('收口不继承快照变量', read('scripts/tenonrail-deploy-preflight.cjs').indexOf('delete process.env.TENONRAIL_SHIP_READ_ROOT') > 0);
  /* 2026-11-27 只读体检 P1：建树失败不许静默降级读主工作树（手册§7.5）。
     隔离默认开时失败即停链；只有显式 TENONRAIL_DEPLOY_ISOLATED=0 才降级。 */
  const orchSrc = read('scripts/deploy-orchestrator.cjs');
  pass('建树失败在隔离模式下停链（不退回主树体检）',
    /if \(ISOLATED_MODE\) \{[\s\S]{0,300}?发版只读快照建树失败，停链[\s\S]{0,120}?throw new Error/.test(orchSrc)
    && /ISOLATED_MODE = String\(process\.env\.TENONRAIL_DEPLOY_ISOLATED \|\| '1'\) !== '0'/.test(orchSrc));
  const mutantSnap = orchSrc.replace('if (ISOLATED_MODE) {', 'if (false) {');
  pass('变异自证：摘掉隔离停链后断言翻假',
    /if \(ISOLATED_MODE\)/.test(orchSrc) && !/if \(ISOLATED_MODE\)/.test(mutantSnap));
  const repair = require(path.join(ROOT, 'scripts/lib/tenonrail-red-repair-machine.cjs'));
  pass('套件红能点出名', repair.suiteNames('套件红：docs-fallback-audit').indexOf('docs-fallback-audit') >= 0
    && repair.suiteNames('[regression] suite FAIL: queue-state').indexOf('queue-state') >= 0);
  const failedPreflight = read('scripts/tenonrail-deploy-preflight.cjs');
  pass('预检保留当前红因，发版失败终态交进化机，一次收齐后处理',
    !/tryMachineRedRepair|_修红器-当场红/.test(failedPreflight)
    && /reportCleanReds\(light\)/.test(failedPreflight)
    && /dispatchFailedRound\(st\)/.test(read('scripts/tenonrail-release-auto.cjs')));
  pass('编排器建快照', read('scripts/deploy-orchestrator.cjs').indexOf('ensureShipReadSnapshot') > 0);
  /* 2026-11-30 主人令翻向：快照钉在发版开始的一瞬间（preflight 开头），不再收口后重钉。
     11-21 的"收口后重钉"前提（升号具体号是判据输入）已作废——判据语义化后不读具体版本号。
     正锁：①循环前无条件钉（无 preflightFirst 跳过）；②没有 preflight 后的 force 重钉。 */
  pass('发版开头就钉快照（无 preflight 跳过；无收口后重钉）',
    orchSrc.indexOf('ensureShipReadSnapshot(ctx, headNow, o.resumeOf || null)') > 0
    && orchSrc.indexOf('if (!preflightFirst)') < 0
    && orchSrc.indexOf("ensureShipReadSnapshot(ctx, h2 || headNow, null, { force: true })") < 0);
  /* 2026-12-01 P0-4：worktree 共享 git 历史——判据/归档若读链末主树 HEAD，
     发版期间主树并行提交会把"没发出的内容"算成已发（时钟假红+归档版本记错）。
     正锁：①时钟判据查到快照SHA为止；②归档/ship-base 取快照SHA。 */
  pass('P0-4 时钟判据只查到快照SHA（主树并行提交不进本轮判据）',
    read('scripts/tenonrail-virus-clock.cjs').indexOf('TENONRAIL_SHIP_SNAP_HEAD') > 0
    && read('scripts/tenonrail-deploy-preflight.cjs').indexOf('TENONRAIL_SHIP_SNAP_HEAD: SNAP_ENV.head') > 0);
  pass('P0-4 归档与ship-base取快照SHA（不用链末主树HEAD）',
    orchSrc.indexOf('result.head = snapHead || chainHead') > 0
    && orchSrc.indexOf('result.archiveHead = result.head') > 0
    && orchSrc.indexOf('result.archiveHead || result.head') > 0);
  /* 2026-12-01 P0-4 硬伤：旧判据只查源码字段名——recordRun没收到ctx、身份段被catch吞，
     字段从不落盘，判据照样绿（临窗用隔离夹具复现）。改成跑真实 recordRun + 隔离账夹具，
     验**写出的记录**真有身份字段，不验源码有没有字符串。 */
  pass('P0-4 运行记录身份真实落盘（隔离夹具验写出的记录，不查源码字段名）', (function () {
    try {
      const os = require('os');
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shipid-'));
      const wt = path.join(tmp, 'snapshot');
      fs.mkdirSync(path.join(wt, 'dist'), { recursive: true });
      const crypto = require('crypto');
      const apkBody = 'fake-apk-body-' + Date.now();
      const sha = crypto.createHash('sha256').update(Buffer.from(apkBody)).digest('hex');  /* 旁车=真字节sha */
      fs.writeFileSync(path.join(wt, 'dist', 'app-release.apk.sha256'), sha + '  app-release.apk\n', 'utf8');
      fs.writeFileSync(path.join(wt, 'dist', 'app-release.apk'), apkBody, 'utf8');
      const orch = require(path.join(ROOT, 'scripts/deploy-orchestrator.cjs'));
      const okSteps = [{ id: 'apk_build', status: 'ok', ms: 1 }];
      /* 生产日志真实格式（临窗反例）：本地zip=549 先出现，服务端解包=550 后出现（权威）；
         线上校验打 rev=551（不是 revision=）。 */
      const ctx = {
        runStart: Date.now(), shipReadHead: '6581f35da6a2', shipReadRoot: wt,
        logLines: [
          'zip native revision=1796055549',
          '[tenonrail] unpack ok files=12 revision=1796055550 package_sha256=' + 'a'.repeat(64),
          'ota_revision=1796055549',
          '[OK] latest 腿已上线 rev=1796055551',
        ],
      };
      const { effectReceipt } = orch;
      const unpack = effectReceipt('upload_fast', ctx, ctx.logLines);
      const verify = effectReceipt('verify', ctx, ctx.logLines);
      const guarded = (step, lines) => {
        try { effectReceipt(step, ctx, lines); return false; }
        catch (_) { return true; }
      };
      if (unpack.revision !== '1796055550' || unpack.packageSha256 !== 'a'.repeat(64) || verify.revision !== '1796055551'
        || !guarded('upload_fast', ['unpack ok files=12 revision=1796055550'])
        || !guarded('upload_fast', ['zip native revision=1796055549'])
        || !guarded('verify', ['本地构建号=1796055549'])) return false;
      ctx.effects = {
        publish_ota: { phase: 'confirmed', receipt: { revision: '1796055549', oss: true } },
        upload_fast: { phase: 'confirmed', receipt: unpack },
        verify: { phase: 'confirmed', receipt: verify },
      };
      /* 反例三：只有旁车、没有 APK 本体/打包成功记录 → 不收；补上本体+成功记录 → 收真实值 */
      const noBuild = orch.collectReleaseArtifacts(ctx, { steps: [] });
      if (noBuild.apkSha256 !== '') return false;
      const arts = orch.collectReleaseArtifacts(ctx, { steps: okSteps });
      if (arts.apkSha256 !== sha) return false;
      /* 反例一/二：服务端解包(550) 压过 本地zip(549)；线上 rev=551 要采到 */
      if (arts.nativeRevision !== '1796055550') return false;
      if (arts.onlineRevision !== '1796055551') return false;
      if (arts.otaRevision !== '1796055549') return false;
      /* 缺证反例一：无解包回执（只有本地zip号）→ 服务端版本必须 pending，不许拿本地号顶替 */
      const noUnpack = orch.collectReleaseArtifacts({
        shipReadRoot: wt, logLines: ['zip native revision=1796055549', 'ota_revision=1796055549'],
      }, { steps: okSteps });
      if (noUnpack.nativeRevision !== '') return false;
      /* 缺证反例二：旁车sha与APK字节不符（旧旁车/串轮）→ 摘要不收 */
      fs.writeFileSync(path.join(wt, 'dist', 'app-release.apk.sha256'), 'b'.repeat(64) + '  app-release.apk\n', 'utf8');
      const mismatch = orch.collectReleaseArtifacts(ctx, { steps: okSteps });
      if (mismatch.apkSha256 !== '') return false;
      fs.writeFileSync(path.join(wt, 'dist', 'app-release.apk.sha256'), sha + '  app-release.apk\n', 'utf8');  /* 还原 */
      const baseFile = path.join(tmp, 'ship-base-fixture.txt');
      fs.writeFileSync(baseFile, 'prior\n');
      fs.chmodSync(baseFile, 0o444);
      const verifySteps = [{ id: 'verify', status: 'ok' }];
      let missingArchiveRejected = false;
      try { orch.writeShipBase({ ok: true, steps: verifySteps, head: 'live' }, null, { file: baseFile }); }
      catch (_) { missingArchiveRejected = fs.readFileSync(baseFile, 'utf8') === 'prior\n'; }
      if (!missingArchiveRejected || !orch.writeShipBase({ ok: true, steps: verifySteps,
        archiveHead: 'a'.repeat(40), head: 'b'.repeat(40) }, null, { file: baseFile })
        || fs.readFileSync(baseFile, 'utf8').trim() !== 'a'.repeat(40) || (fs.statSync(baseFile).mode & 0o200)) return false;
      fs.chmodSync(baseFile, 0o644);
      fs.rmSync(wt, { recursive: true, force: true });   /* 模拟拆快照 */
      const res = {
        ok: true, head: 'e3d5fb8c7', archiveHead: '6581f35da6a2', liveHeadAtEnd: 'e3d5fb8c7',
        localRevision: '1796055549', artifacts: arts, steps: okSteps, stdoutFile: 'fixture.log',
      };
      orch.recordRun(res, ['qa_local'], null, ctx, tmp);
      const rows = fs.readFileSync(path.join(tmp, 'deploy-runs.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse);
      const id = rows[rows.length - 1].shipIdentity;
      return !!id && id.snapshotHead === '6581f35da6a2' && id.liveHeadAtEnd === 'e3d5fb8c7'
        && id.revision === '1796055549' && id.otaRevision === '1796055549'
        && id.nativeRevision === '1796055550' && id.onlineRevision === '1796055551'
        && id.apkSha256 === sha && id.source === 'shipped-products + phase-receipts' && !id.error;
    } catch (e) { return false; }
  })());
  /* 2026-12-01 主人令：跑完记齐红再修，不首个失败就停；写外部步骤遇红跳过，不推未验产物。 */
  pass('失败不中途break+写外部步骤遇红跳过（跑完记齐红）', (function () {
    const src = read('scripts/deploy-orchestrator.cjs');
    return src.indexOf('hadError = true;') > 0
      && src.indexOf("EXTERNAL_STEPS = ['apk_build', 'apk_upload'") > 0
      && src.indexOf('if (cancelled || (hadError && EXTERNAL_STEPS.includes(step.id)))') > 0
      && src.indexOf('releaseCancelled(ctx.consoleRunId)') > 0
      && src.indexOf("status: 'skipped'") > 0;
  })());
  /* 隔离发版：整条链的执行根切到快照树，打包/上传读快照；主树改动只进下一轮。 */
  pass('隔离模式默认开', read('scripts/deploy-orchestrator.cjs').indexOf('TENONRAIL_DEPLOY_ISOLATED') > 0);
  pass('隔离执行根切到快照', read('scripts/deploy-orchestrator.cjs').indexOf('ctx.workRoot = ctx.shipReadRoot') > 0);
  try {
    proveInheritedApkArchive();
    pass('热更首轮真实归档五值，错壳、不同旧包和缺线上摘要均拒绝混账',true);
  } catch (error) { pass('热更继承 APK 实物及点名入库：'+error.message,false); }
  const frozenOutput = require('../../scripts/lib/tenonrail-ship-read-snapshot.cjs');
  const homeKey = 'TENONRAIL_PROJECT_HOME';
  const previousHome = process.env[homeKey];
  const freezer = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-entry-freeze-'));
  try {
    const repo=path.join(freezer,'project'), live=path.join(freezer,'machine'), out=path.join(freezer,'read');
    for (const dir of [live,repo,out]) fs.mkdirSync(dir);
    const git = (cwd,...args) => require('node:child_process').execFileSync('git',args,{
      cwd,encoding:'utf8',windowsHide:true,env:require('../../scripts/lib/tenonrail-project-git.cjs').gitTargetEnv()
    }).trim();
    git(live,'init','-q');
    git(repo,'init','-q');
    const record='docs/参考/旧盘点.md',shared='docs/共同手册.md',behavior='docs/鲁班锁-行为表.md';
    for (const root of [live,repo,out]) fs.mkdirSync(path.join(root,'docs/参考'),{recursive:true});
    fs.writeFileSync(path.join(repo,record),'product pinned');
    fs.writeFileSync(path.join(repo,shared),'obsolete product manual');
    fs.writeFileSync(path.join(live,record),'ignored old copy');
    fs.writeFileSync(path.join(live,shared),'machine pinned');
    fs.writeFileSync(path.join(out,shared),'machine pinned');
    for (const root of [live,out]) fs.writeFileSync(path.join(root,behavior),'obsolete behavior');
    fs.writeFileSync(path.join(repo,behavior),'behavior locked');
    git(live,'add','--',shared,behavior);
    git(live,'-c','user.email=fixture@example.invalid','-c','user.name=Fixture','commit','-qm','machine owner');
    const binding = 'docs/wip/_claims-pair.json';
    const samplePlan = 'docs/wip/_drafts/frozen.md';
    fs.mkdirSync(path.join(repo,'docs/wip'), {recursive:true});
    const saveBinding = name => fs.writeFileSync(path.join(repo,binding), JSON.stringify({[samplePlan]:name}));
    saveBinding('docs/wip/_claims-original.md');
    git(repo,'add','--',shared,record,behavior,binding);
    const log=path.join(repo,'changelog.json');
    fs.writeFileSync(log,'["locked"]');
    fs.writeFileSync(path.join(repo,'unrelated.txt'),'local');
    git(repo,'add','--','changelog.json','unrelated.txt');
    git(repo,'-c','user.email=fixture@example.invalid','-c','user.name=Fixture','commit','-qm','frozen');
    const productHead=git(repo,'rev-parse','HEAD');
    // 双仓归属用真实索引和冲突文件实测，不要求用户仓中存在某个历史文件。
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,live,['regression/lib/product-root.cjs']);
    const registry=path.join(freezer,'registry.json');
    fs.writeFileSync(registry,JSON.stringify({projects:[{project:'scope-fixture',takenOver:true,projectHome:repo}]}));
    const envBefore={TENONRAIL_PROJECT:process.env.TENONRAIL_PROJECT,TENONRAIL_PROJECTS_FILE:process.env.TENONRAIL_PROJECTS_FILE};
    try {
      process.env[homeKey]=repo;
      process.env.TENONRAIL_PROJECT='scope-fixture';
      process.env.TENONRAIL_PROJECTS_FILE=registry;
      fs.mkdirSync(path.join(live,'mobile'),{recursive:true});
      fs.writeFileSync(path.join(live,'mobile/package.json'),'{}');
      const resolver=require(path.join(live,'regression/lib/product-root.cjs')).baseFor;
      pass('机器根存在同名 mobile 副本时，产品读口仍指登记项目',
        !path.relative(resolver(live,'mobile/package.json'),repo));
      pass('机器残件不能占有产品档案，双方跟踪的机器手册留在机器仓',
        !path.relative(resolver(live,record),repo) && !path.relative(resolver(live,behavior),repo)
          && !path.relative(resolver(live,shared),live));
    } finally {
      for (const [k,v] of Object.entries(envBefore)) {
        if (v===undefined) delete process.env[k]; else process.env[k]=v;
      }
    }
    fs.writeFileSync(log,'["later"]');
    process.env[homeKey]=repo;
    fs.writeFileSync(path.join(repo,record),'later product');
    fs.writeFileSync(path.join(repo,behavior),'later behavior');
    saveBinding('docs/wip/_claims-after.md');
    git(repo,'add','--',record,behavior,binding);
    git(repo,'-c','user.email=fixture@example.invalid','-c','user.name=Fixture','commit','-qm','later product');
    const result=frozenOutput.mergeProductTree(live,out,productHead);
    frozenOutput.seedUntrackedDocs(live,out);
    const resolvePair = require('../../scripts/lib/tenonrail-supervisor-round.cjs').resolveClaimsForPlan;
    pass('claims-pair 存在并按冻结提交解析，拒绝读入未来绑定',
      result.ok && fs.existsSync(path.join(out,binding))
      && resolvePair(samplePlan,path.join(out,'docs/wip')) === 'docs/wip/_claims-original.md'
      && resolvePair(samplePlan,path.join(repo,'docs/wip')) === 'docs/wip/_claims-after.md');
    pass('文档按双仓提交归属，机器残件、重复手册和产品未来提交不得覆盖冻结原件',
      result.ok && fs.readFileSync(path.join(out,record),'utf8')==='product pinned'
      && fs.readFileSync(path.join(out,shared),'utf8')==='machine pinned');
    pass('两仓都有行为表时以冻结产品提交为准，不留机器旧表，不混未来版本',
      result.ok && fs.readFileSync(path.join(out,behavior),'utf8')==='behavior locked'
      && fs.readFileSync(path.join(live,behavior),'utf8')==='obsolete behavior');
    pass('更新日志按冻结产品提交取原件，不带未提交变更及无关根文件',
      result.ok && result.merged && result.productHead===productHead
      && fs.readFileSync(path.join(out,'changelog.json'),'utf8')==='["locked"]'
      && !fs.existsSync(path.join(out,'unrelated.txt')));
  } finally {
    if (previousHome === undefined) delete process.env[homeKey]; else process.env[homeKey]=previousHome;
    fs.rmSync(freezer,{recursive:true,force:true});
  }
  const release = require('../../scripts/tenonrail-release-commit.cjs');
  const state = require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const seedFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-doc-seed-'));
  try {
    const live = path.join(seedFixture, 'live');
    const frozen = path.join(seedFixture, 'frozen');
    const rel = path.relative(ROOT, state.FILE);
    const liveState = path.join(live, rel);
    fs.mkdirSync(path.dirname(liveState), {recursive:true});
    fs.writeFileSync(liveState, JSON.stringify({state:'running', runId:'fixture'}));
    fs.writeFileSync(liveState + '.temp', 'next state');
    fs.writeFileSync(path.join(live,'docs','fixture.md'), '判据输入');
    frozenOutput.seedUntrackedDocs(live, frozen);
    pass('冻结树收判据文档，主仓正在运行的发版状态和暂存状态留在主仓',
      fs.readFileSync(path.join(frozen,'docs','fixture.md'),'utf8') === '判据输入'
      && !fs.existsSync(path.join(frozen,rel)) && !fs.existsSync(path.join(frozen,rel+'.temp'))
      && fs.existsSync(liveState));
  } finally { fs.rmSync(seedFixture, {recursive:true, force:true}); }
  try {
    verifyTerminalCustody(frozenOutput, release, state);
    pass('终态仅归档本轮页面实物，保留其他改动；中断可续验', true);
  } catch (error) { pass('终态点名及归档恢复：' + error.message, false); }
  const runner = read('scripts/deploy-orchestrator.cjs');
  pass('正常发版携同轮冻结凭据回写，并由正常与恢复共有的点名入口入库',
    /syncBack\(repoRoot,ctx\.shipReadRoot,undefined,terminal\)/.test(runner) &&
    runner.includes('commitTerminal(repoRoot, result.terminalOutputs'));
  {
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-report-owner-'));
    try {
      const live=path.join(tmp,'live'), frozen=path.join(tmp,'frozen');
      const put=(root,rel,text)=>{const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
      const reports=['ci-clean-smoke.json','ci-clean-smoke.snapshot.json','ci-clean-smoke.snapshot.ship.json','ci-clean-smoke.snapshot.hygiene.json']
        .map(name=>'regression/manifests/'+name);
      for(const rel of reports) { put(live,rel,'current '+rel); put(frozen,rel,'old '+rel); }
      const native='app/mobile/native/manifest.json'; put(frozen,native,'new native');
      const pack='dist/tenonrail-native-deploy.zip', skill='dist/tenonrail-package-fixture.cjs';
      const pointer='dist/.deploy-out-root', staging='dist/tenonrail-native-deploy/deploy-manifest.json';
      put(live,skill,'approved installed package');
      put(frozen,skill,'fixture package must not copy');
      put(frozen,pointer,'unavailable frozen directory');
      put(frozen,staging,'unarchived staging tree');
      put(frozen,pack,'verified published archive');
      fs.chmodSync(path.join(live,skill),0o444);
      const back=require(path.join(ROOT,'scripts/lib/tenonrail-ship-read-snapshot.cjs')).syncBack(live,frozen);
      const archive = fs.readFileSync(path.join(live,pack),'utf8');
      pass('dist 只回写发版实物，保留只读 Skill 包，快照临时指针和打包树不进主仓',
        back.includes('dist') && archive==='verified published archive'
        && fs.readFileSync(path.join(live,skill),'utf8')==='approved installed package'
        && !fs.existsSync(path.join(live,pointer)) && !fs.existsSync(path.join(live,staging)));
      fs.chmodSync(path.join(live,skill),0o644);
      pass('快照带有旧体检报告也不能覆盖主仓，实际 native 产物正常回写',
        reports.every(rel=>fs.readFileSync(path.join(live,rel),'utf8')==='current '+rel && !back.includes(rel))
        && fs.readFileSync(path.join(live,native),'utf8')==='new native' && back.includes('app/mobile/native'));
    } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
  }
  pass('快照链主机依赖（local.properties／signing／keystore）',
    read('scripts/lib/tenonrail-ship-read-snapshot.cjs').indexOf('signing.properties') > 0
    && read('scripts/lib/tenonrail-ship-read-snapshot.cjs').indexOf('keystoreRels') > 0);
  {
    const readySource = read('scripts/tenonrail-ship-ready.cjs');
    const frozen = {
      TENONRAIL_SHIP_READ_ROOT: 'frozen', TENONRAIL_SHIP_SNAPSHOT_ISO: '1', TENONRAIL_SHIP_READ_HEAD: 'f'.repeat(40),
      TENONRAIL_SHIP_READ_PRODUCT_HEAD: 'a'.repeat(40), TENONRAIL_SHIP_READ_GENERATED_SHA: 'b'.repeat(64),
    };
    const preflight = path.join(ROOT,'scripts/tenonrail-deploy-preflight.cjs');
    const loading=require('node:child_process').spawnSync(process.execPath,['-e',
      'const keys=JSON.parse(process.argv[2]);require(process.argv[1]);'+
      'if(!Object.entries(keys).every(([k,v])=>process.env[k]===v))process.exitCode=8;',
      preflight,JSON.stringify(frozen)],{cwd:ROOT,env:{...process.env,...frozen},encoding:'utf8',windowsHide:true});
    pass('导入收口模块不改变调用方五个冻结字段',loading.status===0,loading.stderr?.slice(0,140));
    const env = {...frozen, PROJECT_FIXTURE: 'allowed'};
    let child;
    const moduleUnderTest = {exports:{}};
    require('node:vm').runInNewContext(readySource, {
      module:moduleUnderTest, process:{env}, __dirname:path.join(ROOT,'scripts'),
      require(name) {
        if (name==='child_process') return {spawnSync(cmd,args,opts) {
          if (cmd==='git') return {
            status:0,
            stdout: args.includes('--git-common-dir') ? path.join(ROOT,'.git') : frozen.TENONRAIL_SHIP_READ_HEAD,
          };
          child = opts.env;
          return {status:0};
        }};
        if (name==='fs') return {readFileSync(file) {
          return JSON.stringify(file.endsWith('ci-subset.json') ? {total:1,incloud:['one'],localOnly:[]}
            : {head:frozen.TENONRAIL_SHIP_READ_HEAD,total:1,ran:1,fail:[]});
        }};
        if (name==='./lib/tenonrail-deploy-state.cjs') return {readState:()=>({
          shipReadHead:frozen.TENONRAIL_SHIP_READ_HEAD,steps:[{id:'qa_local',status:'ok'}],
        })};
        if (name==='./lib/tenonrail-console-gate.cjs') return {cleanChildEnv:()=>({})};
        if (name==='./lib/tenonrail-suite-count-lib.cjs') return {counts:()=>({}),readSub:()=>({})};
        if (name==='./lib/tenonrail-machine-books.cjs') return {};
        return require(name);
      },
    });
    const helpers = moduleUnderTest.exports;
    const reused = helpers.cleanOnly();
    pass('APK 复用质量凭据后仍持有原冻结双树', reused.fresh && reused.reportHead===frozen.TENONRAIL_SHIP_READ_HEAD
      && Object.entries(frozen).every(([key,value])=>env[key]===value));
    helpers.collect();
    pass('五检只为自己的复核子进程清理读树参数', child?.PROJECT_FIXTURE==='allowed'
      && Object.keys(frozen).every(key=>!(key in child))
      && Object.entries(frozen).every(([key,value])=>env[key]===value));
  }
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-mirror-origin-'));
  try {
    const registeredRoot = path.join(fixtureRoot, 'registered-project');
    fs.mkdirSync(registeredRoot);
    const fixtureBuilder = path.join(fixtureRoot, 'scripts', 'tenonrail-page-build.cjs');
    const mirror = path.join(fixtureRoot, 'mobile', 'www', 'index.html');
    const { buildSnapshotMirror: build, captureSeedFiles } = require(path.join(ROOT, 'scripts/lib/tenonrail-ship-read-snapshot.cjs'));
    fs.mkdirSync(path.dirname(fixtureBuilder), { recursive: true });
    fs.mkdirSync(path.dirname(mirror), { recursive: true });
    fs.writeFileSync(mirror, 'tracked index');
    fs.writeFileSync(fixtureBuilder, "console.error('[FAIL] fixture stopped during activation'); process.exitCode = 1;");
    const failed = build(registeredRoot, fixtureRoot);
    pass('页面构建退码为红时，已有入口文件不能充作快照成功', !failed.ok
      && failed.why.includes('fixture stopped during activation') && fs.readFileSync(mirror, 'utf8') === 'tracked index');
    fs.writeFileSync(fixtureBuilder, [
      "const assert = require('node:assert/strict');",
      'assert.equal(process.env.TENONRAIL_MAIN_ROOT, ' + JSON.stringify(registeredRoot) + ');',
      'assert.equal(process.cwd().toLowerCase(), ' + JSON.stringify(fixtureRoot.toLowerCase()) + ');',
      "require('fs').writeFileSync('mobile/www/index.html', 'from frozen source');",
    ].join('\n'));
    pass('新建快照采用冻结树构建器实际写出的镜像', build(registeredRoot, fixtureRoot).ok
      && fs.readFileSync(mirror, 'utf8') === 'from frozen source');
    fs.writeFileSync(fixtureBuilder, "if (process.argv[2] === '--check-mirror') process.exitCode = 1");
    pass('旧快照复用先执行页面校验，待恢复镜像不能入链', !build(registeredRoot, fixtureRoot, '--check-mirror').ok);
    const assetRoot = path.join(fixtureRoot, 'mobile', 'android', 'app', 'src', 'main', 'assets');
    const initial = path.join(assetRoot, 'preexisting.ttf');
    fs.mkdirSync(assetRoot, { recursive: true });
    fs.writeFileSync(initial, 'before');
    const oldStart = process.env.TENONRAIL_RELEASE_T0;
    try {
      delete process.env.TENONRAIL_RELEASE_T0;
      const project=path.join(fixtureRoot,'registered');
      const rel=path.relative(fixtureRoot,initial);
      fs.mkdirSync(path.dirname(path.join(project,rel)),{recursive:true});
      fs.writeFileSync(path.join(project,rel),'registered product bytes');
      const {linkHostDeps}=require(path.join(ROOT,'scripts/lib/tenonrail-ship-read-snapshot.cjs'));
      const probe=path.join(project,'mobile','android','signing.properties');
      fs.writeFileSync(probe,'fixture=true\n');
      const onlyQA=path.join(fixtureRoot,'quality-worktree');fs.mkdirSync(onlyQA);
      linkHostDeps(fixtureRoot,onlyQA,project,true);
      pass('隔离修复与质检不复制签名配置',!fs.existsSync(path.join(onlyQA,'mobile','android','signing.properties')));
      const owned=captureSeedFiles(fixtureRoot,project);
      pass('拆仓后同名 Android 宿主资源只取登记产品，机器旧副本不得混入',
        owned.get(rel)?.toString()==='registered product bytes');
      const captured = captureSeedFiles(fixtureRoot);
      fs.writeFileSync(initial, 'after');
      fs.writeFileSync(path.join(assetRoot, 'new.ttf'), 'later');
      pass('宿主资源读数保留启动时字节，次生新资源不进已采集输入', captured.size === 1
        && [...captured.values()][0].toString() === 'before');
      process.env.TENONRAIL_RELEASE_T0 = '1000';
      let refused = false;
      try { captureSeedFiles(fixtureRoot); }
      catch (error) { refused = /发版开始后 Android 宿主资源变更/.test(error.message); }
      pass('晚于发版启动的宿主字节拒收', refused);
    } finally {
      if (oldStart === undefined) delete process.env.TENONRAIL_RELEASE_T0;
      else process.env.TENONRAIL_RELEASE_T0 = oldStart;
    }
  } finally { fs.rmSync(fixtureRoot, { recursive: true, force: true }); }
  pass('实发运行账仅追加同轮五值回执，保留外来改动，漏交可续且复跑幂等',
    proveRunArchive(require('../../scripts/lib/tenonrail-deploy-state.cjs').sealTerminalRun,
      require('../../scripts/lib/tenonrail-deploy-state.cjs').sealFailedRuns));
  const ok = results.every(function (r) { return r.ok; });
  const lines = results.map(function (r) { return (r.ok ? '[OK] ' : '[FAIL] ') + r.name; });
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/ship-snapshot', run: run, proveRunArchive };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
