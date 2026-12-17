'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const abs = path.join(repoRoot(), 'content', 'js', 'tenonrailUserWorks.js');
  const src = fs.readFileSync(abs, 'utf8');
  const ok = /overlay: 'my-read'/.test(src) && /coverN: coverN/.test(src) && /list-fail/.test(src);
  return {
    ok: ok,
    lines: [ok ? '[OK] my-read overlay coverN' : '[FAIL] my-read overlay coverN'],
  };
}

module.exports = { name: 'locks/user-works-settlement', run };
