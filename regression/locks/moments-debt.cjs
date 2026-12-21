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
    'content/js/tenonrailMomentsPublishUi.js',
    'moment composer max moves publish-section onto body',
    /function liftComposerToBody[\s\S]*document\.body\.appendChild\(publishSection\)/
  );

  check(
    'content/moments-container.php',
    'lifted composer keeps emoji picker absolute grid',
    /\.publish-section\.is-max \.emoji-picker\{[\s\S]*position:\s*absolute[\s\S]*display:\s*none[\s\S]*\.publish-section\.is-max \.emoji-picker\.show\{[\s\S]*display:\s*grid/
  );

  check(
    'content/moments-container.php',
    'moment composer expand icon is two outward right angles in a circle',
    /publish-expand-btn\{[\s\S]*border-radius: 50%[\s\S]*publish-expand-icon[\s\S]*M9\.5 2\.5H13\.5V6\.5[\s\S]*M6\.5 13\.5H2\.5V9\.5[\s\S]*publish-collapse-icon[\s\S]*M13\.5 6\.5H9\.5V2\.5[\s\S]*M2\.5 9\.5H6\.5V13\.5/
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/moments-debt', run };
