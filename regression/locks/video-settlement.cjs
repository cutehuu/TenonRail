'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailHomeVideo.js'), 'utf8');
  const ok = /video\.feed/.test(src) && /empty: batch\.length \? 0 : 1/.test(src);
  return { ok: ok, lines: [ok ? '[OK] video.feed settlement' : '[FAIL] video.feed settlement'] };
}
module.exports = { name: 'locks/video-settlement', run };
