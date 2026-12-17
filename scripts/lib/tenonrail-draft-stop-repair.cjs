'use strict';
/**
 * 写稿机卡点修红器（2026-11-26 主人令：像发版机修红器一样，卡点立刻喊进化机）。
 *
 * 样板：lib/tenonrail-arch-stop-repair.cjs（发版链停—修—再起）。差别：
 *   - 发版机在部署链失败尾调；本件在写稿机 --ask 的**每个卡点**调（seed 失败／fill 退 3／deliver 失败）。
 *   - 卡点＝机器能力边界（写稿机自己填不进／入口指示牌错），归进化机，不是产品 bug 走排障→写稿。
 *
 * 【无处方表】2026-11-26 主人裁决：写稿/落刀这类正常机器不需要处方表——
 *   它们的问题都是未知的、解决一次就没了、不会重复出现；处方表是发版修红器才需要的
 *   （那些确实不能做成机器能力、须人点头的红）。所以本件**不查 PRESCRIPTIONS、不印处方**：
 *   卡点 → 落收工账 → 同步喊进化机 --heal --apply --takeover --resume（真修机器+续跑）→ 修好再跑。
 *   2026-11-27 主人令：不写稿、不落刀、不喊一声就停——进化机现场诊断+真修+续跑。
 *
 * close() 同步做两件事（与发版修红器同形，去掉处方那件）：
 *   ① wr.end 落收工账（machine=draft, phase=stop-repair, kind 走 SIGNAL_ROUTES）
 *   ② 同步 spawn 进化机 --intake（TENONRAIL_NO_EVOLUTION=1 可关，夹具用）
 *
 * 纯函数 build() 可独立自检；close() 才写盘/spawn（由 ask 在真卡点时调）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const EVO = path.join(ROOT, 'scripts', 'tenonrail-evolution-machine.cjs');

/** 卡点→信号：写稿机自己的语义槽缺口都归 draft-machine-gap（owner=edit-guard）；
 *  入口指示牌错（提示吐内部件/usage 缺项）归 tool-anomaly。二者都进进化机。 */
function build(stage, detail, plan) {
  const s = String(detail || '').slice(0, 400);
  const isSign = /指示牌|内部件|usage|用法.*缺|TENONRAIL_ASK_PLAN|blueprint|--fill/.test(s);
  /* 2026-11-28 总方针 §0：卡点分「机器缺口」与「agent 该判」两类。
     目标字面/语义决策/选根修/行业取舍是 agent 的活，不是机器缺口，绝不叫进化机去干。
     旧版把所有卡点都归 draft-machine-gap + needsEvolution:true，
     等于把 agent 该思考的活丢给机器——违反总方针「机器是河岸不是河流」。 */
  const isAgentCall = /目标字面|待人确认|语义决策|选根修|行业最优.*取舍|待.*判/.test(s);
  const kind = isAgentCall ? 'agent-decision' : (isSign ? 'tool-anomaly' : 'draft-machine-gap');
  const target = isAgentCall ? 'agent' : (isSign ? 'scripts/lib/tenonrail-draft-ask.cjs' : 'scripts/lib/tenonrail-draft-fill-heart.cjs');
  const sig = { kind: kind, severity: isAgentCall ? 'agent-call' : 'blocking', target: target, text: s, patched: false };
  return {
    machine: 'draft',
    phase: 'stop-repair',
    ok: false,
    head: '',
    runId: 'draft-stop-' + String(stage || 'card') + '-' + String(plan || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24),
    signals: [sig],
    /* 2026-11-27 口径纠正（主人裁决 3907c769a0b7）：进化机从不写稿、不落刀——
       它是现场诊断+真修机器件+续跑。旧话术「诊断成稿」是未统一的旧口径。 */
    next: isAgentCall
      ? '该 agent 判：机器已把现网原文/候选根修/行业对比/补丁检测摆齐，请据此定目标字面后 --fill；这不是机器缺口，不叫进化机'
      : '写稿机等待进化机对本次派发的接单回执，修复和复验分别核实',
    needsEvolution: !isAgentCall,
    stage: String(stage || ''),
    plan: String(plan || ''),
  };
}

/** 卡点即喊：落账 + 同步 spawn 进化机 intake（不查处方表、不印处方）。
 *  opts.file 夹具账；opts.noEvolve 或 TENONRAIL_NO_EVOLUTION=1 关 spawn（自检/测试用）。 */
function close(report, opts) {
  const o = opts || {};
  const r = report || build('unknown', '', '');
  const lines = [];
  const agentCall = (r.signals || []).some(function (x) { return x.kind === 'agent-decision'; });
  lines.push(agentCall
    ? '[写稿机] 该 agent 判：机器已摆齐已知与指路，不叫进化机（语义决策是河流的活）'
    : '[写稿机·停修] 卡在 ' + (r.stage || '?') + '：立刻喊进化机（不空转、不手补硬试）');
  lines.push('  卡点原文：' + ((r.signals || [])[0] || {}).text);

  let wrEnd = { ok: false };
  try {
    const wr = require('./tenonrail-work-report.cjs');
    wrEnd = wr.end(r, o.file ? { file: o.file } : {});
  } catch (e) { wrEnd = { ok: false, why: String(e && e.message || e) }; }

  let intake = null;
  const scoped=process.env.TENONRAIL_WORKFLOW_DISPATCH && process.env.TENONRAIL_WORKFLOW_DISPATCH===process.env.TENONRAIL_CONSOLE_RUNID;
  const off = o.noEvolve === true || process.env.TENONRAIL_NO_EVOLUTION === '1'
    || !!o.file || !!process.env.TENONRAIL_WORK_REPORT_FILE || scoped;
  if (r.needsEvolution && !off) {
    try {
      /* 2026-11-27 主人令「自进化不是说说而已」：卡点当场叫进化机真修+续跑，不是只 --intake 喊一声。
         takeover 只碰机器件不写稿不进产品件；每轮≤2/自证红不记 heal 的护栏在进化机侧。 */
      intake = cp.spawnSync(process.execPath,
        [EVO, '--heal', '--apply', '--takeover', '--resume', '--hours=1'], {
          cwd: ROOT, encoding: 'utf8', timeout: 300000,
          env: Object.assign({}, process.env, { TENONRAIL_NO_WORK_REPORT: '1' }),
        }).status;
    } catch (e) { intake = 1; }
  }
  if (!agentCall) lines.push('  进化交接 ' + (off ? (scoped && !o.file && !o.noEvolve
    ? '随本次中控派发核对回执 '+process.env.TENONRAIL_CONSOLE_RUNID : '关（夹具）')
    : (intake === 0 ? '诊断已返回，修复以提交和复验为准' : '退码 ' + intake)));
  return { ok: wrEnd.ok === true, lines: lines, workReport: wrEnd, intake: intake, report: r };
}

/** 自检：卡点分类正确、夹具账真进 pending、关 spawn 不误叫、变异自证、无处方表依赖。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }

  const gap = build('fill', '语义槽：拍板1 无唯一现网锚 heartUnfillable', 'docs/wip/_drafts/x.md');
  ck('语义槽缺口 → draft-machine-gap/fill-heart', gap.signals[0].kind === 'draft-machine-gap'
    && /fill-heart/.test(gap.signals[0].target) && gap.needsEvolution === true);

  const sign = build('seed', '入口指示牌错：提示吐 --fill/--blueprint 内部件', '');
  ck('入口指示牌错 → tool-anomaly/ask', sign.signals[0].kind === 'tool-anomaly'
    && /ask\.cjs/.test(sign.signals[0].target));

  /* 无处方表：去掉注释后，实际代码不许调 prescribe / require 处方表（注释里提它不算） */
  const src = fs.readFileSync(__filename, 'utf8').split(/\r?\n/)
    .filter(function (l) { return !/^\s*(\*|\/\/|\/\*)/.test(l); }).join('\n');
  ck('无处方表依赖（坏了直接喊进化机）',
    !/require\([^)]*tenonrail-red-prescriptions/.test(src) && !/\bprescribe\s*\(/.test(src));

  /* 夹具账真进 pending（证明进化机看得见，不是只印字） */
  const os = require('os');
  const f = path.join(os.tmpdir(), 'tenonrail-draft-stoprepair-' + process.pid + '.jsonl');
  try { fs.unlinkSync(f); } catch (e) { /* 无 */ }
  const res = close(gap, { file: f, noEvolve: true });
  let pending = 0;
  try {
    pending = require('./tenonrail-work-report.cjs').pendingSignals({ file: f })
      .filter(function (s) { return s.machine === 'draft'; }).length;
  } catch (e) { /* */ }
  ck('夹具账真进 pending（进化机看得见）', pending >= 1);
  try { fs.unlinkSync(f); } catch (e) { /* 无 */ }

  ck('关 spawn 不误叫进化机', res.intake === null && res.lines.some(function (l) { return /关（夹具）/.test(l); }));

  /* 变异自证：指示牌词在/不在 → 分类可翻转（证明不是恒落一个 kind） */
  const withSign = build('fill', '提示吐了 --fill 内部件', '');
  const withoutSign = build('fill', '语义槽：拍板1 无唯一现网锚', '');
  ck('变异自证：指示牌词在/不在 → kind 可翻转',
    withSign.signals[0].kind === 'tool-anomaly'
    && withoutSign.signals[0].kind === 'draft-machine-gap'
    && withSign.signals[0].kind !== withoutSign.signals[0].kind);

  /* 2026-11-28 总方针 §0：agent 该判的活不许叫进化机（机器是河岸不是河流） */
  const agentCall = build('fill', '换成目标字面待人确认，语义决策', '');
  const machineGap = build('fill', '提示吐了 --fill 内部件', '');
  ck('总方针：agent 该判的卡点不叫进化机，机器缺口才叫',
    agentCall.signals[0].kind === 'agent-decision' && agentCall.needsEvolution === false
    && machineGap.needsEvolution === true
    && /该 agent 判/.test(agentCall.next) && !/进化机已接/.test(agentCall.next));

  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[写稿机卡点修红器] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) process.exit(selfCheck().ok ? 0 : 1);
  const stageV = (argv.filter(function (a) { return a.indexOf('--stage=') === 0; })[0] || '').slice(8);
  const detailV = (argv.filter(function (a) { return a.indexOf('--detail=') === 0; })[0] || '').slice(9);
  const planV = (argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '').slice(7);
  if (!stageV || !detailV) {
    console.error('用法：node scripts/lib/tenonrail-draft-stop-repair.cjs --stage=<卡点> --detail=<缺口原话> [--plan=<稿>] [--no-evolve] [--self-check]');
    process.exit(2);
  }
  const out = close(build(stageV, detailV, planV), { noEvolve: argv.indexOf('--no-evolve') >= 0 });
  out.lines.forEach(function (l) { console.log(l); });
  process.exit(out.ok ? 0 : 1);
}

module.exports = { ROOT: ROOT, build: build, close: close, selfCheck: selfCheck };
