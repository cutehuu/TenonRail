#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 临时脚本卫士（起手拦截）
 *
 * 起手检测：宿主 beforeShellExecution 时看命令是否要执行仓内 .tmp/*.cjs。
 * 命中即 deny——临时脚本是"手搓改文件"的落脚点（2026-12-18 实证：57 个临时脚本、
 * 误造文件、错误提交都从这来）。正路：machine-edit／batch-rewrite／console 派发。
 *
 * 白名单：被机器流程真实引用的临时件（如 dispatch.cjs）；逐一列明、不默认放行。
 * 紧急放行：SDY_TEMP_GUARD=off 时只告警不拦（留痕，不静默）。
 *
 * 用法：node scripts/tenonrail-temp-guard-hook.cjs [--self-check]
 *   stdin 读宿主 hook JSON（tool_input.command / command / input）
 *   stdout 输出 {permission:'allow'} 或 {permission:'deny', user_message, agent_message}
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

// 被机器流程真实引用的临时件（实测：93 个临时脚本里仅此 1 个被 scripts/ 引用）
const WHITELIST = new Set(['dispatch.cjs']);
const DENY_MSG = '临时脚本禁止执行：.tmp/*.cjs 是手搓改文件的落脚点。'
  + '改机器件走 node scripts/tenonrail-console.cjs "改机器件" --exec（或 batch-rewrite）；'
  + '查册/自检走在册入口。确需临时件请申请白名单（写进本钩 WHITELIST），'
  + '紧急放行 SDY_TEMP_GUARD=off（会留痕）。';

function allow() { process.stdout.write(JSON.stringify({ permission: 'allow' })); process.exit(0); }
function deny(msg) {
  process.stdout.write(JSON.stringify({ permission: 'deny', user_message: msg, agent_message: msg }));
  process.exit(0);
}

/** 从命令里取出被 node 执行的 .tmp 脚本路径（支持 node/ node.exe/ bun 等）。 */
function findTempScripts(cmd) {
  const s = String(cmd || '').replace(/\\/g, '/');
  const hits = [];
  // node .tmp/x.cjs / node G:/repo/.tmp/x.cjs / node ".tmp/x.cjs"
  const re = /(?:^|[\s;&|])(?:node(?:\.exe)?|bun|deno)\s+(?:"|')?([^\s"']*\.tmp\/[^\s"']+\.cjs)(?:"|')?/gi;
  let m;
  while ((m = re.exec(s))) hits.push(m[1]);
  return hits;
}

/** 判定命令是否该拦。返回 deny 消息或空串。 */
function judge(input) {
  const cmd = String((input && (input.command || (input.tool_input && (input.tool_input.command || input.tool_input.cmd)) || input.input)) || '');
  if (!cmd) return '';
  const hits = findTempScripts(cmd);
  if (!hits.length) return '';
  const bad = hits.filter(h => !WHITELIST.has(path.posix.basename(h)));
  if (!bad.length) return '';
  return DENY_MSG + '\n命中：' + bad.join('、');
}

function selfCheck() {
  const ck = [];
  const c = (n, ok) => ck.push([n, !!ok]);
  c('node .tmp/x.cjs 被拦', /临时脚本禁止执行/.test(judge({ command: 'node .tmp/x.cjs' })));
  c('绝对路径临时脚本被拦', /临时脚本禁止执行/.test(judge({ command: 'node G:/repo/.tmp/a.cjs --real' })));
  c('tool_input.command 形态被拦', /临时脚本禁止执行/.test(judge({ tool_input: { command: 'node .tmp/a.cjs' } })));
  c('白名单dispatch放行', judge({ command: 'node .tmp/dispatch.cjs' }) === '');
  c('在册脚本放行', judge({ command: 'node scripts/tenonrail-console.cjs --self-check' }) === '');
  c('普通命令放行', judge({ command: 'git status' }) === '');
  c('非node临时件不误判', judge({ command: 'cat .tmp/a.txt' }) === '');
  let bad = 0;
  ck.forEach(([n, ok]) => { console.log((ok ? '[OK] ' : '[BAD] ') + n); if (!ok) bad++; });
  console.log('[临时脚本卫士] ' + (bad ? bad + ' 项红' : '全绿'));
  if (bad) process.exitCode = 1;
}

function main() {
  if (process.argv.includes('--self-check')) return selfCheck();
  if (process.env.SDY_TEMP_GUARD === 'off') {
    process.stderr.write('[临时脚本卫士] 警告：SDY_TEMP_GUARD=off，本次放行临时脚本\n');
    return allow();
  }
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', c => { raw += c; });
  process.stdin.on('end', () => {
    let input = {};
    try { input = JSON.parse(raw); } catch (e) { input = { command: raw }; }
    const msg = judge(input);
    msg ? deny(msg) : allow();
  });
  setTimeout(() => allow(), 1500).unref();
}
if (require.main === module) main();
module.exports = { judge, findTempScripts, selfCheck, WHITELIST };
