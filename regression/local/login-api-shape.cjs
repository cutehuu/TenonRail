'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const loginPhp = path.join(root, 'api', 'login.php');
  const sessionPhp = path.join(root, 'api', '_session.php');
  const lines = [];
  let ok = true;

  if (!fs.existsSync(loginPhp)) {
    return { ok: false, lines: ['[FAIL] missing api/login.php'] };
  }

  const src = fs.readFileSync(loginPhp, 'utf8');
  const checks = [
    { name: 'db_connect require', re: /require\s+__DIR__\s*\.\s*['"]\/db_connect\.php['"]/ },
    { name: 'loginPassword variable (db_connect scope safe)', re: /\$loginPassword/ },
    { name: 'rate limit', re: /tenonrail_rate_limit_consume/ },
    { name: 'username / phone / email distinct placeholders', re: /WHERE username = :username OR phone = :phone OR email = :email/ },
    { name: 'PDO catch distinct message', re: /登录失败，请稍后重试/ },
    { name: 'success goes through login_finish', re: /tenonrail_login_emit_success/ },
  ];

  for (const c of checks) {
    if (c.re.test(src)) {
      lines.push('[OK] login.php — ' + c.name);
    } else {
      ok = false;
      lines.push('[FAIL] login.php — missing ' + c.name);
    }
  }

  if (fs.existsSync(sessionPhp)) {
    const sessionSrc = fs.readFileSync(sessionPhp, 'utf8');
    if (/tenonrail_api_send_cors_headers/.test(sessionSrc)) {
      lines.push('[OK] api/_session.php — CORS bootstrap');
    } else {
      ok = false;
      lines.push('[FAIL] api/_session.php — missing tenonrail_api_send_cors_headers');
    }
  } else {
    ok = false;
    lines.push('[FAIL] api/_session.php missing');
  }

  const dbConnect = path.join(root, 'api', 'db_connect.php');
  if (fs.existsSync(dbConnect)) {
    lines.push('[OK] api/db_connect.php exists');
  } else {
    ok = false;
    lines.push('[FAIL] api/db_connect.php missing');
  }

  const finishPhp = path.join(root, 'includes', 'tenonrail_login_finish.php');
  if (fs.existsSync(finishPhp)) {
    const finishSrc = fs.readFileSync(finishPhp, 'utf8');
    if (/native_session/.test(finishSrc) && /session_id\(\)/.test(finishSrc)
        && /session_regenerate_id\(false\)/.test(finishSrc)) {
      lines.push('[OK] login.php — native_session for device account switch');
    } else {
      ok = false;
      lines.push('[FAIL] login.php — missing native_session or regenerate keep-old');
    }
  } else {
    ok = false;
    lines.push('[FAIL] missing includes/tenonrail_login_finish.php');
  }

  const registerPhp = path.join(root, 'api', 'register.php');
  if (fs.existsSync(registerPhp)) {
    const regSrc = fs.readFileSync(registerPhp, 'utf8');
    const regChecks = [
      { name: 'sms verify', re: /tenonrail_sms_verify_register_code/ },
      { name: 'native_session branch', re: /native_session/ },
      { name: 'rate limit', re: /tenonrail_rate_limit_consume/ },
      { name: 'password min 8', re: /strlen\(\$password\) < 8/ },
      { name: 'invite_code', re: /\$inviteCode/ },
      { name: 'redemption apply', re: /tenonrail_redemption_apply/ },
    ];
    for (const c of regChecks) {
      if (c.re.test(regSrc)) {
        lines.push('[OK] register.php — ' + c.name);
      } else {
        ok = false;
        lines.push('[FAIL] register.php — missing ' + c.name);
      }
    }
  } else {
    ok = false;
    lines.push('[FAIL] missing api/register.php');
  }

  return { ok, lines };
}

module.exports = { name: 'local/login-api-shape', run };
