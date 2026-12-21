'use strict';
/**
 * 客栈拆句共用：SFTP 上传 ypb / ypb-pc / js / api / includes（站点根，非 tenonrail/ 子目录）。
 */
const fs = require('fs');
const { loadDeployLocalEnv, applyToProcessEnv } = require('./deploy-local-env.cjs');
const { putFiles, siteRoot } = require('./deploy-sftp.cjs');

const FILES = [
  ['<PROJECT_HOME>/ypb.php', 'ypb.php'],
  ['<PROJECT_HOME>/ypb-pc.php', 'ypb-pc.php'],
  ['<PROJECT_HOME>/js/tenonrailYinDuiYiSplit.js', 'js/tenonrailYinDuiYiSplit.js'],
  ['<PROJECT_HOME>/api/lyric-split.php', 'api/lyric-split.php'],
  ['<PROJECT_HOME>/api/db_connect.php', 'api/db_connect.php'],
  ['<PROJECT_HOME>/includes/sdy_lyric_split.php', 'includes/sdy_lyric_split.php'],
  ['<PROJECT_HOME>/includes/sdy_lyric_split_put.php', 'includes/sdy_lyric_split_put.php'],
];

async function main() {
  const env = applyToProcessEnv(loadDeployLocalEnv());
  const parent = siteRoot(env).parent;
  const items = [];
  for (const [local, rel] of FILES) {
    if (!fs.existsSync(local)) {
      console.error('[kezhan-yin] missing', local);
      process.exit(1);
    }
    console.log('[kezhan-yin] upload', rel);
    items.push({ local: local, remote: parent + '/' + rel.replace(/\\/g, '/') });
  }
  await putFiles(env, items);
  console.log('[kezhan-yin] ok');
}

main().catch((e) => {
  console.error('[kezhan-yin] ' + ((e && e.message) || e));
  process.exit(1);
});
