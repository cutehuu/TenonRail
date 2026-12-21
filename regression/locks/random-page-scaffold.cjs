'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const abs = path.join(repoRoot(), 'regression', 'domains', 'path-map.json');
  const map = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const ok = (map.domains || []).some(function (d) { return d && d.id === 'random-page'; });
  return { ok: ok, lines: [ok ? '[OK] path-map has random-page' : '[FAIL] path-map missing random-page'] };
}
module.exports = { name: 'locks/random-page-scaffold', run };
