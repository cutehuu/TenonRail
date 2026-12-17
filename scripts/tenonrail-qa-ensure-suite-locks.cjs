#!/usr/bin/env node
'use strict';

/**
 * 给 path-map 里还没有 regression 套件的域补最小锁（只锁 id 仍在表上）。
 *   node scripts/tenonrail-qa-ensure-suite-locks.cjs
 */

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const m = require('./lib/tenonrail-qa-path-map.cjs');

function lockSrc(id) {
  return [
    "'use strict';",
    "const fs = require('fs');",
    "const path = require('path');",
    "const { repoRoot } = require('../lib/repo-root.cjs');",
    "async function run() {",
    "  const abs = path.join(repoRoot(), 'regression', 'domains', 'path-map.json');",
    "  const map = JSON.parse(fs.readFileSync(abs, 'utf8'));",
    "  const ok = (map.domains || []).some(function (d) { return d && d.id === '" + id + "'; });",
    "  return { ok: ok, lines: [ok ? '[OK] path-map has " + id + "' : '[FAIL] path-map missing " + id + "'] };",
    "}",
    "module.exports = { name: 'locks/" + id + "-passport', run };",
    "",
  ].join('\n');
}

function main() {
  const root = repoRoot();
  const mapAbs = path.join(root, 'regression', 'domains', 'path-map.json');
  const map = m.loadPathMap(root);
  let n = 0;
  (map.domains || []).forEach(function (d) {
    if (!d || !d.id) return;
    if (m.domainHasSuite(d)) return;
    const rel = 'regression/locks/' + d.id + '-passport.cjs';
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    fs.writeFileSync(abs, lockSrc(d.id));
    d.paths = (d.paths || []).concat([rel]);
    n += 1;
    console.log('[OK] passport lock ' + d.id);
  });
  fs.writeFileSync(mapAbs, JSON.stringify(map, null, 2) + '\n');
  console.log('[qa-ensure] added ' + n + ' suite locks');
}

main();
