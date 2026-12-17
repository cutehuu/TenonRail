#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..');
const phpBin = process.env.PHP_BIN || 'php';

function runPhp(code) {
  return execFileSync(phpBin, ['-r', code], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function assertEqual(label, actual, expected) {
  if (actual !== expected) {
    throw new Error(`${label} 期望 ${expected}，实际 ${actual}`);
  }
  console.log(`[OK] ${label}: ${actual}`);
}

(function main() {
  const sample = path.join(repoRoot, 'content', 'js', 'content-app.js');
  const expected = String(Math.floor(fs.statSync(sample).mtimeMs / 1000));

  const checks = [
    {
      label: 'content-app.js file version',
      code: "require 'content/version.php'; echo TenonRailContentVersionManager::getFileVersion('js/content-app.js');",
    },
    {
      label: 'manifest revision max mtime',
      code: "require 'includes/tenonrail_asset_manifest_core.php'; $m = tenonrail_asset_manifest_for_scope('content'); echo $m['revision'];",
    },
  ];

  console.log('[tenonrail] expected mtime (content-app.js) = ' + expected);
  for (const check of checks) {
    const actual = runPhp(check.code);
    assertEqual(check.label, actual, expected);
  }
  console.log('[tenonrail] filemtime versioning verified');
})();
