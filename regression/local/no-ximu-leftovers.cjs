'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

/** 从喜木 fork 留下、鲁班锁不应再出现的路径 */
const FORBIDDEN = [
  'scripts/build-qimen-bundle.cjs',
  'scripts/build-meihua-bundle.cjs',
  'scripts/build-luopan-bundle.cjs',
  'scripts/build-home-shell-bundle.cjs',
  'scripts/build-all-bundles.cjs',
  'scripts/adapt-luopan-comments.cjs',
  'scripts/upload-other-project-apk-ftp.cjs',
  'scripts/upload-ota-geo-provinces-ftp.cjs',
  'scripts/mobile-app-export.php',
  'qimen',
  'meihua',
  'luopan',
  '6yao',
];

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  FORBIDDEN.forEach((rel) => {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (fs.existsSync(abs)) {
      ok = false;
      lines.push('[FAIL] leftover still present: ' + rel);
    }
  });
  if (ok) {
    lines.push('[OK] no qimen/luopan/other-project-apk leftover scripts');
  }
  return { ok, lines };
}

module.exports = { name: 'local/no-other-project-leftovers', run };
