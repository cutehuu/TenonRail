'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const abs = path.join(repoRoot(), 'regression', 'domains', 'path-map.json');
  const map = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const ok = (map.domains || []).some(function (d) { return d && d.id === 'sync-offline'; });
  return { ok: ok, lines: [ok ? '[OK] path-map has sync-offline' : '[FAIL] path-map missing sync-offline'] };
}
module.exports = { name: 'locks/sync-offline-passport', run };
