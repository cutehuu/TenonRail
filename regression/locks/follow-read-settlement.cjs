'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'player-shell', 'followRead.js'), 'utf8');
  const ok = /follow-read\.last/.test(src) && /reason: 'empty'/.test(src) && /empty: 1/.test(src);
  return { ok: ok, lines: [ok ? '[OK] follow-read.last empty settlement' : '[FAIL] follow-read.last empty settlement'] };
}
module.exports = { name: 'locks/follow-read-settlement', run };
