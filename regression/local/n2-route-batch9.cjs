'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/echo\s+json_encode\s*\(/；防：!/['"]success['"]\s*=>\s*true/；防：!/echo json_encode/；防：!/'success' => true/；防：!/anchor: 'api\/get-conversations\.php:138',/；防：!/n2-route-batch9\.cjs/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const FILES = [
  'api/block-user.php',
  'api/change_password.php',
  'api/get-comment-notifications.php',
  'api/get-conversations.php',
  'api/get-doc-export.php',
  'api/get-like-notifications.php',
  'api/get-messages.php',
  'api/get-moment-detail.php'
];
const CONVERGED = [
  'api/block-user.php',
  'api/change_password.php',
  'api/get-comment-notifications.php',
  'api/get-conversations.php',
  'api/get-like-notifications.php',
  'api/get-moment-detail.php'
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
  pass('D2 六件混用收 tenonrail_api', CONVERGED.every(function (f) { return dialects[FILES.indexOf(f)].family === 'tenonrail_api'; }));
  pass('D3 六件裸 echo 清零', CONVERGED.every(function (f) { const s = read(f); return s.indexOf('echo json_encode') < 0 && !/echo\s+json_encode\s*\(/.test(s); }));
  pass('D4 六件成功体直写 success 清零', CONVERGED.every(function (f) { const s = read(f); return s.indexOf("'success' => true") < 0 && !/['"]success['"]\s*=>\s*true/.test(s); }));
  pass('D5 no-patch：get-doc-export 金路径 7 键仍在', srcs[4].indexOf("'success' => true") >= 0 && srcs[4].indexOf("'yiwen'") >= 0 && srcs[4].indexOf("'yinduiyi'") >= 0 && srcs[4].indexOf('echo json_encode') >= 0);
  pass('D6 no-patch：get-messages 流式出口仍在', srcs[6].indexOf("header('Content-Length: ' . strlen($jsonOutput));") >= 0 && srcs[6].indexOf('fastcgi_finish_request') >= 0 && srcs[6].indexOf("'messages' => $messages") >= 0);
  pass('D7 会话成功体键不变', srcs[3].indexOf("tenonrail_api_json(['conversations' => $conversations]);") >= 0);
  pass('D8 成功键金路径 25/32/58', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    const bodies = j.endpoints.reduce(function (n, e) { return n + e.bodies.length; }, 0);
    const keys = {};
    j.endpoints.forEach(function (e) { e.bodies.forEach(function (b) { b.keys.forEach(function (k) { keys[k] = 1; }); }); });
    return j.endpoints.length === 25 && bodies === 32 && Object.keys(keys).length === 58;
  })());
  pass('D9 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch9.cjs'),") >= 0);
  pass('D10 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/n2-route-batch9.cjs') >= 0;
  })());
  pass('D11 helper 出口仍在', CONVERGED.every(function (f) { return /tenonrail_api_(?:ok|json)\(/.test(read(f)); }));
  pass('D12 五件 tenonrail_api_ok 出口', ['api/block-user.php', 'api/change_password.php', 'api/get-comment-notifications.php', 'api/get-like-notifications.php', 'api/get-moment-detail.php'].every(function (f) { return read(f).indexOf('tenonrail_api_ok') >= 0; }));
  pass('D13 会话双出口', srcs[3].indexOf('tenonrail_api_json') >= 0 && srcs[3].indexOf('tenonrail_api_error') >= 0);
  pass('D14 动态锚不回旧 echo', read('scripts/tenonrail-api-dynamic-keys.cjs').indexOf("anchor: 'api/get-conversations.php:138',") < 0);
  pass('L2 禁 会话成功体回裸 echo', !/echo\s+json_encode\(\['conversations'/.test(srcs[3]));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch9', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
