'use strict';
const { repoRoot } = require('../lib/repo-root.cjs');
const g = require('../../scripts/lib/tenonrail-low-level-gates.cjs');

async function run() {
  return g.assertExtrasZ(repoRoot());
}

module.exports = { name: 'locks/player-web-low-level', run };
