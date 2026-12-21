'use strict';
/**
 * 文档管家接缝（2026-11-26）：入库机退出时只读跑一次 tenonrail-docs-steward --check，
 * 把"docs 根滞留/未归档稿/无主副产物"报告给视野，不搬运、不改入库退出码。
 *
 * 边界（方案 §2.4 + 入库机手册 §6e）：归档主责在闭稿端正路，不在入库机。
 * 所以本钩只 attach --check，没有任何写动作；异常一律吞掉。
 * 提速（同 tenonrail-sweep-hook 的 isProbeArgv 教训）：纯探路命令不挂，
 * 否则每次 --status 都全盘扫 docs/wip，把秒级只读拖成慢命令。
 */

const PROBE = { '--status': 1, '--plan': 1, '--scan': 1, '--guide': 1, '--help': 1,
  '--self-check': 1, '--surface': 1, '--report': 1, '--check': 1 };
const WRITE_HINT = { '--apply': 1, '--text': 1, '--close-work': 1, '--intent': 1, '--file': 1 };

function isReportExit(argv) {
  const a = argv || process.argv.slice(2);
  if (!a.length) return false;           /* 无参不入库，不挂 */
  for (let i = 0; i < a.length; i++) {
    if (WRITE_HINT[a[i]]) return true;   /* 真入库动作才报告 */
  }
  for (let i = 0; i < a.length; i++) {
    if (PROBE[a[i]]) return false;       /* 纯探路不挂 */
  }
  return false;
}

function attach(host) {
  if (String(host) !== 'seal-machine' && String(host) !== 'seal-commit') return;
  if (process.env.TENONRAIL_STEWARD_OFF === '1') return;
  if (!isReportExit()) return;
  let done = false;
  function report() {
    if (done) return;
    done = true;
    try {
      const cp = require('child_process');
      const path = require('path');
      const root = path.resolve(__dirname, '..', '..');
      const r = cp.spawnSync(process.execPath,
        [path.join(root, 'scripts', 'tenonrail-docs-steward.cjs'), '--check'],
        { cwd: root, encoding: 'utf8', timeout: 4000, windowsHide: true });
      if (r && r.stdout && r.stdout.trim()) {
        process.stderr.write('[文档管家·只读] ' + r.stdout.trim().split(/\r?\n/)[0] + '\n');
      }
      /* 2026-12-05：入库机退出同时报本机临时根（.worktrees/_e-root/_ximu-seed…），
         让「入库一遍 = 文档 + 临时根 + 清扫」三面都在视野里。只读，不改退出码。 */
      const r2 = cp.spawnSync(process.execPath,
        [path.join(root, 'scripts', 'tenonrail-ephemeral-roots.cjs'), '--check'],
        { cwd: root, encoding: 'utf8', timeout: 4000, windowsHide: true });
      if (r2 && r2.stdout && r2.stdout.trim()) {
        process.stderr.write('[临时根] ' + r2.stdout.trim().split(/\r?\n/)[0] + '\n');
      }
    } catch (e) { /* 报告失败绝不改变宿主退出码 */ }
  }
  process.on('exit', report);
  ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(function (sig) {
    try { process.on(sig, function () { report(); }); } catch (e) { /* 吞 */ }
  });
}

module.exports = { attach, isReportExit };
