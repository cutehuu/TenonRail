'use strict';
/**
 * 同步上下文中跑若干子进程（入库 verify 等多 cmd 组用）。
 *
 * 历史与实测（2026-11-25，本轮链被它连停三次，每次 5–10 分钟白等）：
 *   ① 初版：worker_threads + 主线程 `Atomics.wait` 等计数，worker 用 postMessage 回结果。
 *      主线程一进同步等待，消息事件永远派发不了 ⇒ 计数永不加 ⇒ 每条都报「parallel verify 超时」。
 *   ② 改成 worker 写结果文件 + 自己 `Atomics.add` 计数：`node --check` 这类秒回任务通了，
 *      但**会再起子进程的任务**在 worker 里照样挂死（实测 `regression/run.cjs local --only=…`
 *      在 worker 里跑满 600s 仍是超时；同一条命令在主线程 spawnSync 里 1.1s 回）。
 *   ③ 结论：这条路径的并行度不值这个风险。改成**顺序执行**：每条一个 spawnSync，
 *      共享总预算（timeoutMs），超预算的后续任务直接记红；stdin 一律 ignore（管道 stdin 永不关闭，
 *      任何等 stdin 的子进程都会挂死）。名字与签名不变，调用方不用改。
 */
const { spawnSync } = require('child_process');

/**
 * @param {Array<{execPath?:string, argv:string[], opts?:object, tag?:string}>} tasks
 * @param {{max?:number, timeoutMs?:number}} opts  max 参数保留兼容（顺序执行不再并行）
 * @returns {Array<{idx:number, status:number, stdout:string, stderr:string, tag:string}>}
 */
function spawnSyncParallel(tasks, opts) {
  const list = tasks || [];
  if (!list.length) return [];
  const totalMs = Math.max(Number((opts && opts.timeoutMs) || 600000) || 600000, 1000);
  const deadline = Date.now() + totalMs;
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const t = list[i] || {};
    const tag = t.tag || String(i);
    const remain = deadline - Date.now();
    if (remain <= 0) {
      out.push({ idx: i, status: 1, stdout: '', stderr: 'verify 预算用尽（前序任务超时）', tag: tag });
      continue;
    }
    let r;
    try {
      r = spawnSync(t.execPath || process.execPath, t.argv, Object.assign(
        { stdio: ['ignore', 'pipe', 'pipe'] },
        t.opts || {},
        { timeout: remain, maxBuffer: 16 * 1024 * 1024 }
      ));
    } catch (e) {
      out.push({ idx: i, status: 1, stdout: '', stderr: String((e && e.message) || e), tag: tag });
      continue;
    }
    const killed = r.signal ? ('子进程超时被杀（' + r.signal + '）') : '';
    out.push({
      idx: i,
      status: r.status == null ? 1 : r.status,
      stdout: String(r.stdout || ''),
      stderr: String(r.stderr || '') || killed,
      tag: tag,
    });
  }
  return out;
}

module.exports = { spawnSyncParallel: spawnSyncParallel };
