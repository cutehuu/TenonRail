'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();
/**
 * 解压 API IP 白名单：读写本地 env、探测出口 IP、被拦时自动补录（凭本机 FTP 上传配置）。
 */
const fs = require('fs');
const { createHash } = require('node:crypto');
const http = require('http');
const https = require('https');
const path = require('path');
const { envPath, ensureUnpackToken } = require('./deploy-local-env.cjs');

const DEFAULT_ALLOWED_IPS =
  '10.0.34.238,10.0.39.108,10.0.39.132,119.250.165.104,10.0.66.147,10.0.65.189';

function parseAllowedIps(env) {
  return String((env && env.SDY_DEPLOY_UNPACK_ALLOWED_IPS) || DEFAULT_ALLOWED_IPS)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isIpv4(ip) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(String(ip || '')) &&
    String(ip)
      .split('.')
      .every((p) => {
        const n = Number(p);
        return n >= 0 && n <= 255;
      });
}

function persistAllowedIps(list, filePath) {
  const target = filePath || envPath;
  const value = list.join(',');
  if (!fs.existsSync(target)) {
    fs.writeFileSync(target, 'SDY_DEPLOY_UNPACK_ALLOWED_IPS=' + value + '\n', 'utf8');
    return;
  }
  let text = fs.readFileSync(target, 'utf8');
  if (/^SDY_DEPLOY_UNPACK_ALLOWED_IPS=/m.test(text)) {
    text = text.replace(/^SDY_DEPLOY_UNPACK_ALLOWED_IPS=.*$/m, 'SDY_DEPLOY_UNPACK_ALLOWED_IPS=' + value);
  } else {
    text =
      text.replace(/\s*$/, '') +
      '\n# 解压 API 客户端 IP 白名单（逗号分隔；被拦时脚本可自动追加本机出口 IP）\nSDY_DEPLOY_UNPACK_ALLOWED_IPS=' +
      value +
      '\n';
  }
  fs.writeFileSync(target, text, 'utf8');
}

/* 白名单上限。出口 IP 一换就追加一个，久了会变成一个只增不减的清单：
   既让配置越来越长，也让「这次到底认的是哪个 IP」越来越难查。留最近 12 个够覆盖
   多线路 + 偶发重播；更早的出口按运营商回收规律也不会再回来。 */
const MAX_ALLOWED_IPS = 12;

function mergeAllowedIp(env, ip, opts) {
  opts = opts || {};
  if (!isIpv4(ip)) {
    throw new Error('无效公网 IP：' + String(ip));
  }
  let list = parseAllowedIps(env);
  if (!list.includes(ip)) {
    list.push(ip);
  }
  if (list.length > MAX_ALLOWED_IPS) {
    list = list.slice(list.length - MAX_ALLOWED_IPS);
  }
  env.SDY_DEPLOY_UNPACK_ALLOWED_IPS = list.join(',');
  if (opts.persist !== false) {
    persistAllowedIps(list, opts.envFilePath);
  }
  return list;
}

function fetchText(url, timeoutMs) {
  timeoutMs = timeoutMs || 10000;
  return new Promise((resolve, reject) => {
    const lib = String(url).startsWith('https') ? https : http;
    const req = lib.get(url, { timeout: timeoutMs }, (res) => {
      let raw = '';
      res.on('data', (c) => {
        raw += c;
      });
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error('HTTP ' + res.statusCode + ' ' + url));
          return;
        }
        resolve(String(raw || '').trim());
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout ' + url));
    });
  });
}

async function detectPublicIp() {
  const urls = ['https://ifconfig.me/ip', 'https://api.ipify.org', 'https://icanhazip.com'];
  const errors = [];
  for (let i = 0; i < urls.length; i++) {
    try {
      const raw = await fetchText(urls[i], 8000);
      const ip = String(raw).split(/\s+/)[0].trim();
      if (isIpv4(ip)) {
        return ip;
      }
      errors.push(urls[i] + ' -> ' + raw.slice(0, 40));
    } catch (e) {
      errors.push(urls[i] + ': ' + (e && e.message ? e.message : e));
    }
  }
  throw new Error('无法获取本机公网 IP（' + errors.join('; ') + '）');
}

function stagingRelativePath(env) {
  const configured = String(env.SDY_FTP_STAGING_ZIP || 'sample-project-deploy-staging.zip').replace(/\\/g, '/');
  const name = path.posix.basename(configured);
  if (!/^[a-z0-9][a-z0-9._-]{0,100}\.zip$/i.test(name)) throw new Error('解包暂存文件名非法');
  return name;
}

function privateStagingBase(env) {
  const configured = String(env.SDY_DEPLOY_PATH || require('./lib/tenonrail-project-config.cjs').get(undefined,'server.deployPath'));
  if (!/^\/[a-z0-9/_-]+(?:[.][a-z0-9/_-]+)*\/?$/i.test(configured)
      || configured === '/tmp' || configured.startsWith('/tmp/')) throw new Error('站点物理根不可用于计算发布暂存目录');
  const root = path.posix.normalize(configured).replace(/\/$/, '');
  const id = createHash('sha256').update(root).digest('hex').slice(0, 24);
  return '/tmp/sample-project-release-' + id + '/' + stagingRelativePath(env);
}

function writeUnpackConfigPhp(env, destPath) {
  const unpackToken = ensureUnpackToken(env);
  const allowedIps = parseAllowedIps(env);
  const stagingName = privateStagingBase(env);
  const php =
    '<?php\n' +
    'declare(strict_types=1);\n' +
    'return [\n' +
    "  'token' => " +
    JSON.stringify(unpackToken) +
    ',\n' +
    "  'staging_zip' => " + JSON.stringify(stagingName) + ',\n' +
    "  'webroot' => dirname(__DIR__),\n" +
    "  'allowed_ips' => " +
    JSON.stringify(allowedIps) +
    ',\n' +
    '];\n';
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, php, 'utf8');
  return destPath;
}

/**
 * 发版前预检：把「当前出口 IP」提前补进白名单，而不是等解压 API 拒了再 heal。
 *
 * 为什么要提前：heal 是在 zip 传完之后才触发的——200MB 传了十几分钟，被一句「IP 未授权」退回来，
 * 补完白名单再重传一遍。11-11 那次就是这么白扔的。既然出口 IP 的变化在发版开始就能测到，
 * 就应该在上传**之前**对齐，让 bootstrap 上传的那份配置直接带上新 IP，一次都不用重传。
 *
 * 探测失败不阻塞（网络本来就不通时，重试层会自己分型处置），只记一笔。
 */
async function ensureCurrentEgressIp(env, opts) {
  const o = opts || {};
  let ip = String(o.ip || '').trim();
  if (!ip) {
    try {
      const net = require('./lib/tenonrail-net-retry.cjs');
      const probe = await net.detectEgressIp({ timeoutMs: o.timeoutMs || 5000 });
      ip = probe.ip || '';
    } catch (eProbe) {
      return { ip: '', added: false, list: parseAllowedIps(env), error: String((eProbe && eProbe.message) || eProbe) };
    }
  }
  if (!isIpv4(ip)) {
    return { ip: '', added: false, list: parseAllowedIps(env), error: '探测不到出口 IP' };
  }
  const before = parseAllowedIps(env);
  if (before.includes(ip)) {
    return { ip: ip, added: false, list: before, evicted: [] };
  }
  const list = mergeAllowedIp(env, ip, { persist: o.persist !== false, envFilePath: o.envFilePath });
  const evicted = before.filter(function (x) { return list.indexOf(x) < 0; });
  return { ip: ip, added: true, list: list, evicted: evicted, before: before };
}

async function withUnpackIpAutoHeal(env, triggerUnpackFn, reuploadConfigFn, opts) {
  opts = opts || {};
  try {
    return await triggerUnpackFn(env);
  } catch (e) {
    const msg = String((e && e.message) || e);
    const denied = /IP\s*未授权/.test(msg) || (e && e.code === 'UNPACK_IP_DENIED');
    if (!denied) {
      throw e;
    }
    let ip = e && e.clientIp && isIpv4(e.clientIp) ? e.clientIp : null;
    if (!ip) {
      console.warn('[sample-project] unpack IP denied — detecting this machine public IP…');
      const detect = typeof opts.detectIp === 'function' ? opts.detectIp : detectPublicIp;
      ip = await detect();
    } else {
      console.warn('[sample-project] unpack IP denied — server saw client_ip=' + ip);
    }
    const before = parseAllowedIps(env);
    if (before.includes(ip)) {
      throw new Error(
        'IP 未授权且本机出口 ' +
          ip +
          ' 已在白名单；请核对服务端 REMOTE_ADDR 是否经 CDN/反代改写（' +
          msg +
          '）'
      );
    }
    const list = mergeAllowedIp(env, ip, {
      persist: opts.persist,
      envFilePath: opts.envFilePath,
    });
    console.log('[sample-project] auto-added unpack IP ' + ip + ' → allowed_ips=' + list.join(','));
    await Promise.resolve(reuploadConfigFn(env));
    return await triggerUnpackFn(env);
  }
}

module.exports = {
  DEFAULT_ALLOWED_IPS,
  parseAllowedIps,
  isIpv4,
  persistAllowedIps,
  mergeAllowedIp,
  detectPublicIp,
  writeUnpackConfigPhp,
  stagingRelativePath,
  privateStagingBase,
  withUnpackIpAutoHeal,
  ensureCurrentEgressIp,
  MAX_ALLOWED_IPS,
};
