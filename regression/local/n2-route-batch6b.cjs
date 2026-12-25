'use strict';
/* 防：!/_boot\.php/；防：!/_session\.php/；防：!/_json\.php/；防：!/n2-route-batch6b\.cjs/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const BOOT = "require_once __DIR__ . '/../_boot.php';";
const FILES = [
  'api/content/catalog.php',
  'api/content/search.php',
  'api/content/works.php',
  'api/content/catalog-index.php',
  'api/content/categories.php',
  'api/content/category_counts.php',
  'api/content/feed.php',
  'api/content/health.php',
  'api/content/work.php'
];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const boots = srcs.map(function (s) { return dialect.dialectOf(s).boot; });
  const fams = srcs.map(function (s) { return dialect.dialectOf(s).family; });
  FILES.forEach(function (rel, i) {
    pass('C1-' + (i + 1) + ' ' + rel + ' 统一引导', boots[i] === 'unified' && srcs[i].indexOf(BOOT) >= 0);
  });
  pass('L2 禁旧 session 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_session\.php';/.test(s); }));
  pass('L2 禁旧 json 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_json\.php';/.test(s); }));
  pass('C2 方言仍 tenonrail_api', fams.every(function (f) { return f === 'tenonrail_api'; }));
  pass('C3 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch6b.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch6b', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
