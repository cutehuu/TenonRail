'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'content/css/tenonrail-chazuo-social.css',
    'message root headers use safe-area not home 60px',
    /#tenonrail-message-root \.message-list-page \.message-header[\s\S]*padding-top: var\(--tenonrail-sat/
  );

  check(
    'content/css/tenonrail-chazuo-social.css',
    'message detail block menu sits in the 50px row under safe-area',
    /#tenonrail-message-root \.message-detail-page \.header-menu-btn[\s\S]*top: calc\(var\(--tenonrail-sat/
  );

  check(
    'content/js/tenonrailSocialNav.js',
    'message back accept probe',
    /TenonRailCrashLog\.accept\(\s*['"]message\.back['"]/
  );

  check(
    'content/js/tenonrailSocialChrome.js',
    'home search button arms rotating keyword before focus can clear it',
    /armedQuery = readSearchQuery\(\)[\s\S]*performSearch\(true\)/
  );

  check(
    'content/js/tenonrailSocialChrome.js',
    'home search focus clears hot word and opens empty page',
    /UserHeaderRotatingSuggestion\.current = ''[\s\S]*switchToSearchPage\(''\)/
  );

  check(
    'content/js/tenonrailSocialChrome.js',
    'home-search accept probes on focus and submit',
    /accept\('home-search\.submit'[\s\S]*accept\('home-search\.focus'/
  );

  check(
    'content/js/tenonrailSocialNav.js',
    'personal-home message back restores profile',
    /messageReturnPersonalUid[\s\S]*switchToPersonalHomePage\(backUid\)[\s\S]*personal-home\.msg-back/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/social-follow-debt', run };
