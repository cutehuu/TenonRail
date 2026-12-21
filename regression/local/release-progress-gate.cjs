'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 进度口令：问进度出全环节清单每步一行过了✓带自己耗时、正在跑⏳带总耗时、没跑留空，只查不启动发版（判据锻造机生成；等级 4）
 * 契约：进度口令：问进度出全环节清单每步一行过了✓带自己耗时、正在跑⏳带总耗时、没跑留空，只查不启动发版
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  /* 行为级：真调进度板纯函数 + 文本核接线 */
  const prog = require(path.join(ROOT, 'scripts/lib/tenonrail-release-progress.cjs'));
  const dec = require(path.join(ROOT, 'scripts/lib/tenonrail-release-decide.cjs'));
  const src = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-release-auto.cjs'), 'utf8');
  const sc = prog.selfCheck();
  pass('进度板自检全绿（打勾/跑步/未跑/每行/汇总/变异）', sc.ok === true);
  const t0 = Date.parse('2026-11-27T05:00:00.000Z');
  const sample = { preset: 'store', state: 'running', startedAt: '2026-11-27T05:00:00.000Z', steps: [
    { id: 'preflight', status: 'ok', ms: 55000 }, { id: 'qa_local', status: 'running', ms: 0 },
  ] };
  const progLines = prog.render(sample, t0 + 125000);
  const progTxt = progLines.join('\n');
  pass('每步独占一行且符号正确（✓/⏳/空）',
    progLines.filter(function (l) { return /^  [✓⏳ ] /.test(l); }).length === 2
    && /✓ 发版前收口/.test(progTxt) && /⏳ 本地质检/.test(progTxt));
  pass('过了带自己耗时、跑着带总耗时',
    /55s/.test(progTxt) && /总耗时 2m05s/.test(progTxt));
  pass('进度口令认得出且不启动发版',
    dec.wantsProgress('进度') && dec.decide(ROOT, '进度', '').action === 'progress');
  pass('入口接进度口令（只出清单不启动）',
    /decision\.action === 'progress'/.test(src) && /tenonrail-release-progress\.cjs/.test(src));
  const stateLib = require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-archived-status-'));
  try {
    const record = path.join(dir, 'recover.jsonl');
    const statusFile = path.join(dir, 'state.json');
    const cp = require('node:child_process');
    const runner = require.resolve('../../scripts/lib/tenonrail-deploy-state.cjs');
    const abrupt = cp.spawnSync(process.execPath, ['-e',
      'require(process.argv[1]).begin({ file: process.argv[2], order: ["preflight"], head: "a".repeat(40), consoleRunId: "fixture" }); process.exit(23);',
      runner, statusFile], { encoding: 'utf8' });
    const closed = stateLib.reconcileTerminal({ file: statusFile });
    const stored = stateLib.readState({ file: statusFile, strict: true });
    pass('开账后异常退出可收口为快照中断，首个预检仍未执行', abrupt.status === 23 && closed.recovered
      && closed.interruption?.stage === 'snapshot' && stored.steps[0].status === 'pending'
      && stateLib.reconciliationNeed(stored).length === 0 && stateLib.summarize({ file: statusFile }).includes('中断 snapshot')
      && prog.render(stored, t0).some(line => line.includes('中断于冻结快照')));
    const sha = 'a'.repeat(40), zip = 'b'.repeat(64), apk = 'c'.repeat(64);
    const archived = { status: 'archived', runId: 'dark', originalSnapshot: sha, revision: '77', packageSha256: zip,
      apkSha256: apk, apkBytes: 12 };
    const state = { ...sample, state: 'failed', runId: 'dark', shipReadHead: sha, effects: {
      upload_fast: { phase: 'confirmed', receipt: { recovered: true, revision: '77', packageSha256: zip } },
      apk_upload: { phase: 'confirmed', receipt: { sha256: apk, bytes: 12 } },
      verify: { phase: 'confirmed', receipt: { checked: true, snapshotHead: sha, revision: '77', packageSha256: zip,
        apkSha256: apk, apkBytes: 12 } },
    } };
    const prune = { ...state, state: 'failed', steps: [...state.steps,
      { id: 'verify', status: 'ok' }, { id: 'prune_ota', status: 'running' }], effects: { ...state.effects,
      prune_ota: { phase: 'started', receipt: { partial: 'test-previous-evidence' } },
    } };
    fs.writeFileSync(statusFile, JSON.stringify(prune));
    const opts = { file: statusFile, runId: prune.runId, strict: true };
    const receipt = prune.effects.verify.receipt;
    const wrong = stateLib.acceptOnlineReadback({ ...receipt, revision: '78' }, opts);
    pass('清理中断不可用别轮线上结果掩盖，待核仍阻止错误重发', !wrong.ok
      && stateLib.reconciliationNeed(stateLib.readState(opts)).includes('prune_ota'));
    const checked = stateLib.acceptOnlineReadback(receipt, opts);
    const deferred = stateLib.readState(opts);
    pass('按照同轮线上证据收口后，未确认的清理独立延后且保留部分回执', checked.ok
      && deferred.effects.prune_ota.phase === 'deferred'
      && deferred.effects.prune_ota.receipt.partial === 'test-previous-evidence'
      && deferred.steps.at(-1).status === 'deferred' && stateLib.reconciliationNeed(deferred).length === 0
      && prog.render(deferred, t0).some(line => line.includes('↷ 剪枝 OTA') && line.includes('待补做')));
    const uncertain = { ...prune, effects: { ...prune.effects, apk_upload: { phase: 'started' } } };
    fs.writeFileSync(statusFile, JSON.stringify(uncertain));
    pass('APK 未确证时不能用重新核对清理放行', !stateLib.acceptOnlineReadback(receipt, opts).ok);
    fs.writeFileSync(record, JSON.stringify(archived));
    const read = stateLib.archivedRecovery(state, record);
    pass('同轮恢复回执在进度内展示且原失败历史保留', !!read && prog.render(state, t0, read).join('\n')
      .includes('原轮已补齐并归档 rev=77') && state.state === 'failed');
    pass('别轮或缺核对状态无法共享归档结论', stateLib.archivedRecovery({ ...state, runId: 'other' }, record) === null
      && stateLib.archivedRecovery({ ...state, effects: { ...state.effects, verify: undefined } }, record) === null
      && stateLib.archivedRecovery({ ...state, effects: { ...state.effects, apk_upload: undefined } }, record) === null);
    /* 2026-12-06 根治「两把尺」：起链闸与卫士同尺——已收口 failed 放行、未收口/running 仍挡。 */
    const reconEffects = { apk_upload: { phase: 'uncertain' }, verify: { phase: 'skipped' } };
    const settled = { state: 'failed', runId: 'r-settled', finishedAt: '2026-12-06T04:43:24.949Z', effects: reconEffects };
    const unsettled = { state: 'failed', runId: 'r-unsettled', effects: reconEffects };
    const running = { state: 'running', runId: 'r-running', finishedAt: '', effects: reconEffects };
    pass('已收口 failed 与卫士同尺：历史事实不挡新轮（即使 reconciliationNeed 非空）',
      stateLib.blocksNewRound(settled) === false
      && stateLib.reconciliationNeed(settled).length > 0);
    const modern={...settled,effects:{upload_fast:{phase:'uncertain',request:{sha256:'f'.repeat(64),revision:'77'}}}};
    pass('当前轮有外部发送检查点时，finishedAt 不能掩盖未核对动作', stateLib.blocksNewRound(modern)===true);
    pass('未收口 failed 仍挡（finishedAt 缺失）', stateLib.blocksNewRound(unsettled) === true);
    pass('running 仍挡（进程可能还活着）', stateLib.blocksNewRound(running) === true);
    /* 变异自证：换回旧判据后，「已收口不挡」翻假，证明这条反锁真钉住新尺 */
    const oldGate = (s) => s.state === 'running' || stateLib.reconciliationNeed(s).length > 0;
    pass('变异自证：旧 reconciliationNeed 判据会误挡已收口轮',
      oldGate(settled) === true && stateLib.blocksNewRound(settled) === false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  /* 变异自证：把沙漏换掉后核心断言翻假 */
  const mutant = prog.render(sample, t0 + 125000).join('\n').replace('⏳', '');
  pass('变异自证：沙漏摘掉后翻假', /⏳/.test(progTxt) && !/⏳/.test(mutant));

  return { name: 'local/release-progress-gate', ok: ok, lines: lines };
}
module.exports = { name: 'local/release-progress-gate', run: run };
