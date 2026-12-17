'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./repo-root.cjs');

function bundle(root) {
  root = require('./product-root.cjs')(root || repoRoot());
  const dir = path.join(root, 'content/js/divineModeEarlyInit/plugins/background/starfield');
  const parts = [];
  function walk(d) {
    fs.readdirSync(d).sort().forEach(function (n) {
      const p = path.join(d, n);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.js')) parts.push(fs.readFileSync(p, 'utf8'));
    });
  }
  walk(dir);
  parts.push(fs.readFileSync(path.join(root, 'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js'), 'utf8'));
  return parts.join('\n');
}

module.exports = { bundle };
