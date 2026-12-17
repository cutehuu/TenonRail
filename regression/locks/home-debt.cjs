'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  if (rel.replace(/\\/g, '/') === 'content/js/homeShell.js') {
    return require('../lib/home-shell-src.cjs').bundle(root);
  }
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

  checkNot(
    'content/js/homeShell.js',
    'video cards must not fall back to work illustration',
    /cover_fb/
  );

  check(
    'content/js/tenonrailCatalogWorksScroll.js',
    'catalog play-all passes tingdan source',
    /playCatalogAll[\s\S]*type: 'tingdan'[\s\S]*playAll: true/
  );

  checkNot(
    'content/js/homeShell.js',
    'tenonrail video cover must not dual-accept chazuo probe',
    /chazuo\.video\.cover/
  );

  check(
    'content/js/homeShell.js',
    'home recommend fetch starts when home tab shows not in init',
    /function onHomeTabShow\([\s\S]*lazyLoadPage\(state\.PAGE_IDS\[state\.activeIndex\]\)/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/home-debt', run };
