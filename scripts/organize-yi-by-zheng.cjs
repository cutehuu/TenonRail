/**
 * @deprecated 请用：node scripts/译文整理.cjs --work=道德经
 * 保留以免旧命令失效。
 */
'use strict';
if (!process.argv.slice(2).some((a) => a.startsWith('--work='))) {
  process.argv.splice(2, 0, '--work=道德经');
}
require('./译文整理.cjs');
