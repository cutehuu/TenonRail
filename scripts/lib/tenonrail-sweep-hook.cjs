'use strict';
/**
 * 清扫机挂钩：宿主 CLI 在 require.main 时折照，进程退出只清本任脏件。
 * 任何异常吞掉，不得改变宿主退出码。
 */
const sweep = require('./tenonrail-sweep.cjs');

/* 2026-11-25（接口接缝体检）：入库机 --plan/--scan/--guide 是纯只读，
   原来挂清扫机 ⇒ 退出时在 spawnSync 里跑 git，把秒级指路拖慢（套件机 --next 的先例）。
   但这批口令不能进全局探测表：写稿机 --plan 是写命令（draft SUB 里有），
   所以按宿主区分；再加"写命令优先"，防 --apply --plan 这种组合被误判成只读。 */
const SEAL_READ_ONLY_HOST = { 'seal-machine': 1, 'seal-commit': 1 };
const SEAL_PROBE = { '--plan': 1, '--scan': 1, '--guide': 1 };
const WRITE_HINT = {
  '--apply': 1, '--seed': 1, '--fill': 1, '--deliver': 1,
  '--repair': 1, '--write': 1, '--once': 1, '--begin': 1, '--end': 1,
  '--fix-phantom': 1, '--claims': 1, '--seed-missing': 1,
  /* --renew 不在此表：它双态——不带 --write 是只读 dry-run（重钉预演），
     带 --write 才写。放这里会让 --renew 干跑也挂退出清扫，实测 10.2s vs 0.38s
     （2026-11-25 修稿链路：repair 的 --check + --renew 各背 ~10s，逼出 fast 模式绕开）。
     真正的写由下面的 --write 命中，带 --write 时仍挂。 */
};

function isProbeArgv(argv, host) {
  const a = argv || process.argv.slice(2);
  if (!a.length) return true;
  let i;
  for (i = 0; i < a.length; i++) {
    if (WRITE_HINT[a[i]]) return false;
  }
  for (i = 0; i < a.length; i++) {
    const x = a[i];
    /* 只读命令一律不挂清扫机：它们不产脏件，挂了只会在 exit 时跑 git，
       在受限环境／大仓下把「秒级返回」拖成分钟级甚至超时（2026-11-20 实测：
       套件机 --next 输出完 39 行后 45 秒不退出，加 TENONRAIL_SWEEP_OFF=1 立刻 exit 1）。 */
    if (x === '--help' || x === '-h' || x === '--self-check' || x === '--status'
      || x === '--surface' || x === '--daemon-check' || x === '--print'
      || x === '--check' || x === '--text' || x === '--draft' || x === '--renew'
      || x === '--next' || x === '--who' || x === '--doc-check' || x === '--ledger'
      || x === '--triage' || x === '--decide' || x === '--intake'
      /* 排障机纯输出命令（2026-11-26 实战抓）：--to-draft 只产交接文本、--usage/--guide 只印命令面，
         不写盘却没进本表 ⇒ 退出时挂清扫跑 git，秒级命令拖成分钟级（同 seal --plan 旧事故）。 */
      || x === '--to-draft' || x === '--usage' || x === '--guide') return true;
    if (SEAL_READ_ONLY_HOST[String(host)] && SEAL_PROBE[x]) return true;
  }
  return false;
}

function attach(host) {
  /* 2026-11-24 结构性防护（sweep-machine 逐名对齐那次红的防红）：
     宿主名必须先登在 `tenonrail-sweep.HOSTS` 表里。未登记的 attach 直接跳过并留痕——
     不允许「挂上了但表里没有」这种半截状态（红过的原样：seal-machine 挂了 attach、HOSTS 没补）。
     判据仍在 `regression/local/sweep-machine.cjs`（集合相等才算绿），这里补运行时闸。 */
  if (!Object.prototype.hasOwnProperty.call(sweep.HOSTS || {}, String(host))) {
    try { process.stderr.write('[sweep] 未登记宿主，跳过清扫：' + String(host) + '\n'); } catch (eW) { /* 留痕失败不挡宿主 */ }
    return;
  }
  try {
    if (process.env.TENONRAIL_SWEEP_OFF === '1') return;
    if (isProbeArgv(undefined, host)) return;
    /* 发版入口的非-daemon 调用全是秒退路径（拒绝／--status／--daemon-check）：
       挂清扫机会在退出时跑 git，在 spawnSync 里卡住，把「5 秒 exit=3」自检拖成假红。
       真发版只在 TENONRAIL_DEPLOY_DAEMON=1 的子进程里跑，那里才挂。 */
    if (host === 'deploy' && process.env.TENONRAIL_DEPLOY_DAEMON !== '1') return;
    const root = sweep.ROOT;
    const pid = process.pid;
    const light = { gitMs: 1500 };
    sweep.begin(root, host, pid, light);
    let done = false;
    function finish() {
      if (done) return;
      done = true;
      try { sweep.end(root, pid, light); } catch (e) { /* 清扫失败不挡宿主 */ }
    }
    process.on('exit', finish);
    ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(function (sig) {
      try {
        process.on(sig, function () {
          finish();
          process.exit(130);
        });
      } catch (e) { /* 这台系统没有该信号 */ }
    });
  } catch (e) { /* 折照失败不挡宿主 */ }
}

module.exports = { attach: attach, isProbeArgv: isProbeArgv };
