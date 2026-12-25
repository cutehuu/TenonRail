'use strict';
/* 防：!/require_once __DIR__ . '/_session.php';/；防：!/require_once __DIR__ . '/../_session.php';/；防：!/require_once __DIR__ . '/_json.php';/；防：!/require_once __DIR__ . '/../_json.php';/；防：!/n2-route-batch7\.cjs/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const BOOT_ROOT = "require_once __DIR__ . '/_boot.php';";
const BOOT_UP = "require_once __DIR__ . '/../_boot.php';";
const ROOT_BOOT = ['api/app-state.php', 'api/work-like.php', 'api/work-like-get.php', 'api/login.php'];
const FILES = [
  'api/app-state.php',
  'api/random/pick.php',
  'api/random/pool.php',
  'api/square/applies.php',
  'api/square/apply.php',
  'api/square/mine.php',
  'api/square/review.php',
  'api/work-like.php',
  'api/work-like-get.php',
  'api/login.php'
];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const boots = srcs.map(function (s) { return dialect.dialectOf(s).boot; });
  const fams = srcs.map(function (s) { return dialect.dialectOf(s).family; });
  FILES.forEach(function (rel, i) {
    const boot = ROOT_BOOT.indexOf(rel) >= 0 ? BOOT_ROOT : BOOT_UP;
    pass('D1-' + (i + 1) + ' ' + rel + ' 统一引导', boots[i] === 'unified' && srcs[i].indexOf(boot) >= 0);
  });
  pass('L2 禁旧 session 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_session\.php';/.test(s) && !/require_once __DIR__ \. '\/_session\.php';/.test(s); }));
  pass('L2 禁旧 json 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_json\.php';/.test(s) && !/require_once __DIR__ \. '\/_json\.php';/.test(s); }));
  pass('D2 方言仍 tenonrail_api', fams.every(function (f) { return f === 'tenonrail_api'; }));
  pass('D3 敏感入口仍在', srcs[9].indexOf('tenonrail_api_error') >= 0 && srcs[9].indexOf('tenonrail_rate_limit') >= 0);
  pass('D4 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch7.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch7', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
