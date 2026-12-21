'use strict';
/**
 * 发版进度板（2026-11-27 主人令）：问「进度」就出全环节清单——
 * 每步一行，过了打勾 [✓]、正在跑 [→]、没跑 [ ]，附耗时。数据只从状态账读（唯一事实源）。
 * 这是**按需查一次**，不是轮询：不 sleep、不循环、不盯日志。
 */
const fs = require('fs');
const path = require('path');

const STATE_REL = 'docs/plan-exec/发布记录/.deploy-state.json';
const deployState = require('./tenonrail-deploy-state.cjs');

/* 步骤中文名（与 deploy-orchestrator STEPS 一一对应） */
const STEP_NAMES = {
  preflight: '发版前收口', ship_ready: '发版五检', qa_local: '本地质检',
  apk_build: '打 APK 壳', apk_upload: '传 APK 到 OSS', assert_oss_apk: '断言 OSS 有 APK',
  publish_ota: '发 OTA', deploy_pack: '打部署包', upload_fast: '上传部署包',
  verify: '线上校验', prune_ota: '剪枝 OTA',
};

function readState(root) {
  /* 标准化：走 tenonrail-deploy-state.readState()（单一状态 API），不再自带 JSON.parse */
  return deployState.readState({ file: path.join(root || process.cwd(), STATE_REL.split('/').join(path.sep)) });
}

function fmtMs(ms) {
  const n = Number(ms) || 0;
  if (n < 1000) return n + 'ms';
  const s = Math.round(n / 1000);
  if (s < 60) return s + 's';
  return Math.floor(s / 60) + 'm' + String(s % 60).padStart(2, '0') + 's';
}

/** 生成进度板行数组（纯函数，便于判据）。
 *  样式（主人 2026-11-27 明定）：每行一个环节；过了 ✓ + 自己的耗时；
 *  正在跑 ⏳ 沙漏 + 总耗时（起跑至今）；没跑留空；红 ✗。 */
function render(st, nowMs, recovered) {
  if (!st) return ['[进度] 无状态账（还没发过版）'];
  const now = Number(nowMs) || Date.now();
  const steps = Array.isArray(st.steps) ? st.steps : [];
  const preset = String(st.preset || '').split(',')[0] || '(未知)';
  const state = String(st.state || '');
  /* 总耗时：从本轮 startedAt 算到现在的实时值 */
  const started = st.startedAt ? Date.parse(st.startedAt) : 0;
  const totalMs = started && started > 0 ? Math.max(0, now - started) : 0;
  const lines = [
    '[进度] preset=' + preset + ' 状态=' + state
      + (st.runId ? ' runId=' + String(st.runId).slice(0, 20) : ''),
  ];
  if (!steps.length) return lines.concat(['  (状态账里没有步骤明细)']);
  let done = 0;
  steps.forEach(function (s) {
    const stt = String(s.status || 'pending');
    let mark = '  ';                       /* 没跑：留空 */
    let dur = '';
    if (stt === 'ok' || stt === 'healed') {
      mark = '✓'; done++;
      dur = s.ms ? '  ' + fmtMs(s.ms) : ''; /* 过了：自己的耗时 */
    } else if (stt === 'running') {
      mark = '⏳';                          /* 正在跑：沙漏 */
      dur = '  总耗时 ' + (totalMs ? fmtMs(totalMs) : '—');
    } else if (stt === 'deferred') {
      mark = '↷';
      dur = '  待补做';
    } else if (stt === 'error' || stt === 'failed' || stt === 'blocked') {
      mark = '✗';
      dur = s.ms ? '  ' + fmtMs(s.ms) : '';
    }
    const name = STEP_NAMES[s.id] || s.id;
    lines.push('  ' + mark + ' ' + name + '（' + s.id + '）' + dur);
  });
  if (st.interruption) {
    const stage = STEP_NAMES[st.interruption.stage] || { snapshot: '冻结快照', 'between-steps': '环节交接' }[st.interruption.stage];
    lines.push('[进度] 中断于' + (stage || st.interruption.stage) + ' · ' + st.interruption.why);
  }
  lines.push('[进度] ' + done + '/' + steps.length + ' 步完成'
    + (recovered ? ' · 原轮已补齐并归档 rev=' + recovered.revision
      : state === 'ok' ? ' · 发版链绿' : state === 'running' ? ' · 进行中' : state === 'failed' ? ' · 已中断' : ''));
  return lines;
}

function progress(root) {
  const state = readState(root);
  const archive = path.join(path.dirname(path.join(root || process.cwd(), STATE_REL)), 'deploy-recovered.jsonl');
  return render(state, undefined, require('./tenonrail-deploy-state.cjs').archivedRecovery(state, archive));
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const t0 = Date.parse('2026-11-27T05:00:00.000Z');
  const sample = {
    preset: 'store', state: 'running', runId: 'x-123',
    startedAt: '2026-11-27T05:00:00.000Z',
    steps: [
      { id: 'preflight', status: 'ok', ms: 55000 },
      { id: 'ship_ready', status: 'running', ms: 0 },
      { id: 'qa_local', status: 'pending', ms: 0 },
    ],
  };
  const lines = render(sample, t0 + 125000);   /* 起跑 125s 后 */
  const txt = lines.join('\n');
  ck('过步打勾✓+自己耗时55s', /✓ 发版前收口（preflight）  55s/.test(txt));
  ck('跑步沙漏⏳+总耗时2m05s', /⏳ 发版五检（ship_ready）  总耗时 2m05s/.test(txt));
  const pendingLine = txt.split('\n').filter(function (l) { return /本地质检/.test(l); })[0] || '';
  ck('未跑留空（无符号）', /本地质检（qa_local）/.test(pendingLine) && !/[✓⏳✗]/.test(pendingLine));
  ck('每步独占一行', lines.filter(function (l) { return /^  [✓⏳✗ ] /.test(l); }).length === 3);
  ck('汇总 1/3 完成', /1\/3 步完成/.test(txt));
  ck('总耗时实时算（不是写死）', /2m05s/.test(txt) && !/跑着/.test(txt));
  const mutant = render(sample, t0 + 125000).join('\n').replace('⏳', '');
  ck('变异自证：沙漏摘掉后翻假', /⏳/.test(txt) && !/⏳/.test(mutant));
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[进度板] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

module.exports = { STATE_REL: STATE_REL, STEP_NAMES: STEP_NAMES, readState: readState,
  render: render, progress: progress, selfCheck: selfCheck };
if (require.main === module) {
  if (process.argv[2] === '--self-check') process.exit(selfCheck().ok ? 0 : 1);
  progress(process.cwd()).forEach(function (l) { console.log(l); });
}
