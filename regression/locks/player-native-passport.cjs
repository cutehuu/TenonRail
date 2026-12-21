'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const abs = path.join(repoRoot(), 'regression', 'domains', 'path-map.json');
  const map = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const ok = (map.domains || []).some(function (d) { return d && d.id === 'player-native'; });
  return { ok: ok, lines: [ok ? '[OK] path-map has player-native' : '[FAIL] path-map missing player-native'] };
}
module.exports = { name: 'locks/player-native-passport', run };
