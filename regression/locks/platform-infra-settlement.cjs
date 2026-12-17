'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const users = fs.readFileSync(path.join(repoRoot(), 'api', 'app-users.php'), 'utf8');
  const db = fs.readFileSync(path.join(repoRoot(), 'includes', 'tenonrail_db_connect.php'), 'utf8');
  const ok = /app-users\.list/.test(users) && /系统维护中，请稍后再试。/.test(db);
  return { ok: ok, lines: [ok ? '[OK] app-users.list settlement' : '[FAIL] app-users.list settlement'] };
}
module.exports = { name: 'locks/platform-infra-settlement', run };
