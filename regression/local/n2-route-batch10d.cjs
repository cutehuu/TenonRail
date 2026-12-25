'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/tenonrail_api_json\(\$out, empty\(\$out\['success'\]\) \? 404 : 200\);/（native 回无 cache 旧调）；防：!/tenonrail_api_json\(\['ok' => \$ok, 'reason' => \$reason, 'url' => \$url\], \$status\);/（skin 回无 cache 旧调）；防：!/private, no-cache/（六件不得回默认头） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const FILES = [
  'api/cover-proxy.php',
  'api/native-ota-manifest.php',
  'api/release-promote.php',
  'api/release-promote-progress.php',
  'api/report_listen.php',
  'api/skin-pack.php'
];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const json = read('api/_json.php');
  pass('D1 helper 默认语义不变', json.indexOf('function tenonrail_api_json(array $payload, int $code = 200, ?int $cacheTtl = null, ?string $cacheControl = null): void') >= 0
    && json.indexOf('tenonrail_api_json_ex($payload, $code, $cacheTtl, $cacheControl, null);') >= 0
    && json.indexOf("header('Cache-Control: private, no-cache, max-age=0, must-revalidate');") >= 0);
  pass('D2 ok/error 可选 cacheControl', json.indexOf('function tenonrail_api_ok(array $data = [], ?int $cacheTtl = null, ?string $cacheControl = null): void') >= 0
    && json.indexOf('function tenonrail_api_error(string $message, int $code = 400, array $extra = [], ?string $cacheControl = null): void') >= 0
    && json.indexOf('$code, null, $cacheControl);') >= 0
    && json.indexOf('200, $cacheTtl, $cacheControl);') >= 0);
  pass('D3 cover hex 两支 86400', srcs[0].split("'public, max-age=86400'").length - 1 === 2
    && srcs[0].indexOf("tenonrail_api_json(['ok' => false], 200, null, 'public, max-age=86400')") >= 0
    && srcs[0].indexOf("tenonrail_api_json(['ok' => true, 'hex' => $hex], 200, null, 'public, max-age=86400')") >= 0);
  pass('D4 native no-store 回正', srcs[1].indexOf("tenonrail_api_json($out, empty($out['success']) ? 404 : 200, null, 'private, no-store, max-age=0, must-revalidate')") >= 0);
  pass('D5 release 三出口 no-store', srcs[2].indexOf("], 200, null, 'no-store')") >= 0
    && srcs[2].indexOf("], 403, null, 'no-store')") >= 0
    && srcs[2].indexOf("tenonrail_api_json($out, $status, null, 'no-store')") >= 0);
  pass('D6 progress 两出口 no-store', srcs[3].indexOf("], 403, null, 'no-store')") >= 0
    && srcs[3].indexOf("tenonrail_api_json($prog, 200, null, 'no-store')") >= 0);
  pass('D7 report 错/成 no-store', srcs[4].indexOf("tenonrail_api_error('Method Not Allowed', 405, [], 'no-store')") >= 0
    && srcs[4].indexOf("tenonrail_api_error('音频服务不可用', 500, [], 'no-store')") >= 0
    && srcs[4].split("], null, 'no-store');").length - 1 === 2);
  pass('D8 skin no-store', srcs[5].indexOf("tenonrail_api_json(['ok' => $ok, 'reason' => $reason, 'url' => $url], $status, null, 'no-store')") >= 0);
  pass('D9 旧无 cache 调用清零', srcs[1].indexOf("tenonrail_api_json($out, empty($out['success']) ? 404 : 200);") < 0
    && srcs[2].indexOf('tenonrail_api_json($out, $status);') < 0
    && srcs[3].indexOf('tenonrail_api_json($prog);') < 0
    && srcs[5].indexOf("tenonrail_api_json(['ok' => $ok, 'reason' => $reason, 'url' => $url], $status);") < 0);
  pass('D10 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/n2-route-batch10d.cjs') >= 0;
  })());
  pass('D11 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch10d.cjs'),") >= 0);
  pass('L2 禁 native 回无 cache 旧调', !/tenonrail_api_json\(\$out, empty\(\$out\['success'\]\) \? 404 : 200\);/.test(srcs[1]));
  pass('L2 禁 skin 回无 cache 旧调', !/tenonrail_api_json\(\['ok' => \$ok, 'reason' => \$reason, 'url' => \$url\], \$status\);/.test(srcs[5]));
  pass('L2 禁 六件回默认 private/no-cache', FILES.every(function (f) { return read(f).indexOf("'private, no-cache") < 0; }));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch10d', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
