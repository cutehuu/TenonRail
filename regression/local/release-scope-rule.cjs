'use strict';
/**
 * 防红：发版期「能改／不能改」的机器口径（2026-11-23 定稿）
 *
 * 口径正文：`docs/03-参考-鲁班锁-发版期可改范围-2026-11-23.md`（唯一口径）。
 * 本件把口径里可机器判的四条钉住——谁把闸改回去，这里就红：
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
  const canon = 'docs/03-参考-鲁班锁-发版期可改范围-2026-11-23.md';

  pass('① 口径文档已并入手册（独立文档不许再单开）',
    !fs.existsSync(path.join(ROOT, 'docs/03-参考-鲁班锁-发版期可改范围-2026-11-23.md')));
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
  pass('② 并发门提示语指向手册 §2b',
    /发版机技术手册-2026-11-18\.md §2b/.test(sw));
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
  /* 2026-11-23：快照发版的规格已并进发版机手册 §2b（原两份 11-21 参考件下线归档）。
     钉住三件事：① 手册里有这一节；② 手册里写了"快照发版 head 漂移不许 resume"；
     ③ 手册里不再出现旧口径「续跑仍复用/重建快照」「不强制 --allow-head-change」。 */
  const manual = read('docs/鲁班锁-发版机技术手册-2026-11-18.md');
  pass('⑤ 手册含 §2b 快照发版（唯一规格所在）',
    /## 2b\. 快照发版（隔离发版）/.test(manual)
    && /### 2b\.4 续跑与重起/.test(manual)
    && /head-drift-snapshot-stale/.test(manual));
  pass('⑥ 手册里没有旧口径（复用快照续跑／不强制 allow-head-change）',
    !/续跑仍复用\/重建快照/.test(manual)
    && !/快照窗下 \*\*不拦\*\* 主树 HEAD 漂移/.test(manual)
    && !/snapshotIso` 时 \*\*不强制\*\*/.test(manual));
  /* 2026-11-23 夜（主人令「不能白调查一次」）：AAPT2 四次定位的结论 + 「两次不收敛就做矩阵」的纪律
     必须留在手册里——否则下次还会从零查、还会照错误判断走三轮。 */
  const evoManual = (function () {
    try { return fs.readFileSync(path.join(ROOT, 'docs/鲁班锁-进化机技术手册-2026-11-22.md'), 'utf8'); } catch (e) { return ''; }
  })();
  pass('⑦ 手册留了 AAPT2 结论与矩阵诊断纪律（不许删）',
    /AAPT: error: file failed to compile/.test(manual)
    && /GRADLE_USER_HOME/.test(manual)
    && /矩阵实测/.test(manual)
    && /两次仍未收敛/.test(evoManual)
    && /59 把永远重跑/.test(manual));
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
  pass('现行手册登记两种发版需求和按原轮修复接续',
    /2026-12-11 现行口径/.test(manual)
    && /日常「发版」按登记产品仓/.test(manual)
    && /交付商店包时一律升号/.test(manual)
    && /收齐所有独立红点[^\n]*停发/.test(manual)
    && /修复提交和外部结果后自动起后继轮/.test(manual));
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
