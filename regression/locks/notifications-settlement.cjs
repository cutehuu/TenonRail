'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'notificationModule.js'), 'utf8');
  const ok = /notify\.list\.load/.test(src) && /reason: 'http'/.test(src);
  return { ok: ok, lines: [ok ? '[OK] notify.list.load settlement' : '[FAIL] notify.list.load settlement'] };
}
module.exports = { name: 'locks/notifications-settlement', run };
