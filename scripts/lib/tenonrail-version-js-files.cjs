'use strict';

/**
 * 鲁班锁 · 读 content/version-lists 合并后的 JS 加载顺序（与 TenonRailContentVersionManager::jsFiles 同序）
 */
const fs = require('fs');
const path = require('path');

function parsePhpStringList(src) {
  const out = [];
  const re = /'([^']+)'/g;
  let hit;
  while ((hit = re.exec(String(src || '')))) {
    out.push(hit[1]);
  }
  return out;
}

function collectJsFiles(repoRoot) {
  /* 2026-12-09 主人令（拆家读盘）：这是产品面读取（content/version-lists），
     产品件在 projectHome。夹具/临时根里已有 manifest.php 时用它，否则落项目仓；
     原来一律按机器仓 ⇒ content/version-lists/manifest.php ENOENT（vip 套件整把崩）。 */
  let base = repoRoot;
  try {
    const probe = path.join(repoRoot, 'content', 'version-lists', 'manifest.php');
    if (!fs.existsSync(probe)) {
      const h = require('./tenonrail-paths.cjs').projectHome();
      if (h) base = h;
    }
  } catch (eB) { /* 回落调用方根 */ }
  const listsDir = path.join(base, 'content', 'version-lists');
  const manifestSrc = fs.readFileSync(path.join(listsDir, 'manifest.php'), 'utf8');
  const order = parsePhpStringList(manifestSrc).filter(function (n) {
    return /\.php$/.test(n);
  });
  const out = [];
  order.forEach(function (name) {
    const chunkSrc = fs.readFileSync(path.join(listsDir, name), 'utf8');
    parsePhpStringList(chunkSrc).forEach(function (rel) {
      if (/\.js$/.test(rel)) out.push(rel);
    });
  });
  return out;
}

module.exports = {
  collectJsFiles,
  parsePhpStringList,
};
