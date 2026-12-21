'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'messageListModule.js'), 'utf8');
  const ok = /messages\.list\.load/.test(src) && /empty: merged\.length \? 0 : 1/.test(src);
  return { ok: ok, lines: [ok ? '[OK] messages.list.load settlement' : '[FAIL] messages.list.load settlement'] };
}
module.exports = { name: 'locks/messages-settlement', run };
