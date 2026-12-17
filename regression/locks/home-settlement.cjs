'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const src = require('../lib/home-shell-src.cjs').bundle();
  const ok = /home\.catalog\.load/.test(src) && /empty: \(n \|\| kids\) \? 0 : 1/.test(src);
  return { ok: ok, lines: [ok ? '[OK] home.catalog.load settlement' : '[FAIL] home.catalog.load settlement'] };
}

module.exports = { name: 'locks/home-settlement', run };
