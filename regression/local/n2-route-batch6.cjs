'use strict';
/* 防：!/_boot\.php/；防：!/_session\.php/；防：!/_json\.php/；防：!/n2-route-batch6\.cjs/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const BOOT = "require_once __DIR__ . '/../_boot.php';";
const FILES = [
  'api/library/playlist.php',
  'api/library/playlists.php',
  'api/library/progress.php',
  'api/follow/counts.php',
  'api/follow/toggle.php',
  'api/follow-read/audio.php',
  'api/follow-read/delete.php',
  'api/follow-read/has.php',
  'api/follow-read/list.php',
  'api/follow-read/upload.php'
];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const boots = srcs.map(function (s) { return dialect.dialectOf(s).boot; });
  FILES.forEach(function (rel, i) {
    pass('B1-' + (i + 1) + ' ' + rel + ' 统一引导', boots[i] === 'unified' && srcs[i].indexOf(BOOT) >= 0);
  });
  pass('L2 禁旧 session 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_session\.php';/.test(s); }));
  pass('L2 禁旧 json 引导', srcs.every(function (s) { return !/require_once __DIR__ \. '\/\.\.\/_json\.php';/.test(s); }));
  pass('B2 方言仍走 tenonrail_api', srcs.every(function (s) { return /tenonrail_api_(ok|error|json)\(/.test(s); }));
  pass('B3 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch6.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch6', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
