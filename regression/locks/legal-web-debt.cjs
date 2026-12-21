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
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }
  check(
    'legal/privacy.html',
    'privacy page prints 冀ICP备2025133062',
    /冀ICP备2025133062/
  );
  check(
    'legal/terms.html',
    'terms page prints 冀ICP备2025133062',
    /冀ICP备2025133062/
  );
  check(
    'download/index.html',
    'download page prints 冀ICP备2025133062',
    /冀ICP备2025133062/
  );
  check(
    'legal/privacy.html',
    'privacy page prints 软著认 000556723',
    /软著认 000556723/
  );
  check(
    'legal/terms.html',
    'terms page prints 软著认 000556723',
    /软著认 000556723/
  );
  check(
    'legal/privacy.html',
    'privacy page prints 电子版权认证号 2026SA0148951',
    /2026SA0148951/
  );
  check(
    'legal/terms.html',
    'terms page prints 电子版权认证号 2026SA0148951',
    /2026SA0148951/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/legal-web-debt', run };
