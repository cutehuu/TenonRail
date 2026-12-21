#!/usr/bin/env node
/**
 * 把 skins/packs/*.zip PUT 到 OSS skins/packs/<id>.zip。桶仍私有，读靠签名。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./deploy-local-env.cjs');
const { loadOssCfg, putFile } = require('./upload-tenonrail-apk-oss.cjs');

async function main() {
  const dir = path.join(repoRoot, 'skins', 'packs');
  const names = fs.readdirSync(dir).filter(function (n) { return /\.zip$/i.test(n); });
  if (!names.length) {
    throw new Error('no zip in skins/packs');
  }
  const cfg = loadOssCfg();
  if (!cfg.id || !cfg.secret) {
    throw new Error('missing OSS credentials');
  }
  let i;
  for (i = 0; i < names.length; i++) {
    const name = names[i];
    const key = 'skins/packs/' + name;
    const local = path.join(dir, name);
    const bytes = fs.statSync(local).size;
    console.log('[tenonrail] OSS PUT ' + key + ' (' + (bytes / 1024 / 1024).toFixed(2) + ' MB)');
    await putFile(cfg, key, local, 'application/zip');
    console.log('[tenonrail] OSS pack ok ' + name);
  }
}

if (require.main === module) {
  main().catch(function (e) {
    console.error('[tenonrail] OSS pack upload failed — ' + (e.message || e));
    process.exit(1);
  });
}

module.exports = { main };
