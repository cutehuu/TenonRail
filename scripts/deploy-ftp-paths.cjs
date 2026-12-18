#!/usr/bin/env node
/**
 * FTP 远程路径（站点根目录可能不是 FTP 登录根）
 */
function normalizeRel(rel) {
  return String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

function getFtpRemotePrefix(env) {
  env = env || {};
  const raw = String(env.TENONRAIL_FTP_REMOTE_PREFIX || '').trim();
  if (raw) return raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const deployPath = String(env.TENONRAIL_DEPLOY_PATH || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  // 若配置了 DEPLOY_PATH 且 FTP 根为其父目录，可自动推断 tenonrail 子目录前缀（勿用绝对路径）
  if (deployPath && deployPath.endsWith('/tenonrail')) {
    return 'your-project';
  }
  return '';
}

function ftpRemotePath(env, rel) {
  rel = normalizeRel(rel);
  const prefix = getFtpRemotePrefix(env);
  if (!prefix) return '/' + rel;
  return '/' + prefix + '/' + rel;
}

/** FTP URL 路径分段 percent-encode（非 ASCII 文件名需编码，否则 Windows curl 易乱码） */
function encodeFtpUrlPath(remotePath) {
  return String(remotePath || '')
    .split('/')
    .map(function (seg) {
      return seg ? encodeURIComponent(seg) : seg;
    })
    .join('/');
}

function ftpUploadUrl(env, rel, opts) {
  opts = opts || {};
  const host = env.TENONRAIL_FTP_HOST || ''; // 公开版不内置公网 IP，须显式配置
  const port = env.TENONRAIL_FTP_PORT || '21';
  const remotePath = ftpRemotePath(env, rel);
  const pathForUrl = opts.rawPath ? remotePath : encodeFtpUrlPath(remotePath);
  return 'ftp://' + host + ':' + port + pathForUrl;
}

module.exports = {
  normalizeRel,
  getFtpRemotePrefix,
  ftpRemotePath,
  encodeFtpUrlPath,
  ftpUploadUrl,
};
