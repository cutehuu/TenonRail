'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const g = require('../../scripts/lib/tenonrail-low-level-gates.cjs');

async function run() {
  const root = repoRoot();
  const fullDir = path.join(root, 'content', 'player-shell', 'full');
  const fulls = fs.readdirSync(fullDir).filter(function (n) { return n.endsWith('.js'); }).sort().map(function (n) {
    return 'content/player-shell/full/' + n;
  });
  const files = [
    'content/js/tenonrailNativePlayer.js',
    'content/js/playerDocExport.js',
    'content/player-shell/fullPlayerView.js',
  ].concat(fulls);
  return g.assertSheetKinds(root, files);
}

module.exports = { name: 'locks/player-native-low-level', run };
