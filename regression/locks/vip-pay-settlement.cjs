'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'vipIntroModule.js'), 'utf8');
  const ok = /pay\.vip-intro/.test(src) && /empty: types\.length \? 0 : 1/.test(src) && /empty: 1/.test(src);
  return { ok: ok, lines: [ok ? '[OK] pay.vip-intro empty' : '[FAIL] pay.vip-intro empty'] };
}
module.exports = { name: 'locks/vip-pay-settlement', run };
