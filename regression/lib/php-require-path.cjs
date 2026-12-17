'use strict';

const fs = require('fs');
const path = require('path');

/**
 * 从 PHP 源码中提取 require/require_once/return require 的字符串路径（仅静态拼接）
 * @returns {string[]}
 */
function extractRequireLiterals(content) {
  const paths = [];
  const re = /(?:require(?:_once)?|return\s+require)\s*(?:\(|\s)\s*(__DIR__|dirname\s*\(\s*__DIR__[^)]*\))\s*\.\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    paths.push({ base: m[1], rel: m[2] });
  }
  return paths;
}

function resolveDirnameExpr(baseExpr, fileDir) {
  if (baseExpr === '__DIR__') return fileDir;
  const dm = baseExpr.match(/^dirname\s*\(\s*__DIR__\s*,\s*(\d+)\s*\)$/);
  if (dm) {
    let dir = fileDir;
    const levels = parseInt(dm[1], 10) || 1;
    for (let i = 0; i < levels; i++) dir = path.dirname(dir);
    return dir;
  }
  return null;
}

/**
 * 解析 require 目标绝对路径
 */
function resolveRequireTarget(filePath, baseExpr, rel) {
  const fileDir = path.dirname(filePath);
  const baseDir = resolveDirnameExpr(baseExpr, fileDir);
  if (!baseDir) return null;
  return path.normalize(path.join(baseDir, rel));
}

/**
 * 模拟服务器 open_basedir=/www/.../other-project/：目标须在 other-project 根内
 */
function isUnderXimuRoot(resolved, ximuRoot) {
  const rel = path.relative(ximuRoot, resolved);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function scanDbBootstrapFiles(ximuRoot) {
  const hits = [];
  const patterns = ['api/db_connect.php', '**/api/db_connect.php', '**/api/db_config.php'];

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const ent of entries) {
      if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'vendor') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
        continue;
      }
      if (!ent.isFile()) continue;
      const base = ent.name;
      if (base !== 'db_connect.php' && base !== 'db_config.php') continue;
      if (!full.includes(path.sep + 'api' + path.sep)) continue;
      hits.push(full);
    }
  }

  walk(ximuRoot);

  const issues = [];
  for (const filePath of hits) {
    const content = fs.readFileSync(filePath, 'utf8');
    const relFile = path.relative(ximuRoot, filePath).replace(/\\/g, '/');
    const literals = extractRequireLiterals(content);
    for (const lit of literals) {
      const target = resolveRequireTarget(filePath, lit.base, lit.rel);
      if (!target) continue;
      if (!isUnderXimuRoot(target, ximuRoot)) {
        issues.push({
          file: relFile,
          require: lit.base + " . '" + lit.rel + "'",
          resolved: path.relative(ximuRoot, target).replace(/\\/g, '/'),
          reason: 'escapes other-project root (open_basedir)',
        });
      }
    }
    // goldpnl 动态路径
    const dyn = content.match(/dirname\s*\(\s*__DIR__\s*,\s*(\d+)\s*\)\s*\.\s*['"]([^'"]+)['"]/g);
    if (dyn) {
      dyn.forEach((chunk) => {
        const dm = chunk.match(/dirname\s*\(\s*__DIR__\s*,\s*(\d+)\s*\)\s*\.\s*['"]([^'"]+)['"]/);
        if (!dm) return;
        const target = resolveRequireTarget(filePath, 'dirname(__DIR__, ' + dm[1] + ')', dm[2]);
        if (target && !isUnderXimuRoot(target, ximuRoot)) {
          issues.push({
            file: relFile,
            require: chunk,
            resolved: path.relative(ximuRoot, target).replace(/\\/g, '/'),
            reason: 'escapes other-project root (open_basedir)',
          });
        }
      });
    }
  }

  return { files: hits.map((f) => path.relative(ximuRoot, f).replace(/\\/g, '/')), issues };
}

module.exports = {
  extractRequireLiterals,
  resolveRequireTarget,
  isUnderXimuRoot,
  scanDbBootstrapFiles,
};
