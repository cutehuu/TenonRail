'use strict';

const https = require('https');
const http = require('http');

function fetchUrl(url, opts) {
  opts = opts || {};
  const timeout = opts.timeout || 15000;
  const lib = url.startsWith('http://') ? http : https;

  return new Promise((resolve, reject) => {
    const req = lib.get(
      url,
      {
        timeout,
        headers: Object.assign({ 'User-Agent': 'XimuRegression/1.0' }, opts.headers || {}),
      },
      (res) => {
        let body = '';
        res.on('data', (c) => {
          body += c;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode, body, headers: res.headers });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
  });
}

/** PHP Warning / open_basedir 等不应出现在 API 响应体 */
function bodyLooksLikePhpError(body) {
  if (!body || typeof body !== 'string') return false;
  return (
    /<(b)?Warning/i.test(body) ||
    /Fatal error/i.test(body) ||
    /open_basedir restriction/i.test(body) ||
    /Parse error/i.test(body) ||
    /Stack trace:/i.test(body)
  );
}

module.exports = { fetchUrl, bodyLooksLikePhpError };
