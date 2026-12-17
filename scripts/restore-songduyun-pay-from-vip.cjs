#!/usr/bin/env node
/**
 * 从现网 vip/common/config.php 生成 includes/tenonrail_pay_config.local.php 并 SFTP 上传
 *
 *   node scripts/restore-tenonrail-pay-from-vip.cjs
 *   node scripts/restore-tenonrail-pay-from-vip.cjs --dry-run
 */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');
const { loadDeployLocalEnv, applyToProcessEnv, repoRoot } = require('./deploy-local-env.cjs');
const { putFiles, remoteForFtpRel } = require('./deploy-sftp.cjs');

const VIP_CONFIG = path.resolve('<LOCAL_E>/【视频制作】/【网站】/www/' + TENONRAIL_HOST + '/vip/common/config.php');
const OUT_LOCAL = path.join(repoRoot, 'includes', 'tenonrail_pay_config.local.php');
const NOTIFY_URL = 'https://' + TENONRAIL_HOST + '/your-project/pay/notify_url.php';

function parseVipConfig(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const mchId = src.match(/'mch_id'\s*=>\s*'([^']+)'/);
  const mchKey = src.match(/'mch_key'\s*=>\s*'([^']+)'/);
  if (!mchId || !mchKey) {
    throw new Error('无法在 vip config 中解析 mch_id / mch_key: ' + filePath);
  }
  return { mch_id: mchId[1], mch_key: mchKey[1] };
}

function buildLocalPhp(cfg) {
  return `<?php
declare(strict_types=1);
/** 自动生成 — restore-tenonrail-pay-from-vip.cjs */
return [
    'mch_id' => ${JSON.stringify(cfg.mch_id)},
    'mch_key' => ${JSON.stringify(cfg.mch_key)},
    'notify_url' => ${JSON.stringify(NOTIFY_URL)},
];
`;
}

async function uploadOne(localFile, relPath, env) {
  await putFiles(env, [{ local: localFile, remote: remoteForFtpRel(env, relPath) }]);
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  if (!fs.existsSync(VIP_CONFIG)) {
    console.error('[tenonrail] missing vip config: ' + VIP_CONFIG);
    process.exit(1);
  }
  const cfg = parseVipConfig(VIP_CONFIG);
  const php = buildLocalPhp(cfg);
  console.log('[tenonrail] pay config mch_id=' + cfg.mch_id);
  console.log('[tenonrail] notify_url=' + NOTIFY_URL);
  if (dryRun) {
    console.log(php);
    return;
  }
  fs.writeFileSync(OUT_LOCAL, php, 'utf8');
  console.log('[tenonrail] wrote ' + OUT_LOCAL);
  applyToProcessEnv(loadDeployLocalEnv());
  await uploadOne(OUT_LOCAL, 'includes/tenonrail_pay_config.local.php', process.env);
  console.log('[tenonrail] uploaded includes/tenonrail_pay_config.local.php');
}

main().catch((e) => {
  console.error('[tenonrail] restore pay config failed — ' + ((e && e.message) || e));
  process.exit(1);
});
