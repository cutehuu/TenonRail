'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const sync = fs.readFileSync(path.join(repoRoot(), 'content', 'sync', 'syncEngine.js'), 'utf8');
  const cache = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailAudioCache.js'), 'utf8');
  const ok = /sync\.pull/.test(sync) && /sync\.outbox/.test(sync) && /sync\.cache\.download/.test(cache);
  return { ok: ok, lines: [ok ? '[OK] sync settlement' : '[FAIL] sync settlement'] };
}
module.exports = { name: 'locks/sync-offline-settlement', run };
