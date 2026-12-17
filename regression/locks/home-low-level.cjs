'use strict';
const { repoRoot } = require('../lib/repo-root.cjs');
const g = require('../../scripts/lib/tenonrail-low-level-gates.cjs');

async function run() {
  const root = repoRoot();
  return g.mergeGateResults([
    g.assertSheetKinds(root, ['content/js/homeShell.js', 'content/js/home/home-catalog.js', 'content/js/home/home-dirs.js', 'content/js/home/home-recommend.js'], { optional: true }),
    g.assertCoverHelpers(root, [
      'includes/media/work_audio.php',
      'includes/media/home_recommend_ssr.php',
      'includes/media/author_home_query.php',
      'includes/media/tingdan_query.php',
    ]),
    g.assertListCatch(root, [
      'api/library/home-foryou.php',
      'api/library/home-tingdan.php',
      'api/library/home-guji.php',
      'api/library/home-author.php',
    ]),
  ]);
}

module.exports = { name: 'locks/home-low-level', run };
