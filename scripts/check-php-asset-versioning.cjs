#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const ignoreDirNames = new Set(['.git', 'node_modules', 'vendor', '服务器端']);
const ignorePathParts = [
  `${path.sep}api${path.sep}`,
  `${path.sep}docs${path.sep}`,
];
const phpFiles = [];

walk(rootDir);

const findings = [];
for (const filePath of phpFiles) {
  const content = fs.readFileSync(filePath, 'utf8');
  const relativePath = path.relative(rootDir, filePath).replace(/\\/g, '/');
  scanPhpFile(relativePath, content, findings);
}

if (findings.length === 0) {
  console.log('OK: no unversioned local static asset references found in scanned PHP files.');
  process.exit(0);
}

console.error(`Found ${findings.length} potential unversioned local static asset reference(s):`);
for (const item of findings) {
  console.error(`- ${item.file}:${item.line}`);
  console.error(`  ${item.snippet}`);
}
process.exit(1);

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (ignoreDirNames.has(entry.name)) {
        continue;
      }
      if (ignorePathParts.some((part) => fullPath.includes(part))) {
        continue;
      }
      walk(fullPath);
      continue;
    }
    if (entry.isFile() && fullPath.toLowerCase().endsWith('.php')) {
      phpFiles.push(fullPath);
    }
  }
}

function scanPhpFile(relativePath, content, findings) {
  const lines = content.split(/\r?\n/);
  const attrRegex = /<(?:link|script|img)\b[^>]*\b(?:href|src)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;

  lines.forEach((line, index) => {
    let match;
    while ((match = attrRegex.exec(line)) !== null) {
      const raw = match[1] || match[2] || '';
      const value = raw.trim();
      if (!value) continue;
      if (!isLocalStaticAsset(value)) continue;
      if (hasVersionQuery(value)) continue;
      if (isDynamicPhpExpression(value)) continue;
      findings.push({
        file: relativePath,
        line: index + 1,
        snippet: line.trim(),
      });
    }
  });
}

function isLocalStaticAsset(value) {
  if (/^(https?:)?\/\//i.test(value)) return false;
  if (/^(data|javascript|mailto|tel):/i.test(value)) return false;
  if (value.startsWith('#')) return false;
  if (value.includes('<?php')) return true;

  const cleanValue = value.split('?')[0].split('#')[0].toLowerCase();
  return /\.(css|js|png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|ttf|otf)$/.test(cleanValue);
}

function hasVersionQuery(value) {
  return /[?&]v=/.test(value) || /[?&](ver|version|mtime|hash)=/i.test(value);
}

function isDynamicPhpExpression(value) {
  if (!value.includes('<?php')) return false;
  return /(VersionManager|filemtime|getVersionedUrl|renderCssTags|renderJsTags|vip_asset_url|vip_parent_asset_url|ximu_vip_root_asset_url|versionedUrl|getFileVersion|getGeoProvinceVersions|_liuyaoCoinHeadImg|_liuyaoCoinTailImg|ximu_liuyao_ximu_img|userAvatar)/.test(value);
}
