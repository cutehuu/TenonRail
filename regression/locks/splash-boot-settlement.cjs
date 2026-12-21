'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'native', 'native-splash.js'), 'utf8');
  const hideOnly = /function hideNativeSplash[\s\S]*function reportBootReveal/;
  const ok = /native-ui\.splash/.test(src)
    && /empty: gridN \? 0 : 1/.test(src)
    && hideOnly.test(src)
    && !/function hideNativeSplash[\s\S]{0,400}location\.replace/.test(src);
  return { ok: ok, lines: [ok ? '[OK] native-ui.splash settlement' : '[FAIL] native-ui.splash settlement'] };
}
module.exports = { name: 'locks/splash-boot-settlement', run };
