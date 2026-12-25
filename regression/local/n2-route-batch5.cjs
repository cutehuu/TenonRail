'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/_boot\.php/；防：!/_session\.php/；防：!/_json\.php/；防：!/n2-route-batch5\.cjs/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const BOOT = "require_once __DIR__ . '/../_boot.php';";
const FILES = [
  'api/library/comments.php',
  'api/library/favorites.php',
  'api/library/history.php',
  'api/library/home-author.php',
  'api/library/home-foryou.php',
  'api/library/home-guji.php',
  'api/library/home-heji.php',
  'api/library/home-ticai.php',
  'api/library/home-tingdan.php',
  'api/library/home-type.php'
];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const boots = srcs.map(function (s) { return dialect.dialectOf(s).boot; });
  const oldSession = srcs.filter(function (s) { return s.indexOf("require_once __DIR__ . '/../_session.php';") >= 0; }).length;
  const oldJson = srcs.filter(function (s) { return s.indexOf("require_once __DIR__ . '/../_json.php';") >= 0; }).length;
  pass('B1 十个接口全走统一引导', boots.length === FILES.length && boots.every(function (b) { return b === 'unified'; }));
  pass('B2 旧 session 直连已清', oldSession === 0);
  pass('B3 旧 json 直连已清', oldJson === 0);
  pass('B4 工具分旧/统一', dialect.dialectOf("require_once __DIR__ . '/../_session.php';").boot === 'session' && dialect.dialectOf(BOOT).boot === 'unified');
  const cfg = read('content/js/native/native-config.js');
  pass('B5 方言仍走 tenonrail_api', srcs.every(function (s) { return /tenonrail_api_(ok|error|json)\(/.test(s); }));
  pass('B7 产品读锚仍在', cfg.indexOf('if (!r.ok)') >= 0);
  pass('B6 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch5.cjs'),") >= 0);
  pass('L2 禁旧 session 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_session\.php';/.test(s); }));
  pass('L2 禁旧 json 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_json\.php';/.test(s); }));
  pass('L2 禁失败体改 200', srcs.every(function (s) { return s.indexOf('tenonrail_api_error(') >= 0 && !/http_response_code\(\s*200\s*\)/.test(s); }));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch5', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
