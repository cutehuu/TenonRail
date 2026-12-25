'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/echo json_encode/（upload_avatar 收口件不得回裸写）；防：!/http_response_code/（upload_avatar 状态走 helper） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const FILES = [
  'api/update-profile.php',
  'api/upload_avatar.php',
  'api/upload_moment_image.php',
  'api/user-behavior-dates.php',
  'api/user-behavior-log.php',
  'api/user-ranking.php',
  'api/user-stats.php',
  'api/work-statistics.php'
];
const NO_PATCH = [
  'api/update-profile.php',
  'api/upload_moment_image.php',
  'api/user-behavior-dates.php',
  'api/user-behavior-log.php',
  'api/user-ranking.php',
  'api/user-stats.php',
  'api/work-statistics.php'
];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const dialects = srcs.map(function (s) { return dialect.dialectOf(s); });
  FILES.forEach(function (rel, i) {
    pass('D1-' + (i + 1) + ' ' + rel + ' 乙项目引导', dialects[i].boot === 'chazuo' && srcs[i].indexOf('tenonrail_chazuo_api_boot.php') >= 0);
  });
  pass('D2 upload_avatar 收 tenonrail_api', dialects[1].family === 'tenonrail_api');
  pass('D3 upload_avatar 裸 echo/http_response_code 清零', srcs[1].indexOf('echo json_encode') < 0 && srcs[1].indexOf('http_response_code') < 0);
  pass('D3b upload_avatar 落盘链仍在', srcs[1].indexOf('tenonrail_compress_avatar') >= 0 && srcs[1].indexOf('UPDATE users') >= 0 && srcs[1].indexOf("$_SESSION['avatar']") >= 0);
  pass('D4 upload_avatar 成功键不变', srcs[1].indexOf("'status' => 'success'") >= 0 && srcs[1].indexOf("'avatarUrl'") >= 0 && srcs[1].indexOf('tenonrail_api_json([') >= 0);
  pass('D5 七件金路径保持裸出口', NO_PATCH.every(function (f) { const s = read(f); return s.indexOf('echo json_encode') >= 0; }));
  pass('D6 七件成功键仍在', srcs[0].indexOf("'success' => true") >= 0 && srcs[2].indexOf("'imageUrl'") >= 0 && srcs[2].indexOf("'fileName'") >= 0 && srcs[3].indexOf("'dates'") >= 0 && srcs[4].indexOf("'date'") >= 0 && srcs[4].indexOf("'html'") >= 0 && srcs[5].indexOf("'items'") >= 0 && srcs[6].indexOf("'listening_seconds'") >= 0 && srcs[7].indexOf("'success' => true") >= 0);
  pass('D7 成功键金路径 25/32/58', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    const bodies = j.endpoints.reduce(function (n, e) { return n + e.bodies.length; }, 0);
    const keys = {};
    j.endpoints.forEach(function (e) { e.bodies.forEach(function (b) { b.keys.forEach(function (k) { keys[k] = 1; }); }); });
    return j.endpoints.length === 25 && bodies === 32 && Object.keys(keys).length === 58;
  })());
  pass('D8 上传状态码走 helper', srcs[1].indexOf("], 405)") >= 0 && srcs[1].indexOf("], 401)") >= 0);
  pass('D9 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch9d.cjs'),") >= 0);
  pass('D10 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/n2-route-batch9d.cjs') >= 0;
  })());
  pass('D11 七件无补丁族未变', NO_PATCH.every(function (f) { const d = dialect.dialectOf(read(f)); return d.family === '裸success' || d.family === '裸ok'; }));
  pass('L2 禁 upload_avatar 回裸 echo', !/echo\s+json_encode\s*\(/.test(srcs[1]));
  pass('L2 禁 upload_avatar 回 http_response_code', !/http_response_code\s*\(/.test(srcs[1]));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch9d', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
