'use strict';
const { repoRoot } = require('../lib/repo-root.cjs');
const g = require('../../scripts/lib/tenonrail-low-level-gates.cjs');

async function run() {
  const root = repoRoot();
  return g.mergeGateResults([
    g.assertSheetKinds(root, ['content/js/tenonrailLibrary.js'], { optional: true }),
    g.assertCoverHelpers(root, [
      'includes/media/works_query.php',
      'includes/media/work_audio.php',
      'includes/media/category_query.php',
      'includes/media/tingdan_query.php',
    ]),
    g.assertListCatch(root, [
      'api/content/works.php',
      'api/library/playlists.php',
      'api/content/catalog.php',
    ]),
  ]);
}

module.exports = { name: 'locks/library-low-level', run };
