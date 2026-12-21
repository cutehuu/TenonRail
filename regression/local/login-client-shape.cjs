'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function readRel(root, rel) {
  const abs = path.join(baseFor(root, rel), rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;

  const modal = readRel(root, 'content/js/tenonrailLoginModal.js');
  if (!modal) {
    return { ok: false, lines: ['[FAIL] missing content/js/tenonrailLoginModal.js'] };
  }

  [
    { name: 'loginError element', re: /getElementById\(['"]loginError['"]\)/ },
    { name: 'posts api/login.php', re: /\/api\/login\.php/ },
    { name: 'posts api/register.php', re: /\/api\/register\.php/ },
    { name: 'posts api/send-sms.php', re: /\/api\/send-sms\.php/ },
    { name: 'login SMS purpose', re: /set\('purpose',\s*'login'\)/ },
    { name: 'login SMS enter', re: /sms-login\.enter/ },
    { name: 'reset SMS purpose', re: /set\('purpose',\s*'reset'\)/ },
    { name: 'posts api/reset-password.php', re: /\/api\/reset-password\.php/ },
    { name: 'CN mobile screen', re: /function tenonrailPhoneOk[\s\S]*1\[3-9\]/ },
    { name: 'register invite field', re: /registerInviteCode/ },
    { name: 'posts invite_code', re: /set\('invite_code'/ },
  ].forEach(function (c) {
    if (c.re.test(modal)) lines.push('[OK] tenonrailLoginModal.js — ' + c.name);
    else {
      ok = false;
      lines.push('[FAIL] tenonrailLoginModal.js — missing ' + c.name);
    }
  });

  const nativeDir = path.join(root, 'content', 'js', 'native');
  const nativeApp = fs.readdirSync(nativeDir).filter(function (n) { return n.endsWith('.js'); }).map(function (n) {
    return readRel(root, 'content/js/native/' + n) || '';
  }).join('\n') + (readRel(root, 'content/js/tenonrailNativeApp.js') || '');
  if (!nativeApp) {
    ok = false;
    lines.push('[FAIL] missing content/js/tenonrailNativeApp.js');
  } else {
    [
      { name: 'skipSessionCookie on login', re: /skipSessionCookie:\s*true/ },
      { name: 'native_session storage', re: /native_session/ },
      { name: 'X-TenonRail-Session header', re: /headers\['X-TenonRail-Session'\]/ },
      { name: 'buildLoggedInBootstrap', re: /function buildLoggedInBootstrap/ },
    ].forEach(function (c) {
      if (c.re.test(nativeApp)) lines.push('[OK] tenonrailNativeApp.js — ' + c.name);
      else {
        ok = false;
        lines.push('[FAIL] tenonrailNativeApp.js — missing ' + c.name);
      }
    });
  }

  const indexPhp = require('../lib/index-src.cjs').bundle();
  if (!indexPhp) {
    ok = false;
    lines.push('[FAIL] missing content/index.php');
  } else if (/id="loginError"/.test(indexPhp) && /id="registerForm"/.test(indexPhp)
    && /id="loginTabPassword"/.test(indexPhp) && /id="loginTabSms"/.test(indexPhp)
    && /id="loginTabWx"/.test(indexPhp) && /id="resetForm"/.test(indexPhp)) {
    lines.push('[OK] content/index.php — loginError markup');
    lines.push('[OK] content/index.php — registerForm markup');
    /* 2026-11-14 登录框三标签改版：契约锚点从「验证码登录文字链 loginGoSms」
       升级为「三个登录方式标签同时在场」——约束比原来更强（原来只验一个入口存在）。 */
    lines.push('[OK] content/index.php — 登录方式三标签（账号/手机号/微信）markup');
    lines.push('[OK] content/index.php — resetForm markup');
  } else {
    ok = false;
    lines.push('[FAIL] content/index.php — missing loginError / registerForm / 登录方式三标签 markup');
  }

  return { ok, lines };
}

module.exports = { name: 'local/login-client-shape', run };
