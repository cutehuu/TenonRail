'use strict';
/* 防：!/require_once __DIR__ . '/_session.php';/；防：!/require_once __DIR__ . '/../_session.php';/；防：!/require_once __DIR__ . '/_json.php';/；防：!/require_once __DIR__ . '/../_json.php';/；防：!/echo json_encode/；防：!/n2-route-batch8\.cjs/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const BOOT_ROOT = "require_once __DIR__ . '/_boot.php';";
const BOOT_UP = "require_once __DIR__ . '/../_boot.php';";
const ROOT_BOOT = ['api/app-users.php', 'api/change-email.php', 'api/change-phone.php', 'api/delete-account.php', 'api/list-invitees.php', 'api/list-my-redemption-codes.php'];
const FILES = [
  'api/app-users.php',
  'api/change-email.php',
  'api/change-phone.php',
  'api/delete-account.php',
  'api/follow-read/probe.php',
  'api/list-invitees.php',
  'api/list-my-redemption-codes.php'
];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const boots = srcs.map(function (s) { return dialect.dialectOf(s).boot; });
  FILES.forEach(function (rel, i) {
    const boot = ROOT_BOOT.indexOf(rel) >= 0 ? BOOT_ROOT : BOOT_UP;
    pass('D1-' + (i + 1) + ' ' + rel + ' 统一引导', boots[i] === 'unified' && srcs[i].indexOf(boot) >= 0);
  });
  pass('L2 禁旧 session 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_session\.php';/.test(s) && !/require_once __DIR__ \. '\/_session\.php';/.test(s); }));
  pass('L2 禁旧 json 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_json\.php';/.test(s) && !/require_once __DIR__ \. '\/_json\.php';/.test(s); }));
  pass('D2 成功出口统一 tenonrail_api_ok', srcs.every(function (s) { return /tenonrail_api_ok\(/.test(s); }));
  pass('D3 账号入口仍在', srcs.every(function (s) { return /tenonrail_api_error\(/.test(s); }) && srcs.slice(1, 3).every(function (s) { return /tenonrail_rate_limit/.test(s); }));
  pass('D4 裸 echo 清零', srcs.every(function (s) { return !/echo\s+json_encode\(/.test(s); }));
  pass('D5 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch8.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch8', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
