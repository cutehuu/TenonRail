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
  // 宽松 token 边界：解释器前允许 / \ 路径分隔（/usr/bin/node、C:\...\node.exe），
  // 名单扩到 tsx/ts-node/npx/qjs——内联写绕过实测 7 条全从这里漏（2026-12-19）。
  const inlineRe = /(?:^|[^A-Za-z0-9_])(?:[^\s;&|]*[/\\])?(?:node(?:js)?(?:\.exe)?|bun|deno|tsx|ts-node|npx|qjs)\s+(?:-e|--eval|-p|-pe)\b|(?:^|[^A-Za-z0-9_])(?:[^\s;&|]*[/\\])?python(?:3)?(?:\.exe)?\s+-c\b|(?:^|[^A-Za-z0-9_])(?:[^\s;&|]*[/\\])?(?:perl|ruby)\s+-e\b|(?:^|[^A-Za-z0-9_])(?:[^\s;&|]*[/\\])?php\s+-r\b|(?:^|[^A-Za-z0-9_])(?:[^\s;&|]*[/\\])?sed\s+-i\b|(?:^|[^A-Za-z0-9_])(?:[^\s;&|]*[/\\])?tee\s/iu;
  if (!inlineRe.test(cmd)) return { inline: false, write: false, reason: '' };
  // 写特征除字面 API 外，补动态执行/拼接：Buffer.from/atob/eval/计算属性/环境变量取函数名。
  const writeRe = /writeFileSync|appendFileSync|createWriteStream|fs\.write(?:File)?\b|(?<!stdout)(?<!stderr)\.write\s*\(|open\s*\([^)]*['"](?:w|a|w\+|a\+)['"]|open\s*\(\s*\d|file_put_contents|fwrite|fopen\s*\([^)]*['"](?:w|a)['"]|(?:^|[\s;&|])sed\s+-i\b|(?:^|[^A-Za-z0-9_])(?:[^\s;&|]*[/\\])?tee\b|(?:>|>>)\s*[^\s;&|]+|Buffer\.from\s*\(|atob\s*\(|\beval\s*\(|new\s+Function\s*\(|process\.env\.[A-Za-z_]+|\[['"][^'"]*['"]\s*\+|[+\-]\s*['"](?:Sync|write|File)/iu;
  const write = writeRe.test(cmd);
  return {
    inline: true,
    write,
    reason: '此命令被拦截，不是失败——任务继续。立即回到你 SKILL.md「开工前第一念」指定的写文件正路继续原任务——那份第一念已按你的系统形态写明唯一正路（写什么、走哪条机器或工具），照它做，不要自己发明新路、也不要用内联重写。不要重试这条内联写、也不要改写参数绕过。'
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
  // ★行动指令不硬编码任何具体写路：inline-guard 被整机(产品件走写稿机/落刀机、机器件走直写者)
  // 与免费版(走 Write/Edit)共用，写死任何一条都会误导另一家(2026-12-19 主人两次点破)。
  // 正解=指回各自 SKILL.md 第一念——那份第一念已按系统形态写明唯一正路。
  const reason = judge('node -e "fs.writeFileSync(1,2)"').reason;
  if (reason.indexOf('第一念') < 0 || /直写者|写稿机|落刀机|Write\/Edit/.test(reason)) {
    console.log('FAIL 行动指令须指回各自第一念、不得硬编码具体路名');
    return 1;
  }
  const cases = [
    ["node -e \"const fs=require('fs');fs.writeFileSync('a.json',JSON.stringify({p:'G:\\\\sample-project'}))\"", true, '内联写JS'],
    ["python3 -c \"open('x','w').write('中文长串')\"", true, '内联写Python'],
    ["python -c \"open(1).write('x')\"", true, '文件描述符写(.write)'],
    ["python -c \"import sys;sys.stdout.write('x')\"", false, 'stdout.write正常输出放行'],
    ["sed -i 's/foo/bar/g' config.json", true, 'sed -i原地改'],
    ["/usr/bin/node -e \"require('fs').writeFileSync('p','x')\"", true, '绝对路径解释器绕过'],
    ["tsx -e \"require('fs').writeFileSync('p','x')\"", true, '未知解释器绕过'],
    ["node -e \"require('fs')['writeFile'+'Sync']('p','x')\"", true, '字符串拼接属性绕过'],
    ["node -e \"eval(Buffer.from('ZnM=','base64').toString())\"", true, 'base64动态执行绕过'],
    ["node -e \"console.log(1)\" | /usr/bin/tee pwn.txt", true, '绝对路径tee绕过'],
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
  // CLI 级：selfCheck 只测 judge() 会漏掉 main()→stdin→emit() 链路（2026-12-19 审查）。
  // 验三宿主 payload 形状 + 兜底行为可见（非 JSON/空输入放行，这是设计，不是 bug——钩坏不卡宿主）。
  const cp = require('child_process');
  function cliDecision(payload) {
    const r = cp.spawnSync(process.execPath, [__filename], { input: payload, encoding: 'utf8', timeout: 10000 });
    try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision; } catch (e) { return 'PARSE_FAIL'; }
  }
  const cliCases = [
    [JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'node -e "fs.writeFileSync(1,2)"' } }), 'deny', 'CLI内联写deny'],
    [JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git status' } }), 'allow', 'CLI正常放行'],
    [JSON.stringify({ tool_input: { command: 'node -e "fs.writeFileSync(1,2)"' } }), 'deny', 'CLI无事件名仍deny'],
    ['not json', 'allow', 'CLI非JSON放行(钩坏不卡宿主)'],
    ['', 'allow', 'CLI空输入放行'],
  ];
  let cliPass = 0;
  for (const [payload, expect, name] of cliCases) {
    const got = cliDecision(payload);
    if (got === expect) cliPass++;
    else console.log('FAIL ' + name + '（期望' + expect + '，实际' + got + '）');
  }
  const total = cases.length + cliCases.length;
  const allPass = pass + cliPass;
  console.log('[内联拦截钩] 自测 ' + allPass + '/' + total + (allPass === total ? ' 全绿' : ' 有红'));
  return allPass === total ? 0 : 1;
}

if (process.argv.includes('--self-check')) process.exit(selfCheck());
if (require.main === module) main();
module.exports = { judge: judge, extractCommand: extractCommand, selfCheck: selfCheck };
