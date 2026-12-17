'use strict';
// 2026-11-11 已登记退役。历史反证原件在 Git 提交 88a2c788e3f7596e0bb752ac5cf3ed0b5a10ff19。
// 留档件只自证退役与后继。显式运行仍以 7 退出，不重跑过时的生产操作。
const book = require('./_counterproof-ledger.json');
const file = require('node:path').basename(__filename);
const assert = require('node:assert/strict');
assert.ok(book.archived.some(row=>row.file===file && row.why) && !book.active.some(row=>row.file===file));
assert.ok(require('node:fs').existsSync(require('node:path').resolve(__dirname,'../../local/ota-oss.cjs')));
if (require.main === module) {
  console.error('[BLOCKED] 这份反证已退役。可查历史原件，现行证据使用 ota-oss 点名回归。');
  process.exitCode = 7;
}
