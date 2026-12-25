'use strict';
/* 防：!/tenonrail_api_json\(\['success' => false[^\n]*\], 200\);/（失败体不许再以 HTTP 200 送出）
   防：!/echo json_encode\(\[\s*'status' => 'error'/（兑换失败出口不许回到裸 echo）
   防：!/tenonrail_api_error\([^;\n]*,\s*200\b/（错误出口第二参不许写 200）
   防：!/(?:new\s+PDO|db_connect\.php)/（统一引导不许打开数据库） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

// 状态位：开刀当天只把 OPENED 从 false 翻成 true，下面每条断言一字不改。
const OPENED = true;

const BOOT = 'api/_boot.php';
const BOOT_REQ = "require_once __DIR__ . '/_boot.php';";
const FILES = {
  listen: 'api/listen-pref.php',
  user: 'api/get-user-info.php',
  target: 'api/get-target-user-info.php',
  read: 'api/mark-messages-read.php',
  conv: 'api/query-conversation.php',
  send: 'api/send-message.php',
  avatar: 'api/upload_avatar.php',
  redeem: 'api/redemption-code.php',
  bind: 'includes/tenonrail_referral_bind.php',
  deploy: 'scripts/deploy-native-app-server.cjs',
  hotfiles: 'regression/manifests/web-hotfiles.cjs',
  json: 'api/_json.php'
};

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

function bootExists() {
  return fs.existsSync(path.join(repoRoot(), BOOT.replace(/\//g, path.sep)));
}

function count(src, needle) {
  return src.split(needle).length - 1;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const listen = read(FILES.listen);
  const user = read(FILES.user);
  const target = read(FILES.target);
  const readSrc = read(FILES.read);
  const conv = read(FILES.conv);
  const send = read(FILES.send);
  const avatar = read(FILES.avatar);
  const redeem = read(FILES.redeem);
  const bind = read(FILES.bind);
  const deploy = read(FILES.deploy);
  const hotfiles = read(FILES.hotfiles);
  const jsonSrc = read(FILES.json);
  const runSrc = read('regression/run.cjs');

  pass('L1 统一引导文件存在态与 OPENED 同翻（api/_boot.php）', bootExists() === OPENED);
  if (bootExists()) {
    const boot = read(BOOT);
    pass('L1 引导只 require 会话与 JSON 两件', boot.indexOf("require_once __DIR__ . '/_session.php';") >= 0 &&
      boot.indexOf("require_once __DIR__ . '/_json.php';") >= 0);
    pass('L1 反锁：引导不打开数据库', !/(?:new\s+PDO|db_connect\.php)/.test(boot));
  } else {
    pass('L1 未开刀：引导文件尚不存在', true);
    pass('L1 反锁：引导不打开数据库（文件未建，先占位）', true);
  }

  const listenSplit = /require_once __DIR__ \. '\/_session\.php';\r?\nrequire_once __DIR__ \. '\/_json\.php';/.test(listen);
  pass('L1 listen-pref 顶部双 require 已收成一次', listenSplit === !OPENED);
  pass('L1 listen-pref 走统一引导', listen.indexOf(BOOT_REQ) >= 0 === OPENED);
  pass('L1 redemption-code 走统一引导', redeem.indexOf(BOOT_REQ) >= 0 === OPENED);

  pass('L2 listen-pref 失败走 tenonrail_api_error 500', listen.indexOf("tenonrail_api_error('加载失败', 500") >= 0 === OPENED);
  pass('L2 反锁：listen-pref 失败不许以 HTTP 200 送出',
    !/tenonrail_api_json\(\['success' => false[^\n]*\], 200\);/.test(listen) === OPENED);

  pass('L3 用户卡两处 catch 走 tenonrail_api_error',
    count(user, 'tenonrail_api_error(') >= 2 === OPENED);
  pass('L3 用户卡保留 ok 与 error 键',
    !OPENED || (user.indexOf("'ok' => false") >= 0 && user.indexOf("'error' => '数据库查询失败'") >= 0));
  pass('L3 反锁：用户卡 catch 不许只改 $response[\'error\'] 再落末尾 echo',
    user.indexOf("$response['error'] = '数据库查询失败';") < 0 === OPENED &&
    user.indexOf("$response['error'] = '服务器错误';") < 0 === OPENED);

  pass('L4 主页卡两处 catch 走 tenonrail_api_error',
    count(target, 'tenonrail_api_error(') >= 2 === OPENED);
  pass('L4 主页卡保留 ok、data、error 键',
    !OPENED || (target.indexOf("'ok' => false") >= 0 && target.indexOf("'data' => null") >= 0 && target.indexOf("'error' => '数据库查询失败'") >= 0));

  pass('L5 标记已读失败走 tenonrail_api_error', readSrc.indexOf("tenonrail_api_error('操作失败，请重试', 500") >= 0 === OPENED);
  pass('L5 反锁：标记已读不许回到裸 echo 200',
    readSrc.indexOf("echo json_encode(['success' => false, 'message' => '操作失败，请重试'])") < 0 === OPENED);

  pass('L6 查对话失败走 tenonrail_api_error',
    conv.indexOf("tenonrail_api_error('数据库查询失败', 500, ['error' => '数据库查询失败'])") >= 0 === OPENED);
  pass('L6 反锁：查对话 catch 不许留裸 echo', !/catch \(Exception \$e\) \{\s*echo json_encode\(\[/.test(conv) === OPENED);

  pass('L7 发消息失败走 tenonrail_api_error 且保留 send_failed',
    send.indexOf("tenonrail_api_error('发送失败，请重试', 500, ['error' => 'send_failed'])") >= 0 === OPENED);

  pass('L8 头像失败走 tenonrail_api_error 且保留 status=error',
    avatar.indexOf("tenonrail_api_error('头像上传失败，请稍后重试', 500, ['status' => 'error'])") >= 0 === OPENED);
  pass('L8 反锁：头像 catch 不许把失败写进 $response 再落 echo json_encode($response',
    avatar.indexOf("$response['message'] = '头像上传失败，请稍后重试';") < 0 === OPENED);

  pass('L9 兑换接口三处失败走 tenonrail_api_error', count(redeem, 'tenonrail_api_error(') >= 3 === OPENED);
  pass('L9 反锁：兑换接口三处 catch 不许回到裸 echo json_encode',
    redeem.indexOf("echo json_encode(['status' => 'error', 'ok' => false, 'message' => '校验失败，请稍后重试']") < 0 === OPENED &&
    redeem.indexOf("echo json_encode(['status' => 'error', 'message' => '系统维护中']") < 0 === OPENED &&
    redeem.indexOf("echo json_encode(['status' => 'error', 'message' => '保存失败']") < 0 === OPENED);

  pass('L10 兑换失败函数走 tenonrail_api_error 且保留四键',
    bind.indexOf("tenonrail_api_error($msg, 500, ['status' => 'error', 'colMiss' => $colMiss, 'sqlState' => $sqlState])") >= 0 === OPENED);
  pass('L10 反锁：兑换失败不许回到裸 echo json_encode',
    !/echo json_encode\(\[\s*'status' => 'error'/.test(bind) === OPENED);
  pass('L10 兑换失败兜底文案仍是「兑换失败，请稍后再试」', bind.indexOf("'兑换失败，请稍后再试'") >= 0);
  pass('反锁：兑换失败不许只留 success/message，status 与 colMiss 必须仍在',
    bind.indexOf("'status' => 'error'") >= 0 && bind.indexOf("'colMiss'") >= 0);

  pass('L11 部署面是 DEPLOY_FILES 名单且含 api/_boot.php',
    deploy.indexOf('DEPLOY_FILES') >= 0 && deploy.indexOf("'api/_boot.php'") >= 0 === OPENED);
  const hotBoot = hotfiles.indexOf("'api/_boot.php'") >= 0;
  const hotThree = hotfiles.indexOf("'api/get-user-info.php'") >= 0 &&
    hotfiles.indexOf("'api/mark-messages-read.php'") >= 0 &&
    hotfiles.indexOf("'api/query-conversation.php'") >= 0;
  pass('L12 热更名单含 api/_boot.php 与三份已改接口', hotBoot === OPENED && hotThree === OPENED);

  pass('L13 注册态与 OPENED 同翻（未开刀不得挂 run.cjs）',
    runSrc.indexOf("require('./local/api-route-boot.cjs'),") >= 0 === OPENED);

  pass('反锁：tenonrail_api_error 形参未改（message/code/extra＋可选 cacheControl）',
    jsonSrc.indexOf('function tenonrail_api_error(string $message, int $code = 400, array $extra = [], ?string $cacheControl = null): void') >= 0);
  pass('反锁：九件产品文件里的 tenonrail_api_error 第二参不许写 200',
    [listen, user, target, readSrc, conv, send, avatar, redeem, bind].every(function (s) {
      return !/tenonrail_api_error\([^;\n]*,\s*200\b/.test(s);
    }));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/api-route-boot', run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
