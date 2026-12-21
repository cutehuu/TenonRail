'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailLoginModal.js'), 'utf8');
  const ok = /login\.submit/.test(src) && /reason: 'ok'/.test(src) && /reason: 'fail'/.test(src) && /reason: 'http'/.test(src);
  return { ok: ok, lines: [ok ? '[OK] login.submit settlement' : '[FAIL] login.submit settlement'] };
}
module.exports = { name: 'locks/auth-login-settlement', run };
