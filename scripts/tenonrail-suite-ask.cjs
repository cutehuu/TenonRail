#!/usr/bin/env node
'use strict';

/** 旧包装器保留兼容入口。只派发能在真实执行阶段落实套件策略的两类跑器。 */
const { spawnSync } = require('child_process');
const path = require('path');
const ROOT = path.join(__dirname, '..');

function main(argv) {
  const sep = argv.indexOf('--');
  if (sep < 0 || sep + 2 >= argv.length) {
    console.error('用法：node scripts/tenonrail-suite-ask.cjs [--rail=ship|machine|hygiene|all] [--why=...] -- node <跑器> [参数]');
    return 2;
  }
  const cmd = argv[sep + 1];
  const args = argv.slice(sep + 2);
  const entry = path.resolve(args[0]);
  const direct = path.join(ROOT, 'regression', 'run.cjs');
  const clean = path.join(ROOT, 'scripts', 'tenonrail-ci-clean-smoke.cjs');
  if (!/^node(?:\.exe)?$/i.test(path.basename(cmd)) || (entry !== direct && entry !== clean)) {
    console.error('[suite-ask] 不支持此入口。请用回归跑器或 clean 体检执行套件计划。');
    return 2;
  }
  const flag = key => (argv.slice(0, sep).find(item => item.startsWith(key)) || '').slice(key.length);
  const rail = flag('--rail=');
  const why = flag('--why=');
  if (rail && !['all', 'ship', 'machine', 'hygiene'].includes(rail)) {
    console.error('[suite-ask] 未知轨道：' + rail);
    return 2;
  }
  const prefix = entry === clean ? '--only-rail=' : '--rail=';
  const existing = args.find(item => item.startsWith(prefix));
  if (rail && existing && existing !== prefix + rail) {
    console.error('[suite-ask] 调用方与跑器指定的轨道冲突');
    return 2;
  }
  if (rail && !existing) args.push(prefix + rail);
  if (why) console.log('[suite-ask] ' + why);
  const result = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit',
    env:{...process.env,...require('./lib/tenonrail-console-gate.cjs').cleanChildEnv(ROOT,args)} });
  return result.status == null ? 1 : result.status;
}

/* 2026-12-08：--self-check 在调用行这里拦（此时所有 const 已初始化，不会撞 TDZ）。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
if (require.main === module && process.argv.indexOf('--self-check') < 0) process.exitCode = main(process.argv.slice(2));

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   边界诚实：只验"拒绝路径"这些纯判定，不真跑跑器。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  const _root = path.resolve(__dirname, '..');
  ck('无 -- 分隔符 ⇒ 返回 2', main([]) === 2);
  ck('有 -- 但没跑器 ⇒ 返回 2', main(['--']) === 2);
  ck('跑器不是 node ⇒ 返回 2', main(['--', 'python', 'scripts/x.cjs']) === 2);
  ck('node 但入口不在白名单 ⇒ 返回 2', main(['--', 'node', 'scripts/not-a-runner.cjs']) === 2);
  ck('未知轨道 ⇒ 返回 2', main(['--rail=bogus', '--', 'node', path.join(_root, 'regression', 'run.cjs')]) === 2);
  ck('反向自证：五条非法输入全被拒（不是只拒一种）', [[], ['--'], ['--', 'python', 'x'], ['--', 'node', 'scripts/evil.cjs'], ['--rail=bogus', '--', 'node', path.join(_root, 'regression', 'run.cjs')]].every(function (a) { return main(a) === 2; }));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { main: main };
