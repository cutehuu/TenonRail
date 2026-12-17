'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const abs = path.join(repoRoot(), 'content', 'js', 'personal-home', 'personal-home-init.js');
  const src = fs.readFileSync(abs, 'utf8');
  const ok = /accept\('personal-home\.titles'/.test(src) && /titleN/.test(src);
  return {
    ok: ok,
    lines: [ok ? '[OK] personal-home.titles settlement' : '[FAIL] personal-home.titles settlement'],
  };
}

module.exports = { name: 'locks/personal-home-settlement', run };
