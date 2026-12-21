'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'content-app.js'), 'utf8')
    + fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'searchPage.js'), 'utf8');
  const ok = /function acceptSearch/.test(src) && /search\.run/.test(src) && /branch: 'query'/.test(src);
  return { ok: ok, lines: [ok ? '[OK] search.run settlement' : '[FAIL] search.run settlement'] };
}

module.exports = { name: 'locks/search-settlement', run };
