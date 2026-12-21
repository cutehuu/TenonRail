#!/usr/bin/env node
'use strict';
/**
 * 不许在对话里等（2026-11-20k）。
 *
 * 事故：发版早就改成「后台跑 + --status 秒回」，我却在同一条命令里写 `sleep 180 && --status`，
 * 把正路用回阻塞，主人一晚上提醒多次。写进 memory 没用——那是我自己写的，我自己可以不看。
 * 所以做成钩子：beforeShellExecution 里直接拒，给我留不下钻空子的地方。
 *
 * 边界：
 *   - 只管「我在 shell 里等」，不管套件内部的 setTimeout／轮询（子进程内部不算对话阻塞）。
 *   - 短睡（<3s）放行：等一个刚写的文件落盘是正常动作。
 *   - 钩子自身出错一律放行（failClosed: false），不能因为拦截器坏了挡住正常活。
 */
const SLEEP_ANY = /\bsleep\s+(\d+(?:\.\d+)?)/g;
const LOOP = /\b(while|until)\b|for\s*\(\s*\(\s*/;
const NODE_WAIT = /setTimeout\s*\(\s*[^,]+,\s*(\d{3,})\s*\)/;

function allow() {
  process.stdout.write(JSON.stringify({ permission: 'allow' }));
  process.exit(0);
}

function deny(msg) {
  process.stdout.write(JSON.stringify({
    permission: 'deny',
    user_message: msg,
    agent_message: msg,
  }));
  process.exit(0);
}

const HINT = [
  '不许在对话里等。长活的正路是：',
  '  ① 后台启动（run_in_background）→ 当轮直接结束，别再盯；',
  '  ② 要看进度用秒回命令（如 node scripts/deploy-orchestrator.cjs --status）；',
  '  ③ 跑完系统会通知，不要轮询、不要 sleep。',
  '（发版、qa_local、全量 clean、签锁都属于长活。）',
].join('\n');

/** 判一条命令该不该拒。返回拒绝理由或空串。 */
function judge(cmd) {
  const s = String(cmd || '');
  if (!s) return '';

  /* ① 长睡：sleep ≥ 3 秒就是「在等」，不管后面跟什么。 */
  SLEEP_ANY.lastIndex = 0;
  let m;
  while ((m = SLEEP_ANY.exec(s))) {
    const n = Number(m[1]);
    if (isFinite(n) && n >= 3) {
      return '命令里有 `sleep ' + m[1] + '`——这就是在对话里等。\n' + HINT;
    }
  }

  /* ② 轮询形状：循环里带 sleep（哪怕 sleep 1，反复睡也是等）。 */
  if (LOOP.test(s) && /\bsleep\b/.test(s)) {
    return '命令是「循环 + sleep」的轮询形状，会把对话钉在等待上。\n' + HINT;
  }

  /* ③ 换个写法等：node -e 里 setTimeout ≥ 1000ms（不是脚本内部，是我在等）。 */
  const nm = NODE_WAIT.exec(s);
  if (nm && Number(nm[1]) >= 1000) {
    return '用 setTimeout(' + nm[1] + 'ms) 在命令里等，和 sleep 是同一件事。\n' + HINT;
  }

  /* ④ 裸 wait：等所有后台任务收尾，同样把对话挂住。 */
  if (/(^|[;&|]\s*)wait\s*($|[;&|])/.test(s)) {
    return '`wait` 会等所有后台任务收尾，等于在对话里等。\n' + HINT;
  }

  return '';
}

function readStdin() {
  return new Promise(function (resolve) {
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', function (c) { raw += c; });
    process.stdin.on('end', function () { resolve(raw); });
    process.stdin.on('error', function () { resolve(''); });
  });
}

function selfCheck() {
  const cases = [
    [['sleep 180 && node scripts/deploy-orchestrator.cjs --status', false, 'sleep 180 必须拒']],
    [['sleep 5', false, 'sleep 5 必须拒']],
    [['sleep 1 && cat a.txt', true, '短睡放行']],
    [['while true; do node x.cjs --status; sleep 1; done', false, '循环轮询必须拒']],
    [['node -e "setTimeout(()=>{},120000)"', false, 'setTimeout 等必须拒']],
    [['node scripts/deploy-orchestrator.cjs --status', true, '秒回命令放行']],
    [['node scripts/deploy-orchestrator.cjs ota_fast', true, '后台启动本身放行']],
    [['git status --porcelain', true, '普通命令放行']],
    [['npm run build & wait', false, '裸 wait 必须拒']],
  ];
  let bad = 0;
  cases.forEach(function (c) {
    const [argv, wantAllow, why] = c[0];
    const got = judge(argv);
    const ok = wantAllow ? got === '' : got !== '';
    if (!ok) { bad += 1; process.stdout.write('[FAIL] ' + why + '（得到：' + (got ? '拒' : '放行') + '）\n'); }
    else process.stdout.write('[OK] ' + why + '\n');
  });
  process.stdout.write(bad ? '[FAIL] ' + bad + ' 条\n' : '全绿 ' + cases.length + ' 条\n');
  process.exit(bad ? 1 : 0);
}

(async function main() {
  const args = process.argv.slice(2);
  if (args.indexOf('--self-check') >= 0) return selfCheck();
  let input = {};
  try {
    input = JSON.parse((await readStdin()) || '{}');
  } catch (e) {
    return allow();
  }
  const reason = judge(input.command || input.cmd || '');
  if (reason) return deny(reason);
  return allow();
})();
