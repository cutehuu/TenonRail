'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 安全批 A+B · 音频代理 CORS/Host/跳转 + 游客 cookie 签名（A6/B2）
 * 改：api/audio_proxy.php `} elseif (stripos($origin, 'example.com') !== false) {`
 * 改：api/audio_proxy.php `$host = isset($_SERVER['HTTP_HOST']) ? (string) $_SERVER['HTTP_HOST'] : 'example.com';`
 * 改：api/audio_proxy.php `curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);`
 * 改：includes/audio-access.php `if (!empty($_COOKIE[$name]) && preg_match('/^[a-f0-9]{32}$/', $_COOKIE[$name])) {`
 * 改：includes/audio-access.php `$id = bin2hex(random_bytes(16));`
 * 防：!/stripos\(\$origin 子串判源不得回。
 * 防：!/HTTP_HOST 转发目标不得再吃请求头 Host。
 * 防：!/FOLLOWLOCATION, true/ 代理不得再跟跳。
 * 防：!/setcookie\(\$name, \$id 游客 cookie 不得裸发未签名 id。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'after';

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const proxy = read('api/audio_proxy.php');
  const access = read('includes/audio-access.php');

  if (phase === 'before') {
    pass('旧：CORS 子串判源', proxy.indexOf("} elseif (stripos($origin, 'example.com') !== false) {") >= 0);
    pass('旧：转发目标吃请求头 Host', proxy.indexOf("$host = isset($_SERVER['HTTP_HOST']) ? (string) $_SERVER['HTTP_HOST'] : 'example.com';") >= 0);
    pass('旧：代理跟跳', proxy.indexOf('curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);') >= 0);
    pass('旧：游客 cookie 裸 32hex 自证', access.indexOf("preg_match('/^[a-f0-9]{32}$/', $_COOKIE[$name])") >= 0
      && access.indexOf('$id = bin2hex(random_bytes(16));') >= 0
      && access.indexOf('tenonrail_private_secret') < 0);
  } else {
    pass('新：CORS 锚定域名', proxy.indexOf("stripos($origin") < 0
      && proxy.indexOf("'#^https://([a-z0-9-]+\\.)?songduke\\.com$#i'") >= 0);
    pass('新：转发目标钉死站内域名', proxy.indexOf("$host = 'example.com';") >= 0
      && proxy.indexOf("$_SERVER['HTTP_HOST']") < 0);
    pass('新：代理不跟跳', proxy.indexOf('curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);') >= 0
      && proxy.indexOf('CURLOPT_FOLLOWLOCATION, true') < 0);
    pass('新：游客 cookie 签名', access.indexOf("hash_hmac('sha256', $id, tenonrail_private_secret())") >= 0
      && access.indexOf('hash_equals(') >= 0
      && access.indexOf("$id . '.' . $sig") >= 0
      && access.indexOf('setcookie($name, $id,') < 0);
  }

  pass('L2 禁子串判源', !/stripos\(\$origin/.test(proxy));
  pass('L2 禁游客裸 cookie id', !/setcookie\(\$name,\s*\$id,/.test(access));
  pass('契约：example.invalid 分支保留（player-web-debt 锁）', proxy.indexOf('songdu\\\\.yun') >= 0);
  pass('契约：开发源与 capacitor 分支保留', proxy.indexOf('localhost|127') >= 0
    && proxy.indexOf('capacitor|ionic') >= 0);
  pass('契约：同源波形流不 302 保留', proxy.indexOf('tenonrail_audio_proxy_stream($target);') >= 0);
  pass('契约：微信分享记忆与登录门保留（player-web-debt 锁）',
    access.indexOf('function audioAccessRememberWechatShareWork') >= 0
    && access.indexOf('tenonrail_wx_share_work_id') >= 0
    && access.indexOf('请先登录后再播放') >= 0);
  pass('契约：额度码保留（store-listing-gates 锁）', access.indexOf('LOGIN_REQUIRED') >= 0
    && access.indexOf('QUOTA_EXCEEDED') >= 0
    && access.indexOf('audioAccessDailyLimits') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'security-proxy-cors', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
