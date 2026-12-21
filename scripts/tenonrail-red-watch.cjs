#!/usr/bin/env node
'use strict';
/**
 * 修红单守望（2026-11-25 主人令：「该喊的是发版窗，而且得真喊到」）
 *
 * 病的两层：
 *   ① 收件箱按窗分域后，发版窗只能「下次跑命令」才看见单——机器不主动开口；
 *   ② 等红的人只能轮询，而轮询在会话层被禁止。
 *
 * 本件是**后台作业形态的喇叭**：由发版窗在起发版时挂成后台作业，单子一出现就退出，
 * 作业结束通知把「红 + 单子路径」推到发版窗；不出现就等超时退出（不产生噪声）。
 *
 * 用法（只给后台作业用）：
 *   node scripts/tenonrail-red-watch.cjs --wait=3600 --interval=10
 *   node scripts/tenonrail-red-watch.cjs --once         只查一次（供脚本/调试）
 *
 * 退出码：10＝发现立刻修单（红）／0＝超时或无单（绿）/ 2＝用法错
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
/* 2026-12-08：同 tenonrail-summon-inbox——修单改到站内可写目录。 */
const TICKET = path.join(process.env.TENONRAIL_STATION || 'C:/ProgramData/TenonRail-Writer', 'work-temp', '_修红器-立刻修.md');

function arg(name, dflt) {
  const hit = process.argv.slice(2).filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.slice(name.length + 3) : dflt;
}

function ticketInfo() {
  /* 只认「当前链账」的单：交给收件箱判新鲜度（旧红单不算红，否则守望会把噪声当红喊）。 */
  let live = false;
  try {
    process.env.TENONRAIL_SUMMON_SCOPE = 'release';
    live = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-summon-inbox.cjs')).pending().ticketExists;
  } catch (e) { live = false; }
  if (!live) return { exists: false };
  try {
    const st = fs.statSync(TICKET);
    const text = fs.readFileSync(TICKET, 'utf8');
    const first = text.split(/\r?\n/).filter(function (l) { return l.trim() && !/^#/.test(l); })[0] || '(空单)';
    return { exists: true, at: st.mtime.toISOString(), first: String(first).slice(0, 160) };
  } catch (e) { return { exists: false }; }
}

// 发版任务由中控收工时调用。同一终态直接交给承载发版的宿主进程。
function releaseNotice(terminal, rows, release, outcome) {
  if (terminal?.intentId!=='release' || !terminal.runId ||
      !['completed','failed'].includes(terminal.kind)) return '';
  const failure = (rows || []).findLast(row=>row.runId===terminal.runId && row.kind==='release-admission-failed');
  const labels={completed:'完成',blocked:'阻断',cancelled:'已取消',
    'external-pending':'外部结果或归档待核对','settlement-pending':'已发布，原轮修复待核销','no-changes':'无增量，未发版'};
  const state = labels[outcome?.state] || (terminal.kind==='completed' ? '完成' : '失败（退码 '+terminal.exitCode+'）');
  let detail = terminal.log || '';
  if (terminal.kind==='failed' && release?.consoleRunId===terminal.runId) {
    detail=(release.reds || []).map(red=>[red.step,red.gate,(Array.isArray(red.causeSummary) && red.causeSummary.join('、')) || red.message]
      .filter(Boolean).join(' · ')).join(' ｜ ') || detail;
  } else if (terminal.kind==='failed' && failure) {
    detail = failure.stage+' · '+failure.why;
  }
  if (outcome?.why) detail=outcome.why;
  if (outcome?.onlineRevision) detail='线上修订 '+outcome.onlineRevision+(outcome.why?' · '+outcome.why:'');
  return '[发版守望] 任务 '+(terminal.taskId || terminal.runId)+' · '+terminal.runId+' · '+state+
    ' · '+require('./lib/tenonrail-redact.cjs').redactReport(detail);
}

function once() {
  const t = ticketInfo();
  if (!t.exists) { console.log('[red-watch] 无单'); return 0; }
  console.log('[red-watch] 有立刻修单（' + t.at + '）：' + t.first);
  console.log('[red-watch] 读 docs/wip/_修红器-立刻修.md；修完 node scripts/tenonrail-red-repair-machine.cjs --ack');
  return 10;
}

function wait(secs, intervalSec) {
  const deadline = Date.now() + Math.max(5, secs) * 1000;
  const step = Math.max(2, intervalSec) * 1000;
  const startHas = ticketInfo().exists;
  if (startHas) return once();
  while (Date.now() < deadline) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, step);
    const t = ticketInfo();
    if (t.exists) return once();
  }
  console.log('[red-watch] 等满 ' + secs + 's 无单');
  return 0;
}

if (require.main === module) {
  const onceOnly = process.argv.indexOf('--once') >= 0;
  const waitSecs = Number(arg('wait', 0));
  const interval = Number(arg('interval', 10));
  if (!onceOnly && !(waitSecs > 0)) {
    console.error('用法：--once 或 --wait=<秒> [--interval=<秒>]');
    process.exit(2);
  }
  process.exit(onceOnly ? once() : wait(waitSecs, interval));
}

module.exports = { ticketInfo: ticketInfo, once: once, releaseNotice };
