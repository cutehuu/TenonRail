'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/tenonrail_api_ok/（redemption/log-user/get-messages/send-message 未裁定前不得静默收口） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const successKeys = require('../../scripts/tenonrail-api-success-keys.cjs');
const GOLD = {
  'api/get-doc-export.php': [['success', 'yiwen', 'zhushi', 'jianjie', 'jianxi', 'shangxi', 'yinduiyi']],
  'api/get-profile.php': [['success', 'data']],
  'api/get-title-suggestions.php': [['status', 'results'], ['status', 'results']],
  'api/hot-keywords.php': [['status', 'keywords']],
  'api/update-profile.php': [['success']],
  'api/upload_moment_image.php': [['success', 'imageUrl', 'fileName']],
  'api/work-statistics.php': [['success']],
  'api/user-behavior-dates.php': [['ok', 'dates']],
  'api/user-behavior-log.php': [['ok', 'date', 'html']],
  'api/user-ranking.php': [['ok', 'type', 'range', 'items'], ['ok', 'type', 'range', 'items']],
  'api/user-stats.php': [
    ['ok', 'range', 'listening_seconds', 'online_seconds', 'rank', 'online_rank', 'total_users', 'stat_from'],
    ['ok', 'range', 'listening_seconds', 'online_seconds', 'rank', 'online_rank', 'total_users', 'stat_from']
  ]
};
const PENDING = ['api/redemption-code.php', 'api/log-user-event.php', 'api/get-messages.php', 'api/send-message.php'];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const live = successKeys.build(successKeys.scan(), successKeys.clientFiles());
  function bodyKeys(set, rel) {
    const e = set.endpoints.find(function (x) { return x.file === rel; });
    return e ? e.bodies.map(function (b) { return b.keys; }) : null;
  }
  pass('D1 成功体 25/32/58', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    return j.counts.endpoints === 25 && j.counts.bodies === 32 && j.counts.keys === 58
      && live.counts.endpoints === 25 && live.counts.bodies === 32 && live.counts.keys === 58;
  })());
  Object.keys(GOLD).forEach(function (rel, i) {
    const got = bodyKeys(live, rel);
    pass('D2-' + (i + 1) + ' ' + rel + ' 金路径体/键冻结', JSON.stringify(got) === JSON.stringify(GOLD[rel]));
  });
  const log = read('api/log-user-event.php');
  pass('D3 log-user-event 后置链冻结', log.indexOf("echo json_encode(['success' => true]);") >= 0
    && log.indexOf('fastcgi_finish_request') >= 0);
  const msg = read('api/get-messages.php');
  pass('D4 get-messages 大响应链冻结', msg.indexOf('Content-Length') >= 0 && msg.indexOf('ob_end_clean') >= 0 && msg.indexOf('$jsonOutput') >= 0);
  const send = read('api/send-message.php');
  pass('D5 send-message 通知/不终止冻结', send.indexOf('fastcgi_finish_request') >= 0
    && send.indexOf('tenonrail_message_ws_notify_new') >= 0 && send.indexOf('$receiverUnread = 1') >= 0);
  const redeem = read('api/redemption-code.php');
  pass('D6 redemption-code 待裁定冻结', redeem.indexOf("echo json_encode(['status' => 'success'") >= 0 && redeem.indexOf('tenonrail_api_ok') < 0);
  pass('D7 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/n2-route-batch10e.cjs') >= 0;
  })());
  pass('D8 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch10e.cjs'),") >= 0);
  pass('L2 禁 redemption-code 未裁定收口', !/tenonrail_api_ok\s*\(/.test(redeem));
  pass('L2 禁 log-user-event 未裁定收口', !/tenonrail_api_ok\s*\(/.test(log));
  pass('L2 禁 get-messages 未裁定收口', !/tenonrail_api_ok\s*\(/.test(msg));
  pass('L2 禁 send-message 未裁定收口', !/tenonrail_api_ok\s*\(/.test(send));
  const upl = read('api/upload_moment_image.php');
  const hotManifest = read('regression/manifests/web-hotfiles.cjs');
  const deploySrc = read('scripts/deploy-native-app-server.cjs');
  pass('M1 落盘后置校验在位（$storedBytes = is_file($filePath) ? filesize($filePath) : false; 与 图片未落盘 同件）',
    upl.indexOf('$storedBytes = is_file($filePath) ? filesize($filePath) : false;') >= 0
    && upl.indexOf("throw new Exception('图片未落盘：' . $fileName);") >= 0);
  pass('M2 禁删校验的回退形（imagedestroy($newImage); 之后直接接返回成功信息）',
    !/imagedestroy\(\$newImage\);\s*\n+\s*\/\/ 返回成功信息/.test(upl));
  pass('M3 成功体行锚与块 1 同笔（regression/domains/api-success-keys.json 由 134 变 140、基线与实扫同值）', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    const be = j.endpoints.find(function (x) { return x.file === 'api/upload_moment_image.php'; });
    const le = live.endpoints.find(function (x) { return x.file === 'api/upload_moment_image.php'; });
    return !!be && be.bodies.length === 1 && be.bodies[0].line === 140
      && !!le && le.bodies.length === 1 && le.bodies[0].line === 140;
  })());
  /* 防：!/两份名单少一份就整把落不下/（§4.2-575：改到的 api PHP 须同时在 DEPLOY_FILES 与 web-hotfiles 两份名单里，133 轮整把撤回就是缺这一格） */
  pass('M4 两份名单同笔（DEPLOY_FILES 与 web-hotfiles 都含 api/upload_moment_image.php）',
    deploySrc.indexOf("'api/upload_moment_image.php',") >= 0 && hotManifest.indexOf("'api/upload_moment_image.php',") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch10e', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
