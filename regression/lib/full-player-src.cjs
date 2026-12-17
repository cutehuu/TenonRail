'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./repo-root.cjs');

function bundle(root) {
  root = require('./product-root.cjs')(root || repoRoot());
  const dir = path.join(root, 'content', 'player-shell', 'full');
  const names = fs.readdirSync(dir).filter(function (n) { return n.endsWith('.js'); }).sort();
  const parts = names.map(function (n) {
    return fs.readFileSync(path.join(dir, n), 'utf8');
  });
  parts.push(fs.readFileSync(path.join(root, 'content', 'player-shell', 'fullPlayerView.js'), 'utf8'));
  return parts.join('\n');
}

module.exports = { bundle };
