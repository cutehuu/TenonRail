'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/echo json_encode/（十件收口后不得回裸写）；防：!/http_response_code/（除二进制代理外状态走 helper） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const successKeys = require('../../scripts/tenonrail-api-success-keys.cjs');
const FILES = [
  'api/asset-manifest.php',
  'api/logout.php',
  'api/native-ota-manifest.php',
  'api/release-promote.php',
  'api/release-promote-progress.php',
  'api/report_listen.php',
  'api/vip-shelf.php',
  'api/cover-proxy.php',
  'api/skin-pack.php',
  'api/check-username.php'
];
const ENDPOINTS = ['api/logout.php', 'api/report_listen.php', 'api/vip-shelf.php', 'api/cover-proxy.php', 'api/check-username.php'];
const DYNAMIC = ['api/asset-manifest.php', 'api/native-ota-manifest.php', 'api/release-promote.php', 'api/release-promote-progress.php', 'api/skin-pack.php'];
const SESSION = ['api/logout.php', 'api/native-ota-manifest.php', 'api/release-promote.php', 'api/release-promote-progress.php', 'api/report_listen.php', 'api/vip-shelf.php'];
const UNIFIED = ['api/asset-manifest.php', 'api/cover-proxy.php', 'api/skin-pack.php', 'api/check-username.php'];
const BODY_COUNT = {
  'api/logout.php': 1,
  'api/report_listen.php': 2,
  'api/vip-shelf.php': 1,
  'api/cover-proxy.php': 1,
  'api/check-username.php': 4
};
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const dialects = srcs.map(function (s) { return dialect.dialectOf(s); });
  FILES.forEach(function (rel, i) {
    pass('D1-' + (i + 1) + ' ' + rel + ' 方言 tenonrail_api', dialects[i].family === 'tenonrail_api');
  });
  pass('D2 十件裸 echo 清零', srcs.every(function (s) { return s.indexOf('echo json_encode') < 0 && !/echo\s+json_encode\s*\(/.test(s); }));
  pass('D3 十件 helper 出口在', srcs.every(function (s) { return /tenonrail_api_(?:ok|json|error)\s*\(/.test(s); }));
  pass('D4 键/状态原样', srcs[0].indexOf('tenonrail_api_json($out') >= 0 && srcs[0].indexOf('? 400 : 200') >= 0
    && srcs[1].indexOf('tenonrail_api_ok([') >= 0 && srcs[1].indexOf('退出成功') >= 0
    && srcs[2].indexOf('tenonrail_api_json($out') >= 0 && srcs[2].indexOf('? 404 : 200') >= 0
    && srcs[3].indexOf('$status = 500') >= 0 && srcs[3].indexOf("tenonrail_api_json($out, $status, null, 'no-store')") >= 0 && srcs[3].indexOf(", 403, null, 'no-store')") >= 0
    && srcs[4].indexOf("$prog['success'] = true") >= 0 && srcs[4].indexOf("tenonrail_api_json($prog, 200, null, 'no-store')") >= 0 && srcs[4].indexOf(", 403, null, 'no-store')") >= 0
    && srcs[5].split('tenonrail_api_ok([').length - 1 === 2 && srcs[5].indexOf("'access'") >= 0 && srcs[5].indexOf("'remaining_seconds'") >= 0 && srcs[5].indexOf("'video_remaining_seconds'") >= 0
    && srcs[5].indexOf("tenonrail_api_error('Method Not Allowed', 405, [], 'no-store')") >= 0 && srcs[5].indexOf("tenonrail_api_error('音频服务不可用', 500, [], 'no-store')") >= 0
    && srcs[6].indexOf('tenonrail_api_ok([') >= 0 && srcs[6].indexOf("'level'") >= 0 && srcs[6].indexOf("'promoter_pending'") >= 0 && srcs[6].indexOf('], 30)') >= 0
    && srcs[6].indexOf("tenonrail_api_error('未登录', 401)") >= 0 && srcs[6].indexOf("tenonrail_api_error('未找到用户', 404)") >= 0
    && srcs[7].indexOf("tenonrail_api_json(['ok' => false], 200, null, 'public, max-age=86400')") >= 0 && srcs[7].indexOf("tenonrail_api_json(['ok' => true, 'hex' => $hex], 200, null, 'public, max-age=86400')") >= 0
    && srcs[8].indexOf("tenonrail_api_json(['ok' => $ok, 'reason' => $reason, 'url' => $url], $status, null, 'no-store')") >= 0
    && srcs[9].split('tenonrail_api_json([').length - 1 === 4 && srcs[9].split("'available' =>").length - 1 === 4);
  pass('D5 成功体 25/32/58 且五件体数不变', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    const live = successKeys.build(successKeys.scan(), successKeys.clientFiles());
    function bodyCount(set, rel) {
      const e = set.endpoints.find(function (x) { return x.file === rel; });
      return e ? e.bodies.length : -1;
    }
    return j.counts.endpoints === 25 && j.counts.bodies === 32 && j.counts.keys === 58
      && live.counts.endpoints === 25 && live.counts.bodies === 32 && live.counts.keys === 58
      && ENDPOINTS.every(function (f) { return bodyCount(j, f) === BODY_COUNT[f] && bodyCount(live, f) === BODY_COUNT[f]; });
  })());
  pass('D6 动态行六条不变', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    const live = successKeys.build(successKeys.scan(), successKeys.clientFiles());
    const files = function (set) { return set.dynamic.map(function (x) { return x.file; }).sort(); };
    return files(j).length === 6 && files(live).length === 6 && DYNAMIC.concat(['api/moments.php']).every(function (f) { return files(live).indexOf(f) >= 0; });
  })());
  pass('D7 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch10b.cjs'),") >= 0);
  pass('D8 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/n2-route-batch10b.cjs') >= 0;
  })());
  pass('D9 会话件带 _json，统一件走 _boot', SESSION.every(function (f) { return read(f).indexOf('/_json.php') >= 0; })
    && UNIFIED.every(function (f) { return read(f).indexOf('/_boot.php') >= 0; }));
  pass('D10 状态码原样', srcs[0].indexOf('? 400 : 200') >= 0 && srcs[2].indexOf('? 404 : 200') >= 0
    && srcs[3].indexOf(", 403, null, 'no-store')") >= 0 && srcs[3].indexOf('$status = 500') >= 0
    && srcs[4].indexOf(", 403, null, 'no-store')") >= 0 && srcs[5].indexOf(", 405, [], 'no-store')") >= 0 && srcs[5].indexOf(", 500, [], 'no-store')") >= 0
    && srcs[6].indexOf(', 401)') >= 0 && srcs[6].indexOf(', 404)') >= 0);
  pass('L2 禁 十件回裸 echo', !/echo\s+json_encode\s*\(/.test(srcs.join('\n')));
  pass('L2 禁 九件回 http_response_code', FILES.filter(function (f) { return f !== 'api/cover-proxy.php'; }).every(function (f) { return !/http_response_code\s*\(/.test(read(f)); }));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch10b', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
