#!/usr/bin/env node
/**
 * 从喜木同步登录 DB 配置到鲁班锁
 *
 * 优先级：
 *   1. SFTP 下载 /other-project/includes/ximu_db_config.local.php（线上喜木，与登录层一致）
 *   2. <PROJECT_HOME>\_ximu-seed\includes\ximu_db_config.local.php
 *
 * 用法：
 *   node scripts/sync-login-db-from-other-project.cjs
 *   node scripts/sync-login-db-from-other-project.cjs --dry-run
 */
const fs = require('fs');
const path = require('path');
const { loadDeployLocalEnv, applyToProcessEnv, repoRoot } = require('./deploy-local-env.cjs');
const { putFiles, getFile, remoteForFtpRel, siteRoot } = require('./deploy-sftp.cjs');

const UPLOAD_REL = 'includes/tenonrail_db_config.local.php';
const XIMU_LOCAL_REL = path.join('_ximu-seed', 'includes', 'ximu_db_config.local.php');
const XIMU_REL = 'includes/ximu_db_config.local.php';

function matchConfig(content, key) {
  const re = new RegExp("['\"]" + key + "['\"]\\s*=>\\s*['\"]([^'\"]*)['\"]", 'i');
  const m = String(content || '').match(re);
  return m ? m[1] : '';
}

function phpString(value) {
  return "'" + String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

function parsePhpDbConfig(content) {
  return {
    host: matchConfig(content, 'host') || '127.0.0.1',
    port: Number(matchConfig(content, 'port') || '3306'),
    dbname: matchConfig(content, 'dbname') || 'x',
    username: matchConfig(content, 'username') || 'root',
    password: matchConfig(content, 'password') || '',
  };
}

function buildTenonrailLocalPhp(cfg) {
  return (
    '<?php\r\n' +
    '/**\r\n' +
    ' * 服务器数据库凭据（由 sync-login-db-from-other-project.cjs 自喜木配置同步）\r\n' +
    ' */\r\n' +
    'declare(strict_types=1);\r\n\r\n' +
    'return [\r\n' +
    "    'host' => " + phpString(cfg.host) + ',\r\n' +
    "    'port' => " + cfg.port + ',\r\n' +
    "    'dbname' => " + phpString(cfg.dbname) + ',\r\n' +
    "    'username' => " + phpString(cfg.username) + ',\r\n' +
    "    'password' => " + phpString(cfg.password) + ',\r\n' +
    "    'charset' => 'utf8mb4',\r\n" +
    '];\r\n'
  );
}

function readLocalXimuConfig() {
  const localPath = path.join(repoRoot, XIMU_LOCAL_REL);
  if (!fs.existsSync(localPath)) {
    return null;
  }
  const body = fs.readFileSync(localPath, 'utf8');
  if ((body.match(/password['"]\s*=>\s*['"]CHANGE_ME['"]/i) || []).length) {
    console.warn('[tenonrail] other-project local config still CHANGE_ME — skip local file');
    return null;
  }
  return { source: localPath, body };
}

async function downloadXimuConfig(env) {
  const staging = path.join(repoRoot, '.cache', 'sync-login-db');
  const out = path.join(staging, 'ximu_db_config.local.php');
  const remote = siteRoot(env).parent + '/other-project/' + XIMU_REL;
  await getFile(env, remote, out);
  if (!fs.existsSync(out) || fs.statSync(out).size < 32) {
    throw new Error('SFTP 下载喜木 DB 配置失败: ' + remote);
  }
  return { source: 'sftp:' + remote, body: fs.readFileSync(out, 'utf8') };
}

async function uploadTenonrailLocal(localFile, env) {
  await putFiles(env, [{ local: localFile, remote: remoteForFtpRel(env, UPLOAD_REL) }]);
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const env = applyToProcessEnv(loadDeployLocalEnv());
  let picked = null;

  if (!dryRun) {
    try {
      picked = await downloadXimuConfig(env);
    } catch (e) {
      console.warn('[tenonrail] SFTP 喜木配置失败，尝试本地文件: ' + (e.message || e));
    }
  } else {
    console.log('[tenonrail] dry-run: would SFTP download other-project ' + XIMU_REL);
  }

  if (!picked) {
    picked = readLocalXimuConfig();
  }

  if (!picked) {
    if (dryRun) {
      console.log('[tenonrail] dry-run: would SFTP download other-project ' + XIMU_REL);
      return;
    }
    picked = await downloadXimuConfig(env);
  }

  const cfg = parsePhpDbConfig(picked.body);
  if (!cfg.password || cfg.password === 'CHANGE_ME') {
    console.error('[tenonrail] 喜木 DB 密码未配置（CHANGE_ME）');
    process.exit(1);
  }

  const outBody = buildTenonrailLocalPhp(cfg);
  const staging = path.join(repoRoot, '.cache', 'sync-login-db');
  fs.mkdirSync(staging, { recursive: true });
  const outPath = path.join(staging, 'tenonrail_db_config.local.php');
  fs.writeFileSync(outPath, outBody, 'utf8');

  console.log('[tenonrail] source: ' + picked.source);
  console.log('[tenonrail] prepared ' + UPLOAD_REL + ' db=' + cfg.dbname + ' user=' + cfg.username);

  if (dryRun) {
    console.log('[tenonrail] dry-run（不上传）');
    return;
  }

  await uploadTenonrailLocal(outPath, env);
  console.log('[tenonrail] uploaded ' + UPLOAD_REL);
  console.log('[tenonrail] sync done — 请在宝塔重载 PHP-FPM 后重试登录');
}

main().catch((e) => {
  console.error('[tenonrail] sync failed — ' + ((e && e.message) || e));
  process.exit(1);
});
