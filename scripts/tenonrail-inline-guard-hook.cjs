#!/usr/bin/env node
/**
 * 鲁班锁 · 内联写拦截钩（宿主无关单源 → beforeShellExecution → PreToolUse）
 *
 * 拦「内联命令 + 写文件动作」的组合，不是所有内联：
 *   - node -e "...writeFileSync..."   → deny（拼数据写文件，shell 吃转义会静默损坏）
 *   - python -c "...open(...,'w')..." → deny
 *   - sed -i 's/.../.../' file        → deny（引号转义静默失败，2026-12-19 实证）
 *   - node -e "console.log(...)"      → 放行（短读数，长期依赖）
 *   - node scripts/xxx.cjs ...        → 放行（走脚本，不是内联）
 *
 * 协议：stdin 读 hook JSON（tool_input.command / command / input），
 *   stdout 输出 {permission:'deny'|'allow', user_message, agent_message}
 *   （与 tenonrail-temp-guard-hook.cjs 同协议，Cursor/WorkBuddy 适配层通用）。
 *
 * 设计：语义判定，不穷举解释器名单；未知内联解释器带写文件特征同样命中。
 * 钩自身异常/非 JSON 一律放行，绝不因钩坏了卡住宿主。
 */
'use strict';

/** 判定一条命令是否为「内联写」。返回 {inline,write,reason}。 */
function judge(command) {
  const cmd = String(command || '');
  const inlineRe = /(?:^|[\s;&|])(?:node(?:js)?(?:\.exe)?|bun|deno)\s+(?:-e|--eval|-p|-pe)\b|(?:^|[\s;&|])python(?:3)?(?:\.exe)?\s+-c\b|(?:^|[\s;&|])(?:perl|ruby)\s+-e\b|(?:^|[\s;&|])php\s+-r\b|(?:^|[\s;&|])sed\s+-i\b/iu;
  if (!inlineRe.test(cmd)) return { inline: false, write: false, reason: '' };
  const writeRe = /writeFileSync|appendFileSync|createWriteStream|fs\.write(?:File)?\b|(?<!stdout)(?<!stderr)\.write\s*\(|open\s*\([^)]*['"](?:w|a|w\+|a\+)['"]|open\s*\(\s*\d|file_put_contents|fwrite|fopen\s*\([^)]*['"](?:w|a)['"]|(?:^|[\s;&|])sed\s+-i\b|(?:^|[\s;&|])tee\b|(?:>|>>)\s*[^\s;&|]+/iu;
  const write = writeRe.test(cmd);
  return {
    inline: true,
    write,
    reason: '此命令被拦截，不是失败——任务继续。立即改用正路：用 Write 工具把完整内容落成一个临时文件，再用 cat <临时文件> 或直写者 stdin 完成原操作。不要重试这条内联写、也不要改写参数绕过，直接换工具继续原任务。'
  };
}

/** 从 hook stdin JSON 里取命令文本（兼容多种宿主字段名）。 */
function extractCommand(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const ti = payload.tool_input || {};
  return String(ti.command || payload.command || payload.input || '');
}

/* 双协议：Cursor 系读 permission:deny；WorkBuddy 系读 hookSpecificOutput.permissionDecision。
   2026-12-19 实证：只发 permission:deny 时 WorkBuddy 宿主不认，内联写命令照跑。
   ★ deny 时不发 continue:false——那会停止 agent 回合（"被拦就停"）。只给 deny + 行动指令 reason，
     agent 收到后改走正路继续原任务。allow 也不发 continue（默认继续）。 */
function emit(decision, reason) {
  const o = {
    permission: decision,
    user_message: reason || '', agent_message: reason || '',
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason || '' }
  };
  process.stdout.write(JSON.stringify(o));
}
function allow() { emit('allow', ''); }
function deny(msg) { emit('deny', msg); }

function main() {
  let raw = '';
  try { raw = require('fs').readFileSync(0, 'utf8'); } catch (e) { return allow(); }
  if (!raw.trim()) return allow();
  let payload;
  try { payload = JSON.parse(raw); } catch (e) { return allow(); }
  const v = judge(extractCommand(payload));
  if (v.inline && v.write) return deny(v.reason);
  return allow();
}

/** 自测：拦/放两侧夹具。 */
function selfCheck() {
  const cases = [
    ["node -e \"const fs=require('fs');fs.writeFileSync('a.json',JSON.stringify({p:'G:\\\\sample-project'}))\"", true, '内联写JS'],
    ["python3 -c \"open('x','w').write('中文长串')\"", true, '内联写Python'],
    ["python -c \"open(1).write('x')\"", true, '文件描述符写(.write)'],
    ["python -c \"import sys;sys.stdout.write('x')\"", false, 'stdout.write正常输出放行'],
    ["sed -i 's/foo/bar/g' config.json", true, 'sed -i原地改'],
    ["node --eval \"require('fs').appendFileSync('log','x')\"", true, 'eval别名写'],
    ["node -e \"console.log(require('./package.json').version)\"", false, '短读数放行'],
    ["node scripts/tenonrail.cjs request --text=\"修个bug\"", false, '走脚本放行'],
    ["node -e \"console.log('测试 中文')\"", false, '中文短读数放行'],
    ["cat tmp.txt | node scripts/lib/tenonrail-machine-edit.cjs --path=x --file=y", false, '直写者管道放行'],
  ];
  let pass = 0;
  for (const [cmd, expectDeny, name] of cases) {
    const v = judge(cmd);
    const gotDeny = v.inline && v.write;
    if (gotDeny === expectDeny) pass++;
    else console.log('FAIL ' + name + '（期望' + (expectDeny ? '拦' : '放') + '，实际' + (gotDeny ? '拦' : '放') + '）');
  }
  console.log('[内联拦截钩] 自测 ' + pass + '/' + cases.length + (pass === cases.length ? ' 全绿' : ' 有红'));
  return pass === cases.length ? 0 : 1;
}

if (process.argv.includes('--self-check')) process.exit(selfCheck());
if (require.main === module) main();
module.exports = { judge: judge, extractCommand: extractCommand, selfCheck: selfCheck };
