'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const app = fs.readFileSync(path.join(root, 'content', 'js', 'tenonrailContentNav.js'), 'utf8')
    + fs.readFileSync(path.join(root, 'content', 'js', 'tenonrailContentEnv.js'), 'utf8');
  const study = fs.readFileSync(path.join(root, 'content', 'player-shell', 'tenonrailPlayerOpenStudy.js'), 'utf8');
  const profile = fs.readFileSync(path.join(root, 'content', 'js', 'tenonrailProfileCore.js'), 'utf8');
  const gate = fs.readFileSync(path.join(root, 'content', 'js', 'tenonrailVipGate.js'), 'utf8');
  pass(
    'guest moments deny before rewrite home',
    /if \(name === 'moments' && !box\.isAppLoggedIn\(\)\) \{[\s\S]*?reportAccessDeny\('moments-tab'[\s\S]*?name = 'home'/.test(app)
      && /accept\('access\.deny'/.test(app)
  );
  pass(
    'vip work deny keeps toast',
    /reportAccessDeny\('vip-work'/.test(gate) && /这是VIP作品，请升级会员等级收听。/.test(gate)
  );
  pass('moment compose deny on moments tab', /settleMomentComposeDeny[\s\S]*moment-compose/.test(app));
  pass('study sheet deny reason denied', /gate: 'study-sheet'[\s\S]*reason: 'denied'|reason: 'denied'[\s\S]*gate: 'study-sheet'/.test(study));
  pass('admin users deny', /gate: 'admin-users'/.test(profile) && /deny-admin-users/.test(profile));
  pass('promoter mine deny', /gate: 'promoter-mine'/.test(profile));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/access-deny', run };
