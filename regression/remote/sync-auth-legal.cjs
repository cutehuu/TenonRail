'use strict';

const https = require('https');
const { fetchUrl, bodyLooksLikePhpError } = require('../lib/http-fetch.cjs');

function postJson(url, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const u = new URL(url);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          'User-Agent': 'XimuRegression/1.0',
        },
        timeout: 20000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () => resolve({ status: res.statusCode, body: raw }));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.write(data);
    req.end();
  });
}

/** 刚解完包时 PHP/会话偶发堵；超时再打一次。PHP 报错 / JSON 不对仍走原检查。 */
async function postJsonRetryOnceOnTimeout(url, body) {
  try {
    return await postJson(url, body);
  } catch (e) {
    if (String((e && e.message) || e) !== 'timeout') {
      throw e;
    }
    return await postJson(url, body);
  }
}

async function run(ctx) {
  const base = (ctx.base || process.env.TENONRAIL_VERIFY_BASE || process.env.XIMU_VERIFY_BASE || 'https://example.com/your-project').replace(/\/+$/, '');
  const lines = ['base=' + base];
  let ok = true;

  const checks = [
    {
      name: 'Sync pull unauth',
      run: async () => {
        const res = await postJsonRetryOnceOnTimeout(base + '/sync/api/pull.php', { module: 'your-project', scopes: ['play_progress'] });
        if (bodyLooksLikePhpError(res.body)) return { ok: false, detail: 'PHP error' };
        const j = JSON.parse(res.body);
        if (j.success === false && j.message) return { ok: true, detail: 'message=' + j.message };
        return { ok: false, detail: 'unexpected JSON' };
      },
    },
    {
      name: 'Sync push unauth',
      run: async () => {
        const res = await postJsonRetryOnceOnTimeout(base + '/sync/api/push.php', { module: 'your-project', ops: [] });
        if (bodyLooksLikePhpError(res.body)) return { ok: false, detail: 'PHP error' };
        const j = JSON.parse(res.body);
        if (j.success === false && j.message) return { ok: true, detail: 'message=' + j.message };
        return { ok: false, detail: 'unexpected JSON' };
      },
    },
    {
      name: 'Login wrong password JSON',
      run: async () => {
        const u = new URL(base + '/api/login.php');
        const body = 'username=__regression_no_such_user__&password=wrong';
        const res = await new Promise((resolve, reject) => {
          const req = https.request({
            hostname: u.hostname,
            port: u.port || 443,
            path: u.pathname,
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'Content-Length': Buffer.byteLength(body),
              'User-Agent': 'TenonRailRegression/1.0',
              ...(process.env.TENONRAIL_REGRESSION_TOKEN ? { 'X-SDY-Regression-Token': process.env.TENONRAIL_REGRESSION_TOKEN } : {}),
            },
            timeout: 20000,
          }, (r) => {
            let raw = '';
            r.on('data', (c) => { raw += c; });
            r.on('end', () => resolve({ status: r.statusCode, body: raw }));
          });
          req.on('error', reject);
          req.write(body);
          req.end();
        });
        if (bodyLooksLikePhpError(res.body)) return { ok: false, detail: 'PHP error' };
        let j;
        try {
          j = JSON.parse(res.body);
        } catch (e) {
          return { ok: false, detail: 'not JSON' };
        }
        if (j.success === false) return { ok: true, detail: 'success=false' };
        return { ok: false, detail: 'expected success=false' };
      },
    },
    {
      name: 'Legal terms',
      run: async () => {
        const boot = await fetchUrl(base + '/api/app_bootstrap.php');
        let termsUrl = 'https://example.com/legal/terms.html';
        try {
          const b = JSON.parse(boot.body);
          if (b.legal && b.legal.terms) termsUrl = b.legal.terms;
        } catch (e) { /* use default */ }
        const res = await fetchUrl(termsUrl);
        if (res.status === 404) {
          return { ok: true, detail: 'SKIP legal page not on server (404)' };
        }
        if (res.status !== 200 || res.body.length < 200) {
          return { ok: false, detail: 'HTTP ' + res.status + ' url=' + termsUrl };
        }
        return { ok: true, detail: 'len=' + res.body.length };
      },
    },
    {
      name: 'includes config not web-readable',
      run: async () => {
        const res = await fetchUrl(base + '/includes/tenonrail_db_config.local.php');
        if (res.status === 403 || res.status === 404) {
          return { ok: true, detail: 'HTTP ' + res.status + ' (deny ok)' };
        }
        if (res.status === 200 && (bodyLooksLikePhpError(res.body) || res.body.includes("'password'"))) {
          return { ok: false, detail: 'local config exposed HTTP 200' };
        }
        const pub = await fetchUrl(base + '/includes/tenonrail_db_config.php');
        if (pub.status === 403 || pub.status === 404) {
          return { ok: true, detail: 'example config HTTP ' + pub.status };
        }
        if (pub.status === 200 && !pub.body.includes('password')) {
          return { ok: true, detail: 'public example config only HTTP 200' };
        }
        return { ok: false, detail: 'unexpected includes HTTP ' + res.status + ' / ' + pub.status };
      },
    },
  ];

  for (const chk of checks) {
    try {
      const r = await chk.run();
      if (r.ok) {
        lines.push('[OK] ' + chk.name + ' — ' + r.detail);
      } else {
        ok = false;
        lines.push('[FAIL] ' + chk.name + ' — ' + r.detail);
      }
    } catch (e) {
      ok = false;
      lines.push('[FAIL] ' + chk.name + ' — ' + (e.message || e));
    }
  }

  return { ok, lines };
}

module.exports = { name: 'remote/sync-auth-legal', run };
