'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailThemeEngine.js'), 'utf8');
  const ok = /player-skin\.catalog/.test(src) && /empty: nextIds\.length \? 0 : 1/.test(src);
  return { ok: ok, lines: [ok ? '[OK] player-skin.catalog settlement' : '[FAIL] player-skin.catalog settlement'] };
}
module.exports = { name: 'locks/skin-theme-settlement', run };
