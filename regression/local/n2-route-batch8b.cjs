'use strict';
/* 防：!/require_once __DIR__ . '/_session.php';/；防：!/require_once __DIR__ . '/_json.php';/；防：!/echo json_encode/；防：!/n2-route-batch8b\.cjs/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const BOOT = "require_once __DIR__ . '/_boot.php';";
const FILES = [
  'api/lyric-split.php',
  'api/promoter-applies.php',
  'api/promoter-apply-approve.php',
  'api/promoter-apply.php',
  'api/promoter-list.php',
  'api/promoter-mine.php',
  'api/promoter-payout.php'
];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const boots = srcs.map(function (s) { return dialect.dialectOf(s).boot; });
  FILES.forEach(function (rel, i) {
    pass('D1-' + (i + 1) + ' ' + rel + ' 统一引导', boots[i] === 'unified' && srcs[i].indexOf(BOOT) >= 0);
  });
  pass('L2 禁旧 session 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/_session\.php';/.test(s); }));
  pass('L2 禁旧 json 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/_json\.php';/.test(s); }));
  pass('D2 成功出口统一 tenonrail_api_ok', srcs.every(function (s) { return /tenonrail_api_ok\(/.test(s); }));
  pass('D3 推广入口仍在', srcs.every(function (s) { return /tenonrail_api_error\(/.test(s); }) && srcs[6].indexOf('amount') >= 0);
  pass('D4 裸 echo 清零', srcs.every(function (s) { return !/echo\s+json_encode\(/.test(s); }));
  pass('D5 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch8b.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch8b', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
