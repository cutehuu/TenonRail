'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'personal-home', 'personal-home-message.js'), 'utf8');
  const ok = /follow\.list\.load/.test(src) && /follow\.toggle/.test(src);
  return { ok: ok, lines: [ok ? '[OK] follow.list.load settlement' : '[FAIL] follow.list.load settlement'] };
}
module.exports = { name: 'locks/social-follow-settlement', run };
