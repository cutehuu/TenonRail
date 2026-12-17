'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'content-app.js'), 'utf8')
    + fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'discoverRank.js'), 'utf8');
  const ok = /square\.feed/.test(src) && /extra\.empty = extra\.empty != null \? extra\.empty : \(n \? 0 : 1\)/.test(src);
  return { ok: ok, lines: [ok ? '[OK] square.feed empty' : '[FAIL] square.feed empty'] };
}
module.exports = { name: 'locks/square-settlement', run };
