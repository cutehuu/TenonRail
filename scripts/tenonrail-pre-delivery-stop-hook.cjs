#!/usr/bin/env node
'use strict';
/**
 * 发送前终检 Stop hook（2026-12-19 主人令：自觉不可靠，能机器化的全机器化）。
 *
 * 挂 Stop 事件：agent 想结束回合时触发。读 stdin 的 session_id，查终检机器账：
 *   - 本会话无终检记录 / 最后一轮未过闸 → continue:false + reason 把 agent 拦回去继续干活；
 *   - 已过闸 → 零输出放行（静默哨兵：不打扰正常交付）。
 *
 * ★自含：插件 dist 里没有机器根零件，本钩自带查账逻辑，只读账不依赖任何零件。
 *   写账由 sdy-pre-delivery-gate.cjs --record 负责（机器根里）。两边读同一份账：
 *   账路径 = os.homedir()/.workbuddy/.tenonrail-pre-delivery-gate.json
 *   （或环境变量 SDY_GATE_LEDGER 覆盖）。放 home 是因为零件在机器根、钩在插件根，
 *   放仓内会错位。
 *
 * 协议（Hook 参考指南实证）：Stop 用 continue:false 阻止结束、reason 传给 agent；
 * systemMessage 只给用户不看 agent，故不用。decision:block 已废弃。
 * fail-open：钩自身异常一律放行，绝不因钩坏了卡死交付。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const LEDGER = process.env.SDY_GATE_LEDGER || path.join(os.homedir(), '.workbuddy', '.tenonrail-pre-delivery-gate.json');

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch (e) { return ''; }
}
function sessionOf(raw) {
  try {
    const j = JSON.parse(raw || '{}');
    return typeof j.session_id === 'string' && j.session_id.trim() ? j.session_id.trim() : '';
  } catch (e) { return ''; }
}
function check(session) {
  let db;
  try { db = JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch (e) { return { pass: false, why: 'NO_RECORD', detail: '本会话无终检机器账' }; }
  const prior = (db.entries || []).filter(e => e.session === session);
  if (!prior.length) return { pass: false, why: 'NO_RECORD', detail: '本会话无终检机器账——交付前必须先调终检 --record 过闸' };
  const last = prior[prior.length - 1];
  if (!last.ok) return { pass: false, why: last.escalation ? 'ESCALATED' : 'HIT',
    detail: '最后一轮终检未过闸（' + (last.hits || []).join('、') + '）' + (last.escalation ? '，已3轮，升级交人' : '，改后重检') };
  return { pass: true, why: 'PASS', detail: '第' + last.round + '轮终检全空' };
}
function emit(obj) { process.stdout.write(JSON.stringify(obj)); }

function main(raw) {
  const session = sessionOf(raw === undefined ? readStdin() : raw);
  if (!session) return; // 无 session_id 无法定位账——放行，不误拦
  try {
    const v = check(session);
    if (v.pass) return; // 静默通过
    emit({
      continue: false,
      reason: '【发送前终检·未过闸】' + v.detail +
        '。逐项过闸：机器根 node scripts/sdy-pre-delivery-gate.cjs --record=<待发回复文本> --session=' + session +
        '；命中项按反例→正例改写后重发。无真实过闸记录不得交付。'
    });
  } catch (e) {
    process.stderr.write('[pre-delivery-stop-hook] 异常放行：' + (e && e.message) + '\n');
  }
}
if (require.main === module) main();
module.exports = { sessionOf, check, main };
