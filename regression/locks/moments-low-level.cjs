'use strict';
const { repoRoot } = require('../lib/repo-root.cjs');
const g = require('../../scripts/lib/tenonrail-low-level-gates.cjs');

async function run() {
  const root = repoRoot();
  return g.mergeGateResults([
    g.assertSheetKinds(root, ['content/js/momentsModule.js', 'content/js/momentDetailModule.js'], { optional: true }),
    g.assertCoverHelpers(root, ['api/moments.php']),
    g.assertListCatch(root, ['api/moments.php', 'api/get-moment-detail.php']),
  ]);
}

module.exports = { name: 'locks/moments-low-level', run };
