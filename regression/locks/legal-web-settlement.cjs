'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'download', 'index.html'), 'utf8');
  const ok = /legal\.web\.download/.test(src) && /function legalAccept/.test(src);
  return { ok: ok, lines: [ok ? '[OK] legal.web.download settlement' : '[FAIL] legal.web.download settlement'] };
}
module.exports = { name: 'locks/legal-web-settlement', run };
