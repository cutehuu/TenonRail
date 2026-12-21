'use strict';
/**
 * 退出码词表（2026-11-23，主人令）：**只有真坏才用 1**。
 *
 * 以前所有非绿路径一律 `process.exit(1)`，于是「红灯（正常流程，等人修）」和
 * 「脚本自己崩了（真坏）」在调用方看起来一模一样——发版日志里 `node exited with code 1`
 * 既可能是「有一条断言红」，也可能是「工具内存炸了」。分不开就只能人肉翻日志。
 *
 * 现在的口径：
 *   0 OK              绿：这一跑的目的达成了
 *   2 USAGE           用法/参数错：命令敲错了，不是红也不是坏
 *   3 RED_NEEDS_SESSION 红：需按当前任务核验交接回执
 *   4 RED_DELIVERY_TIMEOUT 红：喊了人但等不到「绿＋防红」的交付（超时）
 *   5 RED_AUTOFIX_FAILED   红：机器自修失败/自修后仍红
 *   6 INTERRUPTED     被打断（换 HEAD、人工停、沙箱杀），不是失败
 *   7 BLOCKED         被制度挡住（例如撤单缺防红判据），不是坏
 *   1 BROKEN          真坏：未捕获异常、环境缺失、工具自身崩
 *
 * 任何工具在退出前都该打一行 `[exit] code=… type=… 说明=…`，让人不看码也知道是什么。
 */
const CODES = {
  OK: 0,
  BROKEN: 1,
  USAGE: 2,
  RED_NEEDS_SESSION: 3,
  RED_DELIVERY_TIMEOUT: 4,
  RED_AUTOFIX_FAILED: 5,
  INTERRUPTED: 6,
  BLOCKED: 7,
};

const TYPES = {
  0: { type: 'OK', text: '绿：目的达成' },
  1: { type: 'BROKEN', text: '真坏：未捕获异常/环境缺失/工具自身崩' },
  2: { type: 'USAGE', text: '用法或参数错（不是红，也不是坏）' },
  3: { type: 'RED_NEEDS_SESSION', text: '本轮未完成，接手状态以原任务的进化回执为准' },
  4: { type: 'RED_DELIVERY_TIMEOUT', text: '喊了人但等不到「绿＋防红」的交付（超时）' },
  5: { type: 'RED_AUTOFIX_FAILED', text: '机器自修失败，或自修完仍红' },
  6: { type: 'INTERRUPTED', text: '被打断（换 HEAD／人工停／沙箱杀），不是失败' },
  7: { type: 'BLOCKED', text: '被制度挡住（如撤单缺防红判据），不是坏' },
};

function describe(code) {
  return Object.assign({ code: code }, TYPES[code] || { type: 'UNKNOWN', text: '未登记的退出码' });
}

/** 打一行带类型的退出说明，返回该码（方便 `process.exit(exit.emit(X))`）。 */
function emit(code, detail) {
  const d = describe(code);
  console.log('[exit] code=' + code + ' type=' + d.type + ' 说明=' + d.text + (detail ? '｜' + detail : ''));
  return code;
}

// 子进程或远端命令未给出有效退出码时不能签绿。大于 255 的错误码也不能截断为 0。
function childExit(code,signal,error) {
  if (error || signal || !Number.isSafeInteger(code) || code<0 || code>255) return 1;
  return code;
}
if (require.main===module && process.argv.indexOf('--self-check')>=0) {
  const assert=require('node:assert/strict');
  for (const code of [null,undefined,NaN,'0',-1,256,1.5]) assert.equal(childExit(code),1);
  assert.equal(childExit(0,'SIGTERM'),1);
  assert.equal(childExit(0,null,new Error('spawn')),1);
  for (const code of [0,1,2,3,7,255]) assert.equal(childExit(code),code);
  console.log('[OK] child exit boundary');
}

module.exports = { childExit, CODES: CODES, describe: describe, emit: emit };
