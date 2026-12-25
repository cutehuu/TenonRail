'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 发版守护自修与交付验收：仅根据本轮原因修明确的机器项，动作退出码和改动完整才提交（判据锻造机生成；等级 4）
 * 契约：发版守护自修与交付验收：仅根据本轮原因修明确的机器项，动作退出码和改动完整才提交
 */
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

// Exercise the actual production branch, including continue/die. Never
// rewrite the live source. Mutations run against the same inputs in memory.
function runReleaseBranch(source, st, seal, repair, diagnose, repeated=false) {
  const start=source.indexOf('const failedArchive=deployState.sealFailedRuns(st);');
  const stop='die(st, healed, handoff.why);';
  const end=source.indexOf(stop,start);
  if (start<0 || end<start || source.lastIndexOf(stop)!==end) throw Error('发版失败分支边界已变化，请重新核实');
  const calls=[];
  let result,stopped=false;
  const track=(key,fn)=>value=>{
    if (value!==st) throw Error('发版失败分支未使用原轮');
    calls.push(key);
    return result=fn(value);
  };
  const retry=require('node:vm').runInNewContext(
    '(function(){let retryProof;for(let i=0;i<1;i++){'+source.slice(start,end+stop.length)+'\n}return retryProof;})()',{
      st,repeated,deployState:{sealFailedRuns:track('archive',seal)},repairOwnRound:track('evolution',repair),
      require:name=>{
        if(name!=='./tenonrail-evolution-rhythm.cjs')throw Error('未知的发版分支依赖 '+name);
        return {dispatchFailedRound:track('diagnose',diagnose)};
      },
      log(){},die(){stopped=true;}
    });
  return {calls,result,stopped,retry};
}

function unplugProducer(source) {
  const target='repairOwnRound(st)';
  if (source.split(target).length!==2) throw Error('不能唯一定位发版交接，禁止空变异');
  return source.replace(target,"require('./tenonrail-evolution-rhythm.cjs').dispatchFailedRound(st)");
}

// Expensive integration profile. Exercise the actual repair worker and writer with
// separate throwaway repositories. No upload, online credential, user key or live receipt.
async function producerTrial() {
  const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
  const machine=fs.realpathSync(process.cwd()),base=path.dirname(machine),product=path.join(base,'product');
  assert.equal(path.basename(machine),'machine');
  assert.match(path.basename(base),/^tr-producer-[\da-z]+$/i);
  assert.equal(fs.realpathSync(process.env.TENONRAIL_CONSOLE_KEY_FILE),path.join(base,'test.key'));
  const paths=require('./scripts/lib/tenonrail-paths.cjs');
  assert.equal(fs.realpathSync(paths.projectHome()),product);
  const git=(cwd,...args)=>cp.execFileSync('git',args,{cwd,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  for(const home of [machine,product]) {
    assert.equal(fs.realpathSync(git(home,'rev-parse','--show-toplevel')),home);
    assert.equal(git(home,'remote'),'');
  }
  const file=rel=>path.join(machine,rel);
  const trial=process.env.TENONRAIL_TEST_ISOLATED_PROFILE;
  const delayedReceipt=trial==='supervised-receipt';
  // 仅在已核对的两个临时克隆中回放。保留现版总检，两个版本的原文锁都必须被识别。
  const productTrial=trial==='product-successor', hearts=trial==='heart-successor';
  const archiveTrial=trial==='archive-successor', watchTrial=trial==='watch-successor', recoveredSources=[];
  const copyTrial=trial==='apk-copy-replay',apkTrial=copyTrial || trial==='apk-mirror-replay';
  const broken=copyTrial?'d49be8768b83da7ff0fd1fc810c490a0b2f4304f':'69ee49eaa34d99d29f1b6d61ae25ecb871c1e6f1';
  const archiveSuite='content-version-lists-js-sync-b967f0-heart';
  const replay=productTrial?'50d2df4e5c1074aa7079f365e99354488018b732':'3c7eea03d8fc7a5780e6560a76c72ad9c4a97085';
  const plan=productTrial?'docs/wip/_drafts/修复-content-js-tenonrailCoverLocal-js-为你推荐及-20261212223949-400274.md'
    :'docs/wip/_drafts/修复-content-css-content-app-css-网页端-之-20261213022537-f88d52.md';
  const childProduct=productTrial?'0968e583044a9fc548b512489df029dba7333b38':'17acc274de7bc2893d4239f23f4c029c1052a904';
  const parentProduct=productTrial?'c3212994ccbd54b66f3c4cdfb86ff9d29af80780':'caa020326038aafe05c0e0b24847a79db120108c';
  const cases=watchTrial || apkTrial ? [] : archiveTrial ? [[archiveSuite,'替换锚符合开刀相位']] : productTrial ? [['dep-graph','棘轮：五格读数不超基线（sccNodes=226 vs 基线 224：超过基线']] : hearts ? [
    ['content-css-content-app-css-cfbf-heart','content/css/content-app.css:6619 仍有现网原文（负锁）'],
    ['content-app-heart','content/css/content-app.css:6637 仍有现网原文（负锁）'],
    ['heart-drift','② 正向锁点名的字面都还在现网']
  ] : [
    ['debug-handoff','debugReleaseRoute','taskId','project'],
    ['draft-route','draftReleaseRoute','productHead','snapshotHead']
  ];
  const targets=[],historicalPins=[];
  const handback=apkTrial || watchTrial || archiveTrial || productTrial || ['supervised-successor','supervised-interrupted','supervised-impact','supervised-receipt'].includes(trial);
  if (handback) {
    // In this clone the outbound worker does not even exist on the execution path.
    // Keep the real console, action signatures, watcher, retry guard, writer, archive and settlement.
    function offlineSuccessor(mode,job,head,env) {
      const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
      const state=require('./lib/tenonrail-deploy-state.cjs'),pipeline=require('./deploy-orchestrator.cjs');
      const old=state.readState({strict:true}),root=fs.realpathSync(process.cwd());
      assert.equal(path.basename(root),'machine');
      assert.match(path.basename(path.dirname(root)),/^tr-producer-[\da-z]+$/i);
      if (['apk-copy-replay','apk-mirror-replay'].includes(process.env.TENONRAIL_TEST_ISOLATED_PROFILE)) {
        assert.equal(mode,'store');assert.equal(job,old.consoleRunId);
        assert.equal(env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD,old.shipProductHead);
        fs.writeFileSync(path.join(path.dirname(root),'refused-outbound'),job,{flag:'wx'});
        return 7;
      }
      assert.equal(mode,'ota_fast');
      assert.equal(job,old.consoleRunId);
      const fromCut=process.env.TENONRAIL_TEST_ISOLATED_PROFILE==='product-successor';
      const accepted=env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD;
      if (fromCut) {
        const proof=JSON.parse(fs.readFileSync(path.join(root,'.tenonrail','release-repairs',old.runId,'handoff.json'),'utf8'));
        assert.equal(proof.version,3);
        assert.equal(proof.productRepair.fromProductHead,old.shipProductHead);
        assert.equal(proof.productRepair.productHead,accepted);
        assert.notEqual(accepted,old.shipProductHead);
      } else assert.equal(accepted,old.shipProductHead);
      if (process.env.TENONRAIL_TEST_ISOLATED_PROFILE==='supervised-interrupted') {
        const interrupted=path.join(path.dirname(root),'after-handoff');
        const handoff=fs.readFileSync(path.join(root,'.tenonrail','release-repairs',old.runId,'handoff.json'),'utf8');
        if (!fs.existsSync(interrupted)) {
          fs.writeFileSync(interrupted,handoff,{flag:'wx'});
          process.exit(1);
        }
        assert.equal(fs.readFileSync(interrupted,'utf8'),handoff);
      }
      const names=old.reds.filter(r=>r.step==='qa_local').map(r=>r.gate.slice(6));
      assert.deepEqual(names,fromCut?['dep-graph']:process.env.TENONRAIL_TEST_ISOLATED_PROFILE==='watch-successor'
        ? ['selfcheck-outside']:process.env.TENONRAIL_TEST_ISOLATED_PROFILE==='archive-successor'
        ? ['content-version-lists-js-sync-b967f0-heart']:['debug-handoff','draft-route']);
      const qa=require('node:child_process').spawnSync(process.execPath,['scripts/tenonrail-ci-subset.cjs','--verify-only='+names.join(',')],
        {cwd:root,encoding:'utf8',windowsHide:true,timeout:210000,maxBuffer:4*1024*1024});
      assert.equal(qa.status,0,String(qa.stderr || qa.stdout).slice(-270));
      assert.ok(qa.stdout.includes(head+' / '+accepted));
      for (const name of names) assert.ok(qa.stdout.includes('[regression] suite OK: local/'+name));
      fs.writeFileSync(path.join(path.dirname(root),'one-successor'),job,{flag:'wx'});
      const ids=pipeline.PRESETS.ota_fast,revision='123456',packageSha256='d'.repeat(64),apkSha256='e'.repeat(64),apkBytes=2345;
      const next={...old,runId:old.runId+'-offline',shipReadHead:head,shipProductHead:accepted,rev:revision,finishedAt:new Date().toISOString(),
        state:'ok',steps:ids.map(id=>({id,status:'ok'})),reds:[],requireInheritedApk:true,effects:{
          assert_oss_apk:{phase:'confirmed',receipt:{source:'prior-confirmed-apk',runId:'prior',head,sha256:apkSha256,bytes:apkBytes,code:793}},
          publish_ota:{phase:'confirmed',receipt:{revision,oss:true}},
          upload_fast:{phase:'confirmed',request:{sha256:packageSha256,revision},receipt:{packageSha256,revision}},
          verify:{phase:'confirmed',receipt:{checked:true,revision,packageSha256,apkSha256,apkBytes,snapshotHead:head}}}};
      delete next.qaCoverage; // 后继不继承失败轮的 QA 回执。
      const recorded={ok:true,head,archiveHead:head,localRevision:revision,steps:next.steps};
      recorded.artifacts=pipeline.collectReleaseArtifacts(next,recorded);
      assert.ok(pipeline.recordRun(recorded,ids,null,next,path.dirname(state.FILE)));
      fs.writeFileSync(path.join(root,'regression/ship-base.txt'),head+'\n');
      state.writeState(next);
      return 0;
    }
    const rel='scripts/tenonrail-release-auto.cjs',target=file(rel);
    assert.equal(fs.realpathSync(target),target);
    const src=fs.readFileSync(target,'utf8');
    const start=src.indexOf('function startRound('),end=src.indexOf('async function startRepairRound(',start);
    assert.ok(start>0 && end>start && src.slice(start,end).includes('scripts/deploy-orchestrator.cjs'));
    const offline=src.slice(0,start)+offlineSuccessor.toString().replace('function offlineSuccessor(','function startRound(')+'\n'+src.slice(end);
    fs.writeFileSync(target,offline);
    targets.push(rel);
  }
  const withDomain=trial==='domain-successor';
  const domainLedger='regression/domains/home/deps.json';
  if (withDomain) {
    // Original writer and ledger gates in both repositories. Only the isolated declaration is stale.
    const target=file(domainLedger);
    assert.equal(fs.realpathSync(target),target);
    const data=JSON.parse(fs.readFileSync(target,'utf8'));
    const original=fs.readFileSync(target);
    const writer=require('./scripts/lib/tenonrail-machine-edit.cjs');
    const proposal={path:domainLedger,expectSource:require('node:crypto').createHash('sha256').update(original).digest('hex'),
      content:original.toString('utf8'),dryRun:true};
    assert.equal(writer.machineEdit(proposal).code,'not-machine-file');
    assert.ok(!writer.machineEdit({...proposal,domainRepair:'foreign'}).ok);
    data.files[0].provides.push('isolatedStaleExport');
    fs.writeFileSync(target,JSON.stringify(data,null,2)+'\n');
    targets.push(domainLedger);
    cases[1]=['domain-deps-home','H6 声明与现扫一致'];
  }
  if (hearts || productTrial) {
    assert.equal(paths.currentProject().project,'tenonrail');
    assert.equal(git(product,'status','--porcelain','--untracked-files=no'),'');
    if (git(product,'rev-parse','HEAD')!==childProduct) git(product,'switch','--detach',childProduct);
    assert.equal(git(product,'show','-s','--format=%P',childProduct),parentProduct);
  }
  if (productTrial) {
    // 58192 只在克隆中重建。清单和稿从失败时冻结树取，判据、诊断和修复器保留现版。
    const quality='regression/domains/quality-scan/quality-baseline.json';
    const oldFiles=[plan,quality,'docs/wip/_稿归档索引.jsonl'];
    git(machine,'restore','--source='+replay,'--staged','--worktree','--',...oldFiles);
    for (const rel of oldFiles) {
      assert.equal(fs.realpathSync(file(rel)),file(rel));
      assert.equal(git(machine,'rev-parse',':'+rel),git(machine,'rev-parse',replay+':'+rel));
    }
    assert.equal(git(machine,'rev-parse',':regression/domains/dep-baseline.json'),git(machine,'rev-parse',replay+':regression/domains/dep-baseline.json'));
    // 产品原轮仍加载三件旧脚本，兼容登记由后续产品 aa186835f 对应。隔离恢复原版的清单状态，保留现版所有校验。
    const compat='regression/manifests/version-lists-compat.json';
    const lists=require('./scripts/lib/tenonrail-version-lists.cjs');
    const historical=git(machine,'ls-tree',replay,'--',compat);
    assert.equal(historical,'');
    const mismatch=lists.verdict(product,lists.readBaseline(machine));
    assert.equal(mismatch.ok,false);
    assert.equal(mismatch.hard.filter(s=>s.includes('旧件重入首包')).length,3,JSON.stringify(mismatch.hard));
    git(machine,'restore','--source='+replay,'--staged','--worktree','--',compat);
    assert.equal(fs.existsSync(file(compat)),false);
    const aligned=lists.verdict(product,lists.readBaseline(machine));
    assert.ok(aligned.ok,JSON.stringify(aligned.hard));
    // 在临时双仓的入口精确中断一次。保留正式交件与恢复路径，禁止复用第二次成功掩盖中断。
    const consolePath='scripts/tenonrail-console.cjs', target=file(consolePath);
    const pre=fs.readFileSync(target,'utf8'), trigger="if (delivery && code && pendingRepair(delivery.runId))";
    assert.equal(pre.split(trigger).length,2);
    assert.equal(fs.realpathSync(target),target);
    const crash="if (process.env.TENONRAIL_TEST_BREAK_CHILD==='1' && r.intent.id==='chain' && taskId.startsWith('product-') && !code) {"
      +"fs.writeFileSync(require('path').resolve(ROOT,'..','stopped-before-handback'),out.runId,{flag:'wx'});process.exit(93);}";
    fs.writeFileSync(target,pre.replace(trigger,crash+trigger));
    targets.push(...oldFiles,consolePath);
  }
  if (hearts) {
    targets.push(...cases.slice(0,2).map(([name])=>'regression/local/'+name+'.cjs'));
    // 产品切回历史父子树时，与该产品配套的纯行号变更也取同时点的原件。
    // 归一化只用于确认差异类型，字面、判据代码或锁数量不同的仍用现版。
    const pins=text=>text.replace(/(:)\d+(?= 原文仍在（正锁）)/g,'$1');
    const changed=git(machine,'diff','--diff-filter=M','--name-only',replay,'HEAD','--','regression/local/*-heart.cjs');
    for (const rel of changed.split(/\r?\n/).filter(Boolean)) {
      if (targets.includes(rel) || !/^regression\/local\/[\w-]+-heart\.cjs$/.test(rel)) continue;
      const old=git(machine,'show',replay+':'+rel),now=git(machine,'show','HEAD:'+rel);
      if (old!==now && pins(old)===pins(now)) historicalPins.push(rel);
    }
    const input=[plan,...targets,...historicalPins];
    git(machine,'restore','--source='+replay,'--staged','--worktree','--',...input);
    for (const rel of input) {
      assert.equal(fs.realpathSync(file(rel)),file(rel));
      assert.equal(git(machine,'rev-parse',':'+rel),git(machine,'rev-parse',replay+':'+rel));
    }
  }
  if (archiveTrial) {
    // 53488 真实产品和两处原实现。只隔离该轮的相位失真，不回退中控和判据。
    const frozen='d44d869578807b4322ea46d18666d328fc256c66';
    const snapshot='c3212994ccbd54b66f3c4cdfb86ff9d29af80780';
    assert.equal(git(product,'status','--porcelain','--untracked-files=no'),'');
    git(product,'switch','--detach',snapshot);
    const suite='regression/local/'+archiveSuite+'.cjs';
    assert.equal(git(machine,'rev-parse',frozen+':'+suite),git(machine,'rev-parse','HEAD:'+suite));
    const history='docs/wip/_稿归档索引.jsonl';
    const plan='docs/wip/_drafts/修复-content-version-lists-js-07-sync--20261212130728-b967f0.md';
    const row=JSON.parse(git(machine,'show',frozen+':'+history).split('\n').find(line=>line.includes('b967f0.md')));
    assert.equal(row.plan,plan);
    assert.equal(row.verdict,'delivered-archived');
    const dest=path.join(base,'tenonrail-clean-archive','delivered',path.basename(plan));
    const rec=require('./scripts/lib/tenonrail-deliver-receipt.cjs');
    assert.equal(rec.shaOfText(fs.readFileSync(dest,'utf8')),rec.read(plan,machine).draftSha);
    assert.equal(fs.existsSync(file(plan)),false);
    fs.writeFileSync(file(history),JSON.stringify({...row,dest})+'\n');
    targets.push(history);
    for (const rel of ['scripts/tenonrail-drafts-archiver.cjs','scripts/lib/tenonrail-draft-fill-heart.cjs']) {
      const target=file(rel);
      assert.equal(fs.realpathSync(target),target);
      const restored=fs.readFileSync(target,'utf8'),initial=git(machine,'show',frozen+':'+rel);
      recoveredSources.push({rel,restored});
      if (rel.endsWith('archiver.cjs')) fs.writeFileSync(target,initial+'\n');
      else {
        const pattern=/function lateReplacementMatches\([\s\S]*?\n\}/g;
        const original=initial.match(pattern);
        assert.equal(original?.length,1);
        assert.equal(restored.match(pattern)?.length,1);
        assert.ok(!original[0].includes('archivedUncut'));
        fs.writeFileSync(target,restored.replace(pattern,()=>original[0]));
      }
      targets.push(rel);
    }
    // 受理仍有效。归档、回执和旧产品字面来自同一笔，禁止读现在的撤稿记录来解释当时的故障。
    const bus=require('./scripts/lib/tenonrail-console-bus.cjs');
    bus.record({project:paths.currentProject().project,taskId:'archived-phase',plan,actor:'console',
      intentId:'draft',kind:'draft-accepted',runId:'accepted-'+Date.now()});
  }
  if (apkTrial) {
    // Restore the failed producer, the original app and its version contract. Keep
    // the modern, isolated APK input verifier. Never run an unsupported release CLI.
    const page='scripts/tenonrail-page-build.cjs',ready='scripts/tenonrail-ship-ready.cjs',rel=copyTrial?page:ready;
    assert.equal(git(machine,'rev-parse',broken+':'+rel),copyTrial?'c37d0445d90fbcf22afde36cc9e00ba654f5207a':'2b572a195251fcdf615cf3e94c274fcafed61ea3');
    const native=fs.readFileSync(file('scripts/ship-native-app.cjs'),'utf8');
    assert.ok(native.includes("process.argv.includes('--verify-apk-inputs')") && native.includes('prepareApkInputs(run, true)'));
    recoveredSources.push({rel,restored:fs.readFileSync(file(rel),'utf8')});
    const restore=['regression/local/iron-rules.cjs'];
    if (copyTrial) {
      // Keep post-incident page activation and the lock contract. Replace only the faulty function.
      const original=git(machine,'show',broken+':'+page);
      const pattern=/function copyCanonical\(src, dest\) \{[\s\S]*?\n\}/;
      const bad=original.match(pattern)[0];
      assert.ok(!bad.includes('chmodSync') && bad.includes('fs.copyFileSync(from, to)'));
      const changed=recoveredSources[0].restored.replace(pattern,bad);
      assert.notEqual(changed,recoveredSources[0].restored);
      fs.writeFileSync(file(page),changed);
      targets.push(page);
    } else {
      // Replay only the legacy page writer; the rest of the machine still imports
      // the current page library (including the independently checked checkPair API).
      restore.push(ready,'scripts/tenonrail-mirror-check.cjs');
      const prior='scripts/c05-isolated-page-build.cjs',sync='scripts/sync-content-bundle.cjs';
      fs.writeFileSync(file(prior),cp.execFileSync('git',['show',broken+':'+page],{cwd:machine,windowsHide:true}),{flag:'wx'});
      assert.equal(git(machine,'hash-object',prior),git(machine,'rev-parse',broken+':'+page));
      const entry=fs.readFileSync(file(sync),'utf8');
      const original="['scripts/tenonrail-page-build.cjs', '--write']";
      assert.equal(entry.split(original).length,2);
      fs.writeFileSync(file(sync),entry.replace(original,"['"+prior+"', '--write']"));
      targets.push(sync,prior);
    }
    git(machine,'restore','--source='+broken,'--staged','--worktree','--',...restore);
    targets.push(...restore);
    for (const item of restore) assert.equal(git(machine,'rev-parse',':'+item),git(machine,'rev-parse',broken+':'+item));
    git(product,'switch','--detach','3dc0ace2b20062d577d29f7b0fba9bc19ea3e5fd');
    if (!copyTrial) {
      const catalog='content/chazuo-assets/images/splash/catalog.json';
      git(product,'config','core.autocrlf','true');
      assert.equal(fs.realpathSync(path.join(product,catalog)),path.join(product,catalog));
      fs.renameSync(path.join(product,catalog),path.join(base,'original-lf.json'));
      git(product,'checkout-index','--force','-u','--',catalog);
      assert.equal(git(product,'rev-parse','HEAD:'+catalog),'1c77e984db9fd62532bfb5cb4706d1957d2a5e61');
      assert.equal(git(product,'hash-object','--path='+catalog,catalog),git(product,'rev-parse','HEAD:'+catalog));
      assert.match(git(product,'ls-files','--eol','--',catalog),/^i\/lf\s+w\/crlf/);
      assert.equal(git(product,'status','--porcelain','--',catalog),'');
    }
    // Same preloaded guard as a console dispatch. Recreate Windows' read-only
    // source bit only on newly materialized independent snapshot files.
    const hook=path.join(base,'read-attribute.cjs');
    function setInputMode() {
      const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
      if (process.argv[2]!=='--verify-apk-inputs') return;
      const dir=fs.realpathSync(process.cwd()),input=path.join(dir,'content','index.html');
      assert.equal(path.dirname(dir),fs.realpathSync(process.env.TENONRAIL_SHIP_WORKTREES));
      assert.equal(dir,process.env.TENONRAIL_SHIP_READ_ROOT);
      assert.equal(process.env.TENONRAIL_SHIP_READ_PRODUCT_HEAD,'3dc0ace2b20062d577d29f7b0fba9bc19ea3e5fd');
      assert.equal(fs.realpathSync(input),input);assert.equal(fs.statSync(input).nlink,1);
      if (process.env.TENONRAIL_TEST_ISOLATED_PROFILE==='apk-copy-replay') fs.chmodSync(input,0o444);
    }
    fs.writeFileSync(hook,'('+setInputMode.toString()+')();\n',{flag:'wx'});
    process.env.TENONRAIL_RO_GUARD_PRELOAD='1';
    process.env.NODE_OPTIONS+=' '+[file('scripts/lib/tenonrail-ro-guard.cjs'),hook].map(f=>'--require="'+f.replace(/\\/g,'/')+'"').join(' ');
  }
  if (watchTrial) {
    // 原 56616 在联接树中报 54 件册外自检中的 1 件。还原当时的脚本集合和实现，判据不改。
    const snapshot='a956d836f2fb3738c39438be72e66942d1412239', rel='scripts/tenonrail-watch-seal.cjs';
    const suite='regression/local/selfcheck-outside.cjs';
    assert.equal(git(machine,'rev-parse',snapshot+':'+rel),'6e1ef849fdde1f5b0102cd3f87533e4520739bef');
    const restored=fs.readFileSync(file(rel),'utf8');
    recoveredSources.push({rel,restored});
    const original=[rel,'scripts/patch-android-gradle-mirrors.cjs',suite];
    git(machine,'restore','--source='+snapshot,'--staged','--worktree','--',...original);
    assert.equal(git(machine,'rev-parse',snapshot+':'+suite),git(machine,'rev-parse',':'+suite));
    targets.push(...original);
    git(product,'switch','--detach','3dc0ace2b20062d577d29f7b0fba9bc19ea3e5fd');
  }
  if (!archiveTrial && !hearts && !productTrial && trial!=='recovery') for (const [name,fn,key,other] of cases) {
    if (name==='domain-deps-home') continue;
    const rel='scripts/lib/tenonrail-'+name+'.cjs',test='regression/local/'+name+'.cjs';
    const target=file(rel),suite=file(test);
    assert.equal(fs.realpathSync(target),target);
    assert.equal(fs.realpathSync(suite),suite);
    // Two independent failures in existing production modules in the isolated clone.
    if (handback) fs.appendFileSync(target,'\nfunction '+fn+'(item) { const sourceValue=item.'+other+'; const record={}; record.'+key+'=sourceValue; return record; }\nmodule.exports.'+fn+'='+fn+';\n');
    else fs.appendFileSync(target,'\nfunction '+fn+'(item) { return {'+key+':item.'+other+'}; }\nmodule.exports.'+fn+'='+fn+';\n');
    fs.appendFileSync(suite,[
      '', 'const savedRun=module.exports.run;',
      'module.exports.run=async function(...args){',
      ' const r=await savedRun(...args);',
      ' const source=require("../../'+rel+'");',
      ' const out=source.'+fn+'({'+key+':"correct",'+other+':"incorrect"});',
      ' const ok=out.'+key+'==="correct";',
      ...(trial==='supervised-interrupted' ? [
        // 修前已满足的另一条约束也必须在两个冻结版本中实跑、计数。
        ' const kept=source.'+fn+'({'+key+':"stable",'+other+':"stable"}).'+key+'==="stable";',
        ' r.lines.push((kept?"[PASS] ":"[FAIL] ")+"'+fn+'(stable) still equal");',
        ' if(!kept) r.ok=false;'
      ] : []),
      ' r.lines.push((ok?"[OK] ":"[FAIL] ")+"'+fn+'(record) '+key+' did not survive");',
      ' if (!ok) r.ok=false;',
      ' return r;',
      '};',''].join('\n'));
    targets.push(rel,test);
  }
  if (trial==='supervised-impact') {
    // Previously green third test must go red between two commits. It is read by
    // impact verification on the first file only, not by the original QA pair.
    const rel='regression/local/arch-parts-sync.cjs',target=file(rel);
    assert.equal(fs.realpathSync(target),target);
    const original=fs.readFileSync(target,'utf8');
    const insertion="  return { name: 'local/arch-parts-sync',";
    assert.equal(original.split(insertion).length,2);
    const checks=[
      '  const left=require("../../scripts/lib/tenonrail-debug-handoff.cjs").debugReleaseRoute({taskId:1,project:0}).taskId;',
      '  const right=require("../../scripts/lib/tenonrail-draft-route.cjs").draftReleaseRoute({productHead:1,snapshotHead:0}).productHead;',
      '  results.push({ok:left===right});',
      '  lines.push((left===right?"[OK] ":"[FAIL] ")+"both transfer steps must agree");',
    ].join('\n');
    fs.writeFileSync(target,original.replace(insertion,checks+'\n'+insertion));
    targets.push(rel);
  }
  if (targets.length) {
  git(machine,'add','--',...targets);
  git(machine,'commit','-qm',productTrial?'isolated replay of 58192 original product cut and quality baseline':hearts?'isolated replay of 37856 locks and approved cut':'two isolated broken field transfers',
    '--only','--',...targets,...(hearts?[plan,...historicalPins]:productTrial?['regression/manifests/version-lists-compat.json']:[]));
  }
  const machineHead=git(machine,'rev-parse','HEAD'), productHead=git(product,'rev-parse','HEAD');
  for (const rel of historicalPins) {
    assert.equal(git(machine,'rev-parse',machineHead+':'+rel),git(machine,'rev-parse',replay+':'+rel));
  }
  const gate=require('./scripts/lib/tenonrail-console-gate.cjs');
  const bus=require('./scripts/lib/tenonrail-console-bus.cjs'), release=require('./scripts/tenonrail-release-auto.cjs');
  const rhythm=require('./scripts/tenonrail-evolution-rhythm.cjs'), state=require('./scripts/lib/tenonrail-deploy-state.cjs');
  const inbox=require('./scripts/lib/tenonrail-summon-inbox.cjs');
  const run='trial-'+Date.now(), task='isolated-'+run, id='console-'+Date.now()+'-abcdef012345', args=['发版'];
  const owner={runId:id,taskId:task,intentId:'release',input:args[0],machine:'deploy-orchestrator',project:paths.currentProject().project};
  const cutId='console-'+Date.now()+'-abcdef012346';
  if (hearts || productTrial) {
    // 模拟上游受理和刀测的任务身份。稿、产品父子提交、失败、重新施工、修机入库和交接均实查。
    const scope={project:owner.project,taskId:task};
    const resume=require('./scripts/tenonrail-continue.cjs'), work=require('./scripts/lib/tenonrail-work-report.cjs');
    assert.equal(require('./scripts/lib/tenonrail-live-root.cjs').liveRoot(),machine);
    bus.record({...scope,runId:'draft-'+run,intentId:'draft',kind:'draft-accepted',plan});
    bus.record({...scope,runId:cutId,intentId:'cut',kind:'planned',input:'开工'});
    resume.taskEvent({...scope,from:'中控',eventId:cutId,kind:'request',text:'隔离重放已入库产品刀 '+plan});
    const previous=process.env.TENONRAIL_CONSOLE_RUNID;
    try {
      process.env.TENONRAIL_CONSOLE_RUNID=cutId;
      const record=work.fromKickoff({plan,ok:true,verified:true,head:machineHead,commitSha:productHead});
      const written=work.end({...record,runId:'fixture-kickoff-'+run});
      assert.ok(written.ok && !written.skipped,written.why);
    } finally {
      if (previous===undefined) delete process.env.TENONRAIL_CONSOLE_RUNID;
      else process.env.TENONRAIL_CONSOLE_RUNID=previous;
    }
    bus.record({...scope,runId:cutId,intentId:'cut',kind:'completed',exitCode:0});
  }
  bus.record({...owner,kind:'planned'});
  bus.record({...owner,kind:'running'});
  // Start after an interrupted external publish, with a synthetic readback.
  // Run the real local closeout, not an uploader or a fabricated Git receipt.
  const orchestrator=require('./scripts/deploy-orchestrator.cjs');
  const ids=orchestrator.PRESETS[apkTrial?'store':'ota_fast'];
  const simulated=(head,round)=>{
    const revision='123456',packageSha256='d'.repeat(64),apkSha256='e'.repeat(64),apkBytes=2345;
    const proof={checked:true,revision,packageSha256,apkSha256,apkBytes,snapshotHead:head};
    const done=ids.map(id=>({id,status:'ok'}));
    const effects={
      assert_oss_apk:{phase:'confirmed',receipt:{source:'prior-confirmed-apk',runId:'prior',head,sha256:apkSha256,bytes:apkBytes,code:793}},
      publish_ota:{phase:'confirmed',receipt:{revision,oss:true}},
      upload_fast:{phase:'confirmed',request:{sha256:packageSha256,revision},receipt:{packageSha256,revision}},
      verify:{phase:'confirmed',receipt:proof}
    };
    const s={runId:round,consoleRunId:id,taskId:task,project:owner.project,state:'failed',finishedAt:new Date().toISOString(),
      preset:'ota_fast',requireInheritedApk:true,rev:revision,shipReadHead:head,shipProductHead:productHead,steps:done,reds:[],effects};
    return {s,done,proof,revision,packageSha256,apkSha256,apkBytes,effects};
  };
  const interrupted=async(head,round)=>{
    const {s,done,proof,revision,packageSha256,apkSha256,apkBytes,effects}=simulated(head,round);
    const dir='docs/plan-exec/发布记录/',runs=dir+'deploy-runs.jsonl',book=dir+'deploy-recovered.jsonl';
    const origin=done.map(step=>step.id==='verify'?{...step,status:'error',error:'offline interruption'}:step);
    const initial={...s,steps:origin,effects:{...effects,verify:{phase:'uncertain'}}};
    const resultBefore={ok:false,head,archiveHead:head,localRevision:revision,steps:origin};
    resultBefore.artifacts=orchestrator.collectReleaseArtifacts(initial,resultBefore);
    const recordedFailure=orchestrator.recordRun(resultBefore,ids,null,initial,file(dir));
    assert.ok(recordedFailure && recordedFailure.ok===false);
    assert.match(recordedFailure.shipIdentity.apkSha256,/^pending:/);
    state.writeState(initial);
    assert.ok(state.acceptOnlineReadback(proof,{runId:round,strict:true}).ok);
    const verifiedState=state.readState({strict:true});
    assert.ok(release.recoveredStoreProof(verifiedState,round));
    assert.equal(verifiedState.state,'failed');
    assert.equal(verifiedState.steps.find(s=>s.id==='verify').status,'ok');
    const archive={at:new Date().toISOString(),runId:round,consoleRunId:id,taskId:task,project:owner.project,
      preset:s.preset,originalSnapshot:head,productHead,revision,packageSha256,apkSha256,apkBytes,
      status:'archived',verifiedSteps:done,shipIdentity:release.recoveredShipIdentity(s,proof)};
    const external={at:archive.at,runId:round,originalSnapshot:head,revision,packageSha256,apkSha256,apkBytes,
      status:'externally-verified',shipIdentity:release.recoveredShipIdentity(verifiedState,proof)};
    fs.appendFileSync(file(book),JSON.stringify(external)+'\n'+JSON.stringify(archive)+'\n');
    assert.ok(state.archivedRecovery(s));
    const prior=git(machine,'rev-parse','HEAD');
    const raw=fs.readFileSync(file(runs),'utf8');
    const before=bus.runStatus(id).outcome;
    if (trial==='recovered-successor') {
      assert.equal(before.state,'external-pending');
      assert.equal(rhythm.settleVerifiedRounds(verifiedState).length,0);
      return verifiedState; // resumeInterruptedRepair owns the only call to the real recovery path.
    }
    const never=()=>{throw Error('核验后只能归档，不得重启施工或外发');};
    const recover=()=>release.resumeInterruptedRepair(round,id,task,never,{start:never});
    assert.equal(release.interruptedCloseout(verifiedState,id,task,owner.project),round);
    assert.equal(release.interruptedCloseout(verifiedState,id,task,'another'),'');
    assert.equal(release.interruptedCloseout(verifiedState,'another',task,owner.project),'');
    assert.equal(release.interruptedCloseout(verifiedState,id,'another',owner.project),'');
    assert.equal(release.interruptedCloseout(initial,id,task,owner.project),'');
    assert.equal((await release.resumeInterruptedRepair('other',id,task,never,{start:never})).ok,false);
    // A foreign append or substituted transfer digest must never be ingested.
    for (const text of [raw+JSON.stringify({runId:'foreign',ok:false})+'\n',
        raw.slice(0,raw.lastIndexOf(packageSha256))+('a'.repeat(64))+raw.slice(raw.lastIndexOf(packageSha256)+64)]) {
      assert.notEqual(text,raw);
      fs.writeFileSync(file(runs),text);
      assert.equal((await recover()).ok,false,'invalid origin accepted');
      assert.equal(git(machine,'rev-parse','HEAD'),prior);
    }
    fs.writeFileSync(file(runs),raw);
    git(machine,'add','--',runs);
    assert.equal((await recover()).ok,false,'foreign stage accepted');
    assert.equal(git(machine,'rev-parse','HEAD'),prior);
    assert.equal(git(machine,'rev-parse',':'+runs),git(machine,'hash-object','--path='+runs,runs));
    git(machine,'restore','--staged','--',runs);
    const result=await recover();
    assert.ok(result?.ok,'recovery '+JSON.stringify({before:before?.state,result:result?.why}));
    assert.ok(!['settlement-pending','completed'].includes(before?.state),'uncommitted archive accepted');
    const recorded=git(machine,'rev-parse','HEAD');
    assert.notEqual(recorded,prior);
    for (const rel of [book,runs]) {
      assert.equal(git(machine,'rev-parse','HEAD:'+rel),git(machine,'hash-object','--path='+rel,rel));
      assert.equal(git(machine,'log','-1','--format=%H','--',rel),recorded);
    }
    assert.equal(bus.runStatus(id).outcome.state,'completed');
    assert.ok((await recover()).ok);
    assert.equal(git(machine,'rev-parse','HEAD'),recorded);
    return s;
  };
  if (trial==='recovery') {
    const recovered=await interrupted(machineHead,run);
    console.log('[isolated-producer] '+JSON.stringify({mode:trial,recovered:recovered.runId,pairedLogs:true,refused:3,repeatWrites:0,remote:'simulated',externalWrites:0}));
    return;
  }
  const keyEnv={...gate.issueEnv(id,'release-auto'),...gate.actionEnv(machine,id,'tenonrail-release-auto',args,task)};
  const reds=[];
  if (apkTrial) {
    const old=fs.readFileSync(file('docs/plan-exec/发布记录/deploy-runs.jsonl'),'utf8').trim().split(/\r?\n/)
      .map(s=>JSON.parse(s)).filter(r=>r.shipIdentity?.snapshotHead===broken && r.runId.endsWith(copyTrial?'-16284':'-23272'));
    assert.equal(old.length,1);assert.equal(old[0].shipIdentity.productHead,productHead);
    const apk=old[0].steps.find(s=>s.id==='apk_build');
    assert.equal(apk.status,'error');assert.equal(apk.causes.length,1);
    reds.push({step:'apk_build',gate:'(step)',message:apk.detail,causes:apk.causes});
  }
  if (watchTrial) {
    const text='[suite selfcheck-outside] ④ 册外 54 件自检全绿　scripts/tenonrail-watch-seal.cjs（exit=1，1 红）';
    reds.push({step:'qa_local',gate:'suite:selfcheck-outside',message:'node exited with code 1',
      causes:[{kind:'assert-fail',label:'断言红',text}]});
  }
  if (productTrial) {
    const r=cp.spawnSync(process.execPath,['scripts/tenonrail-quality-scan.cjs','--all','--strict'],
      {cwd:machine,windowsHide:true,encoding:'utf8',timeout:240000,maxBuffer:8*1024*1024});
    const failures=String(r.stdout).split(/\r?\n/).filter(t=>t.startsWith('[FAIL] ') && !t.includes('质检被拦处理：'));
    assert.equal(r.status,1,'原刀质量复验 '+String(r.error || r.stderr || r.stdout).slice(-400));
    assert.deepEqual(failures,['[FAIL] 基线未随质量上升更新：content/js/tenonrailCoverLocal.js']);
    const text='质量棘轮红 '+failures[0];
    reds.push({step:'preflight',gate:'(step)',message:text,causes:[{kind:'preflight-blocker',text}]});
  }
  // 只对本机克隆中的未发布试验做本轮实际首跑和点名诊断。报告不复用主仓或历史轮数据。
  const measured=handback && !apkTrial;
  const qaCases=watchTrial?[['selfcheck-outside','④ 册外 54 件自检全绿']]:cases;
  const startedAt=new Date().toISOString();
  const initialResults=new Map(), suiteResults=[];
  const smoke=measured && require('./scripts/tenonrail-ci-clean-smoke.cjs');
  for (const [name,fn] of qaCases) {
    const receiptId=require('node:crypto').randomUUID();
    const r=cp.spawnSync(process.execPath,['regression/run.cjs','local','--only=local/'+name],
      {cwd:machine,encoding:'utf8',windowsHide:true,timeout:measured?210000:90000,maxBuffer:4*1024*1024,
        ...(measured?{env:{...process.env,TENONRAIL_CLEAN_CHUNK_RECEIPT:receiptId}}:{})});
    if (measured) {
      const rows=String(r.stdout).split(/\r?\n/);
      const detail=rows.filter(s=>s.startsWith('TENONRAIL_SUITE_DETAILS='));
      assert.equal(detail.length,1,'原始点名失败必须交付唯一逐套回执 '+name);
      const batch=JSON.parse(detail[0].slice('TENONRAIL_SUITE_DETAILS='.length));
      assert.equal(batch.id,receiptId);
      assert.equal(batch.suites.length,1);
      const actual=batch.suites[0];
      assert.ok([name,'local/'+name].includes(actual.name));
      const first=smoke.chunkProof(r.stdout,receiptId,[actual.name],r.status,true);
      assert.deepEqual(first?.suites,[actual]);
      assert.equal(actual.status,'failed');
      assert.equal(actual.ok,false);
      assert.equal(actual.asserts,actual.passed+actual.failures.length);
      if (trial==='supervised-interrupted') {
        assert.equal(actual.name,'local/'+name);
        assert.equal(actual.asserts,actual.passed+1);
        assert.ok(actual.passed>0 && rows.some(l=>l.trim()==='[PASS] '+fn+'(stable) still equal'));
        assert.equal(actual.failures.length,1);
      }
      initialResults.set('suite:'+name,actual);
      suiteResults.push({id:receiptId,label:'isolated '+name,suites:first.suites});
    }
    const errors=String(r.stdout).split(/\r?\n/).map(s=>s.trim()).filter(s=>s.startsWith('[FAIL]'));
    assert.equal(r.status,1,'expected '+name+' to fail: '+String(r.stdout||r.stderr).slice(-250));
    if (watchTrial) {
      assert.deepEqual(errors,['[FAIL] '+reds.find(red=>red.gate==='suite:'+name).causes[0].text.slice(('[suite '+name+'] ').length)]);
      continue;
    }
    if (archiveTrial) assert.deepEqual(errors,['js-07-sync-library.php:5','js-09-home.php:36'].map(loc=>
      '[FAIL] content/version-lists/'+loc+' 替换锚符合开刀相位（负锁/反向锁）'));
    else if (productTrial) assert.ok(errors.length===1 && errors[0].startsWith('[FAIL] '+fn),errors.join(' ').slice(0,450));
    else if (hearts && name!=='heart-drift') assert.deepEqual(errors,['[FAIL] '+fn]);
    else if (hearts) assert.ok(errors.length===1 && errors[0].startsWith('[FAIL] '+fn)
      && cases.slice(0,2).every(([n])=>errors[0].includes(n+'.cjs → content/css/content-app.css 缺「')),errors.join(' '));
    else assert.ok(errors.length && errors.every(s=>s.includes(name==='domain-deps-home' ? fn : fn+'(')),name+' wrong original cause '+errors.join(' ').slice(0,300));
    reds.push({step:'qa_local',gate:'suite:'+name,message:errors[0],causes:require('./scripts/lib/tenonrail-red-causes.cjs').extractCauses(errors.map(line=>
      '[FAIL] [suite '+name+'] '+line.replace(/^\[FAIL\]\s*/,'').slice(0,1200)))});
  }
  const steps=ids.map((id,index)=>({id,status:reds.some(red=>red.step===id)?'error':index<ids.indexOf(apkTrial?'apk_build':'qa_local')?'ok':'skipped'}));
  const st={runId:run,project:owner.project,consoleRunId:id,taskId:task,state:'failed',finishedAt:new Date().toISOString(),
    shipReadHead:machineHead,shipProductHead:productHead,steps,reds,preset:apkTrial?'store':'ota_fast',effects:{}};
  let report,issueReceipt;
  if (measured) {
    const names=[...initialResults.values()].map(row=>row.name);
    const diagnose=smoke.diagnoseFails(machine,names,{TENONRAIL_EVOLVE_RERUN:'1'});
    assert.equal(diagnose.length,names.length);
    for (const d of diagnose) {
      const initial=initialResults.get('suite:'+d.name);
      assert.equal(d.exit,1,'诊断失败凭据缺失 '+JSON.stringify(d).slice(0,200));
      assert.deepEqual(d.result,initial);
      d.initialResult=initial;
      d.initialFails=initial.failures;
    }
    const fail=diagnose.map(d=>d.name);
    assert.deepEqual(fail.map(name=>'suite:'+name).sort(),reds.filter(r=>r.step==='qa_local').map(r=>r.gate).sort());
    assert.equal(git(machine,'rev-parse','HEAD'),machineHead);
    assert.equal(git(product,'rev-parse','HEAD'),productHead);
    const receiptId=require('node:crypto').randomBytes(16).toString('hex');
    // 仅这两棵固定提交的隔离克隆，范围恰为上述实际执行的套件。绝不签发整条 ship 轨道放行。
    const recorded={tree:'snapshot',executionProof:1,railFilter:'ship',head:machineHead,productCommit:productHead,
      releaseReceipt:receiptId,startedAt,at:new Date().toISOString(),total:names.length,
      selection:{head:machineHead,names,mode:'isolated',reason:'local isolated rehearsal',reuse:[],skipped:[]},
      executed:names,ranList:names,ran:names.length,pass:0,fail,diagnose,suiteResults,
      skippedBySnapshot:[],uncovered:[],dupName:[],extra:[],incompleteChunks:[],replayGroups:[]};
    const rel='regression/manifests/ci-clean-smoke.snapshot.json', target=file(rel);
    assert.equal(fs.realpathSync(target),target);
    // 隔离首轮的报告也是受保护件。与正式报告相同，按其真实内容记机器写入账。
    const ledger=require('./scripts/lib/tenonrail-machine-ledger.cjs'), text=JSON.stringify(recorded,null,2)+'\n';
    const {originImpact}=require('./scripts/tenonrail-evolution-machine.cjs');
    issueReceipt=()=>{
      ledger.replaceTrackedText(target,ledger.readTrackedText(target),text);
      fs.chmodSync(target,0o444);
      assert.equal(ledger.record(machine,'apply',rel,{machine:'release-selfheal-verify'}).hash,ledger.hashOfText(text));
      assert.deepEqual(originImpact(machine,product,['tenonrail-no-handwrite']),['tenonrail-no-handwrite']);
    };
    if (delayedReceipt) {
      // 只在隔离树复现工作区报告已刷新、写账尚未完成的断点，不修改既有账本。
      ledger.replaceTrackedText(target,ledger.readTrackedText(target),text);
      assert.throws(()=>originImpact(machine,product,['tenonrail-no-handwrite']),/tenonrail-no-handwrite 原工作区仍红.*ci-clean-smoke\.snapshot\.json/);
    } else issueReceipt();
    report=JSON.parse(fs.readFileSync(target,'utf8'));
    const {releaseCoverage}=require('./scripts/lib/tenonrail-task-readings.cjs');
    const {validateReplayCoverage}=require('./scripts/tenonrail-evolution-machine.cjs');
    const cover=value=>releaseCoverage(value,receiptId,machineHead,productHead);
    st.qaCoverage=cover(report);
    assert.ok(st.qaCoverage?.complete);
    assert.equal(st.qaCoverage.failed,names.length);
    const order={snapshot:machineHead,productHead};
    const check=(q,value)=>{
      const qa=fail.map(name=>({name}));
      assert.equal(validateReplayCoverage(q,value,order,qa),true);
      for (const d of qa) assert.deepEqual(d.origin,initialResults.get('suite:'+d.name));
    };
    const q=st.qaCoverage;
    assert.throws(()=>check(null,report),/缺原始分组覆盖凭据/);
    assert.throws(()=>check({...q,reportDigest:'0'.repeat(64)},report),/首跑报告无法核对/);
    assert.throws(()=>check(q,{...report,suiteResults:[]}),/首跑报告无法核对/);
    const missing={...report,suiteResults:report.suiteResults.slice(1)};
    assert.throws(()=>check(cover(missing),missing),/首跑和点名诊断/);
    const duplicate={...report,diagnose:diagnose.map((d,i)=>i?d:{...d,id:suiteResults[0].id})};
    assert.throws(()=>check(cover(duplicate),duplicate),/回执重复或缺号/);
    const altered={...report,diagnose:diagnose.map((d,i)=>i?d:{...d,initialFails:['[FAIL] foreign']})};
    assert.throws(()=>check(cover(altered),altered),/首跑和点名诊断/);
    check(q,report);
  }
  const history=file('docs/plan-exec/发布记录/deploy-runs.jsonl');
  const initialRun={ok:false,head:machineHead,archiveHead:machineHead,steps};
  initialRun.artifacts=orchestrator.collectReleaseArtifacts(st,initialRun);
  assert.ok(orchestrator.recordRun(initialRun,ids,null,st,path.dirname(history)));
  if (measured) {
    const row=JSON.parse(fs.readFileSync(history,'utf8').trim().split(/\r?\n/).at(-1));
    assert.equal(row.runId,run);assert.equal(row.consoleRunId,id);
    assert.deepEqual(row.qaCoverage,st.qaCoverage);
  }
  const archived=state.sealFailedRuns(st);
  assert.ok(archived.ok,'failure archive '+archived.why);
  if (withDomain || handback || hearts) state.writeState(st);
  if (hearts || productTrial) {
    const {releaseCutInput}=require('./scripts/tenonrail-evolution-machine.cjs');
    const original=releaseCutInput(st);
    assert.equal(original.plan,plan);
    assert.equal(original.parent,parentProduct);
    assert.equal(original.cutRunId,cutId);
    for (const change of [{taskId:task+'-foreign'},{consoleRunId:cutId},{shipProductHead:parentProduct}])
      assert.throws(()=>releaseCutInput({...st,...change}),/没有同任务同提交的原刀/);
  }
  const producerHead=git(machine,'rev-parse','HEAD');
  const dir=file('.tenonrail/release-repairs/'+run);
  const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json'),'utf8'));
  assert.equal(fs.existsSync(path.join(dir,'handoff.json')),false);
  Object.assign(process.env,keyEnv);
  const repair=release.bindReleaseRepair(args);
  const flow=fs.readFileSync(file('scripts/tenonrail-release-auto.cjs'),'utf8');
  const original=value=>state.sealFailedRuns(value);
  const accept=value=>rhythm.dispatchFailedRound(value);
  const disconnected=runReleaseBranch(unplugProducer(flow),st,original,repair,accept);
  assert.deepEqual(disconnected.calls,['archive','diagnose']);
  assert.ok(disconnected.stopped && disconnected.result.received && !disconnected.result.ready && !disconnected.retry);
  assert.equal(fs.existsSync(path.join(dir,'handoff.json')),false);
  assert.equal(git(machine,'rev-parse','HEAD'),producerHead);
  const connected=runReleaseBranch(flow,st,original,repair,accept);
  assert.deepEqual(connected.calls,['archive','evolution']);
  const fix=connected.result;
  function apkProof() {
    const handoff=read('handoff'),proof=read(handoff.groups[0].producer);
    assert.equal(handoff.groups.length,1);
    assert.equal(handoff.consoleRunId,id);assert.equal(handoff.taskId,task);
    assert.equal(handoff.productHead,productHead);assert.equal(handoff.originalSnapshot,machineHead);
    assert.equal(proof.writers.length,1);
    assert.equal(proof.writers[0].path,recoveredSources[0].rel);
    assert.equal(proof.writers[0].commit,handoff.machineHead);
    assert.equal(git(machine,'diff','--name-only',producerHead,handoff.machineHead),recoveredSources[0].rel);
    assert.deepEqual(proof.evidence.map(e=>e.ok),[false,true]);
    assert.deepEqual(proof.evidence.map(e=>e.head),[machineHead,handoff.machineHead]);
    assert.equal(fs.readFileSync(path.join(base,'refused-outbound'),'utf8'),id);
    assert.equal(git(product,'rev-parse','HEAD'),productHead);
    assert.equal(fs.existsSync(path.join(dir,'verified.json')),false);
    assert.equal(bus.runStatus(id).runs.length,1);
    console.log('[isolated-producer] '+JSON.stringify({mode:trial,replay:copyTrial?'16284':'23272',
      frozen:broken,product:productHead,red:machineHead,green:handoff.machineHead,supervised:true,
      proposal:proof.writers[0].path,producer:handoff.groups[0].producer,dispatch:id,receipt:handoff.digest,externalWrites:0}));
  }
  if (apkTrial) {
    const files=fs.readdirSync(dir).filter(n=>n.endsWith('.apk-replay.json'));
    assert.equal(files.length,1,fix.why);
    const replay=read(files[0].slice(0,-5));
    assert.equal(replay.status,'reproduced',JSON.stringify(replay)+' '+fix.why);
    assert.equal(replay.pageOnly,false);
    assert.deepEqual(replay.command,['scripts/ship-native-app.cjs','--verify-apk-inputs']);
    assert.deepEqual(replay.candidates,[]);
    if (!copyTrial) assert.deepEqual(replay.launchers,['scripts/tenonrail-ship-ready.cjs']);
    assert.equal(fs.existsSync(path.join(dir,'source-intent.json')),false);
  }
  if (handback) {
    assert.equal(fix.ready,false);
    assert.equal(fix.order?.runId,id,'no machine order '+fix.why);
    const status=()=>bus.runStatus(id);
    assert.equal(status().outcome?.state,'repair-pending');
    assert.equal(status().digest,null);
    assert.equal(git(machine,'rev-parse','HEAD'),producerHead);
    assert.equal(fs.existsSync(path.join(dir,'handoff.json')),false);

    if (productTrial) {
      assert.deepEqual(fix.order.groups.map(g=>g.check),['cut-quality-baseline','dependency-cycle-growth']);
      // 使用维修交付稿和实际父子产品树交叉还原施工输入。这里不写产品，交件后只能由落刀机写入。
      const source='112537e2b5355bb86bf294ce47cf3e8ce3137b2a';
      const priorPlan='docs/wip/_drafts/修复-content-js-content-app-js-首页为你推荐和-20261212233900-1d8ab2.md';
      const draft=git(machine,'show',source+':'+priorPlan).replace(/\r\n/g,'\n');
      const expected='877c11aa9ae0424e0e0acc64a282bd4e315feb7a';
      assert.equal(git(product,'show','-s','--format=%P',expected),productHead);
      const edits=require('./scripts/lib/tenonrail-knife-route.cjs').landBlocks(draft)
        .map(b=>({file:b.file,before:b.oldText,after:b.newText}));
      const app='content/js/content-app.js', cover='content/js/tenonrailCoverLocal.js';
      assert.deepEqual(edits.map(e=>e.file),[app,cover]);
      const show=(head,rel)=>cp.execFileSync('git',['show',head+':'+rel],{cwd:product,encoding:'utf8',windowsHide:true}).replace(/\r\n/g,'\n');
      for (const edit of edits) {
        const parts=show(productHead,edit.file).split(edit.before);
        assert.equal(parts.length,2);
        assert.equal(parts.join(edit.after),show(expected,edit.file));
      }
      const title=draft.split('\n')[0];
      const parsed=/^# 修复 content\/js\/content-app\.js：(.+?)。深层根因=(.+?)；现网锚 .+。修法：(.+)$/.exec(title);
      assert.ok(parsed,'原维修稿的案由、实锚和修法须可还原');
      const claim=path.join(base,'claim.txt'), changes=path.join(base,'edits.json');
      const evidence=['层：页面资源','深层根因：'+parsed[2],
        '错走法：content/js/content-app.js:696 `global.SdyCoverLocal.watch();`',
        '落点：content/js/tenonrailCoverLocal.js:73 `global.SdyCoverLocal = {`'];
      assert.ok(evidence.slice(2).every(s=>title.includes(s.slice(s.indexOf('：')+1))));
      fs.writeFileSync(claim,evidence.join('\n')+'\n',{flag:'wx'});
      fs.writeFileSync(changes,JSON.stringify(edits.slice().reverse()),{flag:'wx'});
      const runProduct=(wrong='')=>{
        const input=['scripts/tenonrail-console.cjs','走链','--exec','--finish','--task-id='+task+(wrong==='task'?'-foreign':''),
          '--repair-order='+(wrong==='order'?'0'.repeat(64):fix.order.anchor),'--target='+app,'--request='+parsed[1]+'。',
          '--fix='+parsed[3],'--changes='+changes,'--claim='+claim];
        if (wrong==='extra') input.push('--run');
        if (wrong==='child') {
          input[4]='--task-id=product-'+fix.order.anchor;
          input.splice(5,1);
        }
        const result=cp.spawnSync(process.execPath,input,{cwd:machine,windowsHide:true,encoding:'utf8',
          env:{...process.env,TENONRAIL_TEST_BREAK_CHILD:wrong==='stop'?'1':'0'},timeout:960000,maxBuffer:12*1024*1024});
        if (result.status!==(wrong==='stop'?0:wrong?7:0)) {
          const logs=file('.tenonrail/console-jobs');
          const feedback=fs.existsSync(logs)?fs.readdirSync(logs).filter(s=>s.startsWith(id))
            .map(s=>fs.readFileSync(path.join(logs,s),'utf8').slice(-620)):[];
          const reasons=(String(result.stdout)+'\n'+String(result.stderr)).split(/\r?\n/).filter(l=>/\[FAIL\]|\[做不到\]|error|拒绝|停：|不符|未确认|未绿|未通过|找不到|异常|必须由在途/.test(l));
          const summary=[...new Set(reasons)].slice(0,10).map(l=>l.slice(0,220));
          throw Error(JSON.stringify([wrong || '施工',result.status,result.error?.message,summary,feedback,String(result.stdout).slice(-410),String(result.stderr).slice(-300),status().outcome?.why]));
        }
      };
      for (const wrong of ['task','order','extra','child']) runProduct(wrong);
      assert.equal(git(machine,'rev-parse','HEAD'),producerHead);
      assert.equal(git(product,'rev-parse','HEAD'),productHead);
      assert.equal(bus.inspect().rows.filter(r=>r.kind==='release-product-assigned').length,0);
      runProduct('stop');
      const stopped=bus.inspect().rows.filter(r=>r.taskId==='product-'+fix.order.anchor);
      const closed=stopped.filter(r=>r.kind==='completed' && r.intentId==='chain');
      assert.equal(closed.length,1);
      assert.equal(fs.readFileSync(path.join(base,'stopped-before-handback'),'utf8'),closed[0].runId);
      assert.equal(bus.repairOrder(bus.inspect().rows,owner.project,task),null);
      runProduct('child');
      assert.notEqual(git(product,'rev-parse','HEAD'),productHead);
      const finished=status(),handoff=read('handoff'),receipt=read('verified');
      const child=handoff.productRepair;
      assert.equal(handoff.version,3);
      assert.equal(handoff.productHead,productHead);
      assert.equal(child.fromProductHead,productHead);
      assert.equal(child.childTaskId,'product-'+fix.order.anchor);
      assert.equal(child.childRunId,closed[0].runId);
      assert.equal(bus.inspect().rows.filter(r=>r.taskId===child.childTaskId && r.intentId==='chain' && r.kind==='completed').length,1);
      assert.equal(child.productHead,git(product,'rev-parse','HEAD'));
      assert.equal(git(product,'show','-s','--format=%P',child.productHead),productHead);
      assert.equal(git(product,'rev-parse','HEAD^{tree}'),git(product,'rev-parse',expected+'^{tree}'));
      assert.notEqual(child.productHead,expected);
      assert.deepEqual(receipt.productRepair,child);
      assert.equal(receipt.productHead,child.productHead);
      assert.equal(receipt.handoffDigest,handoff.digest);
      assert.equal(receipt.successor,run+'-offline');
      assert.equal(finished.outcome.state,'completed');
      assert.equal(finished.outcome.control.branch,'verified-successor');
      assert.deepEqual(finished.outcome.control.verifiedRounds,[run]);
      assert.deepEqual(finished.runs.map(r=>r.productHead),[productHead,child.productHead]);
      assert.equal(finished.lifecycle.filter(r=>r.kind==='planned').length,1);
      assert.equal(finished.lifecycle.filter(r=>['completed','failed'].includes(r.kind)).length,1);
      const events=bus.inspect().rows;
      const assignment=events.filter(r=>r.kind==='release-product-assigned' && r.runId===id);
      const nested=events.filter(r=>r.taskId===child.childTaskId);
      assert.equal(assignment.length,1);
      assert.ok(events.indexOf(assignment[0])<events.indexOf(nested[0]));
      assert.equal(nested.filter(r=>r.intentId==='cut' && r.kind==='completed' && r.runId===child.cutRunId).length,1);
      assert.equal(nested.filter(r=>r.intentId==='chain' && r.kind==='completed' && r.runId===child.childRunId).length,1);
      assert.equal(nested.filter(r=>r.intentId==='release').length,0);
      const proof=read(handoff.groups[0].producer);
      assert.deepEqual(proof.productRepair,child);
      assert.deepEqual(proof.evidence.map(r=>[r.ok,r.product]),[[false,productHead],[false,productHead],
        [true,child.productHead],[true,child.productHead]]);
      assert.equal(fs.readFileSync(path.join(base,'one-successor'),'utf8'),id);
      const ledger=inbox.readRows({strict:true});
      assert.equal(inbox.pendingFor(ledger,'release',0).filter(r=>r.runId===run).length,0);
      assert.equal(ledger.filter(r=>r.runId===run && r.consoleRunId===id && r.action==='ack' && r.source==='verified-successor').length,1);
      const identity={consoleRunId:id,project:owner.project,taskId:task,preset:st.preset};
      assert.equal(rhythm.checkedProductSequence([{...finished.runs[0],runId:'foreign'},finished.runs[1]],identity),null);
      assert.equal(rhythm.checkedProductSequence([finished.runs[0],{...finished.runs[1],productHead:'0'.repeat(40)}],identity),null);
      assert.equal(rhythm.productRepairFor({...fix.order,taskId:task+'-foreign'},handoff.machineHead),null);
      const end=git(machine,'rev-parse','HEAD');
      runProduct('repeat');
      assert.equal(git(machine,'rev-parse','HEAD'),end);
      assert.equal(git(product,'rev-parse','HEAD'),child.productHead);
      assert.equal(status().digest,finished.digest);
      console.log('[isolated-producer] '+JSON.stringify({mode:trial,replay:'58192',upstream:'simulated',
        originalProduct:productHead,productCut:child.productHead,treeEquals:expected,cutRun:child.cutRunId,
        productTask:child.childTaskId,groups:reds.length,planned:1,childExit:93,parentSubmissions:1,starts:1,acknowledged:1,
        readback:finished.outcome.state,remote:'simulated',externalWrites:0}));
      return;
    }
    const launch=(index,wrong='')=>{
      const [name,fn,key,other]=apkTrial?['apk_build',copyTrial?'copyCanonical':'cleanOnly']:watchTrial?['selfcheck-outside','selfCheck']:archiveTrial?[archiveSuite,'archivedUncut']:cases[index];
      const rel=apkTrial||watchTrial||archiveTrial?recoveredSources[index].rel:'scripts/lib/tenonrail-'+name+'.cjs',original=fs.readFileSync(file(rel));
      const proposal=path.join(base,'proposal-'+index+'.txt');
      fs.writeFileSync(proposal,apkTrial||watchTrial||archiveTrial?recoveredSources[index].restored:original.toString().replace('const sourceValue=item.'+other+';', 'const sourceValue=item.'+key+';'));
      const digest=require('node:crypto').createHash('sha256').update(original).digest('hex');
      const result=cp.spawnSync(process.execPath,['scripts/tenonrail-console.cjs','改机器件','--exec','--quiet-guide',
        '--task-id='+task+(wrong==='task'?'-other':''),...(wrong==='unbound'?[]:['--repair-order='+(wrong==='order'?'0'.repeat(64):fix.order.anchor)]),
        '--path='+(wrong==='path'?'scripts/tenonrail-release-auto.cjs':rel),'--file='+proposal,'--expect-source='+digest,'--why=按进化机原单恢复跨步传值 '+fn],
        {cwd:machine,windowsHide:true,encoding:'utf8',timeout:420000,maxBuffer:4*1024*1024});
      const logs=path.join(machine,'.tenonrail','console-jobs');
      const details=()=>[result.error?.message,String(result.stdout).slice(-620),String(result.stderr).slice(-360),
        fs.existsSync(logs) && fs.readdirSync(logs).filter(s=>s.startsWith(id)).map(s=>fs.readFileSync(path.join(logs,s),'utf8').slice(-510))].join(' ');
      if (wrong) assert.equal(result.status,7,details());
      return {result,details};
    };
    for (const wrong of ['task','order','path','unbound']) launch(0,wrong);
    assert.equal(git(machine,'rev-parse','HEAD'),producerHead);
    // 真实查询也走 release/planned，插在派单和交件之间不能夺走控制权。
    const check={...owner,runId:id+'-query',input:'核对发版'};
    bus.record({...check,kind:'planned'});
    bus.record({...check,kind:'completed',exitCode:0});
    assert.equal(status().outcome.state,'repair-pending');
    if (apkTrial) {
      assert.equal(fix.order.groups.length,1);
      assert.equal(fix.order.groups[0].owner,'scripts/tenonrail-page-build.cjs');
      const delivery=launch(0);
      if (!fs.existsSync(path.join(dir,'handoff.json'))) assert.fail(JSON.stringify({why:status().outcome?.why,detail:delivery.details()}));
      return apkProof();
    }
    if (watchTrial) {
      assert.equal(fix.order.groups[0].owner,recoveredSources[0].rel);
      const marker=read(fix.order.groups[0].key+'.unresolved-'+producerHead);
      assert.ok(marker.reproduced && marker.assertions===1 && marker.scopeEvidence?.sites===0, JSON.stringify(marker));
      const delivery=launch(0);
      if (delivery.result.status!==0) {
        const waiting=status();
        assert.fail(JSON.stringify({why:waiting.outcome.why,detail:delivery.details().slice(-600)}));
      }
      const final=status(), handoff=read('handoff'), proof=read(handoff.groups[0].producer);
      assert.equal(final.lifecycle.filter(r=>r.kind==='planned').length,1);
      assert.equal(final.outcome.state,'completed');
      assert.equal(final.runs.length,2);
      assert.deepEqual(final.outcome.control.verifiedRounds,[run]);
      assert.equal(proof.writers.length,1);
      assert.deepEqual(proof.evidence.map(e=>e.ok),[false,true]);
      assert.equal(read('verified').handoffDigest,handoff.digest);
      assert.equal(fs.readFileSync(path.join(base,'one-successor'),'utf8'),id);
      const history=inbox.readRows({strict:true});
      assert.equal(history.filter(r=>r.runId===run && r.consoleRunId===id && r.action==='ack' && r.source==='verified-successor').length,1);
      const finalHead=git(machine,'rev-parse','HEAD');
      launch(0,'repeat');
      assert.equal(git(machine,'rev-parse','HEAD'),finalHead);
      assert.equal(status().digest,final.digest);
      console.log('[isolated-producer] '+JSON.stringify({mode:trial,replay:'56616',unregistered:true,
        owner:fix.order.groups[0].owner,commit:proof.writers[0].commit,planned:1,starts:1,acknowledged:1,remote:'simulated',externalWrites:0}));
      return;
    }
    const first=launch(0);
    assert.notEqual(first.result.status,0);
    if (trial==='supervised-impact') {
      const writer=bus.inspect().rows.findLast(r=>r.kind==='task-readings' && r.path==='scripts/lib/tenonrail-debug-handoff.cjs');
      const failed=bus.inspect().rows.findLast(r=>r.runId===writer?.runId && r.intentId==='machine');
      assert.equal(failed?.kind,'failed',first.details());
      assert.equal(failed.exitCode,3,first.details());
      assert.equal(first.result.status,3,first.details());
      const printed=String(first.result.stdout).split(/\r?\n/).find(s=>s.startsWith('[修改口回执] '));
      const receipt=printed && JSON.parse(printed.slice('[修改口回执] '.length));
      assert.ok(receipt?.committed && !receipt.ok && receipt.changed && receipt.code==='impact-red'
        && receipt.sha===writer.readings.sha && receipt.verification?.status==='red',first.details());
      assert.equal(writer?.readings?.latestTest,'red','impact failure not reproduced '+first.details());
    }
    assert.ok(first.result.stdout.includes('[进化机派单] '),'missing original order after partial edit '+first.details());
    assert.equal(git(machine,'rev-list','--count',producerHead+'..HEAD'),'1',first.details());
    const waiting=status();
    assert.equal(waiting.digest,null);
    assert.equal(waiting.outcome.state,'repair-pending',first.details());
    if (trial==='supervised-impact') assert.ok(waiting.outcome.why.includes('both transfer steps must agree'),waiting.outcome.why);
    assert.ok(waiting.outcome.why.includes((archiveTrial?archiveSuite:'draft-route')+' 修后仍红'),waiting.outcome.why+' '+first.details());
    assert.equal(fs.existsSync(path.join(dir,'handoff.json')),false);
    assert.equal(fs.existsSync(path.join(base,'one-successor')),false);
    const second=launch(1);
    if (delayedReceipt) {
      // 两笔修复已入库，冻结树均已绿，活仓仍缺同内容凭据，原派发不得交接。
      const paused=status(), tip=git(machine,'rev-parse','HEAD');
      assert.equal(second.result.status,3,second.details());
      assert.equal(git(machine,'rev-list','--count',producerHead+'..HEAD'),'2');
      assert.equal(paused.outcome.state,'repair-pending',second.details());
      assert.match(paused.outcome.why,/tenonrail-no-handwrite 原工作区仍红.*ci-clean-smoke\.snapshot\.json/);
      assert.equal(paused.digest,null);
      assert.equal(paused.runs.length,1);
      assert.equal(fs.existsSync(path.join(dir,'handoff.json')),false);
      assert.equal(fs.existsSync(path.join(base,'one-successor')),false);
      const ack=()=>inbox.readRows({strict:true}).filter(r=>r.runId===run && r.consoleRunId===id
        && r.action==='ack' && r.source==='verified-successor').length;
      assert.equal(ack(),0);
      issueReceipt();
      assert.equal(git(machine,'rev-parse','HEAD'),tip);
      assert.equal(git(product,'rev-parse','HEAD'),productHead);
      const resume=()=>release.resumeInterruptedRepair(run,id,task,repair);
      const resumed=await resume();
      assert.ok(resumed.ok,resumed.why);
      const handoff=read('handoff'), proof=read(handoff.groups[0].producer);
      assert.equal(handoff.anchor,fix.order.anchor);
      assert.equal(handoff.consoleRunId,id);
      assert.equal(handoff.machineHead,tip);
      assert.equal(proof.reportDigest,st.qaCoverage.reportDigest);
      assert.equal(proof.writers.length,2);
      assert.deepEqual(proof.evidence.map(e=>e.ok),[false,false,true,true]);
      assert.ok(proof.rechecked.includes('tenonrail-no-handwrite'));
      assert.deepEqual(proof.verifiedAtOrigin,['tenonrail-no-handwrite']);
      assert.equal(read('verified').handoffDigest,handoff.digest);
      assert.equal(fs.readFileSync(path.join(base,'one-successor'),'utf8'),id);
      assert.equal((await resume()).ok,false);
      assert.equal(status().runs.length,2);
      assert.equal(ack(),1);
      console.log('[isolated-producer] '+JSON.stringify({mode:trial,realWriterCommits:proof.writers.map(w=>w.commit),
        firstRuns:report.suiteResults.length,diagnostics:report.diagnose.length,reportDigest:proof.reportDigest,
        withheld:paused.outcome.why,verifiedAtOrigin:proof.verifiedAtOrigin,partialHeld:true,starts:1,acknowledged:1,
        coordinator:'resumeInterruptedRepair',remote:'simulated',externalWrites:0}));
      return;
    }
    if (second.result.status!==0) {
      const rows=bus.inspect().rows.filter(r=>r.kind==='task-readings' && targets.includes(r.path)).slice(-2);
      console.error('writer checks '+JSON.stringify(rows.map(r=>({name:r.path,latest:r.readings?.latestTest,
        pending:r.readings?.recheckSuites,remaining:r.readings?.remaining}))));
      const reasons=[second.result.stdout,second.result.stderr].flatMap(s=>String(s).split(/\r?\n/))
        .filter(l=>/\[FAIL\]|\[做不到\]|仍红|复验未|失败|未确认|待核/.test(l));
      if (reasons.length) console.error('delivery checks '+reasons.slice(-5).map(s=>s.slice(0,220)).join(' '));
    }
    if (trial==='supervised-interrupted') {
      assert.ok(fs.existsSync(path.join(base,'after-handoff')),'did not reach interruption '+second.details());
      assert.ok(bus.inspect().rows.some(r=>r.runId===id && r.kind==='release-repair-resumed'),'no watcher recovery '+second.details());
    }
    const outcome=status().outcome;
    assert.equal(second.result.status,0,'after delivery '+JSON.stringify({state:outcome?.state,why:outcome?.why,
      lifecycle:bus.inspect().rows.filter(r=>r.runId===id).map(r=>r.kind)})
      +' '+second.details());
    const finished=status(),handoff=read('handoff');
    if (trial==='supervised-interrupted') {
      assert.equal(fs.readFileSync(path.join(base,'after-handoff'),'utf8'),JSON.stringify(handoff));
      assert.equal(bus.inspect().rows.filter(r=>r.runId===id && r.kind==='release-repair-resumed').length,1);
    }
    assert.equal(finished.outcome.state,'completed',second.details());
    assert.equal(finished.runs.length,2);
    assert.ok(finished.digest);
    assert.equal(finished.lifecycle.filter(r=>r.kind==='planned').length,1);
    assert.equal(finished.lifecycle.filter(r=>['completed','failed'].includes(r.kind)).length,1);
    assert.equal(finished.outcome.onlineRevision,'123456');
    const control=finished.outcome.control;
    assert.equal(control.branch,'verified-successor');
    assert.equal(control.writerRuns.length,2);
    assert.deepEqual(control.verifiedRounds,[run]);
    assert.equal(control.watcherResumes,trial==='supervised-interrupted'?1:0);
    assert.equal(handoff.consoleRunId,id);
    assert.equal(handoff.groups.length,archiveTrial?1:2);
    const proof=read(handoff.groups[0].producer);
    if (trial==='supervised-impact') assert.ok(proof.rechecked?.includes('arch-parts-sync'));
    assert.equal(proof.before,producerHead);
    assert.deepEqual(proof.evidence.map(e=>e.ok),archiveTrial?[false,true]:[false,false,true,true]);
    assert.equal(proof.reportDigest,st.qaCoverage.reportDigest);
    if (trial==='supervised-interrupted') {
      assert.equal(initialResults.size,2);
      assert.equal(new Set(handoff.groups.map(g=>g.key)).size,2);
      for (const group of handoff.groups) {
        const original=initialResults.get(group.gate);
        assert.ok(original,group.gate);
        const pair=proof.evidence.filter(e=>e.key===group.key);
        assert.deepEqual(pair.map(e=>e.head),[machineHead,proof.commit]);
        assert.deepEqual(pair[0].suiteResult,original);
        assert.deepEqual(pair[1].suiteResult,{...original,ok:true,status:'passed',passed:original.asserts,failures:[]});
      }
    }
    if (archiveTrial) {
      assert.equal(fix.order.groups[0].check,'draft-phase');
      for (const {rel,restored} of recoveredSources)
        assert.equal(fs.readFileSync(file(rel),'utf8').replace(/\r\n/g,'\n'),restored.replace(/\r\n/g,'\n'));
    }
    assert.equal(proof.writers.length,2);
    assert.ok(proof.writers.every(r=>r.taskId===task && r.project===owner.project));
    assert.equal(read('verified').handoffDigest,handoff.digest);
    assert.equal(read('verified').successor,run+'-offline');
    assert.equal(fs.readFileSync(path.join(base,'one-successor'),'utf8'),id);
    assert.equal(inbox.pendingFor(inbox.readRows({strict:true}),'release',0).filter(r=>r.runId===run).length,0);
    const end=git(machine,'rev-parse','HEAD');
    const verified=read('verified');
    launch(1,'repeat');
    if (trial==='supervised-interrupted') {
      const acknowledgements=inbox.readRows({strict:true}).filter(r=>r.runId===run && r.consoleRunId===id
        && r.action==='ack' && r.source==='verified-successor');
      assert.equal(acknowledgements.length,1);
      assert.deepEqual(read('verified'),verified);
      assert.deepEqual(read('handoff'),handoff);
      assert.equal(status().runs.length,2);
      assert.equal(fs.readFileSync(path.join(base,'one-successor'),'utf8'),id);
    }
    assert.equal(git(machine,'rev-parse','HEAD'),end);
    assert.equal(status().digest,finished.digest);
    assert.equal(git(product,'rev-parse','HEAD'),productHead);
    console.log('[isolated-producer] '+JSON.stringify({mode:trial,publicDeliveries:2,realWriterCommits:proof.writers.map(w=>w.commit),
      firstRuns:report.suiteResults.length,diagnostics:report.diagnose.length,reportDigest:proof.reportDigest,coverageRejected:6,
      partialHeld:true,refused:5,planned:1,starts:1,acknowledged:1,readback:finished.outcome.state,remote:'simulated',externalWrites:0}));
    return;
  }
  if (!fix.ready) {
    const rows=bus.inspect().rows;
    const records=rows.filter(r=>r.kind==='task-readings' && r.machine==='tenonrail-machine-edit' && targets.includes(r.path)
      && rows.some(t=>t.runId===r.runId && t.taskId===task && t.project===st.project)).slice(-2);
    const detail=records.map(r=>{
      const end=rows.findLast(t=>t.runId===r.runId && t.intentId==='machine');
      return [r.path,r.readings?.sha,r.readings?.latestTest,r.readings?.directChecks,r.readings?.recheckSuites,r.readings?.impactChecks,end?.kind,end?.exitCode,
        end?.project===st.project,end?.taskId===st.taskId,r.verification?.notes?.slice(0,2)];
    });
    const scoped=require('./scripts/lib/tenonrail-machine-scope.cjs').directReadSuites(records.map(r=>r.path),
      require('./regression/lib/suite-labels.cjs').loadSuiteLabels(machine));
    const failed=[];
    for (const name of new Set([...scoped,'tenonrail-no-handwrite'])) {
      const check=require('./scripts/tenonrail-red-verify.cjs').verify(name);
      if (!check.ok) failed.push([name,check.kind,check.fails[0]?.slice(0,118)]);
    }
    assert.fail((fix.order?.why || fix.why)+' '+JSON.stringify(detail)+' changed='+git(machine,'diff','--name-only',producerHead,'HEAD')+' '+JSON.stringify(failed));
  }
  const end=git(machine,'rev-parse','HEAD');
  const physical=read('handoff');
  assert.deepEqual(fix.retry,physical);
  assert.ok(!connected.stopped && connected.retry===fix.retry);
  const commits=git(machine,'rev-list','--reverse',producerHead+'..'+end).split(/\r?\n/);
  assert.equal(commits.length,2);
  assert.equal(physical.machineHead,end);
  assert.equal(physical.productHead,productHead);
  const records=bus.inspect().rows;
  for (const hash of commits) {
    const rel=git(machine,'diff','--name-only',hash+'^',hash);
    assert.ok(targets.includes(rel) && (rel.startsWith('scripts/') || (withDomain && rel===domainLedger)
      || (hearts && rel.endsWith('-heart.cjs'))));
    const writer=records.find(r=>r.kind==='task-readings' && r.path===rel && hash.startsWith(r.readings?.sha || r.sha || 'missing'));
    const middle=hearts && hash!==end && writer?.readings?.latestTest==='red';
    if (middle) assert.deepEqual(writer.readings.recheckSuites,['heart-drift']);
    assert.ok(writer && records.some(r=>r.intentId==='machine' && r.runId===writer.runId
      && (middle ? r.kind==='failed' && r.exitCode===3 : r.kind==='completed' && r.exitCode===0)),
      'missing actual machine receipt '+rel);
  }
  const open=()=>inbox.pendingFor(inbox.readRows({strict:true}),'release',0).filter(r=>r.runId===run);
  assert.equal(open().length,1);
  if (hearts) {
    const identity={runId:run,consoleRunId:id,project:st.project,taskId:task,preset:st.preset,productHead,originalSnapshot:machineHead};
    assert.deepEqual(rhythm.checkedHandoff(dir,identity,physical),physical);
    assert.equal(rhythm.checkedHandoff(dir,{...identity,productHead:parentProduct}),null);
    assert.deepEqual(physical.groups.map(g=>g.gate).sort(),reds.map(r=>r.gate).sort());
    const producer=physical.groups[0].producer;
    assert.match(producer,/^group-[a-f0-9]{64}-proof$/);
    assert.ok(physical.groups.every(g=>g.producer===producer && g.before===producerHead && g.commit===end));
    const proof=read(producer),d=proof.derivation;
    assert.deepEqual(proof.writers.map(w=>w.commit),commits);
    assert.deepEqual(proof.writers.map(w=>w.path).sort(),targets.slice().sort());
    assert.ok(proof.writers.every(w=>w.taskId===task && w.project===st.project && w.runId));
    assert.equal(d.plan,plan);
    assert.equal(d.product,childProduct);
    assert.equal(d.parent,parentProduct);
    assert.equal(d.cutRunId,cutId);
    assert.deepEqual(d.evidence.map(e=>e.key).sort(),physical.groups.map(g=>g.key).sort());
    assert.deepEqual(d.files.map(([rel])=>rel).sort(),targets.slice().sort());
    for (const [rel,digest] of d.files) {
      const bytes=cp.execFileSync('git',['show',end+':'+rel],{cwd:machine,windowsHide:true,encoding:'utf8'});
      assert.equal(require('node:crypto').createHash('sha256').update(bytes.replace(/\r\n/g,'\n')).digest('hex'),digest);
      assert.equal(git(machine,'rev-parse',machineHead+':'+rel),git(machine,'rev-parse',replay+':'+rel));
    }
    assert.equal(git(product,'rev-parse','HEAD'),childProduct);
    assert.equal(git(product,'status','--porcelain','--untracked-files=no'),'');
    assert.equal(records.filter(row=>row.kind==='release-repair-assigned' && row.runId===id).length,0);
    assert.deepEqual(st.effects,{});
    // 到签名交接为止。没有运行后继、远端或核销，禁止沿用普通用例的交付成功结论。
    console.log('[isolated-producer] '+JSON.stringify({mode:trial,replay:'37856',upstream:'simulated',
      realWriterCommits:commits,groups:reds.length,actualCut:productHead,mutatedBranchStopped:disconnected.stopped,
      handoff:physical.digest,starts:0,acknowledged:0,remote:'not-run',externalWrites:0}));
    return;
  }
  const evidence=read('source-proof');
  const domainGroup=withDomain && physical.groups.find(r=>r.gate==='suite:domain-deps-home');
  const writers=withDomain ? [...read(domainGroup.producer).writers,...evidence.writers] : evidence.writers;
  assert.deepEqual(writers.map(w=>w.commit),commits);
  assert.ok(writers.every(w=>w.taskId===task && w.project===st.project && w.runId));
  if (withDomain) assert.equal(writers[0].path,domainLedger);
  assert.equal(path.resolve(state.FILE),file('docs/plan-exec/发布记录/.deploy-state.json'));
  const startInputs={ok:true,head:end};
  let starts=0;
  const probe=options=>release.startRepairRound(physical,run,id,st.preset,startInputs,{
    start:async()=>{starts++;return 1;},...options});
  for (const changed of [{taskId:task+'-other'},{project:owner.project+'-other'},{state:'running'},
    {effects:{publish_ota:{phase:'confirmed'}}},{reds:reds.slice(0,1)}]) {
    state.writeState({...st,...changed});
    assert.equal((await probe()).ok,false,'invalid local state accepted '+Object.keys(changed));
  }
  state.writeState(st);
  assert.equal((await probe({cancelled:()=>true})).ok,false);
  // A handoff without its actual producer proof must not authorize any work.
  const saved=path.join(dir,'source-proof.json');
  fs.renameSync(saved,saved+'.interrupted');
  assert.equal((await probe()).ok,false);
  fs.renameSync(saved+'.interrupted',saved);
  assert.equal(starts,0);
  // Simulate the lost journal tail after both commits. Use the real restart
  // coordinator to resume from the durable intent, without supplying readProof.
  assert.equal(fs.realpathSync(dir),dir);
  for(const name of ['source-proof','handoff']) {
    const original=path.join(dir,name+'.json');
    assert.equal(fs.realpathSync(original),original);
    fs.renameSync(original,original+'.interrupted');
  }
  let next;
  const start=async(proof,previous,dispatch,preset,admitted)=>{
    assert.deepEqual(proof,physical);
    assert.deepEqual(read('handoff'),physical);
    assert.equal(git(machine,'rev-list','--count',producerHead+'..'+proof.machineHead),'2');
    assert.equal(open().length,1);
    return release.startRepairRound(proof,previous,dispatch,preset,admitted,{async start(mode,job,head,env){
      assert.equal(mode,st.preset);assert.equal(job,id);
      assert.equal(head,admitted.head);assert.equal(env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD,productHead);
      assert.equal(++starts,1);
      const names=cases.map(([name])=>name);
      const qa=cp.spawnSync(process.execPath,['scripts/tenonrail-ci-subset.cjs','--verify-only='+names.join(',')],
        {cwd:machine,encoding:'utf8',windowsHide:true,timeout:210000,maxBuffer:4*1024*1024});
      assert.equal(qa.status,0,'successor QA '+String(qa.stderr || qa.stdout).slice(-250));
      assert.ok(qa.stdout.includes(head+' / '+productHead));
      for(const name of names)assert.ok(qa.stdout.includes('[regression] suite OK: local/'+name));
      if (trial==='recovered-successor') {
        next=await interrupted(head,run+'-offline');
        return 7;
      }
      // The remote boundary is disabled. Its reply is represented only in this test clone.
      const {s,revision}=simulated(head,run+'-offline');
      next={...s,state:'ok'};
      const result={ok:true,head,archiveHead:head,localRevision:revision,steps:next.steps};
      result.artifacts=orchestrator.collectReleaseArtifacts(next,result);
      assert.equal(rhythm.settleVerifiedRounds(next).length,0);
      assert.ok(orchestrator.recordRun(result,ids,null,next,path.dirname(history)));
      assert.equal(rhythm.settleVerifiedRounds(next).length,0,'worktree archive is not a Git receipt');
      fs.writeFileSync(file('regression/ship-base.txt'),head+'\n');
      state.writeState(next);
      return 0;
    }});
  };
  const settle=value=>{
    const beforeClose=bus.runStatus(id).outcome;
    assert.equal(beforeClose?.state,'settlement-pending',JSON.stringify(beforeClose));
    const notice=require('./scripts/tenonrail-red-watch.cjs').releaseNotice({...owner,kind:'failed',exitCode:7},[],value,beforeClose);
    assert.ok(notice.includes('待核销') && notice.includes('123456') && notice.includes('不再外发'),notice);
    return rhythm.settleVerifiedRounds(value);
  };
  const resumed=await release.resumeInterruptedRepair(run,id,task,repair,{start,settle});
  assert.ok(resumed.ok,'resume after commit '+resumed.why);
  assert.equal((await release.resumeInterruptedRepair(run,id,task,repair,{start,settle})).ok,false);
  assert.equal(starts,1);
  assert.equal(read('verified').successor,next.runId);
  assert.equal(open().length,0);
  const confirmed=bus.runStatus(id).outcome;
  assert.equal(confirmed?.state,'completed',JSON.stringify(confirmed));
  assert.equal(confirmed.onlineRevision,'123456');
  if (trial==='recovered-successor') {
    assert.equal(confirmed.evidence,'recovered-archive');
    const tip=git(machine,'rev-parse','HEAD');
    for (const name of ['deploy-runs','deploy-recovered']) {
      const rel='docs/plan-exec/发布记录/'+name+'.jsonl';
      assert.equal(git(machine,'log','-1','--format=%H','--',rel),tip);
      assert.equal(git(machine,'rev-parse','HEAD:'+rel),git(machine,'hash-object','--path='+rel,rel));
    }
    assert.ok((await release.recoverOwnFailedRelease(next,id)).ok);
    assert.equal(git(machine,'rev-parse','HEAD'),tip);
  }
  assert.equal(rhythm.settleVerifiedRounds(next).length,0);
  assert.equal(git(product,'rev-parse','HEAD'),productHead);
  assert.equal(git(product,'status','--porcelain','--untracked-files=no'),'');
  console.log('[isolated-producer] '+JSON.stringify({mode:trial,mutationStopped:disconnected.stopped,via:connected.calls,realWriterCommits:commits,groups:reds.length,replayedWithoutExtraCommit:true,refused:7,coordinator:'resumeInterruptedRepair',successorQA:2,starts,acknowledged:1,readback:confirmed.state,remote:'simulated',externalWrites:0}));
}

function producerIntegration(root) {
  const fs=require('node:fs'),cp=require('node:child_process'),os=require('node:os'),crypto=require('node:crypto');
  const tmp=fs.realpathSync(os.tmpdir()), base=fs.mkdtempSync(path.join(tmp,'tr-producer-'));
  const machine=path.join(base,'machine'),product=path.join(base,'product');
  const home=require('../../scripts/lib/tenonrail-paths.cjs').projectHome();
  const project=require('../../scripts/lib/tenonrail-paths.cjs').currentProject();
  const env={};
  for(const [name,value] of Object.entries(process.env)) {
    if (/^(?:path|pathext|comspec|systemroot|windir|systemdrive|processor_architecture|number_of_processors|localappdata|appdata|programfiles|programdata|userprofile|username|lang|os|tmp|temp)$/i.test(name)) env[name]=value;
  }
  Object.assign(env,{TENONRAIL_TEST_ISOLATED_PROFILE:process.env.TENONRAIL_TEST_RELEASE_PRODUCER,TENONRAIL_PROJECT:project.project,TENONRAIL_PROJECTS_FILE:path.join(base,'registry.json'),
    TENONRAIL_CONSOLE_KEY_FILE:path.join(base,'test.key'),TENONRAIL_SHIP_WORKTREES:path.join(base,'snapshots'),
    TENONRAIL_ARCHON_HOME:machine,TENONRAIL_STATION:base,TENONRAIL_WRITER_LAUNCHER:path.join(base,'no-external-launcher'),
    GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(base,'no-global'),
    GIT_CONFIG_COUNT:'2',GIT_CONFIG_KEY_0:'core.longpaths',GIT_CONFIG_VALUE_0:'true',
    GIT_CONFIG_KEY_1:'index.threads',GIT_CONFIG_VALUE_1:'1',NODE_PATH:path.join(root,'node_modules')});
  try {
    // domain-fold validates the literal host in the generated bundle. Preserve the
    // registered public name, with no network, account, private configuration or deployer.
    const apkProfile=['apk-copy-replay','apk-mirror-replay'].includes(env.TENONRAIL_TEST_ISOLATED_PROFILE);
    const host=apkProfile ? require('../../scripts/lib/tenonrail-project-config.cjs').host() : 'offline.invalid';
    if (apkProfile) {
      const hook=path.join(base,'no-network.cjs');
      fs.writeFileSync(hook,[
        "function blocked(){require('node:fs').appendFileSync(require('node:path').join(__dirname,'network-refused'),'x');throw Error('offline APK input trial');}",
        "require('node:net').Socket.prototype.connect=blocked;require('node:dgram').Socket.prototype.send=blocked;globalThis.fetch=blocked;"
      ].join('\n'),{flag:'wx'});
      env.NODE_OPTIONS='--require="'+hook.replace(/\\/g,'/')+'"';
    }
    fs.writeFileSync(env.TENONRAIL_PROJECTS_FILE,JSON.stringify({defaultProject:project.project,projects:[{
      project:project.project,productName:project.productName,projectHome:product,takenOver:true,productDirs:project.productDirs,
      server:{host},paths:{webRoot:'/offline'}}]}),{flag:'wx'});
    fs.writeFileSync(env.TENONRAIL_CONSOLE_KEY_FILE,crypto.randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});
    for(const [src,dst] of [[root,machine],[home,product]]) {
      if(!src || !path.isAbsolute(src) || fs.existsSync(dst)) throw Error('invalid source or destination');
      const git=(cwd,...args)=>cp.execFileSync('git',args,{cwd,env,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe']});
      git(base,'clone','-q','--local','--no-hardlinks','--no-tags','--single-branch','--',src,dst);
      git(dst,'remote','remove','origin');
      git(dst,'config','user.name','Isolated Trial');
      git(dst,'config','user.email','trial@example.invalid');
    }
    if (env.TENONRAIL_TEST_ISOLATED_PROFILE==='archive-successor') {
      const rec=require('../../scripts/lib/tenonrail-deliver-receipt.cjs');
      const plan='docs/wip/_drafts/修复-content-version-lists-js-07-sync--20261212130728-b967f0.md';
      const source=path.join(process.env.TENONRAIL_ARCHIVE_ROOT || path.join(path.dirname(root),'tenonrail-clean-archive'),'delivered',path.basename(plan));
      const bytes=fs.readFileSync(source),receipt=rec.read(plan,root);
      if (crypto.createHash('sha256').update(bytes).digest('hex')!=='2380d84afb5243eb1dcc98ace71cd0a0692a7240ba24e4e48c0ea8a7f64af460'
          || !receipt?.ok || receipt.plan!==plan || receipt.phase!=='write' || receipt.opened!==false
          || rec.shaOfText(bytes.toString('utf8'))!==receipt.draftSha) throw Error('缺 53488 当时归档原件或原交付凭据');
      const dir=path.join(machine,'docs/wip/_delivered'),copy=path.join(base,'tenonrail-clean-archive','delivered');
      for (const d of [dir,copy]) fs.mkdirSync(d,{recursive:true});
      fs.writeFileSync(path.join(copy,path.basename(plan)),bytes,{flag:'wx'});
      fs.writeFileSync(rec.receiptPath(plan,dir),JSON.stringify(receipt),{flag:'wx'});
    }
    if (apkProfile) {
      env.CI='1';env.npm_config_offline='true';
      const dest=path.join(machine,'mobile/node_modules');
      if (fs.existsSync(dest) || fs.realpathSync(machine)!==machine) throw Error('临时依赖位置异常');
      fs.cpSync(path.join(root,'mobile/node_modules'),dest,{recursive:true,filter:f=>!fs.lstatSync(f).isSymbolicLink()});
      if (!fs.existsSync(path.join(dest,'@capacitor/cli/bin/capacitor'))) throw Error('缺隔离 Capacitor CLI');
    }
    if (['apk-copy-replay','apk-mirror-replay','watch-successor','archive-successor','heart-successor','product-successor'].includes(env.TENONRAIL_TEST_ISOLATED_PROFILE)) {
      // 直写两把套件会复验文档治理。机器记忆不在 Git，隔离站只取该套件实际读取的一条规矩。
      const rules=require('../../scripts/lib/tenonrail-machine-memory.cjs').read({kind:'rule',match:'结论分流口径'});
      if (rules.length!==1) throw Error('隔离站取不到文档分流规矩');
      const book=path.join(machine,'docs','_机器记忆','_机器记忆.jsonl');
      fs.mkdirSync(path.dirname(book),{recursive:true});
      fs.writeFileSync(book,JSON.stringify(rules[0])+'\n',{flag:'wx'});
    }
    // Windows 命令行长度有限。把隔离回归正文通过标准输入交给子进程，不创建额外脚本。
    const input=runReleaseBranch.toString()+'\n'+unplugProducer.toString()+'\n('+producerTrial.toString()+')().catch(e=>{console.error(e.stack);process.exitCode=1;})';
    const child=cp.spawnSync(process.execPath,['-'],
      {input,cwd:machine,env,windowsHide:true,encoding:'utf8',timeout:1000000,maxBuffer:4*1024*1024});
    const proof=String(child.stdout).split(/\r?\n/).find(s=>s.startsWith('[isolated-producer] '));
    if (apkProfile && fs.existsSync(path.join(base,'network-refused'))) throw Error('隔离试验有对外请求，已阻止');
    if (child.status!==0 || !proof) {
      // 断言失败的具体原因在栈之前。保留首个异常、交接状态和调用位置，且仍按原规则脱敏。
      const rows=String(child.error||child.stderr||child.stdout).split(/\r?\n/).filter(s=>s && !/warning: in the working copy/.test(s));
      const detail=(rows.length>18 ? rows.slice(0,12).concat(rows.slice(-6)) : rows).join(' ');
      throw Error((detail.match(/.{1,300}/gu)||[]).map(s=>require('../../scripts/lib/tenonrail-redact.cjs').redact(s)).join('').slice(0,3100));
    }
    return proof;
  } finally {
    if (fs.realpathSync(base)===base && path.dirname(base)===tmp && path.basename(base).startsWith('tr-producer-')) {
      fs.rmSync(base,{recursive:true,force:true,maxRetries:3});
    }
  }
}

function verifySuiteReplays(pass,check) {
  function sample(name,count,labels,prefix) {
    const red={step:'qa_local',gate:'suite:'+name,
      causes:labels.map(x=>({kind:'assert-fail',text:'[suite '+name+'] '+x}))};
    const before={name:prefix+name,ok:false,status:'failed',asserts:count,
      passed:count-labels.length,failures:labels.map(x=>'[FAIL] '+x)};
    const after={...before,ok:true,status:'passed',passed:count,failures:[]};
    return {name,red,before,after};
  }
  const a=sample('unlisted-field-a',5,['left','right','left'],'local/');
  const b=sample('unlisted-field-b',21,['right'],'');
  const matches=(x,initial=x.before,final=x.after,origin=x.before)=>
    check(x.red,x.name,initial,final,origin);
  pass('两组未写专线的普通套件按各自真名和断言计数复验，顺序变化不改变同一组失败',
    matches(a) && matches(b) && check(b.red,b.name,b.before,b.after)
      && matches(a,{...a.before,failures:[...a.before.failures].reverse()}));
  pass('原轮同名断言丢失一次、移花接木、变更组名或替换首跑回执都不能通过',
    !matches(a,{...a.before,passed:3,failures:a.before.failures.slice(0,2)})
      && !matches(a,{...a.before,failures:['[FAIL] left','[FAIL] right','[FAIL] right']})
      && !matches(a,b.before) && !matches(a,a.before,b.after)
      && !matches(a,a.before,a.after,{...a.before,asserts:6,passed:3})
      && !matches(a,a.before,a.after,{...a.before,failures:['[FAIL] left','[FAIL] right','[FAIL] foreign']})
      && !matches({...a,red:{...a.red,gate:b.red.gate}}));
  pass('零断言、通过数矛盾、异常和超时不能授权复验。只见修后结果或仍有一组红也不能交接',
    !matches(a,a.after,a.after) && !matches(a,a.before,a.before)
      && !matches(a,{...a.before,asserts:0,passed:0})
      && !matches(a,{...a.before,passed:3})
      && !matches(a,a.before,{...a.after,passed:4})
      && !matches(a,a.before,{...a.after,asserts:4,passed:4})
      && !matches(a,a.before,{...a.after,failures:['[FAIL] left']})
      && ['timeout','exception','missing'].every(status=>
        !matches(b,{...b.before,status}) && !matches(b,b.before,{...b.after,status})));
}

async function run() {
  try { require('../lib/product-root.cjs').productRoot(repoRoot()); } catch (e) {
    if (/产品根缺唯一接管项目/.test(e.message)) return { name: 'local/release-selfheal-verify', ok: true, lines: ['[OK] 独立公开仓未接管产品：产品套件不适用，跳过'] };
    throw e;
  }
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  if (['1','recovery','recovered-successor','domain-successor','supervised-successor','supervised-interrupted','supervised-impact','supervised-receipt','apk-copy-replay','apk-mirror-replay','watch-successor','archive-successor','heart-successor','product-successor'].includes(process.env.TENONRAIL_TEST_RELEASE_PRODUCER)) {
    try {
      const detail=producerIntegration(ROOT);
      pass(process.env.TENONRAIL_TEST_RELEASE_PRODUCER.startsWith('apk-')?'原构建红在隔离双树复验，交接后不外发':
        process.env.TENONRAIL_TEST_RELEASE_PRODUCER==='supervised-receipt'?'同一冻结报告缺活仓写入凭据时拒绝交接，实证恢复后原单只续发一次':
        process.env.TENONRAIL_TEST_RELEASE_PRODUCER==='watch-successor'?'56616 册外自检在联接树原例复验，模拟远端':
        process.env.TENONRAIL_TEST_RELEASE_PRODUCER==='archive-successor'?'53488 归档相位和两处原锚，进化机派单，监督两件交回，模拟远端':
        process.env.TENONRAIL_TEST_RELEASE_PRODUCER==='product-successor'?'58192 双仓原刀复现，子任务经排障、交付、落刀接回原派发，模拟后继和远端':
        process.env.TENONRAIL_TEST_RELEASE_PRODUCER==='heart-successor'?'37856 双锁按冻结原刀重建，隔离双仓两次真实入库，停在交接':
        process.env.TENONRAIL_TEST_RELEASE_PRODUCER==='recovery'?'双仓失败原账与恢复账一同入库，模拟远端':'独立双仓两组真实失败经过进化机、直写者、连续入库、交接和收件箱，模拟远端',true,detail);
    } catch (e) {pass('独立双仓交接演练',false,e.message);}
    if (!ok) return {name:'local/release-selfheal-verify',ok,lines};
  }
  {
    const bus=require(path.join(ROOT,'scripts/lib/tenonrail-console-bus.cjs'));
    const evo=require(path.join(ROOT,'scripts/tenonrail-evolution-machine.cjs'));
    const plan={kind:'planned',project:'sample',taskId:'A',runId:'original',intentId:'release',input:'发版'};
    const order={...plan,kind:'release-repair-assigned',actor:'tenonrail-evolution-machine',roundId:'round',
      productHead:'a'.repeat(40),snapshot:'b'.repeat(40),before:'c'.repeat(40),anchor:'d'.repeat(64),
      groups:[{step:'qa_local',gate:'suite:example'}]};
    const active=[plan,{...plan,kind:'running'},order];
    const live={...plan,runId:'round',state:'failed',shipReadHead:order.snapshot,shipProductHead:order.productHead};
    const outcome=(rows,needs=[])=>bus.releaseOutcome(plan,order,[],live,rows,needs);
    const expected=outcome(active);
    pass('失败轮交监督时保留任务、派发、指纹及组名，外发待核和取消优先',
      expected.state==='repair-pending' && expected.why.includes('--task-id=A --repair-order='+order.anchor)
      && expected.why.includes('suite:example') && outcome(active,['upload_fast']).state==='external-pending'
      && outcome([...active,{...plan,kind:'skill-cancelled'}]).state==='cancelled');
    pass('异项目、异任务、旧终态、被接收、另一派发都不能重用施工单',
      !bus.repairOrder(active,'other','A') && !bus.repairOrder(active,'sample','other')
      && ['failed','completed','running','release-repair-resumed','skill-cancelled'].every(kind=>
        !bus.repairOrder([...active,{...plan,kind}],'sample','A'))
      && !bus.repairOrder([...active,{...plan,runId:'later'}],'sample','A'));
    const audit=(input,taskId,extra)=>[{...plan,taskId,input,runId:'inspect',...extra},
      {...plan,taskId,input,runId:'inspect',kind:'completed',exitCode:0}];
    pass('同项目只读核对、补齐、进度及参数形式不得替换发版计划或冲掉已派单',
      ['A','B'].every(task=>['核对发版','进度','补齐本轮发版','先不要部署'].every(input=>
        [audit(input,task),audit('发版',task,{releaseAction:input})].every(events=>
          bus.repairOrder([...active,...events],'sample','A')===order && outcome([...active,...events]).state==='repair-pending'))));
    pass('已解析的交付商店包及新起链会使旧单失效，不误认查询',
      ['交付商店包','商店包发版','升号发版','打壳发版','热更发版','发版'].every(input=>
        !bus.repairOrder([...active,...audit(input,'B')],'sample','A')));
    verifySuiteReplays(pass,evo.suiteReplayCheck);
    const match=evo.matchesReleaseAssertions;
    const original={step:'qa_local',gate:'suite:sample',causes:['x','y'].map(label=>
      ({kind:'assert-fail',text:'[suite sample] '+label}))};
    const observed=['[FAIL] y','[FAIL] x'];
    pass('同套件错断言、少一条、多一条、冒名、截断和空证据不能代替原红',
      match(original,'sample',observed) && !match(original,'foreign',observed)
      && !match({...original,causes:[]},'sample',observed)
      && [[],['[FAIL] y'],['[FAIL] x','[FAIL] z'],observed.concat('[FAIL] z'),['[FAIL] y','[FAIL] xyz']]
        .every(lines=>!match(original,'sample',lines)));
    const spec={step:'ship_ready',gate:'(step)',causes:[{kind:'assert-fail',text:'ship-spec-lock：原条款'}]};
    pass('就绪规范复验仍须命中原条款',match(spec,'ship-spec-lock',['[FAIL] 原条款'])
      && !match(spec,'ship-spec-lock',['[FAIL] 另一条款']));
  {
    // 37856 两套生成器的原始失败标签。旧套件行号不是前像位置，取证靠变量和原文。
    const {deriveReleaseHeart}=require('../../scripts/lib/tenonrail-draft-fill-heart.cjs');
    const file='content/css/content-app.css', from='transform: translate3d(0, 100%, 0);',
      delay='transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1) 60ms;';
    const before=['.player {',from,delay,'}','keep'].join('\n');
    const after=['.player {','transform: translate3d(0, 30%, 0);','opacity: 0;','}','keep'].join('\n');
    for (const [suite,line,old,legacy] of [
      ['content-css-content-app-css-cfbf-heart',6619,from,false],['content-app-heart',6637,delay,true]
    ]) {
      const label=file+':'+line+' 仍有现网原文（负锁）';
      const extra='  pass("另有行为要求", s0.endsWith("keep"), lines);';
      const source=[
        '/** 写稿机 --fill 焊的预修改负锁。 */','// 源稿：docs/wip/_drafts/origin.md',
        'function run() {','  const lines=[];',
        '  function pass(name,ok) {if (!ok) lines.push("[FAIL] "+name);}',
        "  const s0 = fs.readFileSync(path.join("+(legacy?"baseFor(ROOT, '"+file+"')":'PROJ')+", '"+file+"'), 'utf8');",
        legacy ? "  pass('"+label+"', s0.indexOf("+JSON.stringify(old)+") >= 0, lines);"
          : '  pass('+JSON.stringify(label)+', s0.includes('+JSON.stringify(old)+'), lines);',
        extra,'  return lines;','}','module.exports = { name: "local/'+suite+'", run: run };'
      ].join('\n');
      const run=(src,body)=>require('node:vm').runInNewContext(src+'\nrun()',{
        module:{}, ROOT,PROJ:ROOT,baseFor:()=>ROOT,path,fs:{readFileSync:f=>f===path.join(ROOT,file)?body:''}
      },{timeout:1000});
      const failures=Array.from(run(source,after));
      const ctx={suite,source,productFile:file,before,after,failures};
      const candidate=deriveReleaseHeart(ctx);
      const a=candidate && require('./heart-drift.cjs').findAsserts(candidate);
      pass(suite+' 原文锁必须从单一前像及失败行派生，保留独立总检和其余行为断言',
        !run(source,before).length && failures.length===1 && failures[0]==='[FAIL] '+label
        && candidate?.includes(extra) && a.some(item=>item.file===file && after.includes(item.lit) && !before.includes(item.lit))
        && !run(candidate,after).length && !run(candidate,after.replace(/\n/g,'\r\n')).length
        && [before,after.replace('30%','90%'),after.replace('opacity: 0;',''),after.replace('keep',old+'keep'),
          after+after,after.replace('keep','drop')].every(body=>run(candidate,body).length));
      pass(suite+' 拒绝混组、串件、重复、仅删除、放松行为判据和错误来源',[
        {suite:'other-heart'},{productFile:'../'+file},{productFile:'content/x.css'},
        {before:before+old},{after:after+old},{after:before.replace(old,'')},
        {failures:[]},{failures:failures.concat(failures)},{failures:['[FAIL] 另有行为要求']},
        {failures:failures.concat('[FAIL] 另有行为要求')},{failures:['[FAIL] [suite other-heart] '+label]},
        {source:source.replace('// 源稿：','// 错稿：')},{source:source.replace('const s0 =','const s1 =')},
        {source:source.replace(', lines);', ' || true, lines);')}
      ].every(change=>deriveReleaseHeart({...ctx,...change})===null));
    }
  }
    const pathForImpact='scripts/lib/tenonrail-debug-handoff.cjs';
    const impact={latestTest:'red',remaining:1,impactChecks:7,directChecks:1,recheckSuites:['arch-parts-sync']};
    const verifyImpact=delta=>evo.repairImpact({...impact,...delta},pathForImpact);
    pass('影响红只能转同单待复验，缺回执、数量不符、越界套件和未验一律拒绝',
      verifyImpact({})?.join()==='arch-parts-sync' && !verifyImpact({impactIncomplete:true})
      && !verifyImpact({directChecks:0}) && !verifyImpact({remaining:2}) && !verifyImpact({recheckSuites:[]})
      && !verifyImpact({recheckSuites:['unrelated']}) && !verifyImpact({recheckSuites:['../other']}));
    pass('按单交件只接机器源码，原测试、产品、发版签名和核销边界不随之开放',
      evo.releaseRepairPath('scripts/lib/tenonrail-debug-handoff.cjs')
      && ['scripts/../outside.cjs','scripts/tenonrail-release-auto.cjs','scripts/lib/tenonrail-console-gate.cjs',
        'regression/local/debug-handoff.cjs','content/user.js','scripts/lib/tenonrail-deploy-state.cjs'].every(p=>!evo.releaseRepairPath(p)));
  }
  const { repairAdmission, startRepairRound, recoverOwnFailedRelease } = require(path.join(ROOT, 'scripts', 'tenonrail-release-auto.cjs'));
  const { dispatchFailedRound:dispatch,settleVerifiedRounds }=require(path.join(ROOT,'scripts/tenonrail-evolution-rhythm.cjs'));
  const toolbox = require(path.join(ROOT, 'scripts/lib/tenonrail-red-repair-machine.cjs'));
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-round-repairs-'));
  try {
    {
      const release=require(path.join(ROOT,'scripts/tenonrail-release-auto.cjs'));
      const orch=require(path.join(ROOT,'scripts/deploy-orchestrator.cjs'));
      const failureLines=(step,chainReds=[])=>{
        const lines=[];
        orch.logStepFailure({log:line=>lines.push(line),chainReds},step);
        return lines;
      };
      const oldCause="[suite tenonrail-package] [接管] Cannot find module './tenonrail-paths.cjs'";
      const steps=[
        {step:'qa_local',gate:'suite:tenonrail-package',causes:[oldCause]},
        {step:'qa_local',gate:'suite:shell-fingerprint-gate',causes:[]},
        {step:'qa_local',gate:'regression-local',causes:[]},
        {step:'preflight',gate:'(step)',causes:[]},
      ];
      const QA=failureLines('qa_local',steps).join('\n');
      const safe=['apk_upload','publish_ota','upload_fast','verify','prune_ota'].every(id=>{
        const msg=failureLines(id,steps).join('\n');
        return msg.includes('不得重发') && !/node |--only=/.test(msg);
      });
      pass('子进程与归档均按实际套件定位，保留原始原因，外部阶段不给重发命令',
        (QA.match(/--only=/g)||[]).length===2 && QA.includes('--only=tenonrail-package')
        && QA.includes('--only=shell-fingerprint-gate') && QA.includes('regression-local 核对')
        && !/<红套件>|回人写|单跑/.test(QA) && safe
        && release.repairSummary({runId:'archive',reds:steps},[]).includes(oldCause));
      const old='[tenonrail] 下一步（定位）：node scripts/publish-mobile-native-ota.cjs --skip-export';
      const child='[tenonrail] > node C:/snapshot/scripts/publish-mobile-native-ota.cjs --skip-export';
      const guard='[发版守卫] 工作区有 2 件**未提交的产品改动**，禁止发版';
      const emitted=failureLines('publish_ota');
      const original={stdoutFile:'deploy-2026-01-02T01-02-03-004Z.stdout.txt',steps:[{id:'publish_ota',status:'error'}]};
      const prove=rows=>{
        fs.writeFileSync(path.join(dir,original.stdoutFile),rows.join('\r\n'));
        return release.retainedOtaGuardRefused(original,dir);
      };
      pass('旧轮根据原边界，新轮根据稳定标记。无边界、重入和已执行均不准认作未发送',
        prove([child,guard,old]) && prove([child,guard,...emitted])
        && prove([child,guard,emitted[0],'任意新版说明'])
        && !prove([child,guard]) && !prove([child,guard,old,...emitted])
        && !prove([child,guard,child,...emitted]) && !prove([guard,child,...emitted])
        && !prove([child,guard,'[tenonrail] publish-mobile-native-ota',...emitted])
        && !prove([child,guard,...emitted,'[tenonrail] publish-mobile-native-ota']));
    }
    const leaseProof = [
      'const gate=require("./scripts/lib/tenonrail-console-gate.cjs");',
      'const machine=require("./scripts/tenonrail-evolution-machine.cjs");',
      // 两个入口对运行中状态都会答“缺失败终态”。记录真正到达的入口和原参数。
      'const producer=machine.repairGeneratedRelease, arrived=[];',
      'machine.repairGeneratedRelease=function(st,...rest){arrived.push(st);return producer(st,...rest);};',
      'const release=require("./scripts/tenonrail-release-auto.cjs");',
      'const root=process.cwd(), id="lease-fixture", args=["发版"];',
      'Object.assign(process.env,gate.issueEnv(id,"release-auto"),gate.actionEnv(root,id,"tenonrail-release-auto",args,"fixture-task"));',
      'const repair=release.bindReleaseRepair(args);',
      'const now=Date.now;Date.now=()=>now()+15*60*1000;',
      'try {',
      '  const same={consoleRunId:id,taskId:"fixture-task",state:"running"};',
      '  const invalid=producer(same);',
      '  const next=repair(same);',
      '  const wrong=repair({...same,consoleRunId:"other-round"});',
      '  const foreignTask=repair({...same,taskId:"other-task"});',
      '  process.exitCode=!gate.verify(process.env,"release-auto").ok && invalid.why.includes("需要原中控派发凭据") &&',
      '    arrived.length===1 && arrived[0]===same && foreignTask.why.includes("需要原中控派发凭据") &&',
      '    next.why.includes("缺失败终态") && wrong.why.includes("需要原中控派发凭据") ? 0 : 1;',
      '} finally { Date.now=now; }'
    ].join('\n');
    const leaseKey=path.join(dir,'lease-fixture-key');
    fs.writeFileSync(leaseKey,require('node:crypto').randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});
    const lease=require('node:child_process').spawnSync(process.execPath,['-e',leaseProof],{
      cwd:ROOT,env:{...process.env,TENONRAIL_CONSOLE_KEY_FILE:leaseKey},encoding:'utf8',timeout:8000,
    });
    pass('长质检过令牌时限仍将原轮交进化机施工入口一次，过期直入、跨轮、跨任务均拒绝',lease.status===0,lease.stderr?.slice(-200));

    const sample = {runId:'round-one',consoleRunId:'console-one',state:'failed',shipReadHead:'a'.repeat(40),shipProductHead:'d'.repeat(40),
      steps:[{id:'apk_upload',status:'skipped'}], reds:[{step:'preflight',gate:'时钟'},{step:'qa_local',gate:'判据'}]};
    const archiveCalls = [];
    const archiveIo = {
      claim: async (_root, lock) => {
        archiveCalls.push(lock);
        return async () => { archiveCalls.push('release-lock'); };
      },
      finish: async runId => {
        archiveCalls.push(runId);
        return { ok:true, recovery:{revision:'791001'} };
      },
    };
    const external = {...sample,preset:'store',effects:{apk_upload:{phase:'confirmed'}}};
    const noWrite = await recoverOwnFailedRelease({...external,effects:{}},sample.consoleRunId,archiveIo);
    const wrong = await recoverOwnFailedRelease(external,'another-console',archiveIo);
    const resumed = await recoverOwnFailedRelease(external,sample.consoleRunId,archiveIo);
    pass('仅同任务且开始外写的失败轮进入原轮恢复，锁在恢复后释放',
      noWrite===null && wrong===null && resumed?.recovery?.revision==='791001'
      && archiveCalls.join(',')==='pipeline,round-one,release-lock');

    const calls = [], inbox = new Map();
    const sha = c => c.repeat(40);
    const proof = (key,red,anchor,before,commit) => ({key,anchor,proof:{before,commit,gate:red.gate,command:['verify']}});
    const io = {dir, diagnose: red => { calls.push(red.gate); return { gate:red.gate, evidence:[red.message || red.gate] }; },
      git:()=>({status:0,stdout:sha('c')}),
      queue: row => { if (!inbox.has(row.fingerprint)) inbox.set(row.fingerprint,row); return inbox.get(row.fingerprint); }};
    const first = dispatch(sample,io), repeat = dispatch(sample,io);
    const item = [...inbox.values()][0];
    pass('同轮两个红全部交进化机诊断、只签收一次，绝不调用修红处方',
      first.received && repeat.received && !first.ready && calls.join() === '时钟,判据' && inbox.size === 1
      && item.receiver === 'tenonrail-evolution-machine' && item.members.length === 2 && item.skipped[0] === 'apk_upload');
    pass('错快照和外部结果未核对时不认领',
      !dispatch({...sample,shipReadHead:sha('b')},io).received &&
      !dispatch({...sample,runId:'round-two',effects:{upload_fast:{phase:'uncertain'}}},io).received && calls.length===2);
    const implementation=fs.readFileSync(path.join(ROOT,'scripts/tenonrail-release-auto.cjs'),'utf8');
    const branchRoot=path.join(dir,'live-branch');
    const branchInbox=[];
    const branch=(text,ok=true,repeated=false,ready=true)=>runReleaseBranch(text,sample,
      ()=>({ok}),()=>({ready,actions:[],retry:ready?{machineHead:sha('c')}:undefined}),
      value=>dispatch(value,{dir:branchRoot,queue:row=>{branchInbox.push(row);return row;}}),repeated);
    const connected=branch(implementation), disconnected=branch(unplugProducer(implementation));
    // First execution with a fresh directory and the real diagnosis receiver.
    // Neither an earlier test nor an injected readProof can satisfy this check.
    const folder=path.join(branchRoot,sample.runId);
    const files=fs.readdirSync(folder);
    const diagnoses=files.filter(f=>f.endsWith('.evolution.json')).map(f=>JSON.parse(fs.readFileSync(path.join(folder,f),'utf8')));
    pass('断开主路径时进化机接手未产出候选，原组逐项落诊断，不能凭接单重发',
      branchInbox.length===1 && branchInbox[0].receiver==='tenonrail-evolution-machine'
      && branchInbox[0].members.length===sample.reds.length && diagnoses.length===sample.reds.length
      && sample.reds.every(red=>diagnoses.some(entry=>entry.engine==='tenonrail-evolution-machine'
        && entry.runId===sample.runId && entry.diagnosis.step===red.step && entry.diagnosis.gate===red.gate))
      && !files.includes('handoff.json') && !files.includes('verified.json')
      && disconnected.result.received && !disconnected.result.ready && !disconnected.result.retry
      && !disconnected.retry && disconnected.stopped);
    const repeatOnly=branch(implementation,true,true), notSealed=branch(implementation,false);
    const notReady=branch(implementation,true,false,false);
    pass('运行发版正式失败分支，原轮归档后调进化机。摘掉这条调用只剩接单、无施工和续发',
      connected.calls.join()==='archive,evolution' && connected.retry===connected.result.retry && !connected.stopped
      && disconnected.calls.join()==='archive,diagnose' && disconnected.result.received
      && !disconnected.retry && !disconnected.result.ready && disconnected.stopped);
    pass('重复红和未入库不许进施工，施工无解不许起后继轮',
      [repeatOnly,notSealed].every(item=>item.calls.join()==='archive,diagnose' && item.stopped && !item.retry)
      && notReady.calls.join()==='archive,evolution' && !notReady.retry && notReady.stopped);
    let dropped;
    try {branch(implementation.replace('retryProof=handoff.retry;','retryProof=undefined;'));}
    catch (e) {dropped=e;}
    pass('变异丢弃交接凭据后读取冻结提交失败，无法继续',
      !!connected.retry && dropped?.name==='TypeError' && /machineHead/.test(dropped.message));
    io.readProof = (key,red,anchor)=>red.gate==='时钟' ? proof(key,red,anchor,sha('a'),sha('c')) : null;
    pass('全部红有真实提交凭据才可重新发起复验',
      dispatch({...sample,runId:'round-three',reds:[sample.reds[0]]},io).ready);
    pass('旧格式“已入库”文本不能批准重跑',!dispatch({...sample,runId:'round-four',reds:[sample.reds[0]]},
      {...io,readProof:()=>({actions:['病毒库 bump（已入库）']})}).ready);
    pass('修复后并发更换机器提交拒绝重跑',!dispatch({...sample,runId:'round-five',reds:[sample.reds[0]]},
      {...io,git:()=>({status:0,stdout:sha('e')})}).ready);
    const dual=(id,start)=>dispatch({...sample,runId:id},{...io,git:()=>({status:0,stdout:sha('f')}),
      readProof:(key,red,anchor)=>proof(key,red,anchor,sha(red.gate==='时钟'?'a':start),sha(red.gate==='时钟'?'c':'f'))});
    const consecutive=dual('both-verified','c');
    pass('两组复验提交连续时选最后一笔冻结，夹入无归属提交时拒绝重跑',
      consecutive.retry?.machineHead===sha('f') && !dual('both-with-gap','e').ready);
    const old={...sample,runId:'legacy-accepted'};
    const oldDir=path.join(dir,old.runId);
    const digest=value=>require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
    fs.mkdirSync(oldDir);
    const oldAnchor=digest([old.consoleRunId,old.shipReadHead,old.reds]);
    fs.writeFileSync(path.join(oldDir,'origin.json'),JSON.stringify(oldAnchor));
    fs.writeFileSync(path.join(oldDir,digest(old.reds[0])+'.json'),JSON.stringify({tried:['病毒库 bump（已入库）'],committed:true}));
    const legacy=dispatch(old,{...io,readProof:undefined});
    pass('旧轮进化机重新接手诊断，旧成功文字不能授权重跑',!legacy.ready && legacy.received
      && inbox.has('round-'+oldAnchor) && fs.readdirSync(oldDir).filter(n=>n.endsWith('.evolution.json')).length===2);
    const forged={...sample,runId:'old-shape-proof',reds:[sample.reds[0]]};
    dispatch(forged,{...io,readProof:undefined});
    const forgedDir=path.join(dir,forged.runId);
    const forgedAnchor=JSON.parse(fs.readFileSync(path.join(forgedDir,'origin.json'),'utf8'));
    const key=digest(forged.reds[0]);
    fs.writeFileSync(path.join(forgedDir,key+'.json'),JSON.stringify(proof(key,forged.reds[0],forgedAnchor,sha('a'),sha('c'))));
    pass('旧处方即使填满 SHA 和命令字段也不能替代本次进化机复验',!dispatch(forged,{...io,readProof:undefined}).ready);
    const admission = {state:'failed',phase:'admission',runId:'first-admission',consoleRunId:'console-admission',
      taskId:'task-admission',admissionHead:'a'.repeat(40),shipProductHead:'d'.repeat(40),
      effects:{},steps:[],reds:[{step:'shell-bump',gate:'判据',message:'iron-rules failure'}]};
    const missing = dispatch(admission,io);
    const itemAdmission = [...inbox.values()].find(row=>row.runId==='first-admission');
    pass('冻结前准入红以原任务供修红认领，无快照也留准确证据',
      !missing.ready && itemAdmission?.source==='release-admission' && itemAdmission?.taskId===admission.taskId
      && itemAdmission?.admissionHead===admission.admissionHead && !itemAdmission.snapshotHead);
    pass('准入回执拒绝夹带快照或外部作用',!dispatch({...admission,shipReadHead:admission.admissionHead},io).ready
      && !dispatch({...admission,effects:{publish_ota:{}}},io).ready);
    let attempts=0, handoffs=0;
    const healed = repairAdmission('shell-bump',()=>({ok:++attempts===2,why:'iron-rules'}),{
      handoff(phase,reason,repeated) {
        handoffs++;
        return dispatch({...admission,runId:'admission-ready',reds:[{step:phase,gate:'时钟',message:reason}]},io);
      },
      valid(retry) { return retry.consoleRunId===admission.consoleRunId && retry.productHead===admission.shipProductHead; },
    });
    pass('准入修红复验提交有效时，原发版动作仅续一次',healed.ok && attempts===2 && handoffs===1);
    attempts=0;
    const invalid=repairAdmission('shell-bump',()=>{attempts++;return {ok:false,why:'red'};},{
      handoff:()=>({ready:true,retry:{}}),valid:()=>false,
    });
    pass('修复身份不符保持准入阻断',!invalid.ok && attempts===1);
    handoffs=0;
    const failedAgain=repairAdmission('shell-bump',()=>({ok:false,why:'red again'}),{
      handoff(phase,why,repeated) { handoffs++; return repeated ? {ready:false} : {ready:true,retry:{}}; },
      valid:()=>true,
    });
    pass('确证后重试仍红，记录一次新失败并停止',!failedAgain.ok && handoffs===2);
    const watch=require(path.join(ROOT,'scripts/tenonrail-red-watch.cjs')).releaseNotice;
    const notice=watch({kind:'failed',intentId:'release',runId:'parent',taskId:'task',exitCode:7},
      [{runId:'parent',kind:'release-admission-failed',stage:'shell-bump',why:'本轮铁律'},
       {runId:'older',kind:'release-admission-failed',why:'旧轮红'}]);
    const failedNotice={kind:'failed',intentId:'release',runId:'parent',taskId:'task',exitCode:7};
    const groups=watch(failedNotice,[],{consoleRunId:'parent',reds:[
      {step:'preflight',message:'token="internal、secret ｜ fragment" '+'x'.repeat(700)},
      {step:'qa_local',gate:'suite:a'},{step:'qa_local',gate:'suite:b'}]});
    pass('守望整轮三组首尾保留，跨分隔符凭据必须整体脱敏',
      groups.includes('preflight') && groups.includes('suite:a') && groups.includes('suite:b')
      && !/internal|secret|fragment/.test(groups));
    pass('守望只报告本次派发的真实准入失败',notice.includes('task · parent') && notice.includes('本轮铁律')
      && !notice.includes('旧轮红') && !watch({kind:'running',intentId:'release',runId:'parent'},[]));
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  const fixture=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ship-retry-fixture-'));
  try {
    const cp=require('node:child_process');
    const clock=require(path.join(ROOT,'scripts/tenonrail-virus-clock.cjs'));
    const stamp='regression/local/virus-stamp.txt';
    const gitAt=(cwd,...args)=>cp.spawnSync('git',args,{cwd,encoding:'utf8',windowsHide:true});
    function useGit(cwd,...args) {
      const result=gitAt(cwd,...args);
      if (result.status!==0) throw Error(result.stderr);
      return result.stdout.trim();
    }
    const git=(...args)=>gitAt(fixture,...args);
    const commit=(root,name)=>useGit(root,'-c','user.name=Retry Fixture','-c','user.email=retry@example.invalid','commit','-qm',name);
    const seed=(root,rel,data)=>{
      fs.mkdirSync(path.dirname(path.join(root,rel)),{recursive:true});
      fs.writeFileSync(path.join(root,rel),data);
      useGit(root,'add','--',rel);
    };
    useGit(fixture,'init','-q');
    seed(fixture,stamp,'old stamp\n');
    commit(fixture,'initial stamp');
    seed(fixture,'content/probe.js','export const probe = true;\n');
    commit(fixture,'new product');
    const snapshot=useGit(fixture,'rev-parse','HEAD');
    const product=path.join(fixture,'product');
    fs.mkdirSync(product);
    useGit(product,'init','-q');
    seed(product,'content/probe.js','export const probe = true;\n');
    commit(product,'product head');
    const productHead=useGit(product,'rev-parse','HEAD');
    const red={step:'qa_local',gate:'virus-clock',causes:[{text:'产品提交不得晚于病毒库'}]};
    const failed={state:'failed',finishedAt:new Date().toISOString(),preset:'ota_fast',runId:'clock-red',consoleRunId:'same-console',shipReadHead:snapshot,shipProductHead:productHead,reds:[red]};
    let restarts=0;
    const dir=path.join(fixture,'repairs');
    const pending=new Map();
    const opts={dir,git,queue:row=>{pending.set(row.fingerprint,row);return row;}};
    pass('时钟确实红，进化机接受具体失败且不擅动 Git',
      !clock.virusFresh(fixture).ok && dispatch(failed,opts).received && git('rev-parse','HEAD').stdout.trim()===snapshot);
    clock.bumpVirusStamp(fixture);
    useGit(fixture,'add','--',stamp);
    commit(fixture,'verified producer repair fixture');
    const commitHead=git('rev-parse','HEAD').stdout.trim();
    const proven=clock.virusFresh(fixture).ok;
    opts.readProof=(key,_red,anchor)=>proven ? {key,anchor,proof:{before:snapshot,commit:commitHead,gate:red.gate,
      command:['scripts/tenonrail-virus-clock.cjs']}} : null;
    const repaired=dispatch(failed,opts);
    const again=dispatch(failed,opts);
    pass('真实 Git 时钟修复入库后，发版回读已有复验而不再运行修法',repaired.ready && again.ready
      && clock.virusFresh(fixture).ok && repaired.retry.machineHead===commitHead);
    if (repaired.ready) {
      const verifyIo={root:fixture,product,git:gitAt,repairDir:opts.dir,expectedProductHead:productHead,state:()=>failed,cancelled:()=>false,
        start:(_preset,runId,head,env)=>{
          if (runId===failed.consoleRunId && head===repaired.retry.machineHead && env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD===productHead) restarts++;
          return 0;
        }};
      const admitted={ok:true,head:repaired.retry.machineHead};
      const resumed=await startRepairRound(repaired.retry,failed.runId,failed.consoleRunId,'ota_fast',admitted,verifyIo);
      const wrong=await startRepairRound(repaired.retry,failed.runId,failed.consoleRunId,'ota_fast',admitted,
        {...verifyIo,expectedProductHead:'e'.repeat(40)});
      pass('新轮复用原派发和产品提交，冻结已验证修复提交；换产品拒发',resumed.ok && !wrong.ok && restarts===1);
      const next={state:'ok',runId:'clock-green',consoleRunId:failed.consoleRunId,shipReadHead:admitted.head};
      const online={runId:next.runId,consoleRunId:next.consoleRunId,ok:true,preset:'ota_fast',at:'2026-12-10T01:05:00Z',
        shipIdentity:{snapshotHead:admitted.head,productHead,onlineRevision:'7788'},effects:{verify:{receipt:{checked:true,revision:'7788'}}}};
      const prev={runId:failed.runId,consoleRunId:failed.consoleRunId,ok:false,preset:'ota_fast',at:'2026-12-10T01:00:00Z',
        shipIdentity:{snapshotHead:snapshot,productHead}};
      const settleOpts={read:()=>[],repairDir:opts.dir,isAncestor:(a,b)=>git('merge-base','--is-ancestor',a,b).status===0};
      const issue = { at:prev.at, summon:'technical red', receiver:'tenonrail-evolution-machine',
        source:'release-close', scope:'release', fingerprint:'round-case', runId:prev.runId,
        consoleRunId:prev.consoleRunId, snapshotHead:snapshot, members:[{step:'qa_local',gate:red.gate}] };
      const good = {...online, steps:[{id:'qa_local',status:'ok'}]};
      const attempts = [];
      const close = (success, issues, failure = prev) => settleVerifiedRounds(
        {...next,consoleRunId:success.consoleRunId},fixture,{...settleOpts,read:()=>[...issues,...attempts],
          put:row=>{attempts.push(row);return {ok:true};},history:{damagedLines:[],rows:[failure,success]}});
      close({...good,consoleRunId:'other-task'},[issue]);
      close({...good,shipIdentity:{...good.shipIdentity,productHead:'e'.repeat(40)}},[issue]);
      close(good,[{...issue,runId:'unproved'}],{...prev,runId:'unproved'});
      pass('同档同门变绿，错派发、错产品或原轮缺修复凭据均保留待办',attempts.length===0);
      const premature=settleVerifiedRounds(next,fixture,{...settleOpts,history:{damagedLines:[],rows:[prev,{...online,effects:{}}]}});
      const verifyFile=path.join(opts.dir,failed.runId,'verified.json');
      const incomplete=value=>settleVerifiedRounds(next,fixture,{...settleOpts,history:{damagedLines:[],rows:[prev,value]}});
      pass('已取得线上回执仍须先验证原组对应步骤，漏步或红步不能写 verified',
        !incomplete(online).length && !incomplete({...online,steps:[{id:'qa_local',status:'error'}]}).length
        && !fs.existsSync(verifyFile));
      const deferred={...good,steps:[...good.steps,{id:'prune_ota',status:'deferred'}],
        effects:{...good.effects,prune_ota:{phase:'uncertain',receipt:{status:'failed'}}}};
      pass('线上已验但清理待核，原交接与旧单不得核销',
        !incomplete(deferred).length && !fs.existsSync(verifyFile) && attempts.length===0);
      const originalProof=path.join(opts.dir,failed.runId,'handoff.json');
      const disk=fs.readFileSync(originalProof,'utf8');
      const tamper=JSON.parse(disk);
      tamper.groups[0].gate='not-the-original-gate';
      fs.writeFileSync(originalProof,JSON.stringify(tamper));
      const changed=incomplete(good);
      const stolen=await startRepairRound(repaired.retry,failed.runId,failed.consoleRunId,'ota_fast',admitted,verifyIo);
      pass('篡改磁盘交接后内存仍绿也禁止续发、写 verified 或消待办',
        !stolen.ok && restarts===1 && !changed.length && !fs.existsSync(verifyFile));
      fs.writeFileSync(originalProof,disk);
      const settled=incomplete(good);
      const repeated=incomplete(good);
      const written=JSON.parse(fs.readFileSync(path.join(opts.dir,failed.runId,'verified.json'),'utf8'));
      let swallowed=false;
      try {
        settleVerifiedRounds(next,fixture,{...settleOpts,history:{damagedLines:[],rows:[prev,good]},
          read:()=>[issue],put:()=>({ok:true})});
      } catch(error) {swallowed=/仍能读到/.test(error.message);}
      pass('回执只报写入成功但待办仍在，不得宣称核销',swallowed);
      attempts.length=0;
      close(good,[issue]);
      pass('同派发、同产品、原轮修复及线上回执齐备方确认收件箱',attempts.length===1
        && attempts[0].runId===prev.runId && attempts[0].successor===good.runId);
      pass('以同任务在线读回关闭原失败轮，并只写一次终态回执',!premature.length && settled.join()===failed.runId
        && !repeated.length && written.successor===next.runId && written.onlineRevision==='7788');
    }
  } finally {fs.rmSync(fixture,{recursive:true,force:true});}

  // 临时 Git 仓使用真实的域依赖生成器。两个仓分别冻结机器和产品，不外发。
  {
    const fs=require('node:fs'),cp=require('node:child_process'),os=require('node:os');
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'evolution-producer-'));
    const machine=path.join(temp,'machine'),product=path.join(temp,'product');
    const git=(cwd,...args)=>cp.execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
    const put=(rel,bytes)=>{const f=path.join(machine,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,bytes);};
    const saveCommit=(cwd,message)=>git(cwd,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm',message);
    for (const cwd of [machine,product]) {fs.mkdirSync(cwd);git(cwd,'init','-q');fs.writeFileSync(path.join(cwd,'root.txt'),'fixture');git(cwd,'add','--','root.txt');saveCommit(cwd,'fixture');}
    try {
      require('../lib/fixture-tree.cjs').copyRuntime(ROOT,machine,['scripts/tenonrail-domain-deps.cjs']);
      for(const domain of ['home','messages','player']) put('regression/domains/'+domain+'/deps-slice.json',JSON.stringify({
        domain,slice:'fixture',platform:[],files:['content/a.js'],versionList:'content/list.php'}));
      put('content/a.js','window.FromFixture = 1;\n');
      put('content/list.php',"'a.js'\n");
      const rel='regression/domains/home/deps.json';
      put(rel,'{}\n');
      put('regression/local/domain-deps-home.cjs',"module.exports={generatedDomain:'home'};");
      put('regression/run.cjs',[
        "if(process.argv.slice(2).join(' ')!=='local --only=domain-deps-home')process.exit(2);",
        "console.log('[regression] suite: local/domain-deps-home');",
        "require('../scripts/tenonrail-domain-deps.cjs').configOf('home');",
        "const r=require('node:child_process').spawnSync(process.execPath,['scripts/tenonrail-domain-deps.cjs','--domain=home'],{encoding:'utf8'});",
        "process.stdout.write(r.stdout||'');process.exit(r.status??2);"].join('\n'));
      git(machine,'add','--','scripts','regression','content');saveCommit(machine,'stale generated dependency');
      const head=git(machine,'rev-parse','HEAD'),productHead=git(product,'rev-parse','HEAD');
      const failed={runId:'failed-deps',consoleRunId:'original-dispatch',shipReadHead:head,shipProductHead:productHead,
        state:'failed',reds:[{step:'qa_local',gate:'suite:domain-deps-home',message:'H6 与现扫不一致'}],effects:{}};
      let writes=0;
      const work={
        root:machine,product,dir:path.join(temp,'jobs'),queue:row=>row,
        git:(...args)=>cp.spawnSync('git',args,{cwd:machine,encoding:'utf8',windowsHide:true}),
        snapshot:{materialize({sha,productSha,runId}) {
          const wt=path.join(temp,runId);git(machine,'worktree','add','--detach',wt,sha);
          return {ok:true,sha,wt,productSha};
        },teardown({wt}) {git(machine,'worktree','remove','--force',wt);}},
        commit(file,bytes,source,reason) {
          if(file!==rel || require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(machine,file))).digest('hex')!==source) return false;
          put(file,bytes);git(machine,'add','--',file);saveCommit(machine,reason);writes++;return true;
        }
      };
      const evo=require(path.join(ROOT,'scripts/tenonrail-evolution-machine.cjs'));
      const repair=evo.repairGeneratedRelease || dispatch;
      const wrong=repair({...failed,runId:'other-product',shipProductHead:'e'.repeat(40)},work);
      const first=repair(failed,work);
      const again=repair(failed,work);
      const produced=JSON.parse(fs.readFileSync(path.join(machine,rel),'utf8'));
      pass('派生声明真实复红，进化机驱动产生端、核验候选、提交后交原派发；重复接手无二次写',
        !wrong.ready && first.ready && again.ready && writes===1 && first.retry.consoleRunId===failed.consoleRunId
        && first.retry.productHead===productHead && first.retry.machineHead===git(machine,'rev-parse','HEAD')
        && produced.files[0].provides.includes('FromFixture'),first.why+' / '+again.why);
      const quota='scripts/tenonrail-quota.cjs', total='scripts/tenonrail-total.cjs';
      put(quota,'function quota(capacity, used) {\n  return capacity + used;\n}\nmodule.exports=quota;\n');
      put(total,'function total(price, units) {\n  return price - units;\n}\nmodule.exports=total;\n');
      put('regression/local/stock-total.cjs',[
        "const quota=require('../../scripts/tenonrail-quota.cjs');",
        "const total=require('../../scripts/tenonrail-total.cjs');",
        'module.exports=function(){',
        'let failures=0;',
        "for(const [a,b,want] of [[11,4,7],[8,8,0],[12,2,10]]) if(quota(a,b)!==want){console.log('[FAIL] quota('+a+','+b+') should subtract used from capacity; expected '+want+' got '+quota(a,b));failures++;}",
        "for(const [a,b,want] of [[6,4,24],[9,2,18],[8,0,0]]) if(total(a,b)!==want){console.log('[FAIL] total('+a+','+b+') should multiply price by units; expected '+want+' got '+total(a,b));failures++;}",
        "if(!failures) console.log('[OK] combined total and quota');return failures?1:0;};",
      ].join('\n'));
      put('regression/run.cjs',[
        "if(process.argv[3]!=='--only=stock-total')process.exit(2);",
        "console.log('[regression] suite: local/stock-total');",
        "process.exitCode=require('./local/stock-total.cjs')();",
      ].join('\n'));
      git(machine,'add','--',quota,total,'regression');saveCommit(machine,'unregistered two-source failure');
      const composite={...failed,runId:'inferred-source-group',taskId:'task-source-group',preset:'store',
        finishedAt:new Date().toISOString(),shipReadHead:git(machine,'rev-parse','HEAD'),
        reds:[{step:'qa_local',gate:'suite:stock-total',message:'one suite contains two source failures'}]};
      let proposedCount=0;
      const written=[];
      const batch={...work,dir:path.join(machine,'.tenonrail','release-repairs'),proposeInferred(source,scope,failures){
        proposedCount++;
        if(!failures.includes('[FAIL] '+scope.function+'('))throw Error('原红没有定位到该函数');
        if(process.env.TENONRAIL_TEST_INSTALLED_LOCAL_AUTHOR==='1')return evo.proposeLocalExpression(source,scope,failures);
        return {quota:'capacity - used',total:'price * units'}[scope.function];
      },commit(file,bytes,expected,reason){
        if(![quota,total].includes(file) || require('node:crypto').createHash('sha256')
          .update(fs.readFileSync(path.join(machine,file))).digest('hex')!==expected)return false;
        put(file,bytes);git(machine,'add','--',file);saveCommit(machine,reason);written.push(file);
        return written.length!==1;
      }};
      const interruptedComposite=repair(composite,batch);
      const deploy=require(path.join(ROOT,'scripts/tenonrail-release-auto.cjs'));
      const check=(st,dispatch,task)=>deploy.interruptedRepairRound(st,dispatch,task,machine);
      const evidence=check(composite,composite.consoleRunId,composite.taskId);
      {
        const gap={...composite,runId:'before-intent',steps:[{id:'qa_local',status:'error'}]};
        const proof='docs/plan-exec/发布记录/deploy-runs.jsonl';
        const row={ok:false,runId:gap.runId,consoleRunId:gap.consoleRunId,steps:gap.steps,
          shipIdentity:{snapshotHead:gap.shipReadHead,productHead:gap.shipProductHead}};
        const attempt=input=>check(input,input.consoleRunId,input.taskId);
        const missing=attempt(gap);
        put(proof,JSON.stringify(row)+'\n');
        const intact=attempt(gap);
        const wrong=attempt({...gap,shipProductHead:'a'.repeat(40)});
        const published=attempt({...gap,steps:[...gap.steps,{id:'upload_fast',status:'ok'}]});
        const ordinary=deploy.interruptedRepairRound(gap,gap.consoleRunId,gap.taskId,machine,true);
        put(proof,JSON.stringify({...row,runId:'prior'})+'\n'+JSON.stringify(row)+'\n');
        pass('交接前退出仅凭同派发首轮失败实账进入复核，缺账、换产品、外发、普通失败和重复轮均不重启',
          !missing && intact===gap.runId && !wrong && !published && !ordinary && !attempt(gap));
      }
      pass('恢复只接受已开始施工的原派发、原任务和未外发状态',evidence===composite.runId
        && !check(composite,'wrong-dispatch',composite.taskId) && !check(composite,composite.consoleRunId,'wrong-task')
        && !check({...composite,effects:{apk_upload:{phase:'confirmed'}}},composite.consoleRunId,composite.taskId));
      let stateNow=composite;
      let restartCount=0;
      let archiveCount=0;
      let closedCount=0;
      let resumedComposite;
      let neverConsumed=0;
      const notClosed=await deploy.resumeInterruptedRepair(composite.runId,composite.consoleRunId,composite.taskId,
        ()=>({ready:true,retry:{machineHead:git(machine,'rev-parse','HEAD')}}),{
          state:()=>neverConsumed?{...composite,runId:'other',state:'ok'}:composite,
          valid:()=>composite.runId,bus:{releaseCancelled:()=>false,runStatus:()=>({runs:[composite]})},
          archive:{sealFailedRuns:()=>({ok:true}),sealTerminalRun:()=>({ok:true})},
          prepare:()=>({ok:true}),start:async()=>{neverConsumed++;return {ok:true,exitCode:0};},settle:()=>[]});
      pass('后继归档成功但未取得原轮核销回执，恢复不能报绿',!notClosed.ok && notClosed.pendingSettlement===composite.runId && neverConsumed===1);
      const resumedRelease=await deploy.resumeInterruptedRepair(evidence,composite.consoleRunId,composite.taskId,st=>{
        resumedComposite=repair(st,batch);return resumedComposite;
      },{
        state:()=>stateNow,valid:check,bus:{releaseCancelled:()=>false,runStatus:()=>({runs:[composite]})},
        archive:{sealFailedRuns:()=>({ok:true}),sealTerminalRun(){archiveCount++;return {ok:true};}},
        prepare:(_stamp,head)=>({ok:true,head}),settle(){closedCount++;return [composite.runId];},
        async start(proof,previous,dispatch,preset,admitted){
          return deploy.startRepairRound(proof,previous,dispatch,preset,admitted,{
            root:machine,product,expectedProductHead:productHead,state:()=>stateNow,cancelled:()=>false,
            git:(cwd,...args)=>cp.spawnSync('git',args,{cwd,encoding:'utf8'}),
            start(_preset,id,head,env){
              if(id!==composite.consoleRunId || env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD!==productHead || head!==proof.machineHead)return 9;
              restartCount++;
              stateNow={...composite,runId:'successor-source-group',state:'ok'};
              return 0;
            },
          });
        },
      });
      const repeatedComposite=repair(composite,batch);
      pass('未登记的一把套件自动定位两份源码，修后写入续接，原轮只取得一份组合凭据',
        !interruptedComposite.ready && resumedComposite?.ready && repeatedComposite.ready
        && proposedCount===2 && written.join()===quota+','+total
        && resumedComposite.retry.machineHead===git(machine,'rev-parse','HEAD'),
        [interruptedComposite.why,resumedComposite?.why,repeatedComposite.why].join(' / '));
      pass('中断的多文件施工由原派发恢复，续发一次并归档后继轮',
        resumedRelease.ok && restartCount===1 && archiveCount===1 && closedCount===1,resumedRelease.why);

      const authoredPath='scripts/tenonrail-remaining.cjs';
      const scope={path:authoredPath,function:'remaining',variables:['capacity','used'],
        contract:'Return how many slots of capacity remain after using used slots.'};
      const broken='function remaining(capacity, used) {\n  return capacity + used;\n}\nmodule.exports=remaining;\n';
      put(authoredPath,broken);
      put('regression/local/slot-count.cjs','module.exports='+JSON.stringify({localRepairScope:scope})+';');
      put('regression/run.cjs',[
        "if(process.argv.slice(2).join(' ')!=='local --only=slot-count')process.exit(2);",
        "console.log('[regression] suite: local/slot-count');",
        "if(process.env.TENONRAIL_DISPATCH_PROOF==='fixture-private-grant')process.exit(7);",
        "const fn=require('../scripts/tenonrail-remaining.cjs');let bad=false;",
        "for(const [a,b,n] of [[11,4,7],[3,0,3],[8,8,0]]){if(fn(a,b)!==n){console.log('[FAIL] remaining('+a+','+b+') expected '+n+' but got '+fn(a,b));bad=true;}}",
        "if(!bad)console.log('[OK] all slot inputs');process.exit(bad?1:0);"
      ].join('\n'));
      git(machine,'add','--',authoredPath,'regression');saveCommit(machine,'standalone novel source bug');
      const novel={...failed,runId:'unknown-source-fixture',shipReadHead:git(machine,'rev-parse','HEAD'),
        reds:[{step:'qa_local',gate:'suite:slot-count',message:'remaining reports incorrect stock',
          causes:[{kind:'assert-fail',text:'[suite slot-count] remaining(11,4) expected 7 but got 15'}]}]};
      let authorCalls=0,authorWrites=0;
      const local={...work,propose(source,scope,failures) {
        authorCalls++;
        if(!failures.includes('[FAIL] remaining(11,4)')) throw Error('original red missing');
        return process.env.TENONRAIL_TEST_INSTALLED_LOCAL_AUTHOR==='1' ? evo.proposeLocalExpression(source,scope,failures) : 'capacity - used';
      },commit(file,bytes,source,reason) {
        if(file!==authoredPath || require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(machine,file))).digest('hex')!==source) return false;
        put(file,bytes);git(machine,'add','--',file);saveCommit(machine,reason);authorWrites++;
        return false; // 真实提交后、收回回执前中断
      }};
      // 复现的是 remaining，但原轮还有别的断言。不能只凭套件名送给局部施工。
      const spill={...novel,runId:'mixed-registered-assertions',reds:[{...novel.reds[0],
        causes:[...novel.reds[0].causes,{kind:'assert-fail',text:'[suite slot-count] graph ownership'}]}]};
      let leaked=0;
      const heldScope=repair(spill,{...local,propose(){leaked++;return 'capacity';}});
      const heldDir=path.join(work.dir,spill.runId);
      const notes=fs.readdirSync(heldDir).filter(f=>f.includes('.unresolved-')).map(f=>JSON.parse(fs.readFileSync(path.join(heldDir,f),'utf8')));
      pass('混合断言复红时零候选零提交，按登记范围留存无解凭据',
        heldScope.received && !heldScope.ready && !leaked && !authorWrites && notes.length===1
        && notes[0].scopeEvidence?.reason==='outside-registered-assertion' && notes[0].reproduced
        && notes[0].scopeEvidence.function===scope.function && !fs.existsSync(path.join(heldDir,'handoff.json')));
      const rejected=repair({...novel,runId:'unverified-candidate'}, {...local,propose:()=> 'capacity'});
      pass('离线候选未过原套件时，拒绝入库和起后继轮',!rejected.ready && !authorWrites && git(machine,'rev-parse','HEAD')===novel.shipReadHead);
      let interrupted;
      const originalGrant=process.env.TENONRAIL_DISPATCH_PROOF;
      try {
        process.env.TENONRAIL_DISPATCH_PROOF='fixture-private-grant';
        interrupted=repair(novel,local);
      } finally {
        if(originalGrant===undefined) delete process.env.TENONRAIL_DISPATCH_PROOF;
        else process.env.TENONRAIL_DISPATCH_PROOF=originalGrant;
      }
      const resumed=repair(novel,local);
      const replay=repair(novel,local);
      pass('进化机离线施工、同判据复验，提交后中断沿原授权恢复只写一次',
        !interrupted.ready && resumed.ready && replay.ready && authorCalls===1 && authorWrites===1
        && resumed.retry.consoleRunId===novel.consoleRunId && resumed.retry.productHead===productHead,
        [interrupted.why,resumed.why,replay.why].join(' / '));
      const otherPath='scripts/tenonrail-balance.cjs';
      const secondScope={...scope,path:otherPath};
      put(authoredPath,broken);
      put(otherPath,broken);
      put('regression/local/slot-balance.cjs','module.exports='+JSON.stringify({localRepairScope:secondScope})+';');
      const runner=fs.readFileSync(path.join(machine,'regression/run.cjs'),'utf8')
        .replace("if(process.argv.slice(2).join(' ')!=='local --only=slot-count')process.exit(2);",
          "const suite=process.argv[3].slice(7);if(!['slot-count','slot-balance'].includes(suite))process.exit(2);")
        .replace("console.log('[regression] suite: local/slot-count');","console.log('[regression] suite: local/'+suite);")
        .replace("require('../scripts/tenonrail-remaining.cjs')","require(suite==='slot-count'?'../scripts/tenonrail-remaining.cjs':'../scripts/tenonrail-balance.cjs')");
      put('regression/run.cjs',runner);
      git(machine,'add','--',authoredPath,otherPath,'regression');saveCommit(machine,'two independent root causes');
      const multi={...novel,runId:'two-roots',shipReadHead:git(machine,'rev-parse','HEAD'),
        reds:[novel.reds[0],{step:'qa_local',gate:'suite:slot-balance',message:'independent slot balance',
          causes:[{kind:'assert-fail',text:'[suite slot-balance] remaining(11,4) expected 7 but got 15'}]}]};
      let writesAcrossGroups=0;
      const grouped={...work,propose:()=> 'capacity - used',commit(file,bytes,source,reason){
        if(![authoredPath,otherPath].includes(file) || require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(machine,file))).digest('hex')!==source) return false;
        put(file,bytes);git(machine,'add','--',file);saveCommit(machine,reason);writesAcrossGroups++;return true;
      }};
      const both=repair(multi,grouped),twice=repair(multi,grouped);
      pass('同轮两个不同产出方分别修复，并在最终双树重验两组；回放零重复提交',
        both.ready && twice.ready && writesAcrossGroups===2 && both.retry.machineHead===git(machine,'rev-parse','HEAD'),
        [both.why,twice.why].join(' / '));
      let successors=0;
      const next=both.ready && await require(path.join(ROOT,'scripts/tenonrail-release-auto.cjs')).startRepairRound(
        both.retry,multi.runId,multi.consoleRunId,'store',{ok:true,head:both.retry.machineHead}, {
          root:machine,product,repairDir:grouped.dir,expectedProductHead:productHead,
          state:()=>({...multi,preset:'store',finishedAt:new Date().toISOString()}),cancelled:()=>false,
          git:(cwd,...args)=>cp.spawnSync('git',args,{cwd,encoding:'utf8'}),
          start(preset,dispatch,head,env) {
            if (preset!=='store' || dispatch!==multi.consoleRunId || head!==git(machine,'rev-parse','HEAD')
                || env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD!==productHead) return 7;
            successors++;
            return 0;
          },
        });
      pass('同轮两组真实提交和复验一起交回发版机，原派发只启动一份后继轮',
        next?.ok && next.exitCode===0 && successors===1 && writesAcrossGroups===2);
      put('scripts/ship-native-app.cjs', [
        "if (process.argv[2]!=='--verify-apk-inputs') process.exit(7);",
        "console.error('[FAIL] open screen catalog differs');",
        "console.error('[FAIL] APK inputs failed: bundle');",
        'process.exitCode=1;',
      ].join('\n'));
      git(machine,'add','--','scripts/ship-native-app.cjs');saveCommit(machine,'APK replay fixture');
      const build={...multi,runId:'apk-build-replay',shipReadHead:git(machine,'rev-parse','HEAD'),
        reds:[{step:'apk_build',gate:'(step)',causes:[{kind:'assert-fail',text:'APK inputs failed: bundle'},
          {kind:'assert-fail',text:'open screen catalog differs'}]}]};
      const replayed=repair(build,grouped);
      const buildDir=path.join(grouped.dir,build.runId);
      const proofs=fs.readdirSync(buildDir).filter(name=>name.endsWith('.apk-replay.json'));
      const replayProof=proofs.length===1 && JSON.parse(fs.readFileSync(path.join(buildDir,proofs[0]),'utf8'));
      const repeatedBuild=repair(build,{...grouped,snapshot:{materialize(){throw Error('已复验不重复运行');}}});
      pass('APK 红自动复验原双树，只写一份复红回执，缺修复提交继续阻止续发',!replayed.ready
        && !repeatedBuild.ready && replayed.why===repeatedBuild.why && replayProof?.status==='reproduced'
        && replayProof.machineHead===build.shipReadHead && replayProof.productHead===productHead && writesAcrossGroups===2);
      const different={...build,runId:'apk-different-cause',reds:[{...build.reds[0],causes:[build.reds[0].causes[0],
        {kind:'assert-fail',text:'different failure'}]}]};
      const otherFailure=repair(different,grouped);
      pass('同一 APK 阶段输出不同故障时不算复现原红', !otherFailure.ready && otherFailure.why.includes('红因未匹配'));
      {
      // Before the read-only switch existed, invoking the native CLI could select a default action.
      put('scripts/ship-native-app.cjs',"throw Error('旧发版入口不可调用');\n");
      put('scripts/sync-content-bundle.cjs',[
        "// scripts/tenonrail-page-build.cjs produced this error in a different, isolated worktree.",
        "console.error(\"[FAIL] EPERM: operation not permitted, open 'Y:/.build/page/run-fresh/canonical/index.html'\");",
        "process.exitCode=1;"
      ].join('\n'));
      git(machine,'add','--','scripts/ship-native-app.cjs','scripts/sync-content-bundle.cjs');saveCommit(machine,'before read-only APK command');
      const oldApk={...build,runId:'legacy-page-only',shipReadHead:git(machine,'rev-parse','HEAD'),
        reds:[{step:'apk_build',gate:'(step)',causes:[{kind:'assert-fail',text:"EPERM: operation not permitted, open 'X:/.build/page/run-old/canonical/index.html'"}]}]};
      const oldResult=repair(oldApk,grouped);
      const originalDir=path.join(grouped.dir,oldApk.runId);
      const evidenceFile=fs.readdirSync(originalDir).find(name=>name.endsWith('.apk-replay.json'));
      const page=evidenceFile && JSON.parse(fs.readFileSync(path.join(originalDir,evidenceFile),'utf8'));
      pass('老提交只在隔离页面入口复现同一只读文件，工作树路径可变，禁止据此续发',
        !oldResult.ready && page?.pageOnly && page.status==='reproduced'
        && page.command.join()==='scripts/sync-content-bundle.cjs' && !page.candidates.length
        && !fs.existsSync(path.join(originalDir,'handoff.json')) && writesAcrossGroups===2,oldResult.why);
      const prod='scripts/tenonrail-bundle-source.cjs';
      const helper='scripts/tenonrail-batch.cjs';
      const commitLog=[];
      // The synthetic repository has the same independent snapshot contract as the APK producer.
      put('regression/local/ship-snapshot.cjs',[
        "const read=require('../../scripts/tenonrail-bundle-source.cjs');",
        "module.exports=()=>!read.childEnv || !read.childEnv().TENONRAIL_SHIP_READ_HEAD;"
      ].join('\n'));
      put('regression/run.cjs',[
        "if (process.argv.slice(2).join(' ')==='local --only=ship-snapshot') {",
        " console.log('[regression] suite: local/ship-snapshot');",
        " const pass=require('./local/ship-snapshot.cjs')();",
        " console.log((pass?'[OK] ':'[FAIL] ')+'child snapshot environment');",
        " console.log('[regression] suite asserts=1: local/ship-snapshot');",
        " console.log('[regression] suite '+(pass?'OK':'FAIL')+': local/ship-snapshot');",
        " if(pass) console.log('[regression] all passed');",
        " process.exit(pass?0:1);",
        "}",runner
      ].join('\n'));
      git(machine,'add','--','regression/local/ship-snapshot.cjs','regression/run.cjs');
      const checked={...work,commit(file,bytes,expected,reason){
        if(![prod,helper].includes(file) || require('node:crypto').createHash('sha256')
          .update(fs.readFileSync(path.join(machine,file))).digest('hex')!==expected)return false;
        put(file,bytes);git(machine,'add','--',file);saveCommit(machine,reason);commitLog.push(file);
        return commitLog.length!==1;
      }};
      put(prod,["'use strict';","delete process.env.TENONRAIL_SHIP_READ_ROOT;","delete process.env.TENONRAIL_SHIP_READ_HEAD;",
        "module.exports=()=>process.env.TENONRAIL_SHIP_READ_HEAD;"].join('\n'));
      put('scripts/ship-native-app.cjs',[
        "if (process.argv[2]!=='--verify-apk-inputs') process.exit(7);",
        "const head=process.env.TENONRAIL_SHIP_READ_HEAD;",
        "const read=require('./tenonrail-bundle-source.cjs');",
        "if (!head || read()!==head || !process.env.TENONRAIL_SHIP_READ_ROOT) {",
        " console.error('[FAIL] open screen catalog differs');",
        " console.error('[FAIL] APK inputs failed: bundle');process.exitCode=1;",
        "} else console.log('[OK] APK inputs verified');",
      ].join('\n'));
      {
        const simple=fs.readFileSync(path.join(machine,prod),'utf8');
        put(prod,simple+"\nmodule.exports.review=()=>require('node:child_process').spawnSync(process.execPath,['-v'],{env:process.env});\n");
        git(machine,'add','--',prod,'scripts/ship-native-app.cjs');saveCommit(machine,'launcher inherits both contexts');
        const job={...build,runId:'apk-parent-and-child',shipReadHead:git(machine,'rev-parse','HEAD')};
        const stopped=repair(job,checked),dir=path.join(checked.dir,job.runId);
        const evidence=fs.readdirSync(dir).find(name=>name.endsWith('.apk-replay.json'));
        const replay=evidence && JSON.parse(fs.readFileSync(path.join(dir,evidence),'utf8'));
        pass('导入件还创建子进程，只验证了父环境的候选不得提前入库',
          !stopped.ready && replay?.status==='reproduced' && replay.launchers?.join()===prod && !replay.candidates.length
          && !fs.existsSync(path.join(dir,'source-intent.json')) && !fs.existsSync(path.join(dir,'handoff.json'))
          && !commitLog.length && git(machine,'rev-parse','HEAD')===job.shipReadHead,stopped.why);
        // Indirect child launchers need not import child_process in this file.
        // The old APK-only acceptance path would commit this incomplete candidate.
        put(prod,simple+"\nmodule.exports.childEnv=()=>({...process.env});\n");
        git(machine,'add','--',prod);saveCommit(machine,'parent restored but child receives frozen environment');
        const indirect={...build,runId:'apk-indirect-launcher',shipReadHead:git(machine,'rev-parse','HEAD')};
        let premature=0;
        const denied=repair(indirect,{...checked,commit(){premature++;return false;}}),side=path.join(checked.dir,indirect.runId);
        pass('主入口已绿仍须通过快照契约，间接传播给子进程不得提前写入',
          !denied.ready && !premature && denied.why.includes('child snapshot environment')
          && !fs.existsSync(path.join(side,'source-intent.json')) && !fs.existsSync(path.join(side,'handoff.json'))
          && !commitLog.length && git(machine,'rev-parse','HEAD')===indirect.shipReadHead,denied.why);
        put(prod,simple);
      }
      git(machine,'add','--',prod,'scripts/ship-native-app.cjs');saveCommit(machine,'producer erased parent snapshot');
      const apkFault={...build,runId:'apk-import-repair',shipReadHead:git(machine,'rev-parse','HEAD')};
      const lost=repair(apkFault,checked),restored=repair(apkFault,checked),again=repair(apkFault,checked);
      const afterApk=git(machine,'rev-parse','HEAD');
      const cli=cp.spawnSync(process.execPath,[prod],{cwd:machine,encoding:'utf8'});
      pass('APK 原入口复红后修复导入方，入库回执中断不再重复提交，产品提交保持不变',
        !lost.ready && restored.ready && again.ready && restored.retry.machineHead===afterApk
        && again.retry.productHead===productHead && commitLog.join()===prod && cli.status===0
        && git(machine,'diff','--name-only',apkFault.shipReadHead,afterApk)===prod,
        [lost.why,restored.why,again.why].join(' / '));

      put(helper,[
        'function remainder(limit, used) {',
        '  if (used >= limit) return 0;',
        '  const left = limit + used;',
        '  return left;',
        '}',
        'module.exports=remainder;',
      ].join('\n'));
      put('regression/local/branch-limit.cjs',[
        "const remainder=require('../../scripts/tenonrail-batch.cjs');",
        "module.exports=function(){let failed=false;",
        "for (const [a,b,n] of [[8,3,5],[12,9,3],[8,8,0],[2,9,0],[6,0,6]]) {",
        " if (remainder(a,b)!==n){console.log('[FAIL] remainder('+a+','+b+') wanted '+n);failed=true;}}",
        "if(!failed) console.log('[OK] remainder');return failed?1:0;};",
      ].join('\n'));
      put('regression/run.cjs',[
        "if(process.argv[3]==='--only=unmapped'){console.log('[regression] suite: local/unmapped');console.log('[FAIL] unknown machine state');process.exit(1);}",
        "const probe=process.argv[3].slice(7);",
        "if(['example-heart','shell-fingerprint-gate'].includes(probe)){",
        " console.log('[regression] suite: local/'+probe);",
        " for(const failure of require('./local/'+probe+'.cjs').errors)console.log('[FAIL] '+failure);",
        " process.exitCode=1;return;}",
        "if(process.argv[3]!=='--only=branch-limit')process.exit(2);",
        "console.log('[regression] suite: branch-limit');",
        "console.log('[OK] example [FAIL] is quoted in a passing assertion');",
        "process.exitCode=require('./local/branch-limit.cjs')();",
      ].join('\n'));
      put('regression/local/unmapped.cjs','module.exports={};');
      // Preserve the two 00:41 assertion shapes without depending on a live
      // ledger, the existence of an old draft or any particular product checkout.
      const scopeExamples={
        'example-heart':['js-07-sync-library.php:5 替换锚符合开刀相位','js-09-home.php:36 替换锚符合开刀相位'],
        'shell-fingerprint-gate':['预检只核冻结版本，不能再升一次号'],
      };
      for(const [name,errors] of Object.entries(scopeExamples))
        put('regression/local/'+name+'.cjs',"require('../../scripts/tenonrail-batch.cjs');module.exports="+JSON.stringify({errors})+";");
      git(machine,'add','--',helper,'regression');saveCommit(machine,'branch arithmetic regression');
      const branch={...multi,runId:'repair-branch',shipReadHead:git(machine,'rev-parse','HEAD'),
        reds:[{step:'qa_local',gate:'suite:branch-limit'}]};
      const mixed={...branch,runId:'unknown-before-known',reds:[{step:'qa_local',gate:'suite:unmapped'},...branch.reds]};
      const partial=repair(mixed,checked);
      const mixedFiles=fs.readdirSync(path.join(checked.dir,mixed.runId));
      pass('首组无法定位时仍复验后组，未齐不提交不续发',!partial.ready && commitLog.length===1
        && mixedFiles.filter(f=>f.includes('.unresolved-')).length===1
        && mixedFiles.filter(f=>f.includes('.candidate-')).length===1
        && !mixedFiles.includes('handoff.json') && !mixedFiles.includes('source-intent.json')
        && git(machine,'rev-parse','HEAD')===mixed.shipReadHead,partial.why);
      const unknown=JSON.parse(fs.readFileSync(path.join(checked.dir,mixed.runId,mixedFiles.find(f=>f.includes('.unresolved-'))),'utf8'));
      pass('未识别的状态保留为未分类，不能凭空指定根因',
        unknown.scopeEvidence?.check==='unclassified' && unknown.scopeEvidence.inspected.length===0);
      const example={...branch,runId:'unmapped-draft-and-shell',reds:Object.entries(scopeExamples).map(([name,errors])=>({
        step:'qa_local',gate:'suite:'+name,causes:errors.map(text=>({kind:'assert-fail',text})),
      }))};
      const held=repair(example,checked);
      const at=path.join(checked.dir,example.runId);
      const receipts=fs.readdirSync(at).filter(f=>f.includes('.unresolved-')).map(f=>JSON.parse(fs.readFileSync(path.join(at,f),'utf8')));
      const classified=(gate,check,owner,count)=>receipts.some(r=>r.step==='qa_local' && r.gate==='suite:'+gate
        && r.reproduced && r.assertions===count && r.scopeEvidence?.check===check
        && r.scopeEvidence.reason==='no-bounded-site' && r.scopeEvidence.sites===0 && r.scopeEvidence.route==='inferred'
        && r.scopeEvidence.owner===owner && r.scopeEvidence.inspected.join()===helper);
      pass('开刀相位与壳号旧断言分别复红并记录取证位置，不准用责任文件扩大施工范围',
        held.received && !held.ready && receipts.length===2 && !fs.existsSync(path.join(at,'handoff.json'))
        && !fs.existsSync(path.join(at,'source-intent.json')) && git(machine,'rev-parse','HEAD')===branch.shipReadHead
        && classified('example-heart','draft-phase','scripts/lib/tenonrail-draft-fill-heart.cjs',2)
        && classified('shell-fingerprint-gate','frozen-shell-contract','regression/local/shell-fingerprint-gate.cjs',1)
        && !evo.diagnoseReleaseRed({...example.reds[1],causes:[{kind:'assert-fail',text:'另一处错误'}]}).check,
        held.why);
      const fixed=repair(branch,checked);
      pass('原套件含多分支及局部量时只有唯一可证的改动入库',fixed.ready
        && commitLog.join()===[prod,helper].join() && fs.readFileSync(path.join(machine,helper),'utf8').includes('limit - used'),
        fixed.why);
      put(helper,fs.readFileSync(path.join(machine,helper),'utf8').replace('limit - used','limit + used'));
      put('regression/local/branch-limit.cjs',fs.readFileSync(path.join(machine,'regression/local/branch-limit.cjs'),'utf8')
        .replace('[[8,3,5],[12,9,3],[8,8,0],[2,9,0],[6,0,6]]','[[4,2,2]]'));
      git(machine,'add','--',helper,'regression');saveCommit(machine,'insufficient evidence');
      const ambiguous={...branch,runId:'ambiguous-branch',shipReadHead:git(machine,'rev-parse','HEAD')};
      const withheld=repair(ambiguous,checked);
      pass('减法和除法均可满足单个反例时，拒绝猜测和续发',!withheld.ready && withheld.why.includes('无法区分')
        && commitLog.length===2 && git(machine,'rev-parse','HEAD')===ambiguous.shipReadHead,withheld.why);
      // The same observation traverses two producers. Neither one-file patch is sufficient.
      put(prod,[
        'function writeRun(row) {',
        '  return { taskId: row.project, project: row.project, runId: row.runId };',
        '}',
        'module.exports=writeRun;',
      ].join('\n'));
      put(helper,[
        'function readRun(record) {',
        '  return { taskId: record.taskId, project: record.project, runId: record.taskId };',
        '}',
        'module.exports=readRun;',
      ].join('\n'));
      put('regression/local/transfer.cjs',[
        "const first=require('../../"+prod+"');",
        "const next=require('../../"+helper+"');",
        "module.exports=()=>{let failures=0;",
        " for(const key of ['a','b']){const row={taskId:'job'+key,project:'p',runId:'run'+key};",
        " const actual=next(first(row));",
        " if(JSON.stringify(row)!==JSON.stringify(actual)){failures++;console.log('[FAIL] writeRun() taskId -> readRun() runId failed '+key);}}",
        " if(!failures)console.log('[OK] full task identity');return failures?1:0;};",
      ].join('\n'));
      put('regression/run.cjs',[
        "if(process.argv[3]!=='--only=transfer')process.exit(2);",
        "console.log('[regression] suite: transfer');",
        "process.exitCode=require('./local/transfer.cjs')();"
      ].join('\n'));
      git(machine,'add','--',helper,prod,'regression');saveCommit(machine,'status projection drift');
      const transfer={...multi,runId:'transfer-fields',shipReadHead:git(machine,'rev-parse','HEAD'),
        reds:[{step:'qa_local',gate:'suite:transfer'}]};
      const coupled=repair(transfer,checked), settled=repair(transfer,checked);
      pass('两处状态传递同时出错，须组合通过且撤去任一处均复红，复入不重复提交',
        coupled.ready && settled.ready && commitLog.slice(2).join()===[prod,helper].join()
        && git(product,'rev-parse','HEAD')===productHead && coupled.retry.machineHead===settled.retry.machineHead,coupled.why);
      put(helper,fs.readFileSync(path.join(machine,helper),'utf8').replace('runId: record.runId','runId: record.taskId, allowed: record.denied'));
      git(machine,'add','--',helper);saveCommit(machine,'authority cannot be inferred');
      const restricted={...transfer,runId:'restricted-fields',shipReadHead:git(machine,'rev-parse','HEAD')};
      const stop=repair(restricted,checked);
      pass('记录含权限字段，拒绝推断或改写权限，不提交',!stop.ready && commitLog.length===4
        && git(machine,'rev-parse','HEAD')===restricted.shipReadHead,stop.why);
      }
      for(const unsafe of ['process.exit()','capacity;1','capacity + global','capacity / used + 1']) {
        let blocked=false;try{evo.applyLocalExpression(broken,scope,unsafe);}catch{blocked=true;}
        pass('拒绝函数范围之外的候选 '+unsafe,blocked);
      }
    } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  }
  const prior = toolbox.run({apply:false,source:'evolution',reds:[]});
  pass('通用工具不从发版红账隐式取红或回放旧处方', prior.summary==='无红文本'
    && !toolbox.repairReleaseGroup && !require(path.join(ROOT,'scripts/tenonrail-release-auto.cjs')).autoHeal);
  const {matchesLocalRepair}=require(path.join(ROOT,'scripts/tenonrail-evolution-machine.cjs'));
  const lineScope=require(path.join(ROOT,'regression/local/dep-graph.cjs')).localRepairScope;
  const originalMatch=text=>({kind:'assert-fail',text:'[suite dep-graph] '+text});
  const record=(...labels)=>({step:'qa_local',gate:'suite:dep-graph',causes:labels.map(originalMatch)});
  const lineCase=lineScope.assertion;
  const graphCase='棘轮：五格读数不超基线（sccNodes=226 vs 基线 224）';
  const approval='形① 申报＝实物 ⇒ 预授权放行（这一格不再撞红）';
  const eligible=(red,...labels)=>matchesLocalRepair(lineScope,'dep-graph',red,labels.map(t=>'[FAIL] '+t));
  pass('58192 成环与预授权两条红不能交行号函数施工，原轮和复验的断言须各自点名',
    !!lineCase && eligible(record(lineCase),lineCase)
    && !eligible(record(graphCase,approval),graphCase,approval)
    && !eligible(record(graphCase),lineCase) && !eligible(record(lineCase),lineCase,approval)
    && !eligible(record(lineCase),lineCase+' 其他错误') && !eligible(record(),lineCase)
    && !eligible({...record(lineCase),gate:'suite:other'},lineCase)
    && !eligible({...record(lineCase),causes:[{kind:'log',text:originalMatch(lineCase).text}]},lineCase));
  const diag = require(path.join(ROOT,'scripts/tenonrail-evolution-machine.cjs')).diagnoseReleaseRed;
  pass('点名套件给该红的复验命令，聚合红绝不冒报已验证',
    diag({gate:'suite:dep-graph',step:'qa_local',message:'真实失败'}).verify.includes('--only=dep-graph')
    && diag({gate:'regression-local',step:'qa_local',message:'聚合失败'}).verify.length===0);
  const stageRed = require(path.join(ROOT,'scripts/deploy-orchestrator.cjs')).redFromStepError;
  const bundleRed = stageRed('apk_build','child exited with code 1', {outputLines:['[FAIL] APK inputs failed: bundle']});
  const signingRed = stageRed('apk_build','child exited with code 1', {outputLines:['Error: signing key not found']});
  pass('APK 预构建真红取得原生产入口复验命令，签名红没有 APK 输入通过凭据',
    diag(bundleRed).verify.slice(1).join(' ') === 'scripts/ship-native-app.cjs --verify-apk-inputs'
    && diag(signingRed).verify.length === 0);
  const red=(step,gate,text)=>({step,gate,causes:[{kind:step==='preflight'?'preflight-blocker':'assert-fail',text}]});
  const trace=[
    red('apk_build','(step)',"EPERM: operation not permitted, open 'X:\\work\\.build\\page\\run-F4\\canonical\\index.html'"),
    red('qa_local','suite:selfcheck-outside','[suite selfcheck-outside] 册外自检 scripts/tenonrail-watch-seal.cjs（exit=1，1 红）'),
    red('apk_build','(step)','page build verify failed mirror=false manifest=true [diffBC=images/splash/catalog.json]'),
    red('preflight','(step)','冻结提交内 Gradle 和 PHP 壳号不同'),
    red('qa_local','suite:example-heart','content/js/a.php:9 替换锚符合开刀相位（负锁/反向锁）'),
    red('qa_local','suite:writing-machine','[suite writing-machine] 焊套件同时挂 run.cjs'),
  ];
  const diagnoses=trace.map(diag);
  {
    const {apkInputVerdict}=require(path.join(ROOT,'scripts/tenonrail-evolution-machine.cjs'));
    const original={original:true,pageOnly:true};
    const copy=trace[0], mirror=trace[2];
    const fail=(...messages)=>({status:1,stderr:messages.map(text=>'[FAIL] '+text).join('\n')});
    const passAll={status:0,stdout:'[OK] APK inputs verified'};
    const passPage={status:0,stdout:'[OK] page build id aa mirror a=3 b=3 c=3'};
    const replay="EPERM: operation not permitted, open 'Y:/verify/.build/page/run-22/canonical/index.html'";
    const diff=mirror.causes[0].text, stage='APK inputs failed: bundle';
    const add=(source,text)=>({...source,causes:[...source.causes,{kind:'assert-fail',text}]});
    pass('A01/A03 原页单步按同文件或镜像差异复现，修后只有完整 APK 输入绿才有效',
      apkInputVerdict(copy,fail(replay),original)==='reproduced'
      && apkInputVerdict(mirror,fail(diff),original)==='reproduced'
      && apkInputVerdict(copy,fail(replay,stage),{original:true})==='reproduced'
      && apkInputVerdict(add(copy,stage),fail(replay,stage),{original:true})==='reproduced'
      && apkInputVerdict(mirror,passAll)==='not-reproduced'
      && apkInputVerdict(copy,passPage,{pageOnly:true})==='inconclusive'
      && apkInputVerdict(copy,passAll,{pageOnly:true})==='inconclusive'
      && apkInputVerdict(copy,passPage)==='inconclusive'
      && apkInputVerdict(mirror,{...passAll,stderr:'[FAIL] version mismatch'})==='inconclusive');
    pass('APK 其他文件、混组、缺少或冲突阶段、进程中断均不能充当原红',
      apkInputVerdict(copy,fail(replay.replace('index.html','other.html')),original)!=='reproduced'
      && apkInputVerdict(mirror,fail(diff.replace('diffBC','diffAB')),original)!=='reproduced'
      && apkInputVerdict(copy,fail(replay,diff),original)!=='reproduced'
      && apkInputVerdict(add(copy,diff),fail(replay),original)!=='reproduced'
      && apkInputVerdict(add(copy,stage),fail(replay),original)!=='reproduced'
      && apkInputVerdict(copy,fail(replay),{original:true})!=='reproduced'
      && apkInputVerdict(copy,fail(replay,stage,'APK inputs failed: version'),{original:true})!=='reproduced'
      && apkInputVerdict(add(copy,'APK inputs failed: unknown'),fail(replay),original)!=='reproduced'
      && apkInputVerdict(mirror,{...fail(diff),error:Error('timeout')},original)!=='reproduced'
      && apkInputVerdict(bundleRed,fail(stage))!=='reproduced');
  }
  {
    // C05: test the producer inputs in their original order. No release CLI, deployment or ledger.
    const vm=require('node:vm'), cp=require('node:child_process'), assert=require('node:assert/strict');
    const base=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'c05-inputs-'));
    const read=rel=>fs.readFileSync(path.join(ROOT,rel),'utf8');
    const page='scripts/tenonrail-page-build.cjs',ready='scripts/tenonrail-ship-ready.cjs';
    const a01='d49be8768b83da7ff0fd1fc810c490a0b2f4304f',a03='69ee49eaa34d99d29f1b6d61ae25ecb871c1e6f1';
    function previous(sha,file,mutate) {
      const result=cp.spawnSync('git',['show',sha+':'+file],{cwd:ROOT,windowsHide:true,encoding:'utf8',timeout:10000,
        env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0'}});
      if (result.status===0 && result.stdout) return {source:result.stdout,via:sha.slice(0,8)};
      // Packages without Git history use an explicit mutation, never a claimed historical replay.
      const source=mutate(read(file));
      assert.notEqual(source,read(file));
      return {source,via:'变异'};
    }
    const catalog='chazuo-assets/images/splash/catalog.json',B='mobile/www/app/tenonrail',C='app/mobile/native';
    const put=(dir,name,text)=>{const f=path.join(dir,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);};
    function trial(id,kind,old) {
      const work=path.join(base,id),root=path.join(work,'frozen'),live=path.join(work,'project');
      const stage=path.join(root,'.build/page/run-'+id),target=path.join(stage,'canonical/index.html');
      const frozen={TENONRAIL_SHIP_READ_ROOT:root,TENONRAIL_SHIP_READ_HEAD:kind==='copy'?a01:a03,TENONRAIL_SHIP_SNAPSHOT_ISO:'1',
        TENONRAIL_SHIP_READ_PRODUCT_HEAD:'3dc0ace2b20062d577d29f7b0fba9bc19ea3e5fd'};
      const env={...frozen},payload=dir=>JSON.stringify({version:1,gifs:[],ota:[],from:dir===root?'frozen':'project'});
      for (const dir of [root,live]) {
        put(dir,'content/index.html','source');put(dir,'content/index.php','<html>exported</html>');
        put(dir,'content/version.php','');put(dir,'content/version-lists/manifest.php','');
        put(dir,'content/'+catalog,payload(dir));put(dir,'mobile/android/app/build.gradle','versionCode 793');
      }
      const input=path.join(root,'content/index.html');
      if (kind==='copy') fs.chmodSync(input,0o444);
      const beforePublish=Error('stop before ledger and activation'),io=Object.create(fs);
      io.readFileSync=(p,...args)=>{
        if (p===path.join(root,'regression/domains/page-build.json')) throw beforePublish;
        return fs.readFileSync(p,...args);
      };
      const deps={fs:io,path,crypto:require('node:crypto'),child_process:{},
        /* 2026-12-20：产品 page-build/content-export-html 已改用 config.get(undefined,'server.webBase')，
           旧 stub 只有 host() ⇒ require(...).get is not a function，整个 trial 连锁失败被 ro-guard who 错误掩盖。 */
        './lib/tenonrail-project-config.cjs':{host:()=>'fixture.invalid',get:(_n,k)=>k==='server.webBase'?'/fixture':'fixture'},'./lib/tenonrail-build-stamp.cjs':{buildStamp:()=>1},
        './lib/tenonrail-machine-books.cjs':{},'./lib/tenonrail-suite-count-lib.cjs':{},'./ota-history.cjs':{},
        './lib/tenonrail-release-env.cjs':{applyMaintenanceEnv(){}},'./lib/tenonrail-deploy-state.cjs':{
          readState:()=>({shipReadHead:frozen.TENONRAIL_SHIP_READ_HEAD,steps:[{id:'qa_local',status:'ok'}]})},
        '../../scripts/lib/tenonrail-paths.cjs':{projectHome:()=>live,isProductPath:()=>true}};
      function load(file,source=read(file),home=root) {
        const module={exports:{}},filename=path.join(home,file);
        vm.runInNewContext(source,{module,process:{env},__dirname:path.dirname(filename),__filename:filename,Buffer,
          require(name){const key=name.replace(/^node:/,'');if (!Object.hasOwn(deps,key)) throw Error('C05 隔离依赖 '+key);return deps[key];}},
          {filename,timeout:3000});
        return module.exports;
      }
      // The machine guard is already installed when the separate snapshot is loaded.
      /* 2026-12-20：ro-guard 12-18 加了 who 必填且须在 ROOT/scripts/ 在册。
         夹具把产品脚本挂 frozen/ 下，原来把 guard 单独挂 machine/ 导致所有 caller 都不在册。
         改为 guard 与产品脚本同挂 frozen/，__filename 天然在册，不必逐个传 who。 */
      deps['./lib/tenonrail-ro-guard.cjs']=load('scripts/lib/tenonrail-ro-guard.cjs',undefined,root);
      deps['./lib/tenonrail-ro-guard.cjs'].install(undefined, path.join(root,'scripts','lib','tenonrail-ro-guard.cjs'));
      assert.equal(load(ready,old?.[ready]).cleanOnly().fresh,true);
      const product=deps['../regression/lib/product-root.cjs']=load('regression/lib/product-root.cjs');
      for (const name of ['lib/tenonrail-version-js-files','content-export-html','inject-ota-runtime-into-bundle',
                           'splash-pack','mobile-native-ota-index','tenonrail-mirror-check'])
        deps['./'+name+'.cjs']=load('scripts/'+name+'.cjs');
      for (const [from] of deps['./inject-ota-runtime-into-bundle.cjs'].PAIRS) {
        assert.match(from,/^(content\/js|mobile\/www)\/[\w-]+\.js$/);
        for (const dir of [root,live]) put(dir,from,'// runtime fixture');
      }
      const build=load(page,(old?.[page] || read(page))+'\nmodule.exports.probe={writeInStage,validateMirrors};').probe;
      let failure;
      try { build.writeInStage({stage}); } catch (error) {failure=error;}
      if (kind==='copy') {
        assert.equal(fs.readFileSync(input,'utf8'),'source');
        assert.equal(fs.statSync(input).mode&0o222,0);
        if (old) {
          assert.equal(fs.statSync(target).mode&0o222,0);
          assert.equal(failure?.code,'EPERM');assert.equal(failure.path,target);
          assert.equal(fs.readFileSync(target,'utf8'),'source');
          return;
        }
        assert.ok(fs.statSync(target).mode&0o200);
        assert.equal(fs.readFileSync(target,'utf8'),'<html>exported</html>');
      }
      if (failure!==beforePublish) throw failure || Error('C05 未到隔离交界');
      const mixed=kind==='mirror' && !!old;
      assert.equal(product.productRoot(root),mixed?live:root);
      if (mixed) assert.equal(env.TENONRAIL_SHIP_READ_ROOT,undefined);
      else assert.deepEqual(env,frozen);
      for (const [name,dest] of [['b',B],['c',C]]) {
        const to=path.join(root,dest);
        fs.mkdirSync(path.dirname(to),{recursive:true});fs.renameSync(path.join(stage,name),to);
        assert.equal(fs.readFileSync(path.join(to,catalog),'utf8'),payload(mixed && name==='b'?live:root));
      }
      if (mixed) {
        fs.cpSync(path.join(root,B),path.join(live,B),{recursive:true});
        assert.throws(()=>build.validateMirrors(),e=>e.message==='page build verify failed mirror=false manifest=true　[diffBC='+catalog+']');
      } else assert.ok(build.validateMirrors().mir.ok);
    }
    try {
      const copy=previous(a01,page,s=>s.replace(/const mode = fs\.statSync\(to\)\.mode;\s*if \(!\(mode & 0o200\)\) fs\.chmodSync\(to, mode \| 0o200\);/,''));
      const mirror=previous(a03,ready,s=>s.replace('String(process.env.TENONRAIL_SHIP_READ_HEAD','String(headAtImport')
        +'\nconst headAtImport=process.env.TENONRAIL_SHIP_READ_HEAD;delete process.env.TENONRAIL_SHIP_READ_ROOT;'
        +'delete process.env.TENONRAIL_SHIP_SNAPSHOT_ISO;delete process.env.TENONRAIL_SHIP_READ_HEAD;');
      trial('A01-old','copy',{[page]:copy.source});trial('A01-now','copy');
      pass('A01 '+copy.via+' 只读属性随复制传递，原件不变，现版导出并通过镜像检查',true);
      trial('A03-old','mirror',{[ready]:mirror.source});trial('A03-now','mirror');
      pass('A03 '+mirror.via+' 五检导入丢失冻结根导致开屏目录 B/C 分裂，现版整组同源',true);
    } finally { fs.rmSync(base,{recursive:true,force:true}); }
  }
  {
    const {describeFailure}=require('./selfcheck-outside.cjs');
    const {matchesReleaseAssertions}=require(path.join(ROOT,'scripts/tenonrail-evolution-machine.cjs'));
    const name='selfcheck-outside', owner='scripts/tenonrail-watch-seal.cjs';
    const message=text=>'④ 册外 55 件自检全绿　'+describeFailure(owner,{status:1},text);
    const a=message('[OK] 1\n[FAIL] 目录语义\n[FAIL] 联接树路径'),b=message('[FAIL] 目录语义\n[FAIL] 检出钩子');
    const original=red('qa_local','suite:'+name,'[suite '+name+'] '+a);
    const same=message('[FAIL] 联接树路径\r\n[FAIL] 目录语义\r\n');
    const secret=message('[FAIL] token=private-value');
    pass('同文件、同红数的不同自检不能互认，换序可回放，标签脱敏且责任件不漂移',
      a===same && a!==b && diag(original).owner===owner && !secret.includes('private-value')
      && matchesReleaseAssertions(original,name,['[FAIL] '+same])
      && !matchesReleaseAssertions(original,name,['[FAIL] '+b]));
  }
  pass('五轮六组均有取证入口及明确复验，产品锚不直接归产品修复',
    diagnoses.every(d=>d.owner && d.verify.length && d.mode!=='human')
    && diagnoses[1].owner==='scripts/tenonrail-watch-seal.cjs'
    && diagnoses[3].verify.includes('--verify-frozen-shell')
    && diagnoses[4].also.includes('scripts/tenonrail-drafts-archiver.cjs')
    && !diag(red('apk_build','(step)','EPERM: signing key')).verify.length);
  const summary=require(path.join(ROOT,'scripts/tenonrail-release-auto.cjs')).repairSummary({runId:'fixture',reds:trace},[]);
  pass('失败出口逐组保留，只有原套件给出点名复现',summary.includes('--verify-frozen-shell')
    && summary.includes('--only=writing-machine') && summary.includes('--verify-apk-inputs')
    && !/<红套件>|已喊会话/.test(summary) && (summary.match(/--only=/g)||[]).length===3);
  return { name: 'local/release-selfheal-verify', ok: ok, lines: lines };
}
module.exports = { name: 'local/release-selfheal-verify', run: run };
