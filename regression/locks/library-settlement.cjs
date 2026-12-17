'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailLibrary.js'), 'utf8');
  const ok = /library\.playlist\.open/.test(src) && /reason: 'http'/.test(src);
  return { ok: ok, lines: [ok ? '[OK] library.playlist.open settlement' : '[FAIL] library.playlist.open settlement'] };
}

module.exports = { name: 'locks/library-settlement', run };
