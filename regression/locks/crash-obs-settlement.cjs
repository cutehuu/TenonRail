'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'api', 'crash-log.php'), 'utf8');
  const ok = /crash\.obs\.desk/.test(src) && /silent_n/.test(src);
  return { ok: ok, lines: [ok ? '[OK] crash.obs.desk settlement' : '[FAIL] crash.obs.desk settlement'] };
}
module.exports = { name: 'locks/crash-obs-settlement', run };
