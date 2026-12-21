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
  function miss(rel, name) {
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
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
    'content/js/personal-home/personal-home-message.js',
    'personal home message hidden unless staff when system-only',
    /isStaffViewer[\s\S]*dm_allow !== 'system'/
  );

  check(
    'content/js/tenonrailPersonalBehavior.js',
    'behavior log uses phApi not site-root /api',
    /phApi\('api\/user-behavior-log\.php/
  );

  check(
    'content/js/tenonrailPersonalBehavior.js',
    'behavior log accept on fail',
    /accept\('personal-home\.behavior'/
  );

  check(
    'content/js/personal-home/personal-home-init.js',
    'personal home uses native fetchJson and fail-open',
    /personal-home\.open[\s\S]*bodyHead[\s\S]*ph-open/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/personal-home-debt', run };
