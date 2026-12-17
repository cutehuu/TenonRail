'use strict';
const { repoRoot } = require('../lib/repo-root.cjs');
const g = require('../../scripts/lib/tenonrail-low-level-gates.cjs');

async function run() {
  const root = repoRoot();
  return g.mergeGateResults([
    g.assertSheetKinds(root, ['content/js/content-app.js'], { optional: true }),
    g.assertCoverHelpers(root, ['includes/sdy_discover_snap.php']),
    g.assertListCatch(root, ['api/discover/feed.php', 'api/discover/ranks.php']),
  ]);
}

module.exports = { name: 'locks/discover-low-level', run };
