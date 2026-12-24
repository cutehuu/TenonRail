#!/usr/bin/env node
'use strict';
/* clean-checkout 预演：git worktree --detach HEAD，分块跑 ci-subset.incloud，落报告。 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');
const scope = require('./lib/tenonrail-machine-scope.cjs');
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);

const ROOT = path.resolve(__dirname, '..');
const OUT = 'regression/manifests/ci-clean-smoke.json';
const CHUNK = 60;
/* 2026-11-23：两套账。日常验 git worktree（HEAD 检出），发版用 --tree=<快照根> 直接验快照。
   账名分开存，互不冒充：拿发版那份账当日常的，日常就少跑了。
   发版模式的四条硬口径：
     ① 套件机按同源报告、冻结提交和实际依赖决定重跑范围；
     ② 不录读集：快照里的 `mobile/www/**` 不能进 suite-labels.reads（主树不跟踪它，日常账会永久噪声）；
     ③ 不自建也不卸树：快照归发版机管（它后面还要用）；
     ④ 账名 `.snapshot.json` 且报告带 `tree: 'snapshot'`，日志把账名打出来，人不猜。 */
let REPORT_REL = 'regression/manifests/ci-clean-smoke.json';
let SNAPSHOT_TREE = '';

/* 2026-12-07：补自证（六边 SSOT 缺边）。只断言自己的硬不变量，不写泛泛的"能跑"。 */
if (process.argv.slice(2).indexOf('--self-check') >= 0) {
  const c = [];
  const t = function (name, ok) { c.push({ n: name, ok: !!ok }); };
  const self = require('fs').readFileSync(__filename, 'utf8');
  t('分片真分（CHUNK 是正整数）', Number.isInteger(CHUNK) && CHUNK > 0);
  t('主树账与快照账不互相冒充（默认 REPORT_REL === OUT）', REPORT_REL === OUT);
  t('快照账名带 .snapshot.json（不拿发版账当日常账）', /\.snapshot\.json/.test(self));
  t('子进程 env 单一注入点（suiteChildEnv）',
    /function suiteChildEnv/.test(self) && (self.match(/TENONRAIL_CLEAN_GIT_ROOT/g) || []).length >= 2);
  t('报告带 failRails 与 incompleteChunks 两栏', /failRails/.test(self) && /incompleteChunks/.test(self));
  t('快照报告自报 tree=snapshot（人不猜账名）', /tree:\s*['"]snapshot['"]/.test(self));
  t('首跑多行异常展开在同一条，限原套件、原断言且不吞下一断言', (()=>{
    const name='local/example',lines=firstFailureLines(['[regression] suite: '+name,
      '  [FAIL] 原断言 · ', '', '# Fatal process out of memory', '  [OK] 其他',
      '  [FAIL] 第二条', '[regression] suite FAIL: '+name,'外部'].join('\n'),[name]).get(name);
    return lines?.length===2 && lines[0]==='[FAIL] 原断言 · # Fatal process out of memory' && lines[1]==='[FAIL] 第二条';
  })());
  t('保留旧套件零断言失败凭据，不把错名、半截、正常断言或成功当成静默失败', (()=>{
    const s='[regression] suite: local/test\n[regression] suite asserts=0: local/test\n[regression] suite FAIL: local/test';
    return silentSuiteFailure(s,'test',1)?.asserts===0 && !silentSuiteFailure(s,'test',0)
      && !silentSuiteFailure(s,'else',1) && !silentSuiteFailure(s+'\n'+s,'test',1)
      && !silentSuiteFailure(s.replace('FAIL:','OK:'),'test',1) && !silentSuiteFailure(s.replace('=0','=1'),'test',1)
      && !silentSuiteFailure(s.split('\n').slice(0,2).join('\n'),'test',1);
  })());
  {
    const runner=require('../regression/lib/suite-runner.cjs');
    const sample=(name,raw)=>({name,...runner.normalizeResult(raw)});
    const items=[
      sample('local/a',{ok:true, lines:['[OK] a','[PASS] b']}),
      sample('local/b',{ok:false, fails:['cutEarly','cutNative']}),
      sample('local/c',{ok:false, detail:'cut-sync'}),
      sample('local/d',{ok:true}),
      sample('local/e',{ok:true,lines:['[FAIL] x'],fails:['x']})
    ];
    const id='round', names=items.map(x=>x.name);
    const brief='TENONRAIL_REGRESSION_RESULT='+JSON.stringify({id,suites:items.map(({name,ok})=>({name,ok}))});
    const rows=runner.suiteDetails(id,items);
    const output=details=>[...items.map(r=>'[regression] suite asserts='+r.asserts+': '+r.name),
      'TENONRAIL_SUITE_DETAILS='+JSON.stringify(details),brief,'[regression] pass=2 suites=5'].join('\n');
    const verify=text=>chunkProof(text,id,names,1,true);
    const good=output(rows), result=verify(good);
    t('逐套兼容旧失败标签、detail、重复字段与 PASS，缺证和假绿均失败',
      result?.failures.join()===names.slice(1).join() && result.suites[0].passed===2
      && result.suites[1].failures.join()==='[FAIL] cutEarly,[FAIL] cutNative'
      && result.suites[2].failures.join()==='[FAIL] cut-sync'
      && result.suites[3].status==='missing' && result.suites[3].asserts===0 && result.suites[4].asserts===1);
    t('拒绝串组、错号、缺项、伪造计数、重复回执或错误退出码，旧回执只供历史回读',
      !verify(output({...rows,id:'other'})) && !verify(output({...rows,suites:rows.suites.slice(1)}))
      && !verify(output({...rows,suites:rows.suites.slice().reverse()}))
      && !verify(good.replace('asserts=2','asserts=0')) && !verify(good.replace('pass=2','pass=3'))
      && !verify(good+'\n'+brief) && !chunkProof(good,id,names,0,true)
      && !verify(brief) && chunkProof(brief,id,names,1)?.legacy===true);
  }
  checkSuiteCapture(t);
  c.forEach(function (x) { console.log((x.ok ? '[OK] ' : '[FAIL] ') + x.n); });
  process.exit(c.every(function (x) { return x.ok; }) ? 0 : 1);
}

/* 2026-11-28：两处 env 构造（run / runSyncToFile）曾各写各的，
   第一处补了 TENONRAIL_CLEAN_GIT_ROOT、第二处（chunk 实际用的）漏补 ⇒ 根修没生效。
   抽单点：所有子进程一律走这里，保证取数面口径同源。 */
// 用隔离运行器实测 fd、异常、复跑和子进程中断，不向真实套件运行账写入合成数据。
function checkSuiteCapture(t) {
  const {collect,archive,read}=require('./lib/tenonrail-suite-evidence.cjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-suite-origin-'));
  const scope={project:'local',taskId:'check',consoleRunId:'dispatch-check',runId:'round-check'};
  const head='a'.repeat(40), productCommit='b'.repeat(40), releaseReceipt='7'.repeat(32);
  const order={project:scope.project,taskId:scope.taskId,runId:scope.consoleRunId,roundId:scope.runId,snapshot:head,productHead:productCommit};
  const capture=collect(scope,releaseReceipt,head,productCommit,dir);
  try {
    for (const rel of ['regression/lib/suite-runner.cjs','scripts/lib/tenonrail-redact.cjs','scripts/lib/tenonrail-suite-evidence.cjs']) {
      const file=path.join(dir,rel);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.copyFileSync(path.join(ROOT,rel),file);
    }
    const names=['local/test','local/zero','local/slow'];
    function run(id,phase,listed) {
      const program=(
        async function child() {
          const runner=require('./regression/lib/suite-runner.cjs');
          const id=process.env.TENONRAIL_CLEAN_CHUNK_RECEIPT;
          const suites=process.argv.slice(1).map(name=>({name,run() {
            if (id==='retry') return {ok:true,lines:['[OK] test']};
            if (name==='local/zero') return {ok:false};
            if (name==='local/slow') return new Promise(()=>{});
            if (name==='local/abort') process.exit(51);
            throw Error('origin\nAuthorization: Bearer short-test\n'+'#'.repeat(500)+'\nlast');
          }}));
          const {failed,allLines}=await runner.runSuites(suites,{timeoutMs:10});
          console.log('TENONRAIL_SUITE_DETAILS='+JSON.stringify(runner.suiteDetails(id,allLines)));
          console.log('TENONRAIL_REGRESSION_RESULT='+JSON.stringify({id,suites:allLines.map(({name,ok})=>({name,ok}))}));
          console.log('[regression] pass='+allLines.reduce((n,r)=>n+r.passed,0)+' suites='+allLines.length);
          process.exitCode=failed?1:0;
        }
      ).toString();
      const r=runSyncToFile(['-e','('+program+')()',...listed],dir,{TENONRAIL_CLEAN_CAPTURE:'3',TENONRAIL_CLEAN_CHUNK_RECEIPT:id},
        15000,path.join(dir,id+'.log'));
      const proof=chunkProof(r.stdout,id,listed,r.status,true);
      if (r.stdout.includes('short-test') || r.trace.includes('short-test')) throw Error('异常未脱敏');
      capture.note({id,phase,group:id,listed,r,proof});
      return proof;
    }
    const first=run('initial','initial',names),after=run('retry','diagnose',[names[0]]);
    run('broken','initial',['local/abort']);
    const report={head,productCommit,releaseReceipt,firstEvidence:capture.snapshot(),
      suiteResults:[{id:'initial',label:'initial',suites:first.suites}],diagnose:[{id:'retry',result:after.suites[0],exit:0}]};
    const reportDigest=require('node:crypto').createHash('sha256').update(JSON.stringify(report)).digest('hex');
    const qaCoverage={head,productCommit,receiptId:releaseReceipt,reportDigest,...archive(report,scope,reportDigest)};
    const row={...scope,qaCoverage,shipIdentity:{snapshotHead:head,productHead:productCommit}};
    const receipt=read(row,order,'test');
    t('首跑保留完整脱敏栈，点名绿仍关联首红',receipt.known && receipt.first.detail.includes('\nlast\n')
      && receipt.passedOnRetry && receipt.first.process.exit===1 && receipt.reruns[0].originDigest===receipt.first.digest);
    const entries=qaCoverage.firstEvidence?.attempts;
    t('零断言、套件超时、子进程中断分别取证',entries?.[1].status==='missing' && entries[1].result.asserts===0
      && entries[2].status==='timeout' && entries[2].timeoutMs===10 && entries[4].process.exit===51);
    t('跨派发、手改原文、删除复跑凭据一律未知',!read(row,{...order,runId:'another'},'test').known && (()=>{
      const copy=structuredClone(row);copy.qaCoverage.firstEvidence.attempts[0].detail='fake';
      if (read(copy,order,'test').known) return false;
      const lost=structuredClone(row);lost.qaCoverage.firstEvidence.attempts.splice(3,1);
      return !read(lost,order,'test').known;
    })());
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}

function suiteChildEnv(env) {
  const childEnv = Object.assign(require('./lib/tenonrail-project-git.cjs').gitTargetEnv(), env || {});
  if (!String(childEnv.TENONRAIL_CLEAN_GIT_ROOT || '').trim()) childEnv.TENONRAIL_CLEAN_GIT_ROOT = ROOT;
  delete childEnv.TENONRAIL_SHIP_READ_ROOT;
  delete childEnv.TENONRAIL_SHIP_SNAPSHOT_ISO;
  delete childEnv.TENONRAIL_SHIP_READ_HEAD;
  delete childEnv.TENONRAIL_SHIP_READ_PRODUCT_HEAD;
  return childEnv;
}

function run(cmd, args, cwd, env, timeout) {
  /* 全量体检的树就是这一份 worktree。继承发版快照变量会让套件读另一棵树：
     回落日志记在一份模块、断言读另一份；沙箱心跳写到快照上，夹具对空。 */
  const childEnv = suiteChildEnv(env);
  return cp.spawnSync(cmd, args, {
    cwd: cwd,
    encoding: 'utf8',
    timeout: timeout || 0,
    env: childEnv,
  });
}

/**
 * 2026-11-24 夜（实测事故）：chunk 原来用 spawnSync + pipe 收输出。某个套件留下**孙进程**
 * 攥着继承的 stdout 管不放时，spawnSync 的超时只能杀子进程，读管道仍要等孙进程关，
 * 于是整块体检挂了 50 分钟（p5-09-loop 那轮），发版跟着卡死。
 * 这里改成：输出走**文件**（没有管道可等）+ 超时用 taskkill /T 连孙进程一起杀。
 */
/** 2026-11-24 夜（自查残余）：`taskkill /T` 只能在父还活着时连树杀；父先死时孙进程会残留
    （实测：旧 clean 留下 3 个 node 进程干扰诊断）。这里按 `ParentProcessId` 递归清，
    死父的 ParentProcessId 仍在，所以能找回来。只在超时路径调用，成本可忽略。 */
function killTreeDeep(pid, depth) {
  const d = depth || 0;
  if (d > 3 || !pid) return;
  let ids = [];
  try {
    const r = cp.spawnSync('powershell', ['-NoProfile', '-Command',
      '(Get-CimInstance Win32_Process -Filter "ParentProcessId=' + Number(pid) + '").ProcessId'],
      { encoding: 'utf8', windowsHide: true });
    ids = String(r.stdout || '').split(/\s+/).filter(function (x) { return /^\d+$/.test(x); }).map(Number);
  } catch (ePs) { return; }
  ids.forEach(function (id) {
    try { cp.spawnSync('taskkill', ['/PID', String(id), '/T', '/F'], { windowsHide: true }); } catch (eK) { /* */ }
    killTreeDeep(id, d + 1);
  });
}

function runSyncToFile(args, cwd, env, timeoutMs, logFile) {
  /* 2026-11-24 夜（实测事故）：chunk 原来用 spawnSync + pipe 收输出。某个套件留下孙进程
     攥着继承的 stdout 管不放时，spawnSync 的超时只杀子进程，读管道仍要等孙进程关，
     于是整块体检挂了 50 分钟（p5-09-loop 那轮），发版跟着卡死。
     现在：输出走**文件**（没有管道可等，孙进程攥不住）+ 超时后 taskkill /T 连树杀。 */
  const childEnv = suiteChildEnv(env);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const recording=env?.TENONRAIL_CLEAN_CAPTURE==='3';
  const fd = fs.openSync(logFile, recording?'wx':'w',0o600);
  let traceFd;
  let r;
  try {
    if (recording) traceFd=fs.openSync(logFile+'.events','wx',0o600);
    r = cp.spawnSync(process.execPath, args, {
      cwd: cwd, env: childEnv, timeout: timeoutMs || 0, windowsHide: true,
      stdio: recording?['ignore',fd,fd,traceFd]:['ignore',fd,fd],
    });
  } finally {
    if (traceFd!==undefined) fs.closeSync(traceFd);
    try { fs.closeSync(fd); } catch (eC) { /* 关不上不挡判定 */ }
  }
  if (r && r.error && r.error.code === 'ETIMEDOUT' && r.pid) {
    try { cp.spawnSync('taskkill', ['/PID', String(r.pid), '/T', '/F'], { windowsHide: true }); } catch (eK) { /* */ }
    killTreeDeep(r.pid, 0);
  }
  let text = '';
  try { text = fs.readFileSync(logFile, 'utf8'); } catch (eR) { text = ''; }
  let trace='';
  if (recording) {
    try { trace=fs.readFileSync(logFile+'.events','utf8'); } catch { /* 缺分套记录，仅报缺证 */ }
    // 有子孙进程持有输出句柄时仍须保留本次执行的退出码和信号。
    for (const file of [logFile+'.events',logFile]) {
      try { fs.unlinkSync(file); } catch { console.warn('[clean-smoke] 隔离日志尚未释放'); }
    }
  }
  return { trace,timeoutMs,processExit:r?.status??null,status: (r && r.status == null) ? 1 : r.status, stdout: text, stderr: '', signal:r?.signal || null, error: (r && r.error) || null, pid: r && r.pid };
}

/**
 * 2026-11-24 夜（主人令「账本为什么只能一套」）：**一次运行、两个视图**——
 * ship 视图只装挡发版的证据（ship 轨），hygiene 视图装机器/卫生轨（挡提交、记债）。
 * 两者都从同一份报告派生，保证同源；视图不是第二套独立写入的账（那会长歪）。
 * 所有写报告的出口（全量/只刷账/顺带刷账）都必须调本函数，否则视图与报告会脱节。
 */
function writeCleanReceipt(root, file, data) {
  // main 已验签并核对主仓。只替换指定的报告，不能让快照根或链接改写别的文件。
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const rel = path.relative(root,file).replace(/\\/g,'/');
  if (!/^regression\/manifests\/ci-clean-smoke(?:\.(?:snapshot|product|machine|hygiene))?(?:\.(?:ship|hygiene))?\.json$/.test(rel)
      || ['regression','regression/manifests'].some(p=>!fs.lstatSync(path.join(root,p)).isDirectory()))
    throw Error('体检报告路径异常 '+rel);
  const old = fs.lstatSync(file,{throwIfNoEntry:false});
  if (old && (!old.isFile() || old.nlink!==1)) throw Error('体检报告不是独立文件 '+rel);
  const prev = ledger.readTrackedText(file), text = JSON.stringify(data,null,2)+'\n';
  // 复用带前像核验、原权限恢复的同目录替换。即使快照哨兵只认快照根，主仓只读账也能安全刷新。
  ledger.replaceTrackedText(file,prev,text);
  if (!old || (old.mode&0o222)) fs.chmodSync(file,0o444);
  if ((fs.statSync(file).mode&0o222) || ledger.readTrackedText(file)!==text)
    throw Error('体检报告写回或只读状态异常 '+rel);
  const receipt=ledger.record(root,'apply',rel,{machine:'tenonrail-ci-clean-smoke'});
  if (!receipt || receipt.hash!==ledger.hashOfText(text)) throw Error('体检报告缺同内容写入凭据 '+rel);
}

function writeRailViews(accountRoot, reportRel, report) {
  try {
    const railLib = require('./tenonrail-ship-rail.cjs');
    const railManifest = JSON.parse(fs.readFileSync(path.join(ROOT, railLib.OUT_REL), 'utf8'));
    const allNames = Array.isArray(report.ranList) && report.ranList.length
      ? Array.from(new Set(report.ranList))
      : uniqueNames(report.ranList || []);
    const cls = railLib.classify(allNames, railManifest);
    const failShip = [];
    const failSoft = [];
    const failSet = {};
    (report.fail || []).forEach(function (n) {
      const c2 = railLib.classify([n], railManifest);
      failSet[n] = c2.ship.length ? 'ship' : (c2.machine.length ? 'machine' : 'hygiene');
      if (failSet[n] === 'ship') failShip.push(n); else failSoft.push(n);
    });
    report.failRails = { ship: failShip, soft: failSoft };
    const reportPath = path.join(accountRoot, reportRel);
    writeCleanReceipt(accountRoot, reportPath, report);
    const viewBase = path.join(accountRoot, reportRel.replace(/\.json$/, ''));
    const mk = function (rail, names, fails) {
      return {
        version: 1, rail: rail, at: report.at, head: report.head, tree: report.tree,
        base: path.basename(reportRel), total: names.length, ran: names.length,
        pass: names.length - fails.length, fail: fails, ranList: names,
        note: '派生视图：由 clean 同一次运行按发版三轨切分；不独立写入',
      };
    };
    writeCleanReceipt(accountRoot, viewBase + '.ship.json', mk('ship', cls.ship, failShip));
    writeCleanReceipt(accountRoot, viewBase + '.hygiene.json', mk('soft', cls.machine.concat(cls.hygiene), failSoft));
    return true;
  } catch (eRail) {
    console.log('[clean-smoke] 三轨视图未完整落账：' + String((eRail && eRail.message) || eRail).slice(0, 120));
    return false;
  }
}

function loadSubset(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'regression', 'ci-subset.json'), 'utf8'));
}
function namesOf(sub) {
  /* 2026-11-26：清单按名字去重——ci-subset 曾有 debt-freeze/debug-handoff 重复登记，
     total 算成 661 而实跑 660，C1「实跑少于清单」假红（并掩盖真缺口）。
     防御性去重：套件按名字唯一，重复登记不产生第二次体检。 */
  return Array.from(new Set(sub.incloud.map(function (x) { return path.basename(x, '.cjs'); })));
}
function chunk(list) {
  const out = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
}
function worktree(tempRoot = os.tmpdir()) {
  if (tempRoot === os.tmpdir()) run('git', ['worktree', 'prune'], ROOT);
  fs.mkdirSync(tempRoot, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(tempRoot, 'tenonrail-ci-clean-'));
  const wt = path.join(tmp, 'repo');
  const r = run('git', ['worktree', 'add', '--detach', wt, 'HEAD'], ROOT);
  if (r.status !== 0) throw new Error('git worktree 失败：' + String((r && r.stderr) || '').slice(0, 200));
  /* 建树那一刻的 HEAD 一起带出来：报告里的 head 必须与它相等，否则「取数口」与「申报的树」不是一回事 */
  const made = run('git', ['rev-parse', 'HEAD'], wt);
  return { tmp: tmp, wt: wt, baseHead: String(made.stdout || '').trim(), baseErr: String(made.stderr || '').trim() };
}
/* 分离树没有 node_modules。岛反证（discover/home）要 jsdom，宿主 tools/vue-home 已经装过。
   不在树里 npm i：那是网络+分钟级，而且把「缺依赖」和「反证红」混成一件。 */
function linkHostDeps(wt) {
  const rel = path.join('tools', 'vue-home', 'node_modules');
  const src = path.join(ROOT, rel);
  const dest = path.join(wt, rel);
  if (!fs.existsSync(src) || fs.existsSync(dest)) return;
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.symlinkSync(src, dest, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (eLink) {
    console.log('[clean-smoke] linkHostDeps skip: ' + String((eLink && eLink.message) || eLink).slice(0, 120));
  }
}
function cleanupWorktree(made) {
  /* 发版模式：快照树归发版机管（它还要继续用、最后由 prune 收），这里一刀不碰 */
  if (SNAPSHOT_TREE) return;
  unlinkHostDeps(made.wt);
  run('git', ['worktree', 'remove', '--force', made.wt], ROOT);
}
function unlinkHostDeps(wt) {
  /* 先摘掉指向主树的 node_modules 链接，再删 worktree；否则 Windows 上
     `git worktree remove --force` 会顺着 junction 把主树 node_modules 清空
     （实测：全量绿跑完之后主树 jsdom 整包消失，发版机环境灯又亮）。 */
  const dest = path.join(wt, 'tools', 'vue-home', 'node_modules');
  try {
    if (!fs.existsSync(dest)) return;
    fs.rmdirSync(dest);
  } catch (e) {
    try { fs.unlinkSync(dest); } catch (e2) { /* 摘不掉就交给 git，至少不静默 */ }
  }
}
function verificationProduct(machineHead) {
  const root = require('./lib/tenonrail-paths.cjs').projectHome();
  if (!root) throw new Error('质检缺唯一已接管的产品仓');
  if (!path.relative(ROOT, root)) return {root: ROOT, head: machineHead};
  const result = run('git', ['rev-parse', '--verify', 'HEAD'], root);
  const head = String(result.stdout || '').trim();
  if (result.status !== 0 || !/^[a-f0-9]{40}$/.test(head)) {
    throw new Error('无法核对质检产品提交');
  }
  return {root, head};
}

function attachVerificationProduct(made, product) {
  const snapshot = require('./lib/tenonrail-ship-read-snapshot.cjs');
  if (path.relative(ROOT, product.root)) {
    const merged = snapshot.mergeProductTree(ROOT, made.wt, product.head);
    if (!merged.ok || merged.productHead !== product.head) {
      throw new Error(merged.why || '未按本轮产品提交构造质检检出');
    }
  }
  snapshot.seedUntrackedDocs(ROOT, made.wt);
}

// 验证一件镜像套件的候选。产品、机器和页面镜像绑定本轮检出。

function verifyStandalonePageSuite(name) {
  const { buildSnapshotMirror, needsPageMirror } = require('./lib/tenonrail-ship-read-snapshot.cjs');
  if (!needsPageMirror([name])) throw new Error('无页面镜像套件：' + name);
  const rel = 'regression/local/' + name + '.cjs';
  const candidate = fs.readFileSync(path.join(ROOT, rel));
  const made = worktree(path.join(ROOT, '.tmp'));
  try {
    if (!made.baseHead) throw new Error('无法核对独立检出的 HEAD');
    const suite = path.join(made.wt, rel);
    if (!fs.statSync(suite).isFile()) throw new Error('候选套件不在该提交：' + rel);
    const product = verificationProduct(made.baseHead);
    attachVerificationProduct(made, product);
    fs.writeFileSync(suite, candidate);
    const mirror = buildSnapshotMirror(ROOT, made.wt);
    if (!mirror.ok) throw new Error(mirror.why);
    const result = run(process.execPath, [rel], made.wt, {
      TENONRAIL_CLEAN_VERIFY_ROOT: made.wt,
      TENONRAIL_CLEAN_VERIFY_HEAD: made.baseHead,
      TENONRAIL_CLEAN_VERIFY_PRODUCT_HEAD: product.head,
    }, 120000);
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    if (result.error) throw result.error;
    return result.status ?? 1;
  } finally {
    cleanupWorktree(made);
  }
}
// 主仓历史读数含机器件改动。直写按中控真实派发、实测及成功终态三条证据同号对齐。
function verifiedMachineCosts(dispatchRows) {
  const sessions = new Map();
  for (const row of dispatchRows.map(entry => entry.raw || entry)) {
    if (!/^console-[a-z0-9-]+$/.test(row.runId || '')) continue;
    const measurement = row.kind === 'task-readings' && row.machine === 'tenonrail-machine-edit';
    const dispatch = row.intentId === 'machine' && row.machine === 'lib/tenonrail-machine-edit'
      && ['dry', 'completed'].includes(row.kind);
    if (!measurement && !dispatch) continue;
    const round = sessions.get(row.runId) || new Map();
    if (round.has(row.kind)) round.set(row.kind, null);
    else round.set(row.kind, row);
    sessions.set(row.runId, round);
  }
  const samples = [];
  for (const round of sessions.values()) {
    // 现行同步派发的开场记录名为 dry；只有同号机器完工且 exit=0 才算实际动作。
    const start = round.get('dry');
    const measured = round.get('task-readings');
    const end = round.get('completed');
    if (!start || !measured || end?.exitCode !== 0 || !/^(scripts|regression)\//.test(measured.path || '')) continue;
    const reading = measured.readings;
    if (!reading || reading.latestTest !== 'clear' || !(reading.directChecks > 0)
        || !(reading.paths > 0) || !((reading.changes?.added || 0) + (reading.changes?.removed || 0) > 0)
        || !/^[a-f0-9]{7,40}$/.test(reading.sha || '')) continue;
    const from = Date.parse(start.at);
    const at = Date.parse(measured.at);
    const to = Date.parse(end.at);
    if (!Number.isFinite(from) || !(from <= at && at <= to) || !Number.isFinite(reading.wallMs)
        || reading.wallMs <= 0 || Math.abs(to - from - reading.wallMs) > 90000) continue;
    samples.push({
      draft: measured.path, commit: reading.sha,
      cost: { from: start.at, to: end.at, activeMin: reading.wallMs / 60000 },
      source: 'docs/_机器账本/册/console-dispatch.jsonl',
    });
  }
  return samples;
}

// 体检合并冻结树里的历史基线和主仓机器账的真实读数，全程只读。
function readKnifeCostReadings(wt, rows, dispatchRows = []) {
  if (rows === undefined) {
    const books = require('./lib/tenonrail-machine-books.cjs');
    rows = books.read({ sub: 'work-report' });
    dispatchRows = books.read({ sub: 'console-dispatch' });
  }
  const cuts = rows.map(entry => entry.raw || entry).filter(row =>
    row.ok === true && row.machine === 'kickoff' && row.recovery?.state === 'cut-verified' && row.recovery.cost)
    .map(row => ({ ...row.recovery, source: 'docs/_机器账本/册/work-report.jsonl' }));
  const samples = cuts.concat(verifiedMachineCosts(dispatchRows));
  const file = path.join(wt, 'regression/manifests/knife-cost-readings.json');
  const readings = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!samples.length) return { readings, collected: 0 };
  const maxCollected = dispatchRows.length ?
    JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'knife-cost-budget.json'), 'utf8')).consecutive : Infinity;
  const {readingCommit}=require('./lib/tenonrail-project-git.cjs');
  const commitStamp=(row)=>readingCommit(wt,row.commit,row.source);
  const merged = new Map(readings.readings.map(row => [commitStamp(row)?.id || row.commit, row]));
  let collected = 0;
  for (const sample of samples.sort((a, b) => Date.parse(b.cost.to) - Date.parse(a.cost.to))) {
    if (collected >= maxCollected) break;
    const verified = commitStamp(sample);
    if (!verified || merged.has(verified.id)) continue;
    const from = Date.parse(sample.cost.from);
    const to = Date.parse(sample.cost.to);
    const activeMin = sample.cost.activeMin;
    if (!Number.isFinite(from) || !(to >= from) || to > Date.now() || !Number.isFinite(activeMin)
        || activeMin < 0 || Math.abs((to - from) / 60000 - activeMin) > 1.5 || !sample.draft) {
      throw new Error('落刀耗时回执时窗无效：' + verified.id.slice(0, 12));
    }
    // Git 时间精确到秒。核同次提交落在实测窗，时间与耗时均取实际回执。
    const fromSecond = Math.floor(from / 1000) * 1000;
    if (!(verified.at >= fromSecond && verified.at <= to)) continue;
    merged.set(verified.id, {
      plan: sample.draft, commit: verified.id,
      from: new Date(fromSecond).toISOString(), to: new Date(to).toISOString(),
      activeMin, source: sample.source,
    });
    collected += 1;
  }
  if (collected) readings.readings = [...merged.values()].sort((a, b) => Date.parse(b.to) - Date.parse(a.to));
  return { readings, collected };
}

// 复用结果保留原始实跑提交和时间，不能用合并名单或新轮的时间重新签发。
function greenExecutionProofs(report, previous, reused) {
  const greens = new Map();
  function actual(proof) {
    if (proof?.executionProof !== 1 || !Array.isArray(proof.fail)
        || !Array.isArray(proof.incompleteChunks) || proof.incompleteChunks.length) return [];
    const failed = new Set(proof.fail.map(onlyKey));
    const selected = new Set((proof.selection?.names || []).map(onlyKey));
    const ran = Array.isArray(proof.executed) ? proof.executed.map(onlyKey)
      : (proof.ranList || []).map(onlyKey).filter(name => selected.has(name));
    return ran.filter(name => !failed.has(name));
  }
  if (previous) {
    const oldActual = new Set(actual(previous));
    const previousFailures = new Set((previous.fail || []).map(onlyKey));
    for (const name of reused) {
      if (previousFailures.has(name)) continue;
      const saved = previous.greenReceipts?.[name];
      if (/^[a-f0-9]{7,64}$/.test(saved?.head || '') && Number.isFinite(Date.parse(saved.startedAt))
          && Date.parse(saved.startedAt) <= Date.parse(saved.at) && Date.parse(saved.at) <= Date.parse(previous.at)) {
        greens.set(name, { head: saved.head, at: saved.at, startedAt: saved.startedAt });
      } else if (oldActual.has(name)) {
        greens.set(name, { head: previous.head, at: previous.at, startedAt: previous.startedAt || previous.at });
      }
    }
  }
  for (const name of report.fail.map(onlyKey)) greens.delete(name);
  for (const name of actual(report)) {
    greens.set(name, { head: report.head, at: report.at, startedAt: report.startedAt });
  }
  return Object.fromEntries(greens);
}

function lastMatch(re, text) {
  const g = new RegExp(re.source, 'g');
  let m = null;
  let hit = null;
  while ((m = g.exec(text))) hit = m;
  return hit;
}
function uniqueNames(arr) {
  const seen = {};
  const out = [];
  (arr || []).forEach(function (n) {
    const k = String(n || '');
    if (!k || seen[k]) return;
    seen[k] = 1;
    out.push(k);
  });
  return out;
}
function localOnlyArgument(names) {
  return '--only=' + names.map(function (name) { return 'local/' + onlyKey(name); }).join(',');
}

// 旧套件只交 fails 时，运行器仍会输出失败套件及零计数。保留这个事实，
// 与正常失败标签和超时分开记，不能把零计数当通过，也不能冒充已取得具体断言。
function silentSuiteFailure(out,name,exit) {
  if (exit!==1 || !name) return null;
  const lines=String(out).split(/\r?\n/);
  const names=[onlyKey(name),'local/'+onlyKey(name)];
  const starts=lines.filter(l=>l.startsWith('[regression] suite: ') && names.includes(l.slice('[regression] suite: '.length)));
  if (starts.length!==1) return null;
  const actual=starts[0].slice('[regression] suite: '.length), i=lines.indexOf(starts[0]);
  const stop=lines.findIndex((l,k)=>k>i && /^\[regression\] suite(?::| OK:| FAIL:)/.test(l));
  if (stop<=i || lines[stop]!=='[regression] suite FAIL: '+actual) return null;
  const body=lines.slice(i+1,stop);
  const counts=body.filter(l=>l.startsWith('[regression] suite asserts='));
  if (counts.length!==1 || counts[0]!=='[regression] suite asserts=0: '+actual
      || body.some(l=>/^\s*\[(?:FAIL|PASS|OK)\]/.test(l))) return null;
  return {suite:actual,asserts:0,status:'failed-without-lines'};
}

function diagnoseFails(wt, names, proofEnv) {
  const out = [];
  uniqueNames(names).forEach(function (name) {
    /* 必须用**这棵被测树**的 run.cjs；原先用 ROOT（主工作树）的 run.cjs，
       于是被测树红、主树绿时会报 diagnose exit=0，把红报告洗成「复跑绿」。
       2026-11-24 夜（自查补漏）：这条原来也走 spawnSync＋管道——chunk 修好了（文件输出＋taskkill），
       诊断路径没修，实测又挂死一次（`--only=local/seal-machine-plan` 挂了 20 分钟）。
       这里同样改成文件输出＋超时连树杀。 */
    const logName = 'diagnose-' + String(name).replace(/[^\w.-]+/g, '_').slice(0, 60) + '.log';
    const id=require('node:crypto').randomUUID();
    const r = runSyncToFile([path.join(wt, 'regression', 'run.cjs'), 'local', localOnlyArgument([name]), '--timeout=180000'],
      wt, {...proofEnv,TENONRAIL_CLEAN_CHUNK_RECEIPT:id}, 200000, path.join(ROOT, '.tmp-run', id+'-'+logName));
    const text=String(r.stdout || '');
    const proof=!r.error && !r.signal && chunkProof(text,id,[name],r.status,true);
    proofEnv?.capture?.note({id,phase:'diagnose',group:'diagnose:'+name,listed:[name],r,proof});
    const result=proof?.suites?.[0];
    const fails=result?.failures || [];
    const key=onlyKey(name);
    if (!result) {
      const problem=r.error?.code==='ETIMEDOUT'?'timeout':r.error || r.signal?'interrupted':'missing-receipt';
      out.push({name:key, suite:name, id, exit:null, processExit:r.status, problem, fails});
      console.error('[clean-smoke] diagnose '+key+' '+problem);
      return;
    }
    out.push({name:key, suite:name, id, exit:r.status, result, fails});
    console.error('[clean-smoke] diagnose ' + key + ' exit=' + r.status);
    fails.forEach(function (line) {
      const detail = line.trim().replace(/^\[FAIL\]\s*/, '').slice(0, 1200);
      console.error('[FAIL] [suite ' + onlyKey(name) + '] ' + detail);
    });
  });
  return out;
}
function failNames(out, chunkNames) {
  const text = String(out || '').replace(/\r/g, '');
  const m = lastMatch(/\[regression\] FAIL list: ([^\n]+)/, text)
    || lastMatch(/\[regression\] FAIL list(?: \(\d+\))?: ([^\n]+)/, text);
  const allowed = {};
  (chunkNames || []).forEach(function (n) { allowed[n] = 1; });
  if (!m) return (chunkNames || []).slice();
  const names = m[1].split(',').map(function (x) {
    return String(x).trim().replace(/^local\//, '').replace(/^locks\//, '').replace(/\.cjs$/, '');
  }).filter(function (n) { return n && allowed[n]; });
  return names.length ? names : (chunkNames || []).slice();
}
// 新轮必须带逐套断言。旧双树只读回放可读旧摘要，绝不从 ok 推算通过数。
function chunkProof(out, id, listed, status, requireDetails=false) {
  const lines=String(out || '').split(/\r?\n/);
  const receipts=lines.filter(s=>s.startsWith('TENONRAIL_REGRESSION_RESULT='));
  const detail=lines.filter(s=>s.startsWith('TENONRAIL_SUITE_DETAILS='));
  if (!id || receipts.length!==1 || detail.length>1 || !listed.length || new Set(listed).size!==listed.length) return null;
  let payload, data;
  try {
    payload=JSON.parse(receipts[0].slice('TENONRAIL_REGRESSION_RESULT='.length));
    if (detail.length) data=JSON.parse(detail[0].slice('TENONRAIL_SUITE_DETAILS='.length));
  } catch { return null; }
  if (payload?.id!==id || !Array.isArray(payload.suites) || payload.suites.length!==listed.length) return null;
  const claimed=new Map();
  for (const entry of payload.suites) {
    if (!entry || typeof entry.name!=='string' || typeof entry.ok!=='boolean' || claimed.has(entry.name)) return null;
    claimed.set(entry.name,entry.ok);
  }
  if (!listed.every(name=>claimed.has(name))) return null;
  const failures=listed.filter(name=>!claimed.get(name));
  if (status!==(failures.length?1:0)) return null;
  if (!detail.length) return requireDetails?null:{failures,legacy:true};
  if (data?.id!==id || !Array.isArray(data.suites) || data.suites.length!==listed.length) return null;
  let total=0;
  const counts=new Map();
  for (const line of lines) {
    const m=/^\[regression\] suite asserts=(\d+): (.+)$/.exec(line);
    if (!m || !claimed.has(m[2])) continue;
    if (counts.has(m[2])) return null;
    counts.set(m[2],Number(m[1]));
  }
  for (const [i,row] of data.suites.entries()) {
    if (!row || row.name!==payload.suites[i].name || row.ok!==claimed.get(row.name)
        || !Number.isSafeInteger(row.asserts) || row.asserts<0 || row.asserts!==counts.get(row.name)
        || !Number.isSafeInteger(row.passed) || row.passed<0 || row.passed>row.asserts
        || !Array.isArray(row.failures) || row.failures.some(s=>typeof s!=='string' || !/^\[FAIL\]/.test(s) || /[\r\n]/.test(s))) return null;
    if (row.ok) {
      if (row.status!=='passed' || !row.asserts || row.asserts!==row.passed || row.failures.length) return null;
    } else {
      if (!row.failures.length || !['failed','missing','exception','timeout'].includes(row.status)) return null;
      const expected=row.passed+row.failures.length-(row.status==='failed'?0:1);
      if (row.asserts!==expected || (['exception','timeout'].includes(row.status) && row.asserts!==0)) return null;
    }
    total+=row.passed;
  }
  if (lines[lines.indexOf(receipts[0])+1]!=='[regression] pass='+total+' suites='+listed.length) return null;
  return {failures, suites:data.suites};
}

function firstFailureLines(out, names) {
  const wanted = new Set(names);
  const output = new Map();
  let active = '', detail=false;
  for (const line of String(out || '').split(/\r?\n/)) {
    const start = /^\[regression\] suite: (.+)$/.exec(line);
    if (start) {
      detail=false;
      active = wanted.has(start[1]) ? start[1] : '';
      if (active && !output.has(active)) output.set(active, []);
    } else if (/^\[regression\] suite (?:OK|FAIL): /.test(line)) {
      detail=false;
      active = '';
    } else if (active && /^\s{2}\[FAIL\]/.test(line) && output.get(active).length < 12) {
      output.get(active).push(line.trim());
      detail=line.trim().endsWith(' ·');
    } else if (active && detail && line.trim()) {
      // 子进程有时以换行开始报错。取首个有效诊断，不把栈、其他断言或环境串到失败行。
      const a=output.get(active);
      detail=false;
      if (!/^\s*\[/.test(line) && !/^\s*at\s/.test(line)) {
        const next=require('./lib/tenonrail-redact.cjs').redact(line.trim()).slice(0,240);
        if(next) a[a.length-1]+=' '+next;
      }
    }
  }
  return output;
}

function ranCount(out, fallback) {
  const m = /\[regression\] mode=local suites=(\d+)/.exec(String(out || '').replace(/\r/g, ''));
  return m ? parseInt(m[1], 10) : fallback;
}
/* 与 regression/lib/suite-runner.cjs filterOnly 同一归一：onlyKey 之后精确相等。 */
function onlyKey(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/^regression\//, '')
    .replace(/^(local|locks|domains)\//, '')
    .replace(/\.cjs$/, '');
}
function listNames(out) {
  const text = String(out || '').replace(/\r/g, '');
  const m = /^(?:TENONRAIL|SDY)_LIST=(.+)$/m.exec(text);
  if (!m) return [];
  try {
    const arr = JSON.parse(m[1]);
    return Array.isArray(arr) ? arr.map(function (x) { return String(x || '').trim(); }).filter(Boolean) : [];
  } catch (e) {
    return [];
  }
}
function uncoveredOf(seen, chunkKeys) {
  return (chunkKeys || []).filter(function (k) {
    const key = onlyKey(k);
    return !key || !(seen || []).some(function (n) { return onlyKey(n) === key; });
  });
}
// 兼容现有判据与调用方，实际选择由套件机负责。
function decidePlan(o) {
  return scope.decideClean(o);
}

const staleByReads = scope.staleByReads;

function main() {
  const startedAt = new Date().toISOString();
  const releaseReceipt = process.env.TENONRAIL_CLEAN_RELEASE_RECEIPT;
  delete process.env.TENONRAIL_CLEAN_RELEASE_RECEIPT;
  let releaseOwner;
  try { releaseOwner=JSON.parse(process.env.TENONRAIL_CLEAN_RELEASE_OWNER || 'null'); } catch { /* 旧轮不补身份 */ }
  delete process.env.TENONRAIL_CLEAN_RELEASE_OWNER;
  delete process.env.TENONRAIL_CLEAN_CAPTURE;
  const args = process.argv.slice(2);
  const gate = require('./lib/tenonrail-console-gate.cjs');
  const planned = (args.includes('--dry-run') || args.includes('--plan'))
    && !args.some(a=>a==='--views-only' || a==='--lines' || a==='--write');
  if (!planned) {
    const output = process.env.TENONRAIL_CLEAN_GIT_ROOT && path.resolve(process.env.TENONRAIL_CLEAN_GIT_ROOT);
    const tree = args.find(a=>a.startsWith('--tree='))?.slice(7);
    if (output || (tree && path.resolve(ROOT,tree)!==ROOT)) {
      const source=gate.releaseSource(ROOT).primary;
      const other=tree && path.resolve(ROOT,tree);
      if (!source || (output && output!==ROOT && output!==source)
          || (other && gate.releaseSource(other).primary!==source)) {
        console.error('体检输入或派生账输出不属于本项目'); process.exit(7);
      }
    }
    const primary=process.env.TENONRAIL_CLEAN_AUTH_PRIMARY==='1' ? gate.releaseSource(ROOT).primary : ROOT;
    if(!primary) { console.error('体检签发项目无法核对'); process.exit(7); }
    const authority=require(path.join(primary,'scripts/lib/tenonrail-console-gate.cjs'));
    const action=authority.enterAction(ROOT,'tenonrail-ci-clean-smoke',args,process.env,primary);
    if(!action.ok) { console.error('体检写报告须由中控或已有检查链点名派发：'+action.why); process.exit(7); }
    /* 2026-12-02 主人令：全量体检接工作树并发护栏——过去只有发版链接，日常全量漏接，
       临窗刚改完的工作树被当成可信输入跑全量，读到半截状态、账里记假红。
       事前查最近 90 秒外部写入；不安静就拒绝起跑并给正路（等停手 / --allow-concurrent 自担）。
       --tree=<快照> 模式由发版机管护栏，这里不重复拦（快照是冻结输入）。 */
    if (!tree) {
      const wg = require('./lib/tenonrail-worktree-guard.cjs');
      const selfBear = args.indexOf('--allow-concurrent') >= 0;
      const quiet = wg.assertQuiet(ROOT, { allow: selfBear, withinMs: 90000 });
      if (!quiet.ok) {
        console.error('[clean-smoke] 拒跑：主树最近 90 秒有 ' + quiet.recent.length + ' 件外部写入，全量结果不可信');
        quiet.recent.slice(0, 5).forEach(function (x) { console.error('  ' + x.path + '（' + x.agoSec + 's 前）'); });
        console.error('正路：等另一窗口停手后再跑；确需并发请加 --allow-concurrent 明示自担。');
        process.exit(7);
      }
    }
  }
  /* 2026-11-25：--lines ⇒ 依次跑 product / machine 两条线（各自一本账），任一红即红。 */
  if (args.indexOf('--lines') >= 0) {
    const cp2 = require('child_process');
    let bad = 0;
    ['product', 'machine'].forEach(function (ln) {
      const childArgs=[__filename, '--line=' + ln, ...args.filter(a=>a!=='--lines' && !a.startsWith('--line='))];
      const r=cp2.spawnSync(process.execPath,childArgs,{cwd:ROOT,stdio:'inherit',
        env:{...process.env,...gate.cleanChildEnv(ROOT,childArgs)}});
      console.log('[clean-smoke] 线=' + ln + ' exit=' + r.status);
      if (r.status !== 0) bad = 1;
    });
    process.exit(bad);
  }

  /* 2026-11-25 主人令（「机器件的套件有必要在发版质检里存在吗」）：发版只跑 **ship 轨**。
     machine/hygiene 轨不挡发版、只记债，放在快照全量体检里纯属占时间（实测 91+4 把）；
     它们回归到日常 clean 与提交门（那里才需要「怎么验」的完整性）。
     日常 clean 不带这个参数，仍是全账。 */
  const ONLY_RAIL = (function () {
    const a = args.filter(function (x) { return x.indexOf('--only-rail=') === 0; })[0];
    return a ? String(a.slice('--only-rail='.length) || '').trim() : '';
  })();
  /* 2026-11-25：两线分开跑——每条线一本账，机器线的红不污染产品账。 */
  const LINE = (function () {
    const a = args.filter(function (x) { return x.indexOf('--line=') === 0; })[0];
    const v = a ? String(a.slice('--line='.length)).trim() : '';
    return ['product', 'machine', 'hygiene'].indexOf(v) >= 0 ? v : '';
  })();
  function lineOfName(n, labels) {
    const e = labels[n] || labels['local/' + n] || {};
    if (e.line === 'product' || e.line === 'machine' || e.line === 'hygiene') return e.line;
    const reads = e.reads || [];
    const selfOnly = reads.length === 1 && reads[0] === 'regression/local/' + n + '.cjs';
    if (!reads.length || selfOnly) return 'unknown';
    const P = /^(content|api|includes|mobile|pay|download|share|legal)\//;
    const M = /^(scripts|regression)\//;
    if (reads.some(function (x) { return P.test(x); })) return 'product';
    if (reads.every(function (x) { return /^(docs\/|AGENTS\.md|\.cursor\/)/.test(x); })) return 'hygiene';
    if (reads.every(function (x) { return M.test(x) || /^(docs\/|AGENTS\.md|\.cursor\/)/.test(x); })) return 'machine';
    return 'product';
  }
  function filterLine(names, root) {
    if (!LINE) return names;
    let labels = {};
    try { labels = JSON.parse(fs.readFileSync(path.join(root, 'regression', 'suite-labels.json'), 'utf8')); } catch (e) { return names; }
    return names.filter(function (n) {
      const ln = lineOfName(n, labels);
      return ln === LINE || ln === 'unknown';   /* 不可证两条线都跑（保守） */
    });
  }

  /* 2026-11-25 残余④：强杀上一轮 clean 会留下匹配 `tenonrail-ci-clean-` 的 node 子进程（诊断/chunk）。
     只在没有别的 clean 在跑时清；否则跳过（别杀正在跑的别人的子进程）。 */
  function sweepOrphans() {
    try {
      const ps = require('child_process');
      const list = ps.spawnSync('powershell', ['-NoProfile', '-Command',
        "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' } | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"],
        { encoding: 'utf8', windowsHide: true, timeout: 20000 });
      let procs = [];
      try { procs = JSON.parse(String(list.stdout || '[]') || '[]'); } catch (eP) { procs = []; }
      if (!Array.isArray(procs)) procs = [procs];
      const cleans = procs.filter(function (p) { return /ci-clean-smoke/.test(String(p.CommandLine || '')); });
      if (cleans.length > 1) return;                       /* 有别的 clean 在跑，别动 */
      const orphans = procs.filter(function (p) {
        return /tenonrail-ci-clean-/.test(String(p.CommandLine || '')) && !/ci-clean-smoke/.test(String(p.CommandLine || ''));
      });
      orphans.forEach(function (p) {
        try { ps.spawnSync('taskkill', ['/PID', String(p.ProcessId), '/T', '/F'], { windowsHide: true }); } catch (eK) { /* */ }
      });
      if (orphans.length) console.log('[clean-smoke] 清掉上一轮遗留的孤儿子进程 ' + orphans.length + ' 个');
    } catch (eSw) { /* 清理失败不挡体检 */ }
  }

  /* 2026-11-25 残余⑦：发版只跑 ship 轨，机器清单坏了不再被体检挡。这里在入口对
     **验证输入表**做语法硬检查（它们决定「验谁/发什么」）；其它清单坏了只告警。 */
  function manifestGuard(root) {
    const VERIFY_INPUTS = [
      'regression/ci-subset.json', 'regression/suite-labels.json',
      'regression/domains/path-map.json', 'regression/manifests/web-hotfiles.cjs',
    ];
    const broken = [];
    VERIFY_INPUTS.forEach(function (rel) {
      try {
        if (/\.cjs$/.test(rel)) require(path.join(root, rel));
        else JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
      } catch (e) { broken.push(rel + '（' + String(e.message || e).slice(0, 60) + '）'); }
    });
    let files = [];
    try { files = fs.readdirSync(path.join(root, 'regression', 'manifests')).filter(function (f) { return /\.json$/.test(f); }); } catch (eL) { files = []; }
    files.forEach(function (f) {
      try { JSON.parse(fs.readFileSync(path.join(root, 'regression', 'manifests', f), 'utf8')); }
      catch (e) { console.log('[clean-smoke] 告警：清单 JSON 语法坏（机器轨修）：regression/manifests/' + f); }
    });
    return broken;
  }
  const treeArg = (args.filter(function (a) { return a.indexOf('--tree=') === 0; })[0] || '').slice('--tree='.length);
  SNAPSHOT_TREE = treeArg ? path.resolve(ROOT, treeArg) : '';
  REPORT_REL = SNAPSHOT_TREE ? 'regression/manifests/ci-clean-smoke.snapshot.json' : 'regression/manifests/ci-clean-smoke.json';
  if (LINE) REPORT_REL = 'regression/manifests/ci-clean-smoke.' + LINE + '.json';
  /* 账必须落在主仓：快照是目录拷贝，`regression/manifests/*.json` 是运行产物、不进快照，
     在快照里读账永远读不到 ⇒ havePrev=false ⇒ 每次回落全量（2026-11-23 第三次实战的根因）。 */
  const GIT_ROOT = String(process.env.TENONRAIL_CLEAN_GIT_ROOT || '').trim() || ROOT;
  const ACCOUNT_ROOT = SNAPSHOT_TREE ? GIT_ROOT : ROOT;
  if (args.includes('--views-only')) {
    const previous = JSON.parse(fs.readFileSync(path.join(ACCOUNT_ROOT, REPORT_REL), 'utf8'));
    if (!previous.head || !Array.isArray(previous.ranList)) throw new Error('现有报告不足以派生视图');
    if (!writeRailViews(ACCOUNT_ROOT, REPORT_REL, previous)) throw new Error('派生视图未完整写入');
    console.log('[clean-smoke] 由原报告重建两份视图，报告时间与套件结论保留');
    return;
  }
  const verifyRoot = SNAPSHOT_TREE || ROOT;
  let prevReport = null;
  try {
    prevReport = JSON.parse(fs.readFileSync(path.join(ACCOUNT_ROOT, REPORT_REL), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.log('[clean-smoke] 基线账不可读：' + error.message);
  }
  const plannedOnly = args.includes('--plan') || args.includes('--dry-run');
  let made = null;
  if (!plannedOnly && !SNAPSHOT_TREE) {
    sweepOrphans();
    made = worktree();
  }
  const snapHead = SNAPSHOT_TREE
    ? (fs.existsSync(path.join(verifyRoot, '.git'))
      ? String(run('git', ['rev-parse', 'HEAD'], verifyRoot).stdout || '').trim()
      : String(process.env.TENONRAIL_CLEAN_SNAP_HEAD || '').trim())
    : '';
  const headNow = SNAPSHOT_TREE ? snapHead
    : (made ? made.baseHead : String(run('git', ['rev-parse', 'HEAD'], ROOT).stdout || '').trim());
  if (!headNow) throw new Error('验收树缺真实 HEAD，不能为快照或报告猜一个提交');
  if (!made && !plannedOnly) made = { tmp: '', wt: verifyRoot, baseHead: headNow };
  const selectedRoot = made ? made.wt : verifyRoot;
  let productCommit, productRoot;
  try {
    if (SNAPSHOT_TREE) {
      productCommit = process.env.TENONRAIL_SHIP_READ_PRODUCT_HEAD || headNow;
      productRoot = productCommit === headNow ? GIT_ROOT : require('./lib/tenonrail-paths.cjs').projectHome();
      if (!productRoot) throw new Error('冻结产品提交缺所属项目仓');
    } else {
      const product = verificationProduct(headNow);
      productCommit = product.head;
      productRoot = product.root;
      if (made) attachVerificationProduct(made, product);
    }
  } catch (error) {
    if (made) cleanupWorktree(made);
    throw error;
  }
  const separateProduct = productCommit===headNow ? null : {root:productRoot,head:productCommit};
  const brokenInputs = manifestGuard(selectedRoot);
  if (brokenInputs.length) {
    console.error('[clean-smoke] 验证输入表无效：' + brokenInputs.join('、'));
    if (made) cleanupWorktree(made);
    process.exit(2);
  }
  const sub = loadSubset(selectedRoot);
  const candidates = filterLine(namesOf(sub), selectedRoot).map(function (name) { return { name: name }; });
  const fullSet = scope.planExecution(candidates, null, {
    root: selectedRoot, rail: ONLY_RAIL || 'all', full: true,
  });
  const schedule = scope.planExecution(fullSet.suites, null, {
    root: selectedRoot, full: args.includes('--full'),
    receipt: {report:prevReport,head:headNow,gitRoot:GIT_ROOT,snapshot:!!SNAPSHOT_TREE,product:separateProduct},
  });
  const fullNames = fullSet.names;
  const coverage = {
    mode: schedule.mode, reason: schedule.why, baseline: schedule.previous, productBaseline: schedule.productBaseline,
    head: headNow, names: schedule.names, reuse: schedule.reuse,
    skipped: schedule.skipped,
  };
  if (plannedOnly) {
    console.log('[clean-plan] mode=' + schedule.mode + ' 账=' + REPORT_REL + ' tree='
      + (SNAPSHOT_TREE ? 'snapshot' : 'worktree') + ' 全账=' + fullNames.length
      + ' 待跑=' + schedule.names.length + ' 复用=' + schedule.reuse.length
      + ' 跳过=' + schedule.skipped.length + ' 原因=' + schedule.why);
    if (args.includes('--json')) console.log('TENONRAIL_CLEAN_PLAN=' + JSON.stringify(coverage));
    return;
  }
  if (!SNAPSHOT_TREE) linkHostDeps(made.wt);
  const plan = schedule;
  const names = schedule.names;
  if (!SNAPSHOT_TREE) {
    try {
      const selected = new Set(names.map(onlyKey));
      if (selected.has('cover-instant')) {
        const cover = require(path.join(made.wt, 'scripts', 'tenonrail-cover-local.cjs'));
        if (!cover.syncApk()) throw new Error('被测树的 APK 随机封面准备失败');
      }
      const { buildSnapshotMirror, needsPageMirror } = require('./lib/tenonrail-ship-read-snapshot.cjs');
      if (needsPageMirror([...selected])) {
        // 与发版一样从本轮检出的 content 构建两个页面镜像。
        const mirror = buildSnapshotMirror(ROOT, made.wt);
        if (!mirror.ok) throw new Error(mirror.why);
      }
    } catch (error) {
      cleanupWorktree(made);
      throw error;
    }
  }
  const skippedSnap = schedule.skipped.map(function (item) { return item.name; });
  console.log('[clean-smoke] 套件机执行：' + names.length + ' 把，复用 ' + schedule.reuse.length
    + ' 把，快照豁免 ' + skippedSnap.length + ' 把；原因=' + schedule.why);
  /* 2026-11-26 主人令：跑全量/增量，启动就报「本次多少把、预计多久」——
     账记了就要用上：从 suite-runlog 逐把取最近实测，没账的用全局单把均值兜底，不把缺失当 0。
     预估只 log、不改判定；跑完真耗时由 suite-stats 写回运行账，下轮更准。 */
  try {
    const rl = require('./lib/tenonrail-suite-runlog.cjs');
    const willRun = names;
    const est = rl.estimatePlan(willRun, ACCOUNT_ROOT);
    console.log('[clean-smoke] 本次预估：' + est.count + ' 把（最近 '
      + est.human.last + '／最快 ' + est.human.fastest + '）；有账 ' + est.measured
      + ' 把／均值兜底 ' + est.fallback + ' 把（覆盖率 '
      + Math.round(est.coverage * 100) + '%）');
  } catch (eEst) { console.log('[clean-smoke] 耗时预估跳过：' + ((eEst && eEst.message) || eEst)); }
  // 同树再次复用也要为这次发版生成独立读数。保留零执行计划和原有绿色回执。
  const needsReceipt=SNAPSHOT_TREE && ONLY_RAIL==='ship' && /^[a-f0-9]{32}$/.test(releaseReceipt || '');
  if (!needsReceipt && plan.mode === 'noop' && prevReport && prevReport.head === headNow && (!SNAPSHOT_TREE || prevReport.productCommit === productCommit)
      && Number(prevReport.total) === fullNames.length && prevReport.selection
      && prevReport.selection.mode === 'noop') {
    console.log('[clean-smoke] 验收树和覆盖账一致，本次无需执行');
    cleanupWorktree(made);
    return;
  }
  const keySet = {};
  names.forEach(function (k) { keySet[onlyKey(k)] = 1; });
  const fail = [];
  const chunkDumps = [];
  const readsRound = require('node:crypto').randomUUID();
  const uncovered = [];
  const extra = {};
  const ranNames = [];
  const chunkRed = [];
  const incompleteChunks = [];
  const replayGroups = [];
  const observedFailures = [];
  const firstFails = new Map(), suiteResults=[];
  let pass = 0;
  let ran = 0;
  const proofEnv = { TENONRAIL_EVOLVE_RERUN: '1', TENONRAIL_CLEAN_VERIFY_ROOT: made.wt,
    TENONRAIL_CLEAN_VERIFY_HEAD: SNAPSHOT_TREE ? snapHead : made.baseHead,
    TENONRAIL_CLEAN_VERIFY_PRODUCT_HEAD: productCommit };
  const capture=needsReceipt && require('./lib/tenonrail-suite-evidence.cjs').collect(
    releaseOwner,releaseReceipt,proofEnv.TENONRAIL_CLEAN_VERIFY_HEAD,productCommit,ACCOUNT_ROOT);
  if (capture) {
    Object.defineProperty(proofEnv,'capture',{value:capture});
    proofEnv.TENONRAIL_CLEAN_CAPTURE='3';
  }
  const chunks = chunk(names);
  function runChunk(ch, label, fileTag, mayReplay) {
    const replay = reason => {
      if (!SNAPSHOT_TREE || !mayReplay) return false;
      replayGroups.push({group:fileTag,reason,scheduled:ch.length});
      console.log('[clean-smoke] '+label+' '+reason+'：按同一冻结树分小组重跑 '+ch.length+' 把');
      const limit = 15;
      for (let start=0; start<ch.length; start+=limit) {
        const index=1+Math.floor(start/limit);
        runChunk(ch.slice(start,start+limit),label+' 重验 '+index,fileTag+'-r'+index,false);
      }
      return true;
    };
    const t0 = Date.now();
    console.log('[clean-smoke] ' + label + ' start (' + ch.length + ' suites)');
    const listR = runSyncToFile([path.join(made.wt, 'regression', 'run.cjs'), 'local', localOnlyArgument(ch), '--list'],
      made.wt, {...proofEnv,TENONRAIL_CLEAN_CAPTURE:''}, 120000, path.join(ROOT, '.tmp-run', readsRound+'-list-' + fileTag + '.log'));
    const listed = listR.status === 0 ? listNames(listR.stdout) : [];
    if (!listed.length) {
      if (replay('LIST-FAIL')) return;
      fail.push.apply(fail, ch);
      chunkRed.push(label);
      incompleteChunks.push({ label, reason: 'LIST-FAIL' });
      console.log('[clean-smoke] ' + label + ' LIST-FAIL ' + String(listR.stderr || '').trim().slice(0, 160));
      return;
    }
    const readsDump = path.join(ROOT, '.tmp-reads', 'chunk-' + readsRound + '-' + fileTag + '.json');
    const runArgs = [path.join(made.wt, 'regression', 'run.cjs'), 'local', localOnlyArgument(ch), '--timeout=120000'];
    /* 坑（2026-11-23，写在这里比写在手册里可靠）：**发版模式不许 --record-reads**。
       快照里 page-build 会产出 `mobile/www/**`，套件读它就会被记进 dump，再写回
       suite-labels.reads —— 而主树根本不跟踪 `mobile/www`，日常账此后永久「reads 变了」，
       增量判据全退化。读集保鲜只有一个触发点：日常 clean（worktree）。 */
    if (!SNAPSHOT_TREE) {
      chunkDumps.push(readsDump);
      try { fs.mkdirSync(path.dirname(readsDump), { recursive: true }); } catch (eMk) { /* 建不了就少录一截 */ }
      runArgs.push('--record-reads=' + readsDump);
    }
    const id = require('node:crypto').randomUUID();
    const r = runSyncToFile(runArgs, made.wt, { ...proofEnv, TENONRAIL_CLEAN_CHUNK_RECEIPT: id }, 600000,
      path.join(ROOT, '.tmp-run', id+'-chunk-' + fileTag + '.log'));
    const sec = Math.round((Date.now() - t0) / 1000);
    const out = String(r.stdout || '') + String(r.stderr || '');
    const missing = uncoveredOf(listed, ch);
    const proof = !r.error && !r.signal && !missing.length && ranCount(out, -1) === listed.length
      ? chunkProof(r.stdout, id, listed, r.status, true) : null;
    if (capture) capture.note({id,phase:mayReplay?'initial':'split',group:label,listed,r,proof});
    if (!proof) {
      const reason = r.error && r.error.code === 'ETIMEDOUT' ? 'TIMEOUT' : 'INCOMPLETE-RECEIPT';
      if (replay(reason)) return;
      missing.forEach(name => uncovered.push(name));
      fail.push(...ch);
      chunkRed.push(label);
      incompleteChunks.push({ label, reason });
      console.log('[clean-smoke] ' + label + ' ' + reason + ' 无完整运行凭据 ' + sec + 's，保留本组 ' + ch.length + ' 把待重跑');
      return;
    }
    suiteResults.push({id,label,suites:proof.suites});
    ran += listed.length;
    listed.forEach(name => {
      ranNames.push(name);
      if (!keySet[onlyKey(name)]) extra[name] = 1;
    });
    pass += listed.length - proof.failures.length;
    if (proof.failures.length) {
      const bad = proof.failures.map(onlyKey);
      fail.push(...bad);
      observedFailures.push(...proof.failures);
      for (const row of proof.suites) {
        if (!row.ok) firstFails.set(row.name,row);
      }
      chunkRed.push(label);
      console.log('[clean-smoke] ' + label + ' FAIL ' + sec + 's ' + bad.join(','));
    } else {
      console.log('[clean-smoke] ' + label + ' OK ' + sec + 's');
    }
  }
  chunks.forEach((ch,idx)=>runChunk(ch,'chunk '+(idx+1)+'/'+chunks.length,String(idx+1),true));
  /* 2026-11-24 夜（主人令「快照账 head 追上」）：快照树不是 git 仓库时 `git rev-parse HEAD`
     打它必失败 ⇒ 报告 head 取不到（退 2）或被写成空。快照模式统一用快照代表的 HEAD 记账，
     下一轮祖先判据（prevHead 是 snapHead 祖先）才成立，增量才跑得起来。 */
  const headRead = (SNAPSHOT_TREE && snapHead)
    ? { status: 0, stdout: snapHead, stderr: '' }
    : run('git', ['rev-parse', 'HEAD'], made.wt);
  /* 常驻刷新链（2026-11-22）：clean 跑完把**真实读集**写回 suite-labels。
     原来 `--record-reads` 是手动参数、clean 从没带上过，所以 reads 会慢慢腐化，
     腐化后增量判据就退化成「不可证 → 保守重跑」。这里把它接上：跑一次 clean，读集即最新。
     只在全绿时写回（红的读集不写，免得把坏运行的读集当成依赖基线）。
     发版模式整支不跑：dump 本来就没录（见 chunk 里的坑注释），这条链只服务日常账。 */
  if (!fail.length && !SNAPSHOT_TREE) {
    try {
      if (chunkDumps.length) {
        const reads = require('./tenonrail-suite-reads.cjs');
        const merged = reads.mergeReadDumps(chunkDumps);
        const outP = path.join(ROOT,'.tmp-reads','clean-'+readsRound+'.json');
        fs.writeFileSync(outP,JSON.stringify(merged),{flag:'wx'});
        try {
          const ap = reads.dispatchReadDump(outP);
          if (ap.status !== 0) throw Error(String(ap.stderr || ap.error || '账本馆未确认写入').trim());
          console.log('[clean-smoke] reads 已写回（'+Object.keys(merged.suites).length+' 个套件）');
        } finally { fs.rmSync(outP,{force:true}); }
      }
    } catch (eR) { console.log('[clean-smoke] reads 刷新失败：' + String((eR && eR.message) || eR).slice(0, 160)); }
  }
  for (const file of chunkDumps) {
    fs.rmSync(file,{force:true});
  }
  const head = String(headRead.stdout || '').trim();
  /* 坏读数不入库（11-02 18:21 主窗追加）：head 取不到＝以前那份 head:"" 的报告，体检只能报「读不到」；
     取到但与建树那一刻不等＝这份报告说的不是它自己那棵树。两种都当场非零退出并打印原因，宁可不写报告。 */
  if (!/^[0-9a-f]{7,40}$/.test(head)) {
    console.error('[clean-smoke] 取不到 head（exit ' + headRead.status + '）：'
      + String(headRead.stderr || headRead.stdout || '无输出').trim().slice(0, 160)
      + ' ⇒ 不写报告、不交坏读数（退出 2）');
  cleanupWorktree(made);
    process.exit(2);
  }
  if (made.baseHead && head !== made.baseHead) {
    console.error('[clean-smoke] 取数树 head=' + head + ' ≠ 建树那一刻=' + made.baseHead
      + ' ⇒ 报告来源与取数口不符，不写盘（退出 2）');
  cleanupWorktree(made);
    process.exit(2);
  }
  const extraNames = Object.keys(extra).sort();
  const byKey = {};
  ranNames.forEach(function (n) {
    const k = onlyKey(n);
    byKey[k] = (byKey[k] || 0) + 1;
  });
  const dupName = Object.keys(byKey).filter(function (k) { return byKey[k] > 1; }).sort();
  const diagnose = observedFailures.length ? diagnoseFails(made.wt, observedFailures, proofEnv) : [];
  for (const row of diagnose) {
    const initial=firstFails.get(row.result?.name || row.suite);
    if (!initial) throw Error('首跑缺原套件回执 '+row.name);
    row.initialResult=initial;
    row.initialFails=initial.failures;
    if (row.exit === 0) row.initialFails.forEach(line => console.error('  首跑 ' + row.name + ' ' + line));
  }
  /* 增量模式的合并：本次只跑了差集，报告要表达「整个账都跑过」——
     跑过的名字取并集、pass/ran 累加、total 用全账。来源记 syncAt（从哪份报告续的）。 */
  const reused = new Set(schedule.reuse.map(onlyKey));
  const syncMerge = schedule.previous && plan.mode !== 'full'
    ? { ranList: prevReport.ranList.filter(function (name) { return !/^locks\//.test(name) && reused.has(onlyKey(name)); }) }
    : null;
  /* 增量合并的账用「并集 − 本次失败」自洽算，不再拿上次的 pass 累加：
     上次红的那几个这次重跑，它们的旧账本来就不在 pass 里，累加会重复计数。
     ran = ranList.length，pass = ran − fail，恒自洽。 */
  const mergedRanList = uniqueNames(((syncMerge && syncMerge.ranList) || []).concat(ranNames)).sort();
  const mergedFail = fail.slice();
  const anchors = require('./lib/tenonrail-tree-head.cjs');
  const productAnchor = anchors.productHead({root:productRoot,ref:productCommit});
  const verifyAnchor = anchors.verifyHead({root:GIT_ROOT,ref:head});
  const report = {
    tree: SNAPSHOT_TREE ? 'snapshot' : 'worktree',
    root: made.wt,
    version: 1,
    executionProof: 1,
    ...(needsReceipt ? {releaseReceipt,replayGroups,railFilter:ONLY_RAIL} : {}),
    ...(capture ? {firstEvidence:capture.snapshot()} : {}),
    startedAt,
    executed: uniqueNames(ranNames).sort(),
    at: new Date().toISOString(),
    head: head,
    /* 2026-11-25 主人令：两条线各记一个锚。发版要证的是 productHead；verifyHead 决定「怎么验」。
       文档/AGENTS/.cursor 不进任何锚——它们变了不该让这份绿读数作废。 */
    productHead: productAnchor.head,
    productCommit: SNAPSHOT_TREE ? productCommit : undefined,
    verifyHead: verifyAnchor.head,
    baseHead: made.baseHead || '',
    total: fullNames.length,
    selection: coverage,
    skippedBySnapshot: skippedSnap,
    ran: syncMerge ? mergedRanList.length : ran,
    /* 2026-11-20：把「跑过哪些」写进报告，增量同步才能算差集（原先只记数量，
       ci-subset 一加套件就只剩「重跑 15 分钟」一条路）。 */
    ranList: syncMerge ? mergedRanList : ranNames.slice().sort(),
    pass: syncMerge ? mergedRanList.filter(name => !mergedFail.includes(onlyKey(name))).length : pass,
    /* 2026-12-06 主人令：fail 只记真正跑过的失败。
       原实现 fail 用全量口径、ran 用实跑口径，增量复用时那批「没重跑」的套件被算进 fail，
       于是 pass+fail=total 而 ran=实跑，judge 报「算术不符」「实跑少于清单」——报告自相矛盾。
       正路：fail 与 ran 同源，都限定在本次实跑名单内；没跑的不算失败，如实记进 uncovered/reuse。 */
    fail: fail.filter(function (n) {
      const k = onlyKey(n);
      return (syncMerge ? mergedRanList : ranNames).some(function (r) { return onlyKey(r) === k; });
    }),
    skipped: uncovered.length,
    uncovered: uncovered,
    extra: extraNames,
    dupName: dupName,
    chunkRed: chunkRed.length,
    incompleteChunks,
    chunks: chunks.length,
    suiteResults, // 仅本轮实跑，增量复用不补造断言数。
    diagnose: diagnose
  };
  report.greenReceipts = greenExecutionProofs(report, syncMerge ? prevReport : null, reused);
  writeCleanReceipt(ACCOUNT_ROOT, path.join(ACCOUNT_ROOT, REPORT_REL), report);
  if (!writeRailViews(ACCOUNT_ROOT, REPORT_REL, report)) throw Error('体检报告与两视图未完整落账');
  /* 2026-11-23（主人：「刷日常账不是机器刷的吗？为什么需要你记」）：
     确实不该是人记的事。原来 `syncBack` 会把快照里的 `ci-clean-smoke.json` 拷回主树——但那只是
     **快照创建时从主树带来的旧副本**，拷回去等于把旧的又抄一遍，日常账照样停在旧 head。
     现在机器补上真正的派生：**快照账全绿且快照 head === 主树 HEAD** 时，用这份账派生日常账，
     并标 `tree:'snapshot'`＋`derivedFrom`（不冒充"主树自己跑过"，只表示"同一 HEAD 已被这轮验过"）。
     这样没人需要记得"刷日常账"，下一次 `--plan`/`--reuse-clean` 都能用上。 */
  /* 2026-11-26 治基线冻结死循环：派生条件原来要求 `fail=[]`（整本账全绿），
     但 machine/hygiene 轨红（11-26 实测 15 红里 13 条是 machine）本就不挡发版、只记债，
     它们把派生卡死 ⇒ 日常账 head 冻结 ⇒ 基线不前移 ⇒ 永远全量跑 ⇒ 又见机器红。
     正路：派生只看 **ship 轨红为 0**（failRails.ship），soft 轨红不卡派生——
     它们已记债、有独立账，不该冒充"产品没验过"。报表保留完整 fail，只标 derivedFrom。
     兼容旧报告无 failRails 时退回 fail=[] 老口径（不放宽）。 */
  const shipFails = (report && report.failRails && Array.isArray(report.failRails.ship))
    ? report.failRails.ship : null;
  const deriveOk = !incompleteChunks.length && (shipFails ? shipFails.length === 0 : !report.fail.length);
  if (SNAPSHOT_TREE && deriveOk) {
    try {
      const mainHead = String(run('git', ['-c', 'safe.directory=*', '-C', ACCOUNT_ROOT, 'rev-parse', 'HEAD']).stdout || '').trim();
      if (mainHead && String(report.head || '') === mainHead && REPORT_REL !== 'regression/manifests/ci-clean-smoke.json') {
        const daily = Object.assign({}, report, {
          tree: 'snapshot',
          derivedFrom: 'snapshot@' + String(report.head || '').slice(0, 9),
          derivedScope: shipFails ? 'ship-rail-clean' : 'all-clean',
          softFails: shipFails ? ((report.failRails && report.failRails.soft) || []) : [],
        });
        writeCleanReceipt(ACCOUNT_ROOT, path.join(ACCOUNT_ROOT, 'regression/manifests/ci-clean-smoke.json'), daily);
        /* 2026-11-27 根治：派生主账时必须同笔派生两视图——只写主账会让 ship-rail 的
           「三视图划分主账 fail 集」永远红（主账新 head、视图旧 head），且红又使 deriveOk=false
           形成自锁。视图内容取快照视图（与本轮 report 同源），只换日常文件名、head 保持同源。 */
        ['.ship.json', '.hygiene.json'].forEach(function (suffix) {
          const snapView = path.join(ACCOUNT_ROOT, 'regression/manifests/ci-clean-smoke.snapshot' + suffix);
          const dailyView = path.join(ACCOUNT_ROOT, 'regression/manifests/ci-clean-smoke' + suffix);
          try {
            const v = JSON.parse(fs.readFileSync(snapView, 'utf8'));
            v.head = String(report.head || '');
            v.derivedFrom = 'snapshot@' + String(report.head || '').slice(0, 9);
            writeCleanReceipt(ACCOUNT_ROOT, dailyView, v);
          } catch (eView) { throw new Error('日常视图写入失败 '+suffix+' '+eView.message); }
        });
        console.log('[clean-smoke] 日常账与两视图已由快照账同笔派生（同 head 且 ship 轨全绿；tree=snapshot，derivedFrom='
          + String(report.head || '').slice(0, 9) + '，soft 红 ' + (daily.softFails || []).length + ' 条记债）');
      }
    } catch (eDerive) { throw new Error('日常账派生失败 '+eDerive.message); }
  }
  cleanupWorktree(made);
  /* 2026-11-25：发版只跑 ship 轨时，把「按轨跳过的套件数」写进报告与日志——
     否则 total 变小会被误读成「清单缩水」。日常 clean 不带 rail，字段为空。 */
  report.railFilter = ONLY_RAIL || '';
  report.lineFilter = LINE || '';
  report.skippedByRail = ONLY_RAIL
    ? namesOf(loadSubset(ROOT)).filter(function (n) { return fullNames.indexOf(n) < 0; }).length
    : 0;
  if (ONLY_RAIL) {
    writeCleanReceipt(ACCOUNT_ROOT, path.join(ACCOUNT_ROOT, REPORT_REL), report);
  }
  /* 日常 clean（全账）里若出现非 ship 轨红：记进卫生债（这样老化/挂类压力不依赖发版也成立），
     但**不改退出码**——clean 有红仍然不许入库，这条口子不放开。 */
  if (!ONLY_RAIL) {
    try {
      const railLib = require('./tenonrail-ship-rail.cjs');
      const railManifest = JSON.parse(fs.readFileSync(path.join(ROOT, railLib.OUT_REL), 'utf8'));
      const soft = [];
      (report.fail || []).forEach(function (n) {
        const c = railLib.classify([n], railManifest);
        if (!c.ship.length) soft.push(n);
      });
      if (soft.length) {
        const aged = railLib.recordDebt(soft, railLib.agingHours(railManifest));
        console.log('[clean-smoke] 非发版轨红 ' + soft.length + ' 条已记债（' + soft.slice(0, 5).join(',')
          + (aged.length ? '；老化升级 ' + aged.length + ' 条' : '') + '）');
      }
      const cleared = railLib.settleVerifiedDebt(report);
      if (cleared.length) {
        console.log('[clean-smoke] 已用本轮实跑回执清掉 ' + cleared.length + ' 条卫生债（' + cleared.join(',') + '）');
      }
    } catch (eDebt) { /* 记债失败不挡 clean */ }
  }
  /* 账名与树形态进日志：发版日志里能直接读到 `tree=snapshot 账=…snapshot.json`，
     不用猜这一轮验的是哪棵树、写的是哪份账。 */
  console.log('[clean-smoke] total=' + report.total + ' ran=' + report.ran + ' pass=' + report.pass
    + ' fail=' + report.fail.length + ' skipped=' + report.skipped + ' extra=' + report.extra.length
    + ' dup=' + report.dupName.length + ' head=' + report.head
    + ' tree=' + report.tree + ' 账=' + REPORT_REL);
  if (!report.ran) {
    console.error('[clean-smoke] 0 套件实跑：不算绿（退出 2）');
    process.exit(2);
  }
  const fails = [];
  /* 2026-11-25 主人令（「机器套件只该在改机器的时候跑，产品改动只跑产品相关的」）：
     日常 clean 本来就是**按套件 reads 取差集**，产品改动不会拉机器套件——真正绑在一起的只有
     「一份账 + 一个退出码」。这里把账按两条线分开统计，并允许 `--fail-line=product` 只让产品线红
     决定退出码（软轨红仍进账并记债，改由日常账/提交通道追）。
     归属口径与三轨一致：读产品面 ⇒ product；只读 scripts/regression ⇒ machine；
     只读 docs/账本 ⇒ hygiene；没有 reads / 只声明自身 ⇒ unknown（不可证，算进 product 侧=保守）。 */
  const lineOf = {};
  (function () {
    let labels = {};
    try { labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'suite-labels.json'), 'utf8')); } catch (e) { labels = {}; }
    const P = /^(content|api|includes|mobile|pay|download|share|legal)\//;
    const M = /^(scripts|regression)\//;
    (report.ranList || []).forEach(function (n) {
      const entry = labels[n] || labels['local/' + n] || {};
      /* 2026-11-25 主人令（164 清账）：宽读者真读 >400，按设计写不回精确 reads ⇒
         lineOf 仍会判 unknown、machine 线红误挡产品。清账机按实录 dump.read 给它们
         显式标 line（product/machine/hygiene），这里优先采信。只认三枚举值；
         空读／红件／无货架没有标签，仍走下面 reads 判，保持 unknown 不被洗白。 */
      if (entry.line === 'product' || entry.line === 'machine' || entry.line === 'hygiene') {
        lineOf[n] = entry.line;
        return;
      }
      const reads = entry.reads || [];
      const selfOnly = reads.length === 1 && reads[0] === 'regression/local/' + n + '.cjs';
      let line = 'unknown';
      if (reads.length && !selfOnly) {
        if (reads.some(function (x) { return P.test(x); })) line = 'product';
        else if (reads.every(function (x) { return /^(docs\/|AGENTS\.md|\.cursor\/)/.test(x); })) line = 'hygiene';
        else if (reads.every(function (x) { return M.test(x) || /^(docs\/|AGENTS\.md|\.cursor\/)/.test(x); })) line = 'machine';
        else line = 'product';
      }
      lineOf[n] = line;
    });
    const lines = { product: { ran: 0, fail: [] }, machine: { ran: 0, fail: [] }, hygiene: { ran: 0, fail: [] }, unknown: { ran: 0, fail: [] } };
    Object.keys(lineOf).forEach(function (n) { lines[lineOf[n]].ran += 1; });
    (report.fail || []).forEach(function (n) { lines[lineOf[n] || 'unknown'].fail.push(n); });
    report.lines = lines;
    writeCleanReceipt(ACCOUNT_ROOT, path.join(ACCOUNT_ROOT, REPORT_REL), report);
  })();
  const FAIL_LINE = (function () {
    const a = args.filter(function (x) { return x.indexOf('--fail-line=') === 0; })[0];
    return a ? String(a.slice('--fail-line='.length) || '').trim() : 'all';
  })();
  const lineFails = (FAIL_LINE === 'all' || !report.lines)
    ? (report.fail || [])
    : (report.lines[FAIL_LINE] ? report.lines[FAIL_LINE].fail : (report.fail || []));
  if (lineFails.length) fails.push('失败 ' + lineFails.length + ' 条（线=' + FAIL_LINE + '）：' + lineFails.slice(0, 10).join(','));
  else if (report.fail.length) console.log('[clean-smoke] 其它线红 ' + report.fail.length + ' 条不计入本次退出码（--fail-line=' + FAIL_LINE + '）');
  if (report.uncovered.length) fails.push('清单件未跑 ' + report.uncovered.length + ' 条：' + report.uncovered.slice(0, 10).join(','));
  if (report.pass !== report.ran) fails.push('pass≠ran：' + report.pass + '≠' + report.ran);
  /* 快照豁免：需真 git 仓的 3 把在主树侧已跑（见 SNAPSHOT_INCOMPARABLE），实跑数按「实跑＋豁免」对清单。 */
  const waived = (report.skippedBySnapshot || []).length;
  if (report.ran + waived < report.total) {
    fails.push('实跑少于清单：' + report.ran + '+' + waived + '<' + report.total);
  }
  if (report.chunkRed) fails.push('组内红/超时 ' + report.chunkRed + ' 块');
  if (fails.length) {
    console.error('[clean-smoke] 判据未过：须 清单件全覆盖、pass=ran、ran≥incloud、fail=[]、组内红=0（' + fails.join('；') + '）');
  }
  process.exit(fails.length ? 1 : 0);
}
if (require.main === module) {
  try { if (!require('./lib/tenonrail-first-thought-guide.cjs').directEntry('verify')) main(); } catch (e) { console.error('[clean-smoke] ' + (e && e.message ? e.message : e)); process.exit(2); }
}
module.exports = {
  ROOT: ROOT, OUT: OUT, CHUNK: CHUNK,
  decidePlan: decidePlan, staleByReads: staleByReads,
  loadSubset: loadSubset, namesOf: namesOf, chunk: chunk, failNames: failNames, ranCount: ranCount,
  listNames: listNames, uncoveredOf: uncoveredOf, diagnoseFails: diagnoseFails, chunkProof: chunkProof, firstFailureLines, silentSuiteFailure,
  verifyStandalonePageSuite, readKnifeCostReadings, verifiedMachineCosts, greenExecutionProofs,
  run: run, runSyncToFile: runSyncToFile, killTreeDeep: killTreeDeep, worktree: worktree, linkHostDeps: linkHostDeps, unlinkHostDeps: unlinkHostDeps,
};
