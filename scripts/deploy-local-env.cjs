#!/usr/bin/env node
/**
 * 读取 scripts/deploy.local.env（不入库）
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const repoRoot = path.resolve(__dirname, '..');
const envPath = path.join(repoRoot, 'scripts', 'deploy.local.env');

function snapshotConfigPath() {
  const frozen = process.env.TENONRAIL_SHIP_READ_ROOT;
  if (!frozen || path.relative(repoRoot, frozen) !== '') return '';
  const primary = process.env.TENONRAIL_MAIN_ROOT;
  if (!primary || !path.isAbsolute(primary) || path.relative(repoRoot, primary) === '') {
    throw new Error('发版快照缺主仓配置来源，停止读取和生成凭据');
  }
  return path.join(primary, 'scripts', 'deploy.local.env');
}

function readEnvFile(file) {
  let contents;
  try { contents = fs.readFileSync(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  const out = {};
  for (const line of contents.split(/\r?\n/)) {
    const text = line.trim();
    if (!text || text[0] === '#') continue;
    const equals = text.indexOf('=');
    if (equals < 0) continue;
    out[text.slice(0, equals).trim()] = text.slice(equals + 1).trim();
  }
  return out;
}

function loadProjectDeployEnv() {
  const source = readEnvFile(snapshotConfigPath() || envPath);
  const env = Object.fromEntries(Object.entries(source).filter(([key]) => !key.startsWith('XIMU_')));
  // 仅兼容已明确放入本项目配置的旧令牌字段。部署目的地和 SSH 身份只认项目字段。
  if (!env.TENONRAIL_DEPLOY_UNPACK_TOKEN && source.XIMU_DEPLOY_UNPACK_TOKEN) {
    env.TENONRAIL_DEPLOY_UNPACK_TOKEN = source.XIMU_DEPLOY_UNPACK_TOKEN;
  }
  return env;
}

function loadDeployLocalEnv() {
  return loadProjectDeployEnv();
}

function ensureUnpackToken(env) {
  env = env || loadDeployLocalEnv();
  if (env.TENONRAIL_DEPLOY_UNPACK_TOKEN) {
    return env.TENONRAIL_DEPLOY_UNPACK_TOKEN;
  }
  if (snapshotConfigPath()) throw new Error('主仓发布配置缺解包 token，冻结树禁止生成凭据');
  const token = crypto.randomBytes(24).toString('hex');
  const line = 'TENONRAIL_DEPLOY_UNPACK_TOKEN=' + token;
  fs.appendFileSync(envPath, (fs.existsSync(envPath) ? '\n' : '') + line + '\n', 'utf8');
  console.log('[tenonrail] generated TENONRAIL_DEPLOY_UNPACK_TOKEN in scripts/deploy.local.env');
  env.TENONRAIL_DEPLOY_UNPACK_TOKEN = token;
  return token;
}

function applyToProcessEnv(env) {
  env = env || loadDeployLocalEnv();
  Object.keys(env).forEach((key) => {
    process.env[key] = env[key];
  });
  return env;
}

module.exports = {
  repoRoot,
  envPath,
  loadDeployLocalEnv,
  loadProjectDeployEnv,
  ensureUnpackToken,
  applyToProcessEnv,
};
