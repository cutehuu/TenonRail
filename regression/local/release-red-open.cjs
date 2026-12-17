'use strict';
/**
 * 防红：真红单未消 ⇒ 提交被挡（2026-11-23，主人问出来的缺口）
 *
 * 主人原话：「他停下来喊你了吗？为什么没看见你动，而是我问你你才修？」
 * 事实：机器**喊了**——每条命令的 stderr 都带一行
 *   `[待办] 修红器召唤：N 条未 ack 召唤…`
 * 召唤也进了 `docs/wip/_修红器-Agent召唤.jsonl`（284 条）。缺口不在"喊没喊"，在**喊了拦不住**：
 * 那行是众多 stderr 里的一行，我做完发版失败的报告就转去做文档，红单一直躺在盘上。
 *
 * 机器级修正（本件）：**真红单在盘 ⇒ 提交直接红**。
 *   - 立刻修单 `docs/wip/_修红器-立刻修.md` 存在 → 本套件红；
 *   - 它被 `tenonrail-single-writer` 的判据面闸收进必跑四把 → **任何提交都过不去**，除非把红修了并 `--ack`。
 *   - 逃生口（仅限"确认这条红与本提交无关、且已在别处排队"）：`TENONRAIL_RED_TICKET_WAIVED=1`，
 *     用一次就在 git 里留痕（提交信息里必须写为什么不修就提交）。
 *
 * 为什么不是"警告"：警告已经试过一整天，代价是主人替机器盯进度。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TICKET = 'docs/wip/_修红器-立刻修.md';
/* 判据读源统一走账本馆分册（真相源，2026-11-25） */
const SUMMONS = 'docs/_机器账本/册/summon.jsonl';

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  /* 2026-12-01 主人令废"立刻修单"模式：所有写单路都得堵——release-auto（发版失败）和
     修红器 toolbox（fix-exhausted 召唤）。那文件是本判据红源 ⇒ 写它=失败→单进下轮快照→又红。
     验产生端：三条都不写盘单（召唤只留 summon.jsonl 账）。 */
  const autoSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-release-auto.cjs'), 'utf8');
  const tbSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-red-repair-toolbox.cjs'), 'utf8');
  const libSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-red-repair-machine.cjs'), 'utf8');
  const {repairSummary}=require('../../scripts/tenonrail-release-auto.cjs');
  const fixture=Array.from({length:8},(_,i)=>({step:'qa_local',gate:'suite:probe-'+i,message:'case-'+i}));
  const report=repairSummary({runId:'sample',reds:fixture},[]);
  pass('所有路都不写在盘立刻修单（废自造红循环）',
    autoSrc.indexOf('writeAgentTicket') < 0 && !autoSrc.includes(TICKET)
    && fixture.every((item,i)=>report.includes(item.gate) && report.includes('case-'+i))
    && (report.match(/--only=probe-/g)||[]).length===fixture.length
    && (tbSrc.match(/writeAgentTicket\(/g) || []).length === 1   /* 只剩函数定义 */
    && libSrc.indexOf('writeAgentTicket') < 0);

  const waived = String(process.env.TENONRAIL_RED_TICKET_WAIVED || '') === '1';
  const hasTicket = fs.existsSync(path.join(ROOT, TICKET));
  /* 召唤只作信息（历史日志 284 条，不按条数判红）；判红的是"立刻修单在盘" */
  let unacked = 0;
  try {
    const raw = fs.readFileSync(path.join(ROOT, SUMMONS), 'utf8').split(/\r?\n/).filter(Boolean);
    const acks = raw.filter(function (l) { return /"action":"ack"/.test(l); }).length;
    unacked = Math.max(0, raw.length - acks);
  } catch (e) { unacked = 0; }
  pass('立刻修单不在盘（真红必须真消，不是记着）', !hasTicket || waived,
    hasTicket ? ('在盘：' + TICKET + '（召唤日志未 ack 约 ' + unacked + ' 条）' + (waived ? '；本次按 TENONRAIL_RED_TICKET_WAIVED=1 放行' : '')) : '');
  return { name: 'local/release-red-open', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/release-red-open', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
