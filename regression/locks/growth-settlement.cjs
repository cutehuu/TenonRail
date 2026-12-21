'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailProfileInvitees.js'), 'utf8')
    + fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailProfilePromoters.js'), 'utf8')
    + fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailProfileRedeem.js'), 'utf8');
  const ok = /invitees\.list/.test(src)
    && /empty: nInv \? 0 : 1/.test(src)
    && /promoter\.list/.test(src)
    && /redeem\.use/.test(src);
  return { ok: ok, lines: [ok ? '[OK] growth settlement' : '[FAIL] growth settlement'] };
}
module.exports = { name: 'locks/growth-settlement', run };
