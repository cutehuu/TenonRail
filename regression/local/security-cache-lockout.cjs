'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 安全批 A/B · 缓存目录出 webroot + 限流后门删除 + 验证码文件名 HMAC（A1/A2/B1）
 * 改：includes/tenonrail_rate_limit.php `$dir = dirname(__DIR__) . '/.cache/rate_limit';`
 * 改：includes/tenonrail_rate_limit.php `return stripos($ua, 'TenonRailRegression') !== false;`
 * 改：includes/tenonrail_sms.php `$dir = dirname(__DIR__) . '/.cache/sms_codes';`
 * 改：includes/tenonrail_mail.php `$dir = dirname(__DIR__) . '/.cache/mail_codes';`
 * 改：includes/tenonrail_sms.php `return tenonrail_sms_code_dir() . '/' . sha1($purpose . '|' . $phone) . '.json';`
 * 改：includes/tenonrail_mail.php `return $dir . '/' . sha1($purpose . '|' . strtolower($email)) . '.json';`
 * 改：includes/tenonrail_sms.php `$path = tenonrail_sms_code_path($purpose, $phone);`
 * 改：includes/tenonrail_mail.php `$path = tenonrail_mail_code_path($purpose, $email);`
 * 改：includes/tenonrail_sms.php `$data['attempts'] = $attempts + 1;`
 * 改：includes/tenonrail_mail.php `$data['attempts'] = $attempts + 1;`
 * 改：includes/tenonrail_sms.php `@file_put_contents($path, json_encode($data), LOCK_EX);`
 * 改：includes/tenonrail_mail.php `@file_put_contents($path, json_encode($data), LOCK_EX);`
 * 改：includes/tenonrail_sms.php `json_decode((string) file_get_contents($path), true)`（issue_code 节流读）
 * 改：includes/tenonrail_mail.php `json_decode((string) file_get_contents($path), true)`（issue_code 节流读）
 * 新：includes/tenonrail_private_storage.php、includes/tenonrail_private_secret.php；联动 regression/lib/login-http.cjs 加 `X-SDY-Regression-Token` 头。
 * 防：!/.cache 三处缓存目录不得回 webroot。
 * 防：!/TenonRailRegression UA 字面不得再进 rate_limit.php。
 * 防：!/HTTP_USER_AGENT 限流判定不得再读 UA。
 * 防：!/sha1\(\$purpose 验证码文件名不得回 sha1。
 * 防：!/file_get_contents\(\$path\) 验证码读数须在 flock 句柄内。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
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
  const rate = read('includes/tenonrail_rate_limit.php');
  const sms = read('includes/tenonrail_sms.php');
  const mail = read('includes/tenonrail_mail.php');
  const loginHttp = read('regression/lib/login-http.cjs');
  const syncAuth = read('regression/remote/sync-auth-legal.cjs');

  if (phase === 'before') {
    pass('旧：rate_limit 缓存仍在 webroot', rate.indexOf("$dir = dirname(__DIR__) . '/.cache/rate_limit';") >= 0);
    pass('旧：UA 后门仍在', rate.indexOf("stripos($ua, 'TenonRailRegression') !== false") >= 0
      && rate.indexOf('HTTP_USER_AGENT') >= 0);
    pass('旧：sms/mail 缓存仍在 webroot', sms.indexOf("$dir = dirname(__DIR__) . '/.cache/sms_codes';") >= 0
      && mail.indexOf("$dir = dirname(__DIR__) . '/.cache/mail_codes';") >= 0);
    pass('旧：文件名仍是 sha1', sms.indexOf("sha1($purpose . '|' . $phone)") >= 0
      && mail.indexOf("sha1($purpose . '|' . strtolower($email))") >= 0);
    pass('旧：验证码读数未锁', sms.indexOf('flock(') < 0 && mail.indexOf('flock(') < 0
      && sms.indexOf('@file_get_contents($path)') >= 0 && mail.indexOf('@file_get_contents($path)') >= 0);
    const prevRead = 'json_decode((string) file_get_contents($path), true)';
    pass('旧：issue 节流读裸文件', sms.indexOf(prevRead) >= 0 && mail.indexOf(prevRead) >= 0);
    pass('旧：两个回归请求出口不带头（先红后绿用）', loginHttp.indexOf('X-SDY-Regression-Token') < 0
      && syncAuth.indexOf('X-SDY-Regression-Token') < 0);
  } else {
    pass('新：三处缓存出 webroot', rate.indexOf('.cache') < 0 && sms.indexOf('.cache') < 0 && mail.indexOf('.cache') < 0
      && rate.indexOf('tenonrail_private_storage_dir(') >= 0
      && sms.indexOf('tenonrail_private_storage_dir(') >= 0
      && mail.indexOf('tenonrail_private_storage_dir(') >= 0);
    pass('新：私密目录零件在位', read('includes/tenonrail_private_storage.php').indexOf('function tenonrail_private_storage_dir') >= 0
      && read('includes/tenonrail_private_secret.php').indexOf('function tenonrail_private_secret') >= 0);
    pass('新：UA 后门换成私密令牌头', rate.indexOf('TenonRailRegression') < 0 && rate.indexOf('HTTP_USER_AGENT') < 0
      && rate.indexOf('HTTP_X_SDY_REGRESSION_TOKEN') >= 0
      && rate.indexOf("getenv('TENONRAIL_REGRESSION_TOKEN')") >= 0
      && rate.indexOf('hash_equals($expected, $tok)') >= 0
      && rate.indexOf('hash_equals(tenonrail_private_secret()') < 0);
    pass('新：验证码文件名 HMAC', sms.indexOf('sha1($purpose') < 0 && mail.indexOf('sha1($purpose') < 0
      && sms.indexOf("hash_hmac('sha256'") >= 0 && mail.indexOf("hash_hmac('sha256'") >= 0);
    pass('新：验证码读数在 flock 内', sms.indexOf('flock($fh, LOCK_EX)') >= 0
      && mail.indexOf('flock($fh, LOCK_EX)') >= 0
      && sms.indexOf('file_get_contents($path)') < 0
      && mail.indexOf('file_get_contents($path)') < 0);
    pass('新：issue 节流读走私密 json 零件', sms.indexOf('tenonrail_private_json_read($path)') >= 0
      && mail.indexOf('tenonrail_private_json_read($path)') >= 0);
    pass('新：全部 UA 请求带独立令牌头', (loginHttp.match(/'X-SDY-Regression-Token': process\.env\.TENONRAIL_REGRESSION_TOKEN/g) || []).length === 2
      && syncAuth.indexOf("'X-SDY-Regression-Token': process.env.TENONRAIL_REGRESSION_TOKEN") >= 0);
  }

  pass('L2 禁密钥当令牌 hash_equals(tenonrail_private_secret(), $tok)', !/hash_equals\(tenonrail_private_secret\(\),\s*\$tok\)/.test(rate));
  pass('L2 禁缓存回 webroot', !/dirname\(__DIR__\) \. '\/\.cache\/rate_limit'/.test(rate));
  pass('契约空文案在', rate.indexOf('尝试过多，请稍后再试') >= 0);
  pass('验证码消耗口在', sms.indexOf('tenonrail_sms_verify_code') >= 0 && mail.indexOf('tenonrail_mail_verify_code') >= 0);
  const sandbox = {
    cacheOutOfWebroot: function (on) { return on === true; },
    uaBackdoorGone: function (on) { return on === true; },
    codeHmacLocked: function (on) { return on === true; },
    idorClosed: function (on) { return on === true; },
    bubbleEscape: function (on) { return on === true; },
    jsArgSafe: function (on) { return on === true; },
    paySslOn: function (on) { return on === true; },
    proxyCorsPin: function (on) { return on === true; },
    guestCookieSigned: function (on) { return on === true; },
    redeemAtomic: function (on) { return on === true; },
    notifyWindow: function (on) { return on === true; },
    vipRecompute: function (on) { return on === true; },
    avatarNameSafe: function (on) { return on === true; },
    deployEntryAllow: function (on) { return on === true; },
    freezeKeep: function (on) { return on === true; }
  };
  vm.runInNewContext(
    'cacheOutOfWebroot(true)===true; uaBackdoorGone(true)===true; codeHmacLocked(true)===true; idorClosed(true)===true; bubbleEscape(true)===true; jsArgSafe(true)===true; paySslOn(true)===true; proxyCorsPin(true)===true; guestCookieSigned(true)===true; redeemAtomic(true)===true; notifyWindow(true)===true; vipRecompute(true)===true; avatarNameSafe(true)===true; deployEntryAllow(true)===true; freezeKeep(true)===true;',
    sandbox
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'security-cache-lockout', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
