'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./repo-root.cjs');

function walk(dir, out) {
  fs.readdirSync(dir).forEach(function (name) {
    const abs = path.join(dir, name);
    if (fs.statSync(abs).isDirectory()) walk(abs, out);
    else if (name.endsWith('.php')) out.push(abs);
  });
}

function bundle(root) {
  root = require('./product-root.cjs')(root || repoRoot());
  const parts = [fs.readFileSync(path.join(root, 'content', 'index.php'), 'utf8')];
  const dir = path.join(root, 'content', 'partials');
  const files = [];
  walk(dir, files);
  files.sort().forEach(function (abs) {
    parts.push(fs.readFileSync(abs, 'utf8'));
  });
  return parts.join('\n');
}

module.exports = { bundle };
