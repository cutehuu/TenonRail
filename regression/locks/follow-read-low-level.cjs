'use strict';
const { repoRoot } = require('../lib/repo-root.cjs');
const g = require('../../scripts/lib/tenonrail-low-level-gates.cjs');

async function run() {
  return g.assertCoverDoor(repoRoot());
}

module.exports = { name: 'locks/follow-read-low-level', run };
