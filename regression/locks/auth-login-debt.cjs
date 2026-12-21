'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'content/js/tenonrailLoginModal.js',
    'login show suspends native player overlay',
    /setNativePlayerUiSuspended\(true\)/
  );

  check(
    'api/register.php',
    'register success sends owner welcome dm',
    /欢迎您受邀注册鲁班锁[\s\S]*有效期为永久[\s\S]*有效期截止到/
  );

  check(
    'content/js/tenonrailLoginModal.js',
    'auto login only after autofill not manual typing',
    /function isManualLoginInputType[\s\S]*insertReplacementText[\s\S]*lastManualLoginInputAt/
  );

  check(
    'includes/tenonrail_sms.php',
    'delete account sms template',
    /delete_account[\s\S]*SMS_512080709/
  );

  check(
    'includes/tenonrail_sms.php',
    'change phone sms template',
    /change_phone[\s\S]*SMS_512075665/
  );

  check(
    'api/send-email-code.php',
    'send email code old mailbox vs new mailbox purposes',
    /change_email_old[\s\S]*change_email/
  );

  check(
    'api/send-sms.php',
    'send sms change_email must use bound phone',
    /change_email[\s\S]*请使用当前绑定的手机号/
  );

  check(
    'includes/tenonrail_sms.php',
    'change email sms purpose uses change-phone template',
    /change_email[\s\S]*SMS_512075665|change_phone_old \|\| \$purpose === 'change_email'/
  );

  check(
    'includes/tenonrail_sms.php',
    'change password sms template',
    /change_password[\s\S]*SMS_512280697/
  );

  check(
    'content/css/login-modal.css',
    'register inputs use tighter padding',
    /\.login-modal\.is-register \.login-box \.form-group input \{\s*padding: 8px 10px;/
  );

  check(
    'content/js/tenonrailLoginModal.js',
    'sms login send accept',
    /acceptSmsLogin\('sms-login\.send'/
  );

  check(
    'content/js/tenonrailLoginModal.js',
    'quick register accept',
    /accept\('register\.quick'/
  );

  check(
    'content/js/tenonrailLoginModal.js',
    'invite paste accept',
    /accept\('register\.invite-paste'/
  );

  check(
    'content/js/tenonrailLoginModal.js',
    'login status bar accept after ok',
    /function settleLoginStatusBarAccept[\s\S]*wantDecision[\s\S]*login\.status-bar[\s\S]*function afterLoginOk[\s\S]*settleLoginStatusBarAccept/
  );

  check(
    'api/register.php',
    'quick register empty password',
    /\$hashed = \$quick \? ''/
  );

  check(
    'api/register.php',
    'quick register reader name from id',
    /读书人' \. \$userId/
  );

  check(
    'content/js/tenonrailLoginModal.js',
    'sms login enter accept',
    /acceptSmsLogin\('sms-login\.enter'/
  );

  check(
    'api/send-sms.php',
    'send-sms accepts login purpose',
    /purpose === 'login'/
  );

  check(
    'api/login.php',
    'login verifies sms purpose login',
    /tenonrail_sms_verify_code\(\$phone, \$smsCode, 'login'/
  );

  check(
    'includes/tenonrail_sms.php',
    'login SMS uses template_code_login',
    /template_code_login/
  );

  check(
    'content/js/tenonrailLoginModal.js',
    'sms reset send accept',
    /acceptSmsLogin\('sms-reset\.send'/
  );

  check(
    'api/reset-password.php',
    'reset password verifies reset purpose',
    /tenonrail_sms_verify_code\(\$phone, \$smsCode, 'reset'/
  );

  check(
    'includes/tenonrail_sms.php',
    'reset purpose uses login template',
    /function tenonrail_sms_uses_login_template/
  );

  check(
    'includes/tenonrail_sms.php',
    'SMS phone screen is mainland mobile not any 11 digits',
    /function tenonrail_sms_phone_ok[\s\S]{0,80}\^1\[3-9\]\\d\{9\}/
  );

  check(
    'content/css/login-modal.css',
    'full register button keeps 2px vertical padding',
    /\.login-modal \.login-full-open[\s\S]*padding:\s*2px 8px/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/auth-login-debt', run };
