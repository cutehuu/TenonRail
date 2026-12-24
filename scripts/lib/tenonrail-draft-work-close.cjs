#!/usr/bin/env node
'use strict';
/**
 * 写稿机收工 → 收工账 → 进化机（2026-11-20；2026-11-20d 收口）
 * 固定入口：--fill / --deliver / --once 结束（含 die 早退）必盘点过程并跳进化机收尾。
 *
 * 三条边界（第一次实跑踩出来的，不是设想）：
 *   ① 测试/隔离账一律不跳进化机。`TENONRAIL_WORK_REPORT_FILE` 一旦设了就是套件或演练；
 *      再跳进化机等于让 525 套件去真修仓库——实测会写真账、读真账，还真 renew 别人的稿。
 *   ② 自动 renew 只动**本次这份稿**。1h 窗口里别的 draft 信号只上报不动手：
 *      写稿窗可能同时在写第二份稿，手伸过去就是并发写冲突。
 *   ③ 灰区机器件不起稿。写稿机分诊对「含闸面词且未点名产品件」的诉求一律拒写
 *      （triage-refused：直接改机器，不写稿），自动 seed 只会打印一份不存在的提案稿
 *      ——那是假成功。改成只上报缺口 + 给下一步命令。
 *
 * 另：deliver 相位的 heal 只干跑。heal --apply 会改账本/归档，把树弄脏，
 * 而 deliver 收尾正要「点名提交入库」——自己把自己拦了（2026-11-20 真账里两条
 * 「交付绿但入库未绿」就是这条自激）。
 */
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const EVO = path.join(ROOT, 'scripts', 'tenonrail-evolution-machine.cjs');

function gitHead() {
  try {
    const r = cp.spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    return r.status === 0 ? String(r.stdout || '').trim() : '';
  } catch (e) { return ''; }
}

/* 跑进化机：**不让它写收工账**，否则 heal 里再触发一次上报就成了环。 */
function runEvo(args, timeout) {
  return cp.spawnSync(process.execPath, [EVO].concat(args), {
    cwd: ROOT, encoding: 'utf8', timeout: timeout,
    env: Object.assign({}, process.env, { TENONRAIL_NO_WORK_REPORT: '1' }),
  });
}

/**
 * 收工后的进化尾巴：intake → heal → 只对本次稿 renew → 汇总机器件缺口。
 * @param {{phase?: string, plan?: string}} opts
 */
function autoEvolveTail(opts) {
  const o = opts || {};
  if (process.env.TENONRAIL_NO_EVOLUTION === '1' || process.env.TENONRAIL_NO_WORK_REPORT === '1') {
    return { skipped: 'no-evolution' };
  }
  if (process.env.TENONRAIL_DRAFT_EVOLVE === '0') return { skipped: 'TENONRAIL_DRAFT_EVOLVE=0' };
  /* 隔离账＝套件/演练：不跳进化机（它读的是真账，动了就是真改） */
  if (String(process.env.TENONRAIL_WORK_REPORT_FILE || '').trim()) return { skipped: 'test-ledger' };
  /* --fill 只记账，不盘点（2026-11-20e，主人拍板）。
     填一个槽不是收工：一份稿要填十来个槽，每填一个就问一遍「全仓有没有新问题」，
     等于派两个人去仓库盘点一圈——十次二十趟，全读同一批信号（结构问题要填完才看得出来）。
     盘点与修复留给 --once／--deliver：那时读 1h 窗口，把这期间所有 fill 写的账一次处理。 */
  if (String(o.phase || '') === 'fill') return { skipped: 'fill-ledger-only' };
  // 中控持有任务和本次输出，按派发同步触发进化。禁止按时间窗再修另一份稿。
  if (process.env.TENONRAIL_WORKFLOW_DISPATCH && process.env.TENONRAIL_WORKFLOW_DISPATCH===process.env.TENONRAIL_CONSOLE_RUNID)
    return { skipped:'dispatch-workflow', runId:process.env.TENONRAIL_WORKFLOW_DISPATCH };

  const out = { intake: null, heal: null, healMode: '', renew: [], machineGaps: [] };
  out.intake = runEvo(['--intake', '--hours=1'], 120000).status;
  if (process.env.TENONRAIL_DRAFT_EVOLVE_HEAL !== '0') {
    /* 2026-11-27 主人令「自进化不是说说而已，必须真的实现」：原来 deliver 相位一律强制 dry-run，
       写稿/修稿途中报红只喊一声进化机就停，人得自己读红、找命令、修机器、再续跑——满地断点。
       现在只有人显式 TENONRAIL_DRAFT_EVOLVE_HEAL=dry 才干跑；默认 --heal --apply --takeover 真进场。
       takeover 只碰机器件（灰区），不写稿不进产品件；每轮≤2、自证红不记 heal 的护栏在进化机侧不动。 */
    const dry = process.env.TENONRAIL_DRAFT_EVOLVE_HEAL === 'dry';
    out.healMode = dry ? 'dry' : 'apply';
    const healArgs = ['--heal'].concat(dry ? [] : ['--apply', '--takeover', '--resume']).concat(['--hours=1']);
    if (dry && process.env.TENONRAIL_DRAFT_EVOLVE_AUTO_FOLLOW !== '0') healArgs.push('--takeover');
    out.heal = runEvo(healArgs, 300000).status;
  }

  let wr;
  try { wr = require('./tenonrail-work-report.cjs'); } catch (eW) { return out; }
  const plan = String(o.plan || '').replace(/\\/g, '/');
  const pend = wr.pendingSignals({ sinceHours: 1 }).filter(function (s) { return s.machine === 'draft'; });
  const nested = Object.assign({}, process.env, { TENONRAIL_NO_EVOLUTION: '1', TENONRAIL_NO_WORK_REPORT: '1' });
  pend.forEach(function (sg) {
    const t = String(sg.target || '');
    if (sg.route && sg.route.auto && sg.route.owner === 'draft-machine' && /\.md$/i.test(t)) {
      if (!plan || t !== plan) {
        out.machineGaps.push({ target: t, text: String(sg.text || '').slice(0, 120), why: '不是本次这份稿：只上报，不动手' });
      } else if (process.env.TENONRAIL_DRAFT_EVOLVE_AUTO_RENEW !== '0') {
        const rr = cp.spawnSync(process.execPath,
          [path.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs'), '--renew', t, '--write'],
          { cwd: ROOT, encoding: 'utf8', timeout: 600000, env: nested });
        out.renew.push({ target: t, code: rr.status });
      }
    }
    if (sg.kind === 'draft-machine-gap' || (sg.kind === 'tool-anomaly' && /^scripts\//.test(t))) {
      out.machineGaps.push({ target: t, text: String(sg.text || '').slice(0, 120) });
    }
  });
  return out;
}

/**
 * @param {object} payload fill/deliver/once 的 JSON 出口或 die 的 extra
 * @param {{ phase: string, plan?: string, runId?: string }} ctx
 */
function finish(payload, ctx) {
  if (process.env.TENONRAIL_NO_WORK_REPORT === '1') return { skipped: true };
  const p = payload || {};
  const c = ctx || {};
  let wr;
  try { wr = require('./tenonrail-work-report.cjs'); } catch (e) { return { ok: false, why: 'no work-report' }; }
  const report = wr.fromDraft(Object.assign({
    command: c.phase || p.command || 'unknown',
    plan: c.plan || p.plan,
    head: gitHead(),
  }, p));
  report.runId = String(c.runId || p.runId || report.runId || ('draft-' + Date.now()));
  // 仅同次 --ask 交付检查证实唯一欠项时允许等待。仍保留未交付状态。
  const pending=c.waitingLiteral===true && c.noEvolve===true && ['fill','deliver'].includes(c.phase)
    && report.signals.every(s=>s.text.endsWith('换成栏还是哨兵（待补真字面），不许落刀：【待填】'));
  const review=p.reviewPending;
  const waitingReview=review && p.blockedBy?.length===1
    && [review.identity,review.version,review.sha256].every(x=>/^[a-f0-9]{64}$/.test(x))
    && ((c.phase==='deliver' && p.exitCode===1 && p.deliverable===false && p.phase==='write' && p.writeDraftOk===false)
      || (c.phase==='fill' && [0,1,3].includes(p.exitCode)))
    && report.signals.some(s=>s.text==='写完门：'+p.blockedBy[0])
    && report.signals.every(s=>s.text==='写完门：'+p.blockedBy[0] ||
      (c.phase==='fill' && s.text==='语义槽：'+p.blockedBy[0].slice('写未完：'.length)));
  if (waitingReview) {
    report.ok=false;
    report.phase=c.phase+'-waiting-review';
    report.signals=[];
    report.next='保留原稿并独立复审 '+review.identity+'，同一任务复审后重新交付';
  } else if(pending) {
    report.ok=false;
    report.phase=c.phase+'-waiting-literal';
    report.signals=[];
    report.next='沿受理稿和原任务补齐目标字面后重新交付';
  }
  let ended = { ok: false };
  try {
    ended = wr.end(report, {});
  } catch (eEnd) { ended = { ok: false, why: String(eEnd && eEnd.message || eEnd) }; }
  if (!pending && !waitingReview && report.ok !== true) {
    try {
      const arch = require('./tenonrail-arch-stop-repair.cjs');
      arch.printStopFooter(Object.assign({ machine: 'draft', needsEvolution: true }, report));
    } catch (eArc) { /* */ }
  }
  /* 2026-11-27 主人裁决：进化机在**写稿过程报红当场**进场（draft-stop-repair 的
     --heal --apply --takeover --resume），不是收工后才叫。调用方可传 ctx.noEvolve=true
     只记账不叫进化——记账与进化接线解耦，防把进化机接回旧形态的收工处。 */
  let evolve = null;
  try {
    evolve = waitingReview ? {skipped:'waiting-review'} : c.noEvolve ? { skipped: 'caller-no-evolve（进化在报红当场，不在收工处）' }
      : autoEvolveTail({ phase: report.phase, plan: report.plan || c.plan });
  } catch (eEv) {
    evolve = { error: String(eEv && eEv.message || eEv) };
  }
  if (process.env.TENONRAIL_DRAFT_EVOLVE_QUIET !== '1' && evolve && !evolve.skipped) {
    const gaps = (evolve.machineGaps || []);
    process.stderr.write('[写稿机→进化机] intake=' + evolve.intake + ' heal=' + evolve.heal
      + (evolve.healMode ? '(' + evolve.healMode + ')' : '')
      + (evolve.renew && evolve.renew.length
        ? ' renew=' + evolve.renew.map(function (x) { return x.target + ':' + x.code; }).join(',') : '')
      + (gaps.length ? ' 机械件缺口=' + gaps.length + '（改 scripts/ 走施工口，不自动起稿）' : '')
      + '\n');
  }
  return { report: ended, evolve: evolve };
}

module.exports = { ROOT: ROOT, finish: finish, autoEvolveTail: autoEvolveTail, gitHead: gitHead };
