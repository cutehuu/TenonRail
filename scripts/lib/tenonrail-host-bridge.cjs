#!/usr/bin/env node
'use strict';
/**
 * 宿主接续桥（2026-12-02 主人令：不同宿主不同通知/接续能力）
 *
 * 零输入跨窗接续：新窗口在已接管项目目录一打开，宿主按自己的格式触发 hook，
 * 本件输出该宿主能听的「接续内容」——让新 agent 自动知道上一段说了什么、做了什么。
 *
 * 关键：不同宿主 hook 输出格式不同（实查 2026-12）：
 *   - cursor : {"additional_context":"..."}（本仓 .cursor/hooks.json 现用）
 *   - codex  : {"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"..."}}
 *              （Codex 0.114+ 实验性 hooks，项目 .codex/hooks.json，需 codex_hooks=true + 项目 trust）
 *   - claude : stdout 纯文本，直接注入上下文（.claude/settings.json SessionStart）
 *   - workbuddy : 同 cursor 系（本仓 running 验证中）
 *   - chatgpt : 2026-07 起 Codex 已并入 ChatGPT 桌面应用（Chat/Work/Codex 三模式），
 *             ChatGPT 桌面端就是 Codex 宿主——走同一套 codex 适配器与 .codex/hooks.json。
 *   - deepseek : 桌面端有 DSH(DeepSeek Harness) 编程代理，读 AGENTS.md；
 *             走 AGENTS.md 指引模式（DSH 自动读），自动注入强度弱于 hook，如实标注。
 *
 * 用法：
 *   node scripts/lib/tenonrail-host-bridge.cjs --content          输出宿主无关接续正文（纯文本）
 *   node scripts/lib/tenonrail-host-bridge.cjs --emit=<host>      按宿主格式输出完整 hook 响应
 *   node scripts/lib/tenonrail-host-bridge.cjs --register=<host> [--write]
 *                                                          输出（或写）该宿主注册点片段
 *   node scripts/lib/tenonrail-host-bridge.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/** 接续正文：与 tenonrail-archon-entrance-hook.cjs 的 resumeBrief 同源（不另写一套正路）。 */
function resumeContent(root) {
  const r = root || ROOT;
  try {
    const hook = require(path.join(r, 'scripts', 'tenonrail-archon-entrance-hook.cjs'));
    if (hook && typeof hook.resumeBrief === 'function') return hook.resumeBrief();
  } catch (e) { /* hook 不可 require 时退内置同源正文 */ }
  return [
    '【跨窗口接续 · 开工先读账】本窗口是新接手的，动手前先接上一段：',
    '  ① 当前目标任务：node scripts/lib/tenonrail-target-task.cjs --current（有任务号先记下）',
    '  ② 按任务号读完整历史：node scripts/tenonrail-continue.cjs --history --task=<任务号>',
    '  ③ 读逐字对话账：node scripts/lib/tenonrail-dialogue-ledger.cjs --recent 8（主人每句话原文 + 我的回复 + 做了什么，全量留底）',
    '  ④ 按本题问记忆：node scripts/tenonrail-console.cjs 问记忆 "本句问题"（主人令带 ownerWords 逐字原话）',
    '  ⑤ 看运行账：node scripts/tenonrail-console.cjs --status；发版实据 docs/plan-exec/发布记录/deploy-runs.jsonl',
    '  ⑥ 每轮作答前先落账：主人本轮逐字原话 + 你的回复 + 你做了什么，写进对话账（node scripts/lib/tenonrail-dialogue-ledger.cjs --owner=<原话文件> --reply=<回复文件> --actions=<动作文件> --turn=<轮次> --exec）；不许只留在心里，也不许只写机器记忆',
    '  读完再动手——别让新窗口把上一段的决策、原话、在途活当成没发生过。'
  ].join('\n');
}

/** 宿主输出格式表：每种宿主把同一段正文包成它能听的壳。 */
const EMITTERS = {
  cursor: function (s) { return JSON.stringify({ additional_context: s }); },
  workbuddy: function (s) { return JSON.stringify({ additional_context: s }); },
  codex: function (s) { return JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: s } }); },
  claude: function (s) { return s; }
};
/* ChatGPT 桌面端 = Codex 宿主（2026-07 合并）；DeepSeek 桌面端 DSH 读 AGENTS.md，这里给纯文本。 */
EMITTERS.chatgpt = EMITTERS.codex;
EMITTERS.deepseek = EMITTERS.claude;
/* 2026-12-02 纠错：ChatGPT=Codex桌面端、DeepSeek有DSH，均非 unsupported。
   保留空数组仅为导出兼容，新宿主确无能力的走 emit 默认拒。 */
const UNSUPPORTED = [];

function emit(host, content) {
  const h = String(host || '').toLowerCase();
  const fn = EMITTERS[h];
  if (!fn) return { ok: false, why: '宿主 ' + h + ' 无项目级 hook，不支持零输入自动注入（' + UNSUPPORTED.join('/') + ' 等）' };
  return { ok: true, host: h, text: fn(content || resumeContent()) };
}

/** 注册点片段（不自动写宿主私有目录，只输出供人/安装器落位）。 */
function registration(host) {
  const h = String(host || '').toLowerCase();
  const cmd = 'node scripts/lib/tenonrail-host-bridge.cjs --emit=' + h;
  if (h === 'codex') return JSON.stringify({
    hooks: { SessionStart: [{ matcher: 'startup|resume', hooks: [
      { type: 'command', command: cmd, statusMessage: 'Loading TenonRail handoff' }] }] }
  }, null, 2);
  if (h === 'claude') return JSON.stringify({
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: cmd }] }] }
  }, null, 2);
  if (h === 'chatgpt') return registration('codex');
  if (h === 'deepseek') return JSON.stringify({ note: 'DeepSeek DSH 读 AGENTS.md；把接续正文加入项目 AGENTS.md 开头', content: resumeContent() }, null, 2);
  if (h === 'cursor' || h === 'workbuddy') return JSON.stringify({
    hooks: { sessionStart: [{ command: cmd, failClosed: false }] }
  }, null, 2);
  return null;
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  const s = '接续正文';
  ck('cursor 格式 additional_context', JSON.parse(emit('cursor', s).text).additional_context === s);
  ck('codex 格式 hookSpecificOutput.additionalContext',
    JSON.parse(emit('codex', s).text).hookSpecificOutput.additionalContext === s);
  ck('claude 纯文本直出', emit('claude', s).text === s);
  ck('chatgpt 走 codex 适配器（桌面端=Codex宿主）', emit('chatgpt', s).ok === true
    && JSON.parse(emit('chatgpt', s).text).hookSpecificOutput.additionalContext === s);
  ck('deepseek 走 AGENTS.md 纯文本模式', emit('deepseek', s).ok === true && emit('deepseek', s).text === s);
  ck('真正未知宿主仍拒（非恒绿）', emit('zzz-unknown', s).ok === false);
  ck('codex 注册点含 SessionStart', /SessionStart/.test(registration('codex') || ''));
  ck('claude 注册点含 SessionStart', /SessionStart/.test(registration('claude') || ''));
  ck('接续正文含四类账', /target-task/.test(resumeContent()) && /tenonrail-continue/.test(resumeContent())
    && /问记忆/.test(resumeContent()) && /deploy-runs/.test(resumeContent()));
  ck('变异自证：空宿主不恒绿', emit('zzz-unknown', s).ok === false);
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  const a = process.argv.slice(2);
  const get = k => { const x = a.find(v => v.indexOf('--' + k + '=') === 0); return x ? x.slice(k.length + 3) : ''; };
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[宿主接续桥] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  if (a.indexOf('--content') >= 0) { console.log(resumeContent()); return; }
  if (get('emit')) {
    const r = emit(get('emit'));
    if (!r.ok) { console.error('[宿主接续桥] ' + r.why); process.exit(2); }
    process.stdout.write(r.text + '\n');
    return;
  }
  if (get('register')) {
    const t = registration(get('register'));
    if (!t) { console.error('[宿主接续桥] 该宿主无自动注册点'); process.exit(2); }
    process.stdout.write(t + '\n');
    return;
  }
  console.error('用法：--content | --emit=<host> | --register=<host> | --self-check');
  process.exit(2);
}
module.exports = { resumeContent: resumeContent, emit: emit, registration: registration, selfCheck: selfCheck, EMITTERS: EMITTERS, UNSUPPORTED: UNSUPPORTED };
if (require.main === module) main();
