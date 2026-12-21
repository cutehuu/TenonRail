'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { scanDbBootstrapFiles } = require('../lib/php-require-path.cjs');

async function run() {
  const root = repoRoot();
  const { files, issues } = scanDbBootstrapFiles(root);
  const lines = ['scanned ' + files.length + ' db bootstrap file(s)'];
  files.forEach((f) => lines.push('  · ' + f));

  if (issues.length) {
    issues.forEach((i) => {
      lines.push('[FAIL] ' + i.file + ': ' + i.require + ' → ' + i.resolved + ' (' + i.reason + ')');
    });
    return { ok: false, lines };
  }

  lines.push('[OK] all db bootstrap require paths stay under tenonrail/ (open_basedir safe)');
  return { ok: true, lines };
}

module.exports = { name: 'local/db-connect-paths', run };
