'use strict';
const { repoRoot } = require('../lib/repo-root.cjs');
const g = require('../../scripts/lib/tenonrail-low-level-gates.cjs');

async function run() {
  const root = repoRoot();
  return g.mergeGateResults([
    g.assertSheetKinds(root, [
      'content/js/messageListModule.js',
      'content/js/messageDetailModule.js',
    ], { optional: true }),
    g.assertCoverHelpers(root, ['api/get-conversations.php']),
    g.assertListCatch(root, ['api/get-conversations.php', 'api/get-messages.php']),
  ]);
}

module.exports = { name: 'locks/messages-low-level', run };
