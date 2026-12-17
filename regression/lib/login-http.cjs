'use strict';

const fs = require('fs');
const https = require('https');
const path = require('path');
const { bodyLooksLikePhpError } = require('./http-fetch.cjs');
const { repoRoot } = require('./repo-root.cjs');

const UA = 'TenonRailRegression/1.0';
const NATIVE_UA = 'TenonRailApp TenonRailRegression';

function postForm(url, fields, extraHeaders) {
  return new Promise((resolve, reject) => {
    const body = new URLSearchParams(fields).toString();
    const u = new URL(url);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: 'POST',
        headers: Object.assign(
          {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(body),
            'User-Agent': UA,
            ...(process.env.TENONRAIL_REGRESSION_TOKEN ? { 'X-SDY-Regression-Token': process.env.TENONRAIL_REGRESSION_TOKEN } : {}),
          },
          extraHeaders || {}
        ),
        timeout: 20000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () =>
          resolve({ status: res.statusCode, body: raw, headers: res.headers })
        );
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.write(body);
    req.end();
  });
}

function getJson(url, extraHeaders) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: 'GET',
        headers: Object.assign(
          {
            'User-Agent': UA,
            Accept: 'application/json',
            ...(process.env.TENONRAIL_REGRESSION_TOKEN ? { 'X-SDY-Regression-Token': process.env.TENONRAIL_REGRESSION_TOKEN } : {}),
          },
          extraHeaders || {}
        ),
        timeout: 20000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () =>
          resolve({ status: res.statusCode, body: raw, headers: res.headers })
        );
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.end();
  });
}

function mergeSetCookies(headers, jar) {
  const out = Object.assign({}, jar || {});
  const raw = headers && headers['set-cookie'];
  if (!raw) {
    return out;
  }
  const list = Array.isArray(raw) ? raw : [raw];
  list.forEach((line) => {
    const part = String(line || '').split(';')[0];
    const eq = part.indexOf('=');
    if (eq > 0) {
      out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
    }
  });
  return out;
}

function cookieHeader(jar) {
  return Object.keys(jar || {})
    .map((k) => k + '=' + jar[k])
    .join('; ');
}

function parseLoginJson(body) {
  if (bodyLooksLikePhpError(body)) return { error: 'PHP error in body' };
  try {
    return { json: JSON.parse(body) };
  } catch (e) {
    return { error: 'not JSON' };
  }
}

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .forEach((line) => {
      const t = line.trim();
      if (!t || t[0] === '#') return;
      const i = t.indexOf('=');
      if (i < 0) return;
      out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
    });
  return out;
}

/**
 * 真实账号：TENONRAIL_REGRESSION_* → XIMU_REGRESSION_* → 同机 other-project/scripts/deploy.local.env
 */
function resolveRegressionAccounts() {
  const accounts = [];
  const ximuEnv = parseEnvFile(path.join(repoRoot(), '..', 'other-project', 'scripts', 'deploy.local.env'));

  const u1 =
    process.env.TENONRAIL_REGRESSION_LOGIN_USER ||
    process.env.TENONRAIL_REGRESSION_USER ||
    process.env.XIMU_REGRESSION_LOGIN_USER ||
    process.env.XIMU_REGRESSION_USER ||
    ximuEnv.XIMU_REGRESSION_LOGIN_USER ||
    ximuEnv.XIMU_REGRESSION_USER;
  const p1 =
    process.env.TENONRAIL_REGRESSION_LOGIN_PASS ||
    process.env.TENONRAIL_REGRESSION_PASS ||
    process.env.XIMU_REGRESSION_LOGIN_PASS ||
    process.env.XIMU_REGRESSION_PASS ||
    ximuEnv.XIMU_REGRESSION_LOGIN_PASS ||
    ximuEnv.XIMU_REGRESSION_PASS;
  if (u1 && p1) accounts.push({ label: 'primary', username: u1, password: p1 });

  const u2 =
    process.env.TENONRAIL_REGRESSION_LOGIN_USER2 ||
    process.env.XIMU_REGRESSION_LOGIN_USER2 ||
    ximuEnv.XIMU_REGRESSION_LOGIN_USER2;
  const p2 =
    process.env.TENONRAIL_REGRESSION_LOGIN_PASS2 ||
    process.env.XIMU_REGRESSION_LOGIN_PASS2 ||
    ximuEnv.XIMU_REGRESSION_LOGIN_PASS2;
  if (u2 && p2) accounts.push({ label: 'secondary', username: u2, password: p2 });

  return accounts;
}

function nativeLoginHeaders(extra) {
  return Object.assign(
    {
      'User-Agent': NATIVE_UA,
      'X-TenonRail-App': '1',
      Origin: 'https://localhost',
    },
    extra || {}
  );
}

function isRateLimitedMessage(message) {
  return /尝试过多|稍后再试|rate limit/i.test(String(message || ''));
}

function regressionAccountsHint() {
  return 'Set TENONRAIL_REGRESSION_LOGIN_USER + TENONRAIL_REGRESSION_LOGIN_PASS in scripts/deploy.local.env (or XIMU_* / other-project deploy.local.env)';
}

async function loginWebSession(base, account) {
  const res = await postForm(base + '/api/login.php', {
    username: account.username,
    password: account.password,
  });
  if (res.status === 429) {
    return { error: 'rate limited — wait and retry' };
  }
  const parsed = parseLoginJson(res.body);
  if (parsed.error) return { error: parsed.error };
  const j = parsed.json;
  if (!j || j.success !== true) {
    if (isRateLimitedMessage(j && j.message)) {
      return { error: 'rate limited — ' + j.message };
    }
    return { error: 'login failed: ' + ((j && j.message) || '?') };
  }
  return {
    json: j,
    jar: mergeSetCookies(res.headers, {}),
  };
}

async function loginNativeSession(base, account) {
  const res = await postForm(
    base + '/api/login.php',
    { username: account.username, password: account.password },
    nativeLoginHeaders()
  );
  if (res.status === 429) {
    return { error: 'rate limited — wait and retry' };
  }
  const parsed = parseLoginJson(res.body);
  if (parsed.error) return { error: parsed.error };
  const j = parsed.json;
  if (!j || j.success !== true) {
    if (isRateLimitedMessage(j && j.message)) {
      return { error: 'rate limited — ' + j.message };
    }
    return { error: 'login failed: ' + ((j && j.message) || '?') };
  }
  if (!j.native_session || String(j.native_session).length < 8) {
    return { error: 'missing native_session (check X-TenonRail-App / TenonRailApp UA)' };
  }
  return { json: j };
}

module.exports = {
  UA,
  NATIVE_UA,
  postForm,
  getJson,
  mergeSetCookies,
  cookieHeader,
  parseLoginJson,
  resolveRegressionAccounts,
  regressionAccountsHint,
  nativeLoginHeaders,
  isRateLimitedMessage,
  loginWebSession,
  loginNativeSession,
};
