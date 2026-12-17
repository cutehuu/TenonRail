'use strict';
/**
 * 文件删除的“瞬时锁”重试（2026-11-12）
 *
 * 现场：publish_ota 在 `unlink app/mobile/native/<上版>.zip` 上抛 EPERM，
 * 整条发版链当场停住；而**几秒后同一个文件删得掉**。
 * 原因是 Windows 上的句柄：杀毒扫描、资源管理器预览、编辑器索引都会短暂占住文件。
 * 这不是“权限不对”，也不是“文件坏了”——它只是「这一刻不行」。
 *
 * 区分这两者的价值：权限错要人去看 ACL，句柄占用只要等 1 秒。
 * 把前者报成后者（或反过来）都会让人往错的方向查。
 *
 * 传 `label` 进来是为了报错时能点名到具体文件，而不是一句 EPERM。
 */

const fs = require('fs');

function sleepMs(ms) {
  /* 同步等待：这些调用都在单线程发版流程里，不需要异步化 */
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch (e) {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* 退化自旋（极短） */ }
  }
}

/**
 * @param {string} full 绝对路径
 * @param {object} [opts] { rel, attempts=6, stepMs=120, allowMissing=true }
 * @returns {boolean} 删掉了返回 true；文件本来不存在且 allowMissing 时也返回 true
 */
function unlinkRetry(full, opts) {
  const o = opts || {};
  const rel = o.rel || full;
  const attempts = Number(o.attempts || 6);
  const stepMs = Number(o.stepMs || 120);
  const allowMissing = o.allowMissing !== false;

  for (let i = 0; i < attempts; i += 1) {
    try {
      fs.unlinkSync(full);
      return true;
    } catch (e) {
      if (e && e.code === 'ENOENT') {
        if (allowMissing) return true;
        /* 调用方明确要求「必须存在」：不存在就不是成功，但也不该报成「删不掉」 */
        const err = new Error('删不掉 ' + rel + '：文件本来就不存在（调用方要求必须存在）');
        err.code = 'ENOENT';
        throw err;
      }
      /* EPERM / EBUSY / EACCES on Windows 绝大多数是句柄未释放；EISDIR 之类不该重试 */
      const retriable = e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES');
      if (!retriable || i === attempts - 1) {
        const why = retriable
          ? '文件被别的进程占着（杀毒扫描 / 资源管理器预览 / 编辑器索引），等几秒或关掉占用再重跑'
          : '不是句柄占用，是真错误';
        const err = new Error('删不掉 ' + rel + '：' + (e && e.code ? e.code : e) + ' —— ' + why);
        err.code = e && e.code;
        err.cause = e;
        throw err;
      }
      sleepMs(stepMs * (i + 1));
    }
  }
  return false;
}

module.exports = { unlinkRetry: unlinkRetry, sleepMs: sleepMs };
