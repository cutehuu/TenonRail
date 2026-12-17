'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const cache = fs.readFileSync(path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyCoverCache.java'), 'utf8');
  const chrome = fs.readFileSync(path.join(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyCoverChrome.java'), 'utf8');
  const ok = /native-cover\.paint/.test(cache)
    && /reason/.test(cache)
    && /coverV/.test(cache)
    && /coverW/.test(cache)
    && /coverH/.test(cache)
    && /coverT/.test(cache)
    && !/setImageDrawable\(null\)/.test(chrome);
  return {
    ok: ok,
    lines: [ok ? '[OK] native-cover.paint vis' : '[FAIL] native-cover.paint vis'],
  };
}

module.exports = { name: 'locks/cover-instant', run };
