'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailShellOtaStay.js'), 'utf8');
  const door = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'native', 'native-ota.js'), 'utf8');
  const fn = src.match(/function applyOtaDiskStay\([\s\S]*?\n  function |\n}\)/);
  const body = src;
  const ok = /SdyShellOtaStay\.applyOtaDiskStay/.test(door)
    && /ota\.stay/.test(src)
    && /empty: result\.revision \? 0 : 1/.test(src)
    && /replace: 0/.test(body)
    && !/location\.replace/.test(body);
  return { ok: ok, lines: [ok ? '[OK] ota.stay settlement' : '[FAIL] ota.stay settlement'] };
}
module.exports = { name: 'locks/ota-hotupdate-settlement', run };
