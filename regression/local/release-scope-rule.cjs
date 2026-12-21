'use strict';
/**
 * 防红：发版期「能改／不能改」的机器口径（2026-11-23 定稿）
 *
 * 以当前执行器、发版状态机和隔离回执为准。
 *   ① preflight 的灰区改件尾是 warn（记录不挡），不是 blocked；
 *   ② 并发门**只在 preflight 那一拍**拦产品件（钉住之后主树随便改）；
 *   ③ 钉住后的步骤都走 `ctx`（读快照），不是主树；
 *   ④ 自动提交有 mtime 边界（`TENONRAIL_RELEASE_T0` / `startedAt`），所以在飞改动不会被卷进去。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const pf = read('scripts/tenonrail-deploy-preflight.cjs');
  const sw = read('scripts/tenonrail-single-writer.cjs');
  const orch = read('scripts/deploy-orchestrator.cjs');
  const relComp = read('scripts/tenonrail-release-commit.cjs');
  pass('① 预检与并发门共用产品范围判断',sw.includes('stagedPaths.filter(surface.isProductFile)') &&
    sw.includes('deployState.inProductAdmission(') && sw.includes("require('./lib/tenonrail-product-surface.cjs')"));
  pass('① 灰区改件尾＝warn（记录、不挡发版）',
    /record\('gray-tail',[^)]*'warn'/.test(pf) && /灰区件不进包，不挡发版/.test(pf));
  const { inProductAdmission, readState, writeState } = require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const starting = { state: 'running', pid: process.pid, steps: [{ id: 'preflight', status: 'running' }] };
  const frozen = { ...starting, snapshotIso: true, shipReadHead: 'a'.repeat(40) };
  const failedPreflight = { ...starting, steps: [{ id: 'preflight', status: 'error' }, { id: 'ship_ready', status: 'running' }] };
  pass('② 活进程冻结前拦产品件，冻结后与失败步骤释放窗口',
    inProductAdmission(starting) && !inProductAdmission(frozen)
      && !inProductAdmission(failedPreflight) && !inProductAdmission({ ...starting, pid: 0 })
      && /deployState\.inProductAdmission\(deployState\.readState/.test(sw));
  pass('② 冻结前提示阻断范围并给出具体产品件',sw.includes('冻结快照尚未完成') &&
    sw.includes('product.slice(0, 6)') && sw.includes('bad = 1'));
  const dataDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-deploy-replace-'));
  const file = path.join(dataDir, 'checkpoint.json');
  const rename = fs.renameSync;
  let attempts = 0;
  let mayReplace = false;
  try {
    writeState({ phase: 'preflight' }, { file });
    fs.renameSync = function (source, target) {
      if (target === file) {
        attempts++;
        if (attempts === 1 || !mayReplace) {
          const error = new Error('fixture Windows sharing violation');
          error.code = 'EPERM';
          throw error;
        }
      }
      return rename(source, target);
    };
    mayReplace = true;
    writeState({ phase: 'qa_local' }, { file });
    pass('状态路径短暂占用后以同一份完整状态替换', attempts === 2 && readState({ file }).phase === 'qa_local');
    mayReplace = false;
    let failed = false;
    try { writeState({ phase: 'verify' }, { file }); } catch (error) { failed = error.code === 'EPERM'; }
    pass('持续占用留住前一完整检查点', failed && readState({ file }).phase === 'qa_local'
      && fs.readdirSync(dataDir).join(',') === 'checkpoint.json');
  } finally {
    fs.renameSync = rename;
    fs.unlinkSync(file);
    fs.rmdirSync(dataDir);
  }
  /* 2026-11-25：apk_build 那一步现在带 opts（要把本轮 shipReadHead 作为 TENONRAIL_SHIP_READ_HEAD 传给
     `--reuse-clean`，否则整包白跑），所以 opts 形态不再钉死字面；「必须带 env」由 ship-rerun-local 两条锁管。 */
  pass('③ 钉住后的步骤走 ctx（读快照）',
    /workRoot = \(opts && opts\.root\) \|\| \(ctx && ctx\.workRoot\) \|\| repoRoot/.test(orch)
    && /runCommand\('node', \['scripts\/deploy-native-app-server\.cjs'\], ctx\)/.test(orch)
    && /runCommand\('node', \['scripts\/ship-native-app\.cjs', '--apk-only', '--reuse-clean'\], ctx(, [^)]*)?\)/.test(orch));
  pass('④ 自动提交有 mtime 边界（在飞改动不会进本轮）',
    /TENONRAIL_RELEASE_T0/.test(relComp) || /startedAt/.test(relComp));
  // 状态文件、两个不同提交和两种授权构成可执行的续跑矩阵。
  const {resumePlan}=require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'resume-proof-'));
  try {
    const checkpoint=path.join(folder,'state.json');
    const before='a'.repeat(40), after='b'.repeat(40);
    const plan=(head,allowHeadChange)=>resumePlan({file:checkpoint,head,allowHeadChange});
    const recorded={state:'failed',preset:'store',head:before,steps:[
      {id:'preflight',status:'ok'},{id:'qa_local',status:'error'}]};
    writeState({...recorded,snapshotIso:true,shipReadHead:before},{file:checkpoint});
    const same=plan(before,false);
    pass('⑤ 同一提交从失败步骤续跑，已完成的步骤不再执行',
      same.ok && same.remaining.join()==='qa_local');
    pass('⑥ 快照提交漂移时即使授权变更也不能复用旧证据',
      [true,false].every(allow=>{const check=plan(after,allow);
        return !check.ok && check.why==='head-drift-snapshot-stale' && check.snapshotHead===before;}));
    writeState(recorded,{file:checkpoint});
    pass('普通工作树提交变化必须有显式授权',!plan(after,false).ok &&
      plan(after,false).why==='head-drift' && plan(after,true).ok);
  } finally { fs.rmSync(folder,{recursive:true,force:true}); }
  const nativeBuild=read('scripts/ship-native-app.cjs');
  const recovery=nativeBuild.slice(nativeBuild.indexOf('const aaptRot ='));
  pass('⑦ AAPT2 编译失败须重置中间态、停守护进程、独立重跑后关闭缓存重建',
    /if \(gradleHome\) base\.GRADLE_USER_HOME = gradleHome/.test(nativeBuild)
    && recovery.includes('AAPT: error: file failed to compile')
    && recovery.includes('app/build/intermediates/merged_res')
    && recovery.includes("runGradle(['--stop']")
    && recovery.includes("'--rerun-tasks'") && recovery.includes("buildOnce(['--no-build-cache'])"));
  /* 2026-12-01 主人令翻向：废掉立刻修单模式——跑完记齐红→修→起新轮。
     发版失败**不写**在盘修单（那文件是 release-red-open 红源，写它=自造下一轮红）。
     红点记在 ship-chain-reds.json / deploy-runs.jsonl。旧断言要求 writeAgentTicket 存在，方向反了。 */
  pass('release-auto 不写在盘修单（废立刻修单模式）',
    !/writeAgentTicket/.test(read('scripts/tenonrail-release-auto.cjs'))
    && !read('scripts/tenonrail-release-auto.cjs').includes('_修红器-立刻修.md')
    && (function () {
      const report=require('../../scripts/tenonrail-release-auto.cjs').repairSummary({
        runId:'scope-check',reds:[{step:'qa_local',gate:'suite:release-scope-rule',message:'sample failure'}]
      },[]);
      return report.includes('ship-chain-reds.json') && report.includes('deploy-runs.jsonl')
        && report.includes('scope-check') && report.includes('--only=release-scope-rule');
    })());
  // 2026-12-11：先收齐质检红再停发，按当前手册交接和复验。
  const raSrc = read('scripts/tenonrail-release-auto.cjs');
  pass('发版机收齐独立红后停发，交进化机并以复验入库续轮',
    /一次收齐红点[^\n]*停发[^\n]*进化机[^\n]*复验入库/.test(raSrc)
    && /dispatchFailedRound\(/.test(raSrc)
    && /hadError && EXTERNAL_STEPS\.includes\(step\.id\)/.test(orch));
  const decision=require('../../scripts/lib/tenonrail-release-decide.cjs');
  const store=decision.decide(ROOT,'打壳发版','HEAD~1');
  const stop=decision.decide(ROOT,'先不要部署','HEAD~1');
  pass('打壳交付商店包并升号，禁止部署时不触发发版',store.action==='release' &&
    store.preset==='store' && store.bumpShell===true && stop.action==='none' && stop.bumpShell===false);
  pass('日常通道按产品文件区分原生和热更，并保留原轮与修复提交核对',
    decision.isShellFile('mobile/android/app/src/main/java/com/sample/app/X.java') && decision.isOtaFile('content/js/a.js') &&
    !decision.isShellFile('content/js/a.js') && raSrc.includes('decision.needShellBump === true') &&
    raSrc.includes('failed.snapshot!==proof.originalSnapshot') && raSrc.includes('!verifiedRetryPin(disk,pinned)'));
  /* 2026-11-29 快照漏洞根治：T0 必须贯穿整条进程树，不能只传给单笔提交。
     旧版只造局部 commitEnv ⇒ deploy-orchestrator 起链时 env 没 T0 ⇒ 收口吞进外部在飞改动。 */
  const autoSrc = read('scripts/tenonrail-release-auto.cjs');
  const sealSrc = read('scripts/tenonrail-seal-commit.cjs');
  const builder = read('scripts/ship-native-app.cjs');
  pass('发版 APK 构建子流程只产本地制品，外部发布由各步骤接手',
    /if \(plan\.prepareOta\) \{\s*run\('node', \['scripts\/publish-mobile-native-ota\.cjs'[^\r\n]*\r?\n\s*run\('node', \['scripts\/deploy-native-app-server\.cjs'\]\);/.test(builder)
    && /if \(!plan\.uploadApk\)/.test(builder)
    && /apk_upload[\s\S]{0,550}upload-tenonrail-apk-oss[\s\S]{0,200}upload-tenonrail-apk-ftp/.test(orch));
  pass('发版起跑时刻T0贯穿进程树(发版瞬间钉住)',
    /process\.env\.TENONRAIL_RELEASE_T0\s*=/.test(autoSrc)
      && /env:\s*Object\.assign\(\{\}, process\.env\)/.test(sealSrc)
      && /未取到发版起跑时刻/.test(relComp));
  return { name: 'local/release-scope-rule', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/release-scope-rule', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
