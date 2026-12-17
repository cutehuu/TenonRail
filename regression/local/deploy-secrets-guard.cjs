'use strict';

const { WEB_HOTFILES } = require('../manifests/web-hotfiles.cjs');
const { repoRoot } = require('../lib/repo-root.cjs');
const fs = require('fs');
const path = require('path');

async function run() {
  const lines = [];
  let ok = true;

  WEB_HOTFILES.forEach((rel) => {
    if (/\.local\.(?:php|env)$/i.test(rel)) {
      ok = false;
      lines.push('[FAIL] web-hotfiles must not include secret: ' + rel);
    }
  });

  if (ok) {
    lines.push('[OK] web-hotfiles excludes *.local.php / *.local.env');
  }

  const deployNative = path.join(repoRoot(), 'scripts', 'deploy-native-app-server.cjs');
  if (fs.existsSync(deployNative)) {
    const src = fs.readFileSync(deployNative, 'utf8');
    if (/ximu_db_config\.local\.php/.test(src)) {
      ok = false;
      lines.push('[FAIL] deploy-native-app-server.cjs references ximu_db_config.local.php');
    } else {
      lines.push('[OK] native deploy pack excludes ximu_db_config.local.php');
    }
  }

  return { ok, lines };
}

module.exports = { name: 'local/deploy-secrets-guard', run };
