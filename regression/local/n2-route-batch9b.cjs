'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/echo json_encode/（五件收口件不得回裸写）；防：!/'success' => true/（五件收口件）；防：!/anchor: 'api\/get-unread-messages\.php:66',/；防：!/echo json_encode\(\['unread_count' => \$totalUnread\]\);/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const FILES = [
  'api/get-moment-likes.php',
  'api/get-notification-counts.php',
  'api/get-profile.php',
  'api/get-target-user-info.php',
  'api/get-title-suggestions.php',
  'api/get-unread-messages.php',
  'api/get-user-info.php',
  'api/hot-keywords.php'
];
const CONVERGED = [
  'api/get-moment-likes.php',
  'api/get-notification-counts.php',
  'api/get-target-user-info.php',
  'api/get-unread-messages.php',
  'api/get-user-info.php'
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
  pass('D4 五件成功体直写 success 清零', CONVERGED.every(function (f) { const s = read(f); return s.indexOf("'success' => true") < 0 && !/['"]success['"]\s*=>\s*true/.test(s); }));
  pass('D5 点赞/通知计数键仍在', srcs[0].indexOf("tenonrail_api_ok([") >= 0 && srcs[0].indexOf("'likes'") >= 0 && srcs[1].indexOf("'comment_count'") >= 0 && srcs[1].indexOf("'like_count'") >= 0);
  pass('D6 用户卡/主页卡信封键仍在', srcs[3].indexOf("tenonrail_api_json($response)") >= 0 && srcs[3].indexOf("'ok'") >= 0 && srcs[3].indexOf("'data'") >= 0 && srcs[6].indexOf("tenonrail_api_json($response)") >= 0 && srcs[6].indexOf("'ok'") >= 0 && srcs[6].indexOf("'username'") >= 0);
  pass('D7 未读成功体键不变', srcs[5].indexOf("tenonrail_api_json(['unread_count' => $totalUnread]);") >= 0 && srcs[5].indexOf("tenonrail_api_json(['success' => false, 'error' => '请先登录'], 401)") >= 0);
  pass('D8 no-patch 三件仍裸成功', srcs[2].indexOf("'success' => true") >= 0 && srcs[2].indexOf("'data'") >= 0 && srcs[2].indexOf('echo json_encode') >= 0 && srcs[4].indexOf("'status' => 'success'") >= 0 && srcs[4].indexOf("'results'") >= 0 && srcs[7].indexOf("'status' => 'success'") >= 0 && srcs[7].indexOf("'keywords'") >= 0);
  pass('D9 成功键金路径 25/32/58', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    const bodies = j.endpoints.reduce(function (n, e) { return n + e.bodies.length; }, 0);
    const keys = {};
    j.endpoints.forEach(function (e) { e.bodies.forEach(function (b) { b.keys.forEach(function (k) { keys[k] = 1; }); }); });
    return j.endpoints.length === 25 && bodies === 32 && Object.keys(keys).length === 58;
  })());
  pass('D10 动态锚随形态', read('scripts/tenonrail-api-dynamic-keys.cjs').indexOf("anchor: 'api/get-unread-messages.php:63',") >= 0 && read('scripts/tenonrail-api-dynamic-keys.cjs').indexOf("tenonrail_api_json(['unread_count' => $totalUnread]);") >= 0);
  pass('D11 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch9b.cjs'),") >= 0);
  pass('D12 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/n2-route-batch9b.cjs') >= 0;
  })());
  pass('D13 helper 出口仍在', CONVERGED.every(function (f) { return /tenonrail_api_(?:ok|json)\(/.test(read(f)); }));
  pass('D14 动态锚不回旧 echo', read('scripts/tenonrail-api-dynamic-keys.cjs').indexOf("anchor: 'api/get-unread-messages.php:66',") < 0);
  pass('L2 禁 未读成功体回裸 echo', srcs[5].indexOf("echo json_encode(['unread_count' => $totalUnread]);") < 0 && !/echo json_encode\(\['unread_count' => \$totalUnread\]\);/.test(srcs[5]));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch9b', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
