'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/echo json_encode/（五件收口件不得回裸写）；防：!/http_response_code/（五件收口件状态走 helper） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const FILES = [
  'api/log-user-event.php',
  'api/mark-all-comment-notifications-read.php',
  'api/mark-all-like-notifications-read.php',
  'api/mark-messages-read.php',
  'api/moment-replies.php',
  'api/moments/bootstrap.php',
  'api/query-conversation.php',
  'api/send-message.php'
];
const CONVERGED = [
  'api/mark-all-comment-notifications-read.php',
  'api/mark-all-like-notifications-read.php',
  'api/mark-messages-read.php',
  'api/moment-replies.php',
  'api/query-conversation.php'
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
  pass('D2 五件混用收 tenonrail_api', CONVERGED.every(function (f) { return dialects[FILES.indexOf(f)].family === 'tenonrail_api'; }));
  pass('D3 五件裸 echo 清零', CONVERGED.every(function (f) { const s = read(f); return s.indexOf('echo json_encode') < 0 && !/echo\s+json_encode\s*\(/.test(s); }));
  pass('D4 五件状态码不走裸 http_response_code', CONVERGED.every(function (f) { return read(f).indexOf('http_response_code') < 0; }));
  pass('D5 五件 helper 出口仍在', CONVERGED.every(function (f) { return /tenonrail_api_(?:ok|json)\(/.test(read(f)); }));
  pass('D6 标记/回复/查会话键仍在', srcs[1].indexOf("'rows_affected'") >= 0 && srcs[2].indexOf("'rows_affected'") >= 0 && srcs[3].indexOf("'marked_count'") >= 0 && srcs[4].indexOf("'replies'") >= 0 && srcs[6].indexOf("tenonrail_api_json([") >= 0 && srcs[6].indexOf("'conversation_id'") >= 0);
  pass('D7 no-patch log-user-event 后置链仍在', srcs[0].indexOf("echo json_encode(['success' => true]);") >= 0 && srcs[0].indexOf('fastcgi_finish_request') >= 0 && srcs[0].indexOf('tenonrail_discover_on_behavior') >= 0);
  pass('D8 no-patch send-message 后置链仍在', srcs[7].indexOf("'message' => '消息发送成功'") >= 0 && srcs[7].indexOf('fastcgi_finish_request') >= 0 && srcs[7].indexOf('tenonrail_message_ws_notify_new') >= 0 && srcs[7].indexOf("'send_failed'") >= 0);
  pass('D9 no-patch moments/bootstrap 纯引导', srcs[5].indexOf('tenonrail_api_') < 0 && srcs[5].indexOf('echo json_encode') < 0 && srcs[5].indexOf('tenonrail_chazuo_api_boot.php') >= 0 && srcs[5].indexOf('helpers.php') >= 0);
  pass('D10 成功键金路径 25/32/58', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    const bodies = j.endpoints.reduce(function (n, e) { return n + e.bodies.length; }, 0);
    const keys = {};
    j.endpoints.forEach(function (e) { e.bodies.forEach(function (b) { b.keys.forEach(function (k) { keys[k] = 1; }); }); });
    return j.endpoints.length === 25 && bodies === 32 && Object.keys(keys).length === 58;
  })());
  pass('D11 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch9c.cjs'),") >= 0);
  pass('D12 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/n2-route-batch9c.cjs') >= 0;
  })());
  pass('D13 会话 403 状态仍在 helper', srcs[6].indexOf("], 403)") >= 0 && srcs[6].indexOf("], 401)") >= 0 && srcs[6].indexOf("tenonrail_api_json(['success' => true, 'conversation_id' => $result['id']]);") >= 0);
  pass('L2 禁 五件回裸 echo', CONVERGED.every(function (f) { return !/echo\s+json_encode\s*\(/.test(read(f)); }));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch9c', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
