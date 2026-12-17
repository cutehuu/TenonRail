'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./repo-root.cjs');

/* 2026-12-09 主人令（拆家读盘）：本模块只拼**产品件**（content/js/home 与 homeShell.js），
   产品件在 projectHome，不在机器仓。原来按 repoRoot 扫 ⇒ content/js/home scandir ENOENT，
   连带 quality-scan 丢 uncaught 红、产品提交被拦。 */
function productRoot(root) {
  try {
    const h = require('../../scripts/lib/tenonrail-paths.cjs').projectHome();
    if (h) return h;
  } catch (eH) { /* 回落调用方给的根 */ }
  return root || repoRoot();
}

function bundle(root) {
  root = productRoot(root);
  const dir = path.join(root, 'content', 'js', 'home');
  const names = fs.readdirSync(dir).filter(function (n) { return n.endsWith('.js'); }).sort();
  const parts = names.map(function (n) {
    return fs.readFileSync(path.join(dir, n), 'utf8');
  });
  parts.push(fs.readFileSync(path.join(root, 'content', 'js', 'homeShell.js'), 'utf8'));
  return parts.join('\n');
}

module.exports = { bundle };
