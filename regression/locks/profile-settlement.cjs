'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const abs = path.join(repoRoot(), 'content', 'js', 'tenonrailProfileCore.js');
  const src = fs.readFileSync(abs, 'utf8');
  const ok = /accept\('profile\.home\.btns'/.test(src) && /settleProfileHomeBtns/.test(src);
  return {
    ok: ok,
    lines: [ok ? '[OK] profile.home.btns settlement' : '[FAIL] profile.home.btns settlement'],
  };
}

module.exports = { name: 'locks/profile-settlement', run };
