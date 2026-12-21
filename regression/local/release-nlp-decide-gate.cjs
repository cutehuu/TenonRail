'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 发版机唯一入口接自然语言：发版=自判打壳/热更，打壳发版=无条件升号，不传参数=发版；decide纯函数+release（判据锻造机生成；等级 4）
 * 契约：发版机唯一入口接自然语言：发版=自判打壳/热更，打壳发版=无条件升号，不传参数=发版；decide纯函数+release
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  const consoleEntry = require('../../scripts/tenonrail-console.cjs');
  const fixture = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-release-entry-'));
  try {
    const primary = path.join(fixture, 'primary');
    const linked = path.join(fixture, 'linked');
    fs.mkdirSync(primary);
    const ledger = path.join(fixture, 'dispatch.jsonl');
    const env = { ...process.env, TENONRAIL_CONSOLE_SHADOW_BOOK: ledger };
    for (const key of ['TMPDIR','TEMP','TMP']) env[key] = fixture;
    for (const key of ['GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY',
      'GIT_ALTERNATE_OBJECT_DIRECTORIES','NODE_OPTIONS','TENONRAIL_CONSOLE_TOKEN','TENONRAIL_CONSOLE_RUNID','TENONRAIL_RELEASE_HOST_JOB','CODEX_SESSION_ID','CODEX_THREAD_ID','CODEX_APP_RUNTIME_CLI_PATH',
      'TENONRAIL_PROJECT','TENONRAIL_PROJECT_HOME','TENONRAIL_PROJECTS_FILE','TENONRAIL_MAIN_ROOT','TENONRAIL_SHIP_READ_ROOT','TENONRAIL_SHIP_READ_HEAD',
      'TENONRAIL_SHIP_READ_PRODUCT_HEAD','TENONRAIL_SHIP_SNAPSHOT_ISO']) delete env[key];
    const git = args => cp.execFileSync('git', args, { cwd: primary, env, stdio: 'pipe' });
    git(['init', '-b', 'main']);
    // 同文件另有环境读取夹具。此处从中控入口独立装配，派发前先放置拒绝外发的替身。
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,primary,[
      'scripts/tenonrail-console.cjs','scripts/lib/tenonrail-console-gate.cjs',
      'scripts/lib/tenonrail-deploy-entry-guard.cjs','scripts/lib/tenonrail-deploy-state.cjs',
      'scripts/lib/tenonrail-console-bus.cjs','scripts/tenonrail-release-auto.cjs',
      'regression/manifests/arch-parts.json','regression/manifests/tenonrail-tools.json',
      'regression/manifests/console-intents.json'
    ],{stubs:{'scripts/tenonrail-release-auto.cjs':"throw Error('fixture: release not armed')"}});
    git(['add', 'scripts', 'regression']);
    git(['-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','entry fixture']);
    git(['worktree','add','--detach',linked,'HEAD']);
    const rejected = cp.spawnSync(process.execPath, ['scripts/tenonrail-console.cjs','发版','--exec'],
      { cwd: linked, encoding:'utf8', env, timeout: 5000 });
    pass('关联树收到真实发版口令时，签发、升号和派发均未开始', rejected.status === 7
      && rejected.stderr.includes(primary) && !fs.existsSync(ledger) && !fs.existsSync(path.join(linked,'.workbuddy','.console-key')));
    const gate = require(path.join(primary,'scripts/lib/tenonrail-console-gate.cjs'));
    pass('主仓主分支是可发版来源', gate.releaseSource(primary).ok && !gate.releaseSource(linked).ok);
    const steps = require(path.join(primary,'scripts/lib/tenonrail-deploy-entry-guard.cjs'));
    const state = require(path.join(primary,'scripts/lib/tenonrail-deploy-state.cjs'));
    const file = 'scripts/upload-tenonrail-apk-oss.cjs';
    const runId = 'release-fixture';
    fs.mkdirSync(path.dirname(state.FILE), {recursive:true});
    const setStep = (id, status, run = runId) => fs.writeFileSync(state.FILE, JSON.stringify({
      runId:run, state:'running', steps:[{id,status}],
    }));
    setStep('apk_upload','running');
    const signed = steps.artifactEnv(file, linked, runId,false,[],{});
    const accepts = (script, root, authorization) => {
      try { steps.requireArtifact(script, root, authorization,[]); return true; } catch { return false; }
    };
    pass('唯一链上签给当前步骤、轮次和冻结目录的上传凭据可用', accepts(file, linked, signed));
    pass('裸入口、换上传程序、换冻结目录均不能外写', !accepts(file, linked, {})
      && !accepts('scripts/upload-tenonrail-apk-ftp.cjs', linked, signed) && !accepts(file, primary, signed));
    const prune='scripts/prune-ota-oss.cjs', site='scripts/prune-retired-bundle-files.cjs';
    const target={OSS_BUCKET:'fixture',TENONRAIL_VERIFY_BASE:'https://test.invalid',TENONRAIL_PRUNE_EXPECT_LATEST:'123'};
    const args=['--apply'];
    const scoped=(script,kind,arguments_,dest)=>steps.artifactEnv(script,linked,runId,kind,arguments_,dest);
    const check=(script,dest,argv,proof)=>{try{steps.requireArtifact(script,linked,{...dest,...proof},argv);return true;}catch{return false;}};
    setStep('prune_ota','running');
    const cleanup=()=>scoped(prune,false,args,target);
    const one=cleanup();
    pass('同次外写只能认领一次，重送留给原轮核对',check(prune,target,args,one) && !check(prune,target,args,one));
    pass('清理授权仅在本轮、原程序、原桶、原站点及原实参生效',check(prune,target,args,cleanup())
      && !check(site,target,args,cleanup()) && !check(prune,{...target,OSS_BUCKET:'elsewhere'},args,cleanup())
      && !check(prune,{...target,TENONRAIL_VERIFY_BASE:'https://other.invalid'},args,cleanup())
      && !check(prune,target,['--apply','--channel=stable'],cleanup()) && !check(prune,target,args,{}));
    const recoveryTarget={...target,TENONRAIL_CONSOLE_RUNID:runId};
    const rollback=scoped(prune,true,args,recoveryTarget);
    pass('回滚清理绑定已验版本与本次派发',check(prune,recoveryTarget,args,rollback)
      && !check(prune,{...recoveryTarget,TENONRAIL_PRUNE_EXPECT_LATEST:'124'},args,rollback)
      && !check(prune,{...recoveryTarget,TENONRAIL_CONSOLE_RUNID:'other'},args,rollback));
    const retained=['123','a'.repeat(64)], transport='scripts/upload-native-deploy-fast.cjs';
    fs.writeFileSync(state.FILE,JSON.stringify({runId,state:'failed',steps:[],
      effects:{upload_fast:{request:{revision:retained[0],sha256:retained[1]}}}}));
    const retainedGrant=scoped(transport,'retained',retained,target);
    pass('补传只认原轮冻结目录、包摘要、修订和站点',check(transport,target,retained,retainedGrant)
      && !check(transport,target,[retained[0],'b'.repeat(64)],retainedGrant)
      && !check(transport,{...target,TENONRAIL_VERIFY_BASE:'https://other.invalid'},retained,retainedGrant));
    const rollbackRun = 'console-rollback-retry';
    const rollbackEnv = {...target, TENONRAIL_CONSOLE_RUNID:rollbackRun};
    const issueRollback = () => steps.artifactEnv(transport,linked,rollbackRun,true,retained,rollbackEnv);
    const originalGrant = issueRollback();
    const wrongHash = [retained[0],'b'.repeat(64)];
    pass('回滚续作使用当前中控签发的回滚授权，隔离普通轮和替换摘要',
      check(transport,rollbackEnv,retained,originalGrant)
      && !check(transport,rollbackEnv,retained,originalGrant)
      && !check(transport,rollbackEnv,wrongHash,issueRollback())
      && !check(transport,{...rollbackEnv,TENONRAIL_CONSOLE_RUNID:runId},retained,issueRollback()));
    const apkCompat = 'scripts/upload-tenonrail-apk-ftp.cjs';
    const compatArgs = ['site:compat','775','c'.repeat(64)];
    fs.writeFileSync(state.FILE,JSON.stringify({runId,state:'failed',steps:[],shipReadRoot:linked,
      effects:{apk_upload:{phase:'uncertain',request:{code:775,targets:[{key:compatArgs[0],sha256:compatArgs[2]}]}}}}));
    const issueCompat = () => scoped(apkCompat,'retained',compatArgs,target);
    pass('只给原轮冻结树、壳号和摘要签发根兼容 APK 恢复',
      check(apkCompat,target,compatArgs,issueCompat()) &&
      !check(apkCompat,target,['site:official',...compatArgs.slice(1)],issueCompat()) &&
      !check(apkCompat,target,[compatArgs[0],'776',compatArgs[2]],issueCompat()) &&
      !check(apkCompat,{...target,TENONRAIL_VERIFY_BASE:'https://elsewhere.invalid'},compatArgs,issueCompat()));
    const primaryArgs = ['site:official','775','d'.repeat(64)];
    const apkState = state.readState({strict:true});
    apkState.effects.apk_upload.request.targets.push({key:primaryArgs[0],sha256:primaryArgs[2]});
    state.writeState(apkState);
    const primaryGrant = () => scoped(apkCompat,'retained',primaryArgs,target);
    pass('根兼容和主下载需分别点名授权，品牌域复用主下载文件',
      check(apkCompat,target,primaryArgs,primaryGrant()) &&
      !check(apkCompat,target,primaryArgs,issueCompat()) &&
      !check(apkCompat,target,['brand:official',...primaryArgs.slice(1)],primaryGrant()));
    setStep('apk_upload','ok');
    const ended = accepts(file, linked, signed);
    setStep('apk_upload','running','another-run');
    pass('步骤结束和换轮后旧凭据失效', !ended && !accepts(file, linked, signed));
    // 替身只在父进程返回后才能收到 finish，若中控退回同步执行则此例超时。
    fs.writeFileSync(path.join(primary,'scripts/lib/tenonrail-ro-guard.cjs'), '');
    fs.writeFileSync(path.join(primary,'scripts/tenonrail-release-auto.cjs'), [
      "const fs=require('node:fs');",
      "if(!require('./lib/tenonrail-console-gate.cjs').verify(process.env,'release-auto').ok)process.exit(7);",
      "if(process.env.TENONRAIL_RELEASE_HOST_JOB==='1'){",
      "  const {taskId}=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION);",
      "  require('./lib/tenonrail-console-bus.cjs').record({kind:'release-admission-failed',runId:process.env.TENONRAIL_CONSOLE_RUNID,taskId,stage:'shell-bump',why:'fixture detected a red'});",
      "  process.exit(7);",
      "}",
      "const wake=()=>{if(fs.existsSync('finish'))process.exit(3)};",
      "fs.watch('.',wake); wake(); setTimeout(()=>process.exit(8),8000);",
    ].join('\n'));
    const launched = cp.spawnSync(process.execPath, ['scripts/tenonrail-console.cjs','发版','--exec'],
      {cwd: primary, env, encoding:'utf8', timeout:5000});
    if (launched.status !== 0 || !launched.stdout.includes('pid=')) {
      throw new Error('后台派发未返回工作进程（exit=' + launched.status + '）：' +
        (launched.error?.message || launched.stderr || launched.stdout).slice(0,600));
    }
    const consoleId = /runId=(console-[\w-]+)/.exec(launched.stdout)[1];
    const done = new Promise((resolve,reject) => {
      const watcher = fs.watch(ledger, check);
      const timer = setTimeout(() => {watcher.close(); reject(new Error('未收到后台发版终态'));}, 10000);
      function check() {
        const terminal = fs.readFileSync(ledger,'utf8').split(/\r?\n/).slice(0,-1).filter(Boolean).map(line => JSON.parse(line))
          .find(r => r.runId === consoleId && r.kind === 'failed');
        if (terminal) {watcher.close(); clearTimeout(timer); resolve(terminal);}
      }
      check();
    });
    fs.writeFileSync(path.join(primary,'finish'),'1');
    const terminal = await done;
    pass('后台发版在父进程返回后结束，退出码和运行号如实回到派发账', terminal.exitCode === 3);
    const hostRun = cp.spawnSync(process.execPath,['scripts/tenonrail-console.cjs','发版','--exec','--task-id=host-job-fixture'],{
      cwd:primary,env:{...env,TENONRAIL_RELEASE_HOST_JOB:'1'},encoding:'utf8',timeout:12000,
    });
    const hostId=/发版由宿主后台作业承载 runId=(console-[\w-]+)/.exec(hostRun.stdout || '')?.[1];
    const hostRows=fs.readFileSync(ledger,'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse)
      .filter(row=>row.runId===hostId);
    const notice='[发版守望] 任务 host-job-fixture · '+hostId+' · 阻断 · fixture detected a red';
    const logPath=hostRows.findLast(row=>row.kind==='failed')?.log;
    pass('宿主后台能从真实中控收工捕获同任务守望输出与原退出码',
      hostRun.status===7 && hostRun.stdout.includes(notice) && !!logPath &&
      fs.readFileSync(logPath,'utf8').includes(notice) && hostRows.some(row=>row.stage==='shell-bump'),
      hostRun.status!==7 ? String(hostRun.stderr || hostRun.error?.message).slice(-150) : '');

    fs.writeFileSync(path.join(primary,'scripts/tenonrail-release-auto.cjs'),[
      "const fs=require('node:fs');",
      "const gate=require('./lib/tenonrail-console-gate.cjs');",
      "const state=require('./lib/tenonrail-deploy-state.cjs');",
      "exports.interruptedCloseout=(st,id,task)=>st.consoleRunId===id && task==='verified-exit-fixture' && st.state==='ok' ? st.runId : '';",
      "exports.interruptedRepairRound=(st,id,task,_root,partial)=>st?.consoleRunId===id && st.taskId===task && (task==='lost-job-fixture' ? !partial : partial) ? st.runId : '';",
      'if(require.main===module){',
      " const args=process.argv.slice(2), token=gate.verify(process.env,'release-auto');",
      " const grant=gate.enterAction(process.cwd(),'tenonrail-release-auto',args);",
      " if(!token.ok || !grant.ok || token.runId!==grant.runId) process.exit(7);",
      " const task=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION).taskId;",
      " if(args[0]==='继续自动修红') {",
      "  const prior=state.readState({strict:true});",
      "  if(args[1]!=='--run='+prior.runId || token.runId!==prior.consoleRunId || prior.taskId!==task) process.exit(7);",
      "  fs.writeFileSync('repair-resumed',token.runId+' / '+task);",
      "  process.exit(0);",
      " }",
      " if(task==='verified-exit-fixture'){",
      "  state.writeState({state:'ok',runId:'fixture-recovered',consoleRunId:token.runId,taskId:task,steps:[],effects:{verify:{receipt:{checked:true}}}});",
      "  process.exit(7);",
      " }",
      " state.writeState({state:'failed',runId:'fixture-repair-run',consoleRunId:token.runId,taskId:task,steps:[]});",
      " process.exit(3);",
      '}',
    ].join('\n'));
    const resumedHost=cp.spawnSync(process.execPath,['scripts/tenonrail-console.cjs','发版','--exec','--task-id=repair-host-fixture'],{
      cwd:primary,env:{...env,TENONRAIL_RELEASE_HOST_JOB:'1'},encoding:'utf8',timeout:12000,
    });
    const resumedId=/发版由宿主后台作业承载 runId=(console-[\w-]+)/.exec(resumedHost.stdout || '')?.[1];
    const resumedRows=fs.readFileSync(ledger,'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse).filter(row=>row.runId===resumedId);
    const resumedFile=path.join(primary,'repair-resumed');
    pass('真实宿主入口对子进程重签同任务恢复动作，且只启动一次原轮继续',resumedHost.status===0
      && fs.existsSync(resumedFile) && fs.readFileSync(resumedFile,'utf8')===resumedId+' / repair-host-fixture'
      && resumedRows.filter(row=>row.kind==='release-repair-resumed' && row.repairRun==='fixture-repair-run').length===1
      && resumedRows.findLast(row=>row.kind==='completed')?.exitCode===0);

    const verifiedExit=cp.spawnSync(process.execPath,['scripts/tenonrail-console.cjs','发版','--exec','--task-id=verified-exit-fixture'],{
      cwd:primary,env:{...env,TENONRAIL_RELEASE_HOST_JOB:'1'},encoding:'utf8',timeout:15000,
    });
    const recoveredId=/发版由宿主后台作业承载 runId=(console-[\w-]+)/.exec(verifiedExit.stdout || '')?.[1];
    const recoveredRows=fs.readFileSync(ledger,'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse).filter(row=>row.runId===recoveredId);
    pass('已有线上核验、收尾退出 7 时，中控自动重签一次原派发，仅续归档',
      verifiedExit.status===0 && !!recoveredId
      && fs.readFileSync(resumedFile,'utf8')===recoveredId+' / verified-exit-fixture'
      && recoveredRows.filter(r=>r.kind==='release-repair-resumed' && r.repairRun==='fixture-recovered').length===1
      && recoveredRows.filter(r=>r.kind==='completed' && r.exitCode===0).length===1,
      JSON.stringify({exit:verifiedExit.status,events:recoveredRows.map(r=>r.kind)}));

    // End only the isolated background owner after the release worker exits.
    // The public foreground process also exits here, leaving the detached watcher alone.
    const entry=path.join(primary,'scripts/tenonrail-console.cjs');
    const originalEntry=fs.readFileSync(entry,'utf8');
    const interrupt=originalEntry.replace(/\r\n/g,'\n').replace('    if (result.error) throw result.error;\n    exitCode = result.status ?? 1;',
      '    if (id==="release" && row.taskId==="lost-job-fixture") process.exit(86);\n    exitCode = result.status ?? 1;');
    const lostEntry=interrupt.replace('  const result=await new Promise((resolve,reject)=>{\n    child.once(',
      '  if(args.length){child.unref();return 86;}\n  const result=await new Promise((resolve,reject)=>{\n    child.once(');
    fs.writeFileSync(entry,lostEntry);
    const detached=cp.spawnSync(process.execPath,['scripts/tenonrail-console.cjs','发版','--exec','--task-id=lost-job-fixture'],{
      cwd:primary,env:{...env,TENONRAIL_RELEASE_HOST_JOB:'1'},encoding:'utf8',timeout:10000,
    });
    const lostId=/发版由宿主后台作业承载 runId=(console-[\w-]+)/.exec(detached.stdout || '')?.[1];
    const doneRows=await new Promise((resolve,reject)=>{
      const w=fs.watch(ledger,check);
      const timer=setTimeout(()=>{w.close();reject(Error('独立守望缺少终态 '+detached.status));},15000);
      function check(){
        const rows=fs.readFileSync(ledger,'utf8').split(/\r?\n/).slice(0,-1).filter(Boolean).map(JSON.parse).filter(r=>r.runId===lostId);
        if(rows.some(r=>r.kind==='completed'||r.kind==='failed')){clearTimeout(timer);w.close();resolve(rows);}
      }
      check();
    });
    fs.writeFileSync(entry,originalEntry);
    pass('宿主和原后台同时退出，独立守望仅续一次原任务',detached.status===86
      && interrupt!==originalEntry && lostEntry!==interrupt && doneRows.filter(r=>r.kind==='running').length===2
      && doneRows.find(r=>r.replaces)?.replaces===doneRows.find(r=>r.kind==='running').pid
      && doneRows.filter(r=>r.kind==='release-repair-resumed').length===1
      && doneRows.filter(r=>r.kind==='completed').length===1 && !doneRows.some(r=>r.kind==='failed')
      && fs.readFileSync(resumedFile,'utf8')===lostId+' / lost-job-fixture',
      JSON.stringify({exit:detached.status,events:doneRows.map(r=>[r.kind,r.pid,r.replaces,r.exitCode])}));
    // 在同一临时仓顺序交付 APK、热更和网站，核对每次普通「发版」的实际选择。
    const choose = require('../../scripts/lib/tenonrail-release-decide.cjs');
    const note = require('../../scripts/lib/tenonrail-shell-note.cjs');
    const head = () => git(['rev-parse', 'HEAD']).toString().trim();
    const commitFile = (file, contents) => {
      const target = path.join(primary, file);
      fs.mkdirSync(path.dirname(target), {recursive:true});
      fs.writeFileSync(target, contents);
      git(['add', '--', file]);
      git(['-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','decision fixture']);
      return head();
    };
    const apkBase = head();
    const nativeFile = 'mobile/android/app/src/main/java/com/your-project/app/Player.java';
    commitFile(nativeFile, 'class Player {}\n');
    const otaHead = commitFile('content/js/player.js', 'void 0;\n');
    note.write(primary, ['content/js/player.js'], otaHead);
    const normal = [{ok:true, head:otaHead, at:'2026-12-02T04:00:00Z', steps:[{id:'verify',status:'ok'}]}];
    const recovered = [{status:'archived', originalSnapshot:apkBase, at:'2026-12-01T04:00:00Z',
      apkSha256:'a'.repeat(64), apkBytes:42}];
    const bases = choose.releaseBaselines(normal, recovered);
    pass('热更归档与最新一刀无需打壳，都不能遮住上次真实 APK 后的原生改动',
      bases.lastApkHead === apkBase && bases.lastOkHead === otaHead
      && choose.decide(primary, '发版', bases.lastOkHead, bases.lastApkHead).preset === 'store');
    const webFile = 'download/index.html';
    commitFile(webFile, '<p>updated</p>\n');
    pass('原生已交付后，纯站点改动由同一条链选站点包', choose.decide(primary, '发版', otaHead, otaHead).preset === 'web_fast');
    const webHead = head();
    commitFile('content/js/player.js', 'void 1;\n');
    pass('已交付原生后的单独内容改动只走热更', choose.decide(primary, '发版', webHead, otaHead).preset === 'ota_fast');
    const published=head(), machine=path.join(fixture,'independent-machine');
    fs.mkdirSync(machine);
    const scope={projectHome:primary,lastOkProductHead:webHead,lastApkProductHead:otaHead};
    pass('拆仓后从登记的产品 Git 计算内容增量，即使机器目录没有这些产品文件',
      choose.decide(machine,'发版','','',scope).preset==='ota_fast');
    pass('拆仓后从已交付产品 APK 基线读出原生差异并升号',
      choose.decide(machine,'发版','','',{...scope,lastApkProductHead:apkBase}).preset==='store');
    const noNew={...scope,lastOkProductHead:published,lastApkProductHead:published};
    const idle=choose.decide(machine,'发版','','',noNew);
    pass('日常无增量无外发档，商店包同输入仍无条件升号',idle.action==='none' && !idle.preset && idle.emptyRun
      && choose.decide(machine,'交付商店包','','',noNew).needShellBump);
    const payment=commitFile('pay/return.php','<?php return;\n');
    const siteScope={...scope,lastOkProductHead:published,lastApkProductHead:published};
    pass('网站支付文件有变动时进入网站包轨道',choose.decide(machine,'发版','','',siteScope).preset==='web_fast');
    const gradleFile='mobile/android/app/build.gradle';
    const nativeBuild=commitFile(gradleFile,'android {\n versionCode 7\n versionName "2.0"\n}\n');
    commitFile(gradleFile,'android {\n versionCode 8\n versionName "2.1"\n}\n');
    const buildScope={...scope,lastOkProductHead:payment,lastApkProductHead:nativeBuild};
    pass('升号自身产生的 Gradle 两个版本字段不会触发再次升号',
      choose.decide(machine,'发版','','',buildScope).needShellBump===false);
    commitFile(gradleFile,'android {\n versionCode 8\n versionName "2.1"\n buildFeatures { buildConfig true }\n}\n');
    pass('Gradle 原生构建行为变化与版本字段区别处理',
      choose.decide(machine,'发版','','',buildScope).needShellBump===true);
    const old = {runId:'round-a',originalSnapshot:'1'.repeat(40),status:'archived',preset:'store',
      apkSha256:'a'.repeat(64),apkBytes:1,at:'2026-12-11T00:03:00Z'};
    const oldBases=choose.releaseBaselines([{runId:'round-a',consoleRunId:'run-a',ok:false,
      shipIdentity:{snapshotHead:old.originalSnapshot,productHead:apkBase}}],[old,{...old,consoleRunId:'run-a',productHead:apkBase}]);
    pass('拆仓旧归档补回产品身份，同时间的裸回执不能遮掉补齐的凭据',oldBases.lastApkProductHead===apkBase);
    const missingBase = choose.decide(primary, '发版', 'ffffffffffffffffffffffffffffffffffffffff', otaHead);
    pass('失效的 Git 基线按实际提交全量取件，不生成空热更',
      !missingBase.emptyRun && missingBase.files.includes('content/js/player.js'));
  } finally { fs.rmSync(fixture, {recursive:true,force:true}); }
  pass('中控保留直接输入的升号及热更操作', consoleEntry.releaseCommand('升号发版', []) === '升号发版'
    && consoleEntry.releaseCommand('热更发版', []) === '热更发版'
    && consoleEntry.releaseCommand('交付商店包', []) === '打壳发版');
  pass('中控的显式核对、只读查询及含糊输入各有结果',
    consoleEntry.releaseCommand('发版', ['核对发版']) === '核对发版'
    && consoleEntry.route('进度').intent.id === 'release'
    && consoleEntry.releaseCommand('发布出去', []) === ''
    && consoleEntry.releaseCommand('发版', ['--help']) === '');
  const candidateRun = '2026-12-01T00-00-00-000Z-7';
  const operation = '补齐本轮发版 --run=' + candidateRun;
  pass('原轮补齐必须点名，精确路由到原发版署权',
    consoleEntry.releaseCommand('补齐本轮发版', ['--run=' + candidateRun]) === operation
    && consoleEntry.releaseCommand('补齐本轮发版', []) === ''
    && consoleEntry.releaseCommand('补齐本轮发版', ['--run=other']) === '');
  const request = { sha256: 'a'.repeat(64), revision: '1234567890' };
  const recover = require('../../scripts/tenonrail-release-auto.cjs').retainedUploadIntent;
  const stateToCheck = { runId: candidateRun, state: 'failed', preset: 'store',
    effects: { upload_fast: { phase: 'uncertain', request }, publish_ota: { phase: 'confirmed', receipt: { revision: request.revision } } },
    steps: ['preflight', 'ship_ready', 'qa_local', 'apk_build', 'apk_upload', 'assert_oss_apk', 'publish_ota', 'deploy_pack']
      .map(id => ({ id, status: 'ok' })),
  };
  pass('原轮准入只保留原 SHA-256 和修订，错轮及缺上游证据不能发出',
    recover(stateToCheck, candidateRun).request === request
    && !recover(stateToCheck, 'other').ok
    && !recover({ ...stateToCheck, steps: stateToCheck.steps.slice(1) }, candidateRun).ok);

  const { recoveredStoreProof } = require('../../scripts/tenonrail-release-auto.cjs');
  const snapshot = 'b'.repeat(40);
  const apk = { sha256: 'c'.repeat(64), bytes: 1900 };
  const verify = { checked: true, snapshotHead: snapshot, revision: request.revision, packageSha256: request.sha256,
    apkSha256: apk.sha256, apkBytes: apk.bytes };
  const putAway = { ...stateToCheck, shipReadHead: snapshot, effects: {
    apk_upload: { phase: 'confirmed', receipt: apk },
    publish_ota: { phase: 'confirmed', receipt: { revision: request.revision } },
    upload_fast: { phase: 'confirmed', receipt: { recovered: true, packageSha256: request.sha256, revision: request.revision } },
    verify: { phase: 'confirmed', receipt: verify },
  } };
  const recoveredShipIdentity = require('../../scripts/tenonrail-release-auto.cjs').recoveredShipIdentity;
  const identity = recoveredShipIdentity(putAway, verify);
  pass('恢复归档要有同轮服务器和两路APK读回，错字节或快照即拒', recoveredStoreProof(putAway, candidateRun) === verify
    && !recoveredStoreProof({ ...putAway, shipReadHead: 'd'.repeat(40) }, candidateRun)
    && !recoveredStoreProof({ ...putAway, effects: { ...putAway.effects,
      publish_ota: undefined, verify: { phase: 'confirmed', receipt: verify },
    } }, candidateRun)
    && !recoveredStoreProof({ ...putAway, effects: { ...putAway.effects,
      verify: { phase: 'confirmed', receipt: { ...verify, apkBytes: 1901 } },
    } }, candidateRun));
  pass('恢复归档把冻结、APK、OTA、服务端和线上读回写进同一身份',
    identity.snapshotHead === snapshot && identity.apkSha256 === apk.sha256
      && identity.otaRevision === request.revision && identity.nativeRevision === request.revision
      && identity.onlineRevision === request.revision && identity.source === 'recovery-phase-receipts');
  const transport=require('../../scripts/tenonrail-release-auto.cjs').recoverSiteTransport;
  const webProof={checked:true,snapshotHead:snapshot,revision:request.revision,packageSha256:request.sha256};
  const web={...stateToCheck,preset:'web_fast',shipReadHead:snapshot,
    steps:['preflight','qa_local','deploy_pack','upload_fast','verify'].map(id=>({id,status:'ok'})),
    effects:{upload_fast:{...putAway.effects.upload_fast,request},verify:{phase:'confirmed',receipt:webProof}}};
  pass('纯站点恢复使用服务器摘要，无须伪造 APK 和 OTA 回执',
    recover(web,candidateRun).ok && recoveredStoreProof(web,candidateRun)===webProof
    && recoveredShipIdentity(web,webProof).otaRevision==='' && !recover({...web,effects:{...web.effects,publish_ota:{}}},candidateRun).ok);
  let sends=0;
  const livePackage={phase:'active',success:true,package_sha256:request.sha256,revision:request.revision};
  const siteIo={requirePackageIdentity:true,current:async()=>request.revision,send:async()=>{sends++;}};
  const lost=await transport(request,request.revision,{...siteIo,inspect:async()=>livePackage});
  const unknown=await transport(request,request.revision,{...siteIo,inspect:async()=>({phase:'unconfirmed'})});
  pass('纯站点丢回执直接认同包；只有相同修订号不重传和覆盖',lost.ok && !lost.sent && !unknown.ok && sends===0);
  const recoveryIdentityDisposition = require('../../scripts/tenonrail-release-auto.cjs').recoveryIdentityDisposition;
  pass('旧归档仅追加缺失身份，重复值幂等，冲突值拒绝覆盖',
    recoveryIdentityDisposition(null, identity) === 'new'
      && recoveryIdentityDisposition({ ...putAway, shipIdentity: undefined }, identity) === 'amend'
      && recoveryIdentityDisposition({ ...putAway, shipIdentity: identity }, identity) === 'reuse'
      && recoveryIdentityDisposition({ ...putAway, shipIdentity: { ...identity, onlineRevision: '999' } }, identity) === 'conflict');

  {
    const temp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-release-config-source-'));
    try {
      const frozen = path.join(temp, 'frozen');
      const primary = path.join(temp, 'primary');
      const frozenScripts = path.join(frozen, 'scripts');
      const primaryScripts = path.join(primary, 'scripts');
      fs.mkdirSync(frozenScripts, { recursive: true });
      fs.mkdirSync(primaryScripts, { recursive: true });
      fs.mkdirSync(path.join(frozenScripts,'lib'),{recursive:true});
      // 三段 node -e 各自直接加载的入口，共用同一棵冻结树。
      require('../lib/fixture-tree.cjs').copyRuntime(ROOT,frozen,['scripts/deploy-local-env.cjs','scripts/lib/tenonrail-paths.cjs','scripts/lib/tenonrail-project-config.cjs']);
      const childEnv = { ...process.env, TENONRAIL_SHIP_READ_ROOT: frozen, TENONRAIL_MAIN_ROOT: primary, TENONRAIL_PROJECT_HOME: primary };
      ['TENONRAIL_CONSOLE_TOKEN', 'TENONRAIL_CONSOLE_RUNID', 'TENONRAIL_DEPLOY_DAEMON', 'TENONRAIL_DEPLOY_COMMIT_DURING_SHIP',
        'TENONRAIL_RO_GUARD_PRELOAD'].forEach(key => delete childEnv[key]);
      const load = () => cp.spawnSync(process.execPath, ['-e',
        "const m=require('./scripts/deploy-local-env.cjs');const e=m.loadDeployLocalEnv();if(m.ensureUnpackToken(e)!=='fixture-token'||e.TENONRAIL_DEPLOY_PATH!=='/srv/tenonrail'||e.TENONRAIL_DEPLOY_HOST||e.XIMU_DEPLOY_PATH)process.exit(9);"],
      { cwd: frozen, env: childEnv, encoding: 'utf8' });
      const seed = path.join(primary, '_ximu-seed');
      fs.mkdirSync(seed);
      fs.writeFileSync(path.join(seed,'deploy.local.env'),
        'XIMU_DEPLOY_UNPACK_TOKEN=wrong-seed-token\nXIMU_DEPLOY_PATH=/srv/other-project\nTENONRAIL_DEPLOY_HOST=wrong-seed.invalid\n','utf8');
      fs.writeFileSync(path.join(primaryScripts, 'deploy.local.env'),
        'XIMU_DEPLOY_UNPACK_TOKEN=fixture-token\nXIMU_DEPLOY_PATH=/srv/other-project\nTENONRAIL_DEPLOY_PATH=/srv/tenonrail\n', 'utf8');
      const configured = load();
      fs.writeFileSync(path.join(primaryScripts, 'deploy.local.env'), '', 'utf8');
      const missing = load();
      pass('冻结树只复用项目配置，西木种子的地址和令牌均不参与补缺', configured.status === 0
        && missing.status !== 0 && /冻结树禁止生成凭据/.test(missing.stderr) && !fs.existsSync(path.join(frozenScripts, 'deploy.local.env'))
        && fs.readFileSync(path.join(primaryScripts, 'deploy.local.env'), 'utf8') === '');
      const configDir = path.join(frozen, 'config','projects');
      fs.mkdirSync(configDir,{recursive:true});
      const withdrawn = path.join(temp, 'withdrawn');
      fs.mkdirSync(withdrawn);
      fs.writeFileSync(path.join(withdrawn, 'only-there.js'), 'fixture');
      fs.writeFileSync(path.join(configDir, 'registry.json'), JSON.stringify({projects:[
        {project:'approved',takenOver:true,projectHome:primary},
        {project:'withdrawn',takenOver:false,projectHome:withdrawn},
      ]}));
      const projectEnv = {...childEnv};
      for (const key of ['TENONRAIL_PROJECT','TENONRAIL_PROJECT_HOME','TENONRAIL_PROJECTS_FILE']) delete projectEnv[key];
      const boundary = cp.spawnSync(process.execPath,['-e', [
        "const a=require('assert/strict'),p=require('./scripts/lib/tenonrail-paths.cjs'),c=require('./scripts/lib/tenonrail-project-config.cjs');",
        "a.equal(p.currentProject('withdrawn'),null);a.throws(()=>c.project('withdrawn'),/未接管/);",
        "a.equal(p.homeForPath('only-there.js'),p.projectHome('approved'));",
      ].join('')],{cwd:frozen,env:projectEnv,encoding:'utf8'});
      pass('退接管项目不能被显式选中，独有相对路径不能跨项目解析', boundary.status===0, boundary.stderr?.trim());
      const other = path.join(temp, 'other');
      fs.mkdirSync(other);
      const independent = path.join(temp, 'independent-registry.json');
      fs.writeFileSync(independent, JSON.stringify({projects:[
        {project:'approved',takenOver:true,projectHome:primary,aliases:['shared']},
        {project:'other',takenOver:true,projectHome:other,aliases:['shared']},
        {project:'withdrawn',takenOver:false,projectHome:withdrawn},
      ]}));
      const ambiguity = cp.spawnSync(process.execPath,['-e',[
        "const a=require('assert/strict'),p=require('./scripts/lib/tenonrail-paths.cjs'),c=require('./scripts/lib/tenonrail-project-config.cjs'),f=require('fs');",
        "a.equal(p.projectHome(),null);a.throws(()=>c.project(),/唯一/);a.equal(p.projectHome('shared'),null);",
        "const r=c.registry();r.defaultProject='approved';f.writeFileSync(c.registryFile(),JSON.stringify(r));",
        "a.equal(p.currentProject().project,c.project().project);",
        "process.env.TENONRAIL_PROJECT_HOME=process.cwd();a.equal(p.projectHome('withdrawn'),null);",
        "a.equal(p.projectHome('other'),r.projects[1].projectHome);",
        "a.equal(p.absOf('content/../../outside'),null);a.equal(p.absOf('/outside'),null);",
      ].join('')],{cwd:frozen,env:{...projectEnv,TENONRAIL_PROJECTS_FILE:independent},encoding:'utf8'});
      pass('共享登记挡住重名和错仓，路径覆盖只作用于已选项目', ambiguity.status===0, ambiguity.stderr?.trim());
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  }

  const { recoverSiteTransport, backupSiteRevision, verifyReleaseSite } = require('../../scripts/tenonrail-release-auto.cjs');
  {
    const assert = require('node:assert/strict');
    const calls = [];
    const io = {
      connect: async () => { calls.push('connect'); },
      inspect: async (identity, options) => {
        assert.equal(identity, request);
        assert.deepEqual(options,{timeoutMs:15000,attempts:1});
        calls.push('inspect');
        throw Error('token 无效');
      },
    };
    await verifyReleaseSite(null,io);
    await assert.rejects(verifyReleaseSite({effects:{upload_fast:{request}}},io),
      err=>err.code==='SITE_DEPLOY_IDENTITY'&&/token 无效/.test(err.message));
    assert.deepEqual(calls,['connect','connect','inspect']);
    pass('已有发布检查点时，旧令牌在新一轮外写前被只读握手拒绝',true);
  }
  const success = { phase: 'active', success: true, revision: request.revision, package_sha256: request.sha256 };
  async function tryRecover(phases, current, sendError) {
    const calls = { inspect: 0, send: 0, current: 0 };
    const outcome = await recoverSiteTransport(request, '100', {
      retryByIdentity:true, // 该适配器模拟站点按摘要和修订号去重，同一包可安全恢复
      inspect: async () => {
        const result = phases[calls.inspect++];
        if (result instanceof Error) throw result;
        return result;
      },
      current: async () => { calls.current += 1; return current; },
      send: async () => { calls.send += 1; if (sendError) throw sendError; },
    });
    return { calls, outcome };
  }
  const readonly={inspect:async()=>({phase:'unconfirmed'}),current:async()=>'100',send:async()=>{blind++;}};
  let blind=0;
  const noRetry=await recoverSiteTransport(request,'100',readonly);
  const old=await recoverSiteTransport(request,'100',{...readonly,inspect:async()=>success});
  pass('未登记同包恢复的目标不盲发，能认回已生效的实物',!noRetry.ok && old.ok && blind===0);
  const already = await tryRecover([success], '100');
  pass('站点原轮已经生效时只读回执，零重复发送', already.outcome.ok && !already.outcome.sent
    && already.calls.send === 0 && already.calls.current === 0);
  const noReceipt = await tryRecover([{ phase: 'unconfirmed' }, success], '100', new Error('response lost'));
  pass('补齐的写响应丢失时读回同轮实物，仍只发送一次', noReceipt.outcome.ok && noReceipt.outcome.sent
    && noReceipt.calls.send === 1 && noReceipt.calls.inspect === 2);
  const noSftp = Object.assign(new Error('[站点部署身份] 缺少项目 SFTP 字段'), { code: 'SITE_DEPLOY_IDENTITY' });
  const siteBlocked = await tryRecover([{ phase: 'unconfirmed' }, { phase: 'unconfirmed' }], '100', noSftp);
  pass('补齐缺站点身份时保留原轮并显示安全根因', !siteBlocked.outcome.ok
    && siteBlocked.outcome.why === noSftp.message && siteBlocked.calls.send === 1);
  const siteConfirmed = await tryRecover([{ phase: 'unconfirmed' }, success], '100', noSftp);
  pass('同轮实物已确认时以完整回执收口', siteConfirmed.outcome.ok && siteConfirmed.calls.send === 1);
  const sentButUnconfirmed = await tryRecover([{ phase: 'unconfirmed' }, { phase: 'unconfirmed' }], '100');
  pass('补齐后还无同轮回执继续保留待核', !sentButUnconfirmed.outcome.ok && sentButUnconfirmed.calls.send === 1);
  for (const phase of [{ phase: 'superseded' }, { phase: 'pending' }, { phase: 'divergent' },
    { ...success, package_sha256: 'f'.repeat(64) }, new Error('unavailable')]) {
    const block = await tryRecover([phase], '100');
    pass('无同轮安全写入证据时保留当前站点 ' + (phase.phase || '无读回'), !block.outcome.ok && block.calls.send === 0);
  }
  const moved = await tryRecover([{ phase: 'unconfirmed' }], '101');
  pass('另一轮已经改了现行修订时不覆盖', !moved.outcome.ok && moved.calls.send === 0);
  pass('上一成功修订算入已恢复归档并排除后来的发布', backupSiteRevision({ startedAt: '2026-12-01T10:00:00Z' },
    [{ ok: true, at: '2026-12-01T08:00:00Z', shipIdentity: { onlineRevision: '99' } },
     { ok: true, at: '2026-12-01T11:00:00Z', shipIdentity: { onlineRevision: '101' } }],
    [{ status: 'archived', at: '2026-12-01T09:00:00Z', revision: '100' }]) === '100');
  const ota = { ...stateToCheck, preset: 'ota_fast',
    steps: stateToCheck.steps.filter(step => !['apk_build','apk_upload'].includes(step.id)) };
  pass('热更仅按自己的上游步骤及服务端包核对', recover(ota, candidateRun).ok
    && recoveredStoreProof({ ...putAway, preset: 'ota_fast', effects: {
      publish_ota: putAway.effects.publish_ota,
      upload_fast: putAway.effects.upload_fast,
      verify: { phase: 'confirmed', receipt: { ...verify, apkBytes: undefined, apkSha256: undefined } },
    } }, candidateRun)?.revision === request.revision);

  /* 行为级：真调自判纯函数（不 spawn 发版，避免动在飞轮） */
  const d = require(path.join(ROOT, 'scripts/lib/tenonrail-release-decide.cjs'));
  const src = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-release-auto.cjs'), 'utf8');
  const head = String((cp.spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '')).trim();

  const shellIntent = d.decide(ROOT, '打壳发版', head);
  const noDeploy = d.decide(ROOT, '先不要部署', head);
  const plain = d.decide(ROOT, '发版', head);
  pass('「打壳发版」⇒ store + 强制升号',
    shellIntent.action === 'release' && shellIntent.preset === 'store' && shellIntent.bumpShell === true);
  pass('「先不要部署」⇒ action=none、不升号',
    noDeploy.action === 'none' && noDeploy.bumpShell === false);
  pass('「发版」⇒ 有决定（自判结果机器给，不靠人传参数）',
    plain.action === 'release' || plain.action === 'none');
  pass('C类文件认得出（version-lists 必须新壳）',
    d.isShellFile('content/version-lists/js-07-sync-library.php')
    && d.isShellFile('mobile/android/app/src/main/java/com/your-project/app/X.java'));
  pass('D类 content 只热更、B类网站页不进发版',
    d.isOtaFile('content/js/a.js') && !d.isShellFile('content/js/a.js')
    && d.isWebOnly('download/a.html') && !d.isOtaFile('download/a.html'));
  /* 2026-11-27 收口：外部只留自然语言，所有 -- 内部指令参数一律拒绝；
     口令「发版」按落刀字条，「打壳/升号发版」置 FORCE 无视字条。 */
  pass('唯一入口＝中文口令位置参数（默认发版）',
    /const intent = process\.argv\.slice\(2\)\.join\(' '\)\.trim\(\) \|\| '发版'/.test(src));
  pass('旧预设参数不能从中控执行',
    ['ota_fast', 'full_slow', 'web_fast', 'upload_only', 'verify_only'].every(flag =>
      consoleEntry.releaseCommand(flag, []) === '' && consoleEntry.releaseCommand('发版', ['--' + flag]) === ''));
  pass('外部不能指定内部发版档位',
    consoleEntry.releaseCommand('发版', ['--preset=store']) === ''
      && consoleEntry.releaseCommand('发版', ['store']) === '');
  const { unshippedShellCode } = require('../../scripts/tenonrail-release-auto.cjs');
  const frozen = 'a'.repeat(40);
  const shipped = 'b'.repeat(40);
  const state = { state: 'failed', preset: 'store', shipReadHead: frozen, effects: {} };
  const readVersion = (_command, args) => ({
    code: 0, stdout: 'versionCode ' + (args[1].startsWith(shipped) ? 770 : 771),
  });
  pass('普通发版只沿用确实未上送的已升壳号',
    unshippedShellCode(state, shipped, readVersion) === '771'
      && unshippedShellCode({ ...state, effects: { apk_upload: {} } }, shipped, readVersion) === ''
      && unshippedShellCode({ ...state, shipReadHead: '' }, shipped, readVersion) === '');
  const product = 'c'.repeat(40);
  const split = {...state, shipProductHead:product};
  const splitVersion = (_command,args) => {
    if (args[0] !== '-C') return {code:1, stdout:''};
    if (args[2] === 'rev-parse') return {code:0, stdout:product+'\n'};
    if (args[3] === shipped+':mobile/android/app/build.gradle') return {code:0, stdout:'versionCode 770'};
    if (['HEAD',product].some(ref=>args[3]===ref+':mobile/android/app/build.gradle')) {
      return {code:0, stdout:'versionCode 771'};
    }
    return {code:1, stdout:''};
  };
  require('../lib/regression-project.cjs').withProject('release-nlp-decide-gate', () =>
    pass('双仓发版从冻结产品提交沿用原壳号，有发布凭据或换了产品提交即停止沿用',
    unshippedShellCode(split,shipped,splitVersion)==='771'
    && unshippedShellCode({...split,shipProductHead:'d'.repeat(40)},shipped,splitVersion)===''
    && unshippedShellCode({...split,effects:{apk_upload:{}}},shipped,splitVersion)===''));
  const beforeFreeze = { ...state, shipReadHead: '', startHead: frozen, head: frozen,
    consoleRunId: 'from-console', steps: [{ id: 'preflight', status: 'pending' }] };
  pass('快照前停轮只沿用已核准且所有步骤未开始的壳号',
    unshippedShellCode(beforeFreeze, shipped, readVersion) === '771'
      && unshippedShellCode({ ...beforeFreeze, head: shipped }, shipped, readVersion) === ''
      && unshippedShellCode({ ...beforeFreeze, consoleRunId: '' }, shipped, readVersion) === ''
      && unshippedShellCode({ ...beforeFreeze, steps: [{ id: 'preflight', status: 'running' }] }, shipped, readVersion) === ''
      && unshippedShellCode({ ...beforeFreeze, effects: { publish_ota: {} } }, shipped, readVersion) === '');
  pass('打壳口令置 FORCE 交棒 preforce（无视字条）',
    /TENONRAIL_RELEASE_FORCE_SHELL/.test(src) && /forceBump/.test(src));
  pass('发版口令按落刀字条判定',
    /noteLib\.read/.test(require('fs').readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-release-decide.cjs'), 'utf8')));
  /* 变异自证：摘掉中文口令默认值后核心断言翻假 */
  const mutant = src.replace("process.argv.slice(2).join(' ').trim() || '发版'", "''");
  pass('变异自证：摘掉中文口令默认后核心断言翻假',
    /join\(' '\)\.trim\(\) \|\| '发版'/.test(src) && !/join\(' '\)\.trim\(\) \|\| '发版'/.test(mutant));

  const offline = require('../lib/project-cases.cjs').productCases('release-nlp-decide-gate')
    ? null : require('../lib/regression-project.cjs').openProject();
  try {
  const early = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-early-apk-ota-'));
  try {
    const assert = require('node:assert/strict');
    const crypto = require('node:crypto');
    const {writeZip} = require('../../scripts/lib/tenonrail-zip.cjs');
    const state = require('../../scripts/lib/tenonrail-deploy-state.cjs');
    const {prepareRetainedOtaInputs} = require('../../scripts/tenonrail-release-auto.cjs');
    const native = path.join(early,'app','mobile','native');
    const dist = path.join(early,'dist');
    fs.mkdirSync(native,{recursive:true});fs.mkdirSync(dist,{recursive:true});
    const manifestFile = path.join(native,'manifest.json');
    const file = path.join(dist,'app-release.apk');
    const revision = '1796300000', baseline = '1796299999', buildId = 'a'.repeat(32);
    const page = Buffer.from(JSON.stringify({revision,build_id:buildId}));
    const hex = content=>crypto.createHash('sha256').update(content).digest('hex');
    const rows = [{path:'asset-index.json',hash:hex(page),size:page.length}];
    fs.writeFileSync(path.join(native,'asset-index.json'),page);
    fs.writeFileSync(manifestFile,JSON.stringify({revision,build_id:buildId,min_shell_code:775,file_count:1,files:rows}));
    writeZip([{name:'assets/public/app/tenonrail/asset-index.json',data:page}],file);
    const data = fs.readFileSync(file);
    const targets = ['oss:official','site:official','site:compat','brand:official'].map(key=>({key,bytes:data.length,sha256:hex(data)}));
    const request = {code:775,targets};
    const pack = await prepareRetainedOtaInputs(early,request,baseline);
    const repack = await prepareRetainedOtaInputs(early,request,baseline);
    assert.deepEqual(pack,repack);
    await assert.rejects(prepareRetainedOtaInputs(early,request,revision),/领先线上基准/);
    fs.writeFileSync(path.join(native,'asset-index.json'),'different asset index');
    await assert.rejects(prepareRetainedOtaInputs(early,request,baseline),/页面索引不同/);
    fs.writeFileSync(path.join(native,'asset-index.json'),page);
    await assert.rejects(prepareRetainedOtaInputs(early,{...request,targets:targets.map(row=>({...row,sha256:'b'.repeat(64)}))},baseline),/摘要不同/);
    pass('OTA 未开始时，冻结 APK 内嵌索引、修订和清单同轮，首次准备可重做得到相同 ZIP 内容身份',true);
    const opts = {file:path.join(early,'state.json'),runId:'early-fixture',strict:true};
    const first = ['preflight','ship_ready','qa_local','apk_build','apk_upload'];
    const downstream = ['assert_oss_apk','publish_ota','deploy_pack','upload_fast','verify','prune_ota'];
    const stateOf = () => ({runId:opts.runId,preset:'store',consoleRunId:'from-fixture',snapshotIso:true,
      shipReadHead:'a'.repeat(40),state:'failed',
      steps:[...first.map(id=>({id,status:'ok'})),...downstream.map(id=>({id,status:'skipped'}))],
      effects:{apk_upload:{request,phase:'confirmed',receipt:{recovered:true,sha256:targets[0].sha256,
        bytes:data.length,targets:targets.map(row=>({...row,phase:'match'}))}}}});
    const saved = stateOf();
    const wrong = stateOf();
    wrong.effects.apk_upload.receipt.targets[1].phase='different';
    state.writeState(wrong,opts);
    assert.equal(state.prepareRecoveredOta(pack,opts).ok,false);
    state.writeState(saved,opts);
    assert.equal(state.prepareRecoveredOta(pack,{...opts,runId:'another'}).ok,false);
    assert.equal(state.prepareRecoveredOta(pack,opts).ok,true);
    const now = state.readState(opts);
    assert.equal(now.state,'failed');
    assert.equal(now.steps.find(row=>row.id==='assert_oss_apk').status,'ok');
    assert.deepEqual(now.effects.publish_ota.request,pack);
    assert.equal(state.canPrepareRecoveredSite(now,opts.runId),true);
    assert.equal(state.prepareRecoveredOta(pack,opts).ok,false);
    pass('原轮存可恢复的首个热更意图前，拒绝错轮、错 APK 和已有写入检查点',true);
  } finally {
    if (path.dirname(early)===require('node:os').tmpdir()) fs.rmSync(early,{recursive:true,force:true});
  }
  const identityFixture = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-site-identity-'));
  const registryBefore = process.env.TENONRAIL_PROJECTS_FILE;
  const projectBefore = process.env.TENONRAIL_PROJECT;
  try {
    const assert = require('node:assert/strict');
    const { generateKeyPairSync } = require('node:crypto');
    const { assertSiteSftpIdentity, verifySiteSftpAccess, siteRoot } = require('../../scripts/deploy-sftp.cjs');
    const file = path.join(identityFixture, 'fixture-private');
    const env = { TENONRAIL_DEPLOY_HOST: 'site.invalid', TENONRAIL_DEPLOY_USER: 'fixture', TENONRAIL_DEPLOY_KEY: file };
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' } });
    assert.throws(() => assertSiteSftpIdentity({XIMU_SSH_HOST: env.TENONRAIL_DEPLOY_HOST, XIMU_SSH_USER: 'other',
      XIMU_SSH_KEY: file}), /缺少项目 SFTP 字段 TENONRAIL_DEPLOY_HOST、TENONRAIL_DEPLOY_USER、TENONRAIL_DEPLOY_KEY/);
    assert.throws(() => assertSiteSftpIdentity({...env, TENONRAIL_DEPLOY_PORT: '65536'}), /端口无效/);
    assert.throws(() => assertSiteSftpIdentity({...env, TENONRAIL_DEPLOY_KEY: 'missing-relative'}), /绝对路径/);
    assert.throws(() => assertSiteSftpIdentity(env), error => /引用不存在/.test(error.message) && !error.message.includes(file));
    fs.writeFileSync(file, keys.publicKey);
    assert.throws(() => assertSiteSftpIdentity(env), /私钥格式不能用于/);
    fs.writeFileSync(file, keys.privateKey);
    assert.doesNotThrow(() => assertSiteSftpIdentity(env));
    assert.throws(() => assertSiteSftpIdentity({...env, TENONRAIL_DEPLOY_KEY: identityFixture}), /无法读取 SFTP 私钥/);
    pass('站点部署提前验证本项目私钥和端口，错项目、缺项、坏件与不可读均带安全红因', true);
    // 目录归属只使用离线夹具。未接管产品的公开版不能借用操作者的部署设置。
    const registry = path.join(identityFixture,'registry.json');
    fs.writeFileSync(registry,JSON.stringify({projects:[{project:'site-fixture',takenOver:true,
      projectHome:identityFixture,server:{deployPath:'/srv/sample/deploy'}}]}));
    process.env.TENONRAIL_PROJECTS_FILE = registry;
    process.env.TENONRAIL_PROJECT = 'site-fixture';
    const root = siteRoot({}).deploy;
    assert.equal(root,'/srv/sample/deploy');
    let connected = 0;
    const fakeConnect = async () => { connected++; };
    const fakeExec = async () => { throw Error('目录只读'); };
    await assert.rejects(verifySiteSftpAccess({...env,TENONRAIL_DEPLOY_PATH:root+'/../other-project'},fakeConnect,fakeExec),
      /物理部署目录与项目登记不一致/);
    assert.equal(connected,0);
    await assert.rejects(verifySiteSftpAccess({...env,TENONRAIL_DEPLOY_PATH:root},fakeConnect,fakeExec),
      /无法写入项目站点目录/);
    assert.equal(connected,1);
    pass('非登记目录在连接前拒绝，登记目录仍验证实际可写', true);
  } finally {
    if (registryBefore===undefined) delete process.env.TENONRAIL_PROJECTS_FILE;
    else process.env.TENONRAIL_PROJECTS_FILE=registryBefore;
    if (projectBefore===undefined) delete process.env.TENONRAIL_PROJECT;
    else process.env.TENONRAIL_PROJECT=projectBefore;
    fs.rmSync(identityFixture, { recursive:true, force:true });
  }
  } finally { offline?.close(); }
  return { name: 'local/release-nlp-decide-gate', ok: ok, lines: lines };
}
module.exports = { name: 'local/release-nlp-decide-gate', run: run };
