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
    'content/js/tenonrailAudioAccess.js',
    'wechat share play helper matches page id',
    /function isWechatSharePlay/
  );

  check(
    'content/js/tenonrailDurableCache.js',
    'durable cache accepts a stable key that survives OTA paths',
    /if \(opts\.stableKey\) \{\s*return 'tenonrail-stable:' \+ String\(opts\.stableKey\);/
  );

  check(
    'content/js/tenonrailDurableCache.js',
    'durable cache skips fetch on cross-origin URLs',
    /function isCrossOrigin[\s\S]*if \(isCrossOrigin\(src\)\) \{\s*return Promise\.resolve\(src\);/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/sync-offline-debt', run };
