'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { WEB_HOTFILES } = require('../manifests/web-hotfiles.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let missing = 0;

  WEB_HOTFILES.forEach((rel) => {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (fs.existsSync(abs)) {
      lines.push('[OK] ' + rel);
    } else {
      missing += 1;
      lines.push('[FAIL] missing: ' + rel);
    }
  });

  if (missing) {
    lines.unshift('web hotfiles: ' + (WEB_HOTFILES.length - missing) + '/' + WEB_HOTFILES.length + ' present');
    return { ok: false, lines };
  }

  lines.unshift('web hotfiles: ' + WEB_HOTFILES.length + '/' + WEB_HOTFILES.length + ' present');
  return { ok: true, lines };
}

module.exports = { name: 'local/deploy-hotfiles', run };
