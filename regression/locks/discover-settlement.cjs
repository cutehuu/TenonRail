'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'content-app.js'), 'utf8')
    + fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'discoverRank.js'), 'utf8');
  const ok = /extra\.vis = extra\.vis != null/.test(src) && /discover\.open/.test(src) && /extra\.empty = extra\.empty != null \? extra\.empty : \(blocks \? 0 : 1\)/.test(src);
  return { ok: ok, lines: [ok ? '[OK] discover vis/empty settlement' : '[FAIL] discover vis/empty settlement'] };
}

module.exports = { name: 'locks/discover-settlement', run };
