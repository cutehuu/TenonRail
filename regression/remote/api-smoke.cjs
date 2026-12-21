'use strict';

const { fetchUrl, bodyLooksLikePhpError } = require('../lib/http-fetch.cjs');
const { API_SMOKE_ENDPOINTS } = require('../manifests/api-smoke-endpoints.cjs');

async function readListingFree(base, timeout) {
  try {
    const res = await fetchUrl(base + '/api/app_bootstrap.php', { timeout: timeout || 20000 });
    if (res.status < 200 || res.status >= 300) return false;
    const j = JSON.parse(res.body);
    return !!(j && (j.listing_free === true || j.listing_free === 1 || j.listing_free === '1'));
  } catch (e) {
    return false;
  }
}

async function run(ctx) {
  const base = (ctx.base || process.env.TENONRAIL_VERIFY_BASE || process.env.XIMU_VERIFY_BASE || 'https://example.com/your-project').replace(/\/+$/, '');
  const lines = ['base=' + base];
  let ok = true;
  const listingFree = await readListingFree(base, ctx.timeout);
  lines.push(listingFree ? 'listing_free=1（付费入口须 404）' : 'listing_free=0（付费入口须可通）');

  for (const ep of API_SMOKE_ENDPOINTS) {
    const url = base + ep.path;
    try {
      const res = await fetchUrl(url, { timeout: ep.timeout || ctx.timeout || 20000 });
      if (ep.freeExpect404 && listingFree) {
        if (res.status === 404) {
          lines.push('[OK] ' + ep.name + ' free-channel HTTP 404');
        } else {
          ok = false;
          lines.push('[FAIL] ' + ep.name + ' free-channel expected HTTP 404 got ' + res.status);
        }
        continue;
      }
      if (ep.allow302 && res.status >= 300 && res.status < 400) {
        if (ep.assertBody && !ep.assertBody(res.body, res)) {
          ok = false;
          lines.push('[FAIL] ' + ep.name + ' redirect assertion failed HTTP ' + res.status);
          continue;
        }
        const loc = res.headers && res.headers.location ? ' -> ' + res.headers.location : '';
        lines.push('[OK] ' + ep.name + ' HTTP ' + res.status + loc);
        continue;
      }
      if ((ep.allow401 && res.status === 401) || (ep.allow403 && res.status === 403)) {
        let j;
        try {
          j = JSON.parse(res.body);
        } catch (eJson) {
          lines.push('[FAIL] ' + ep.name + ' invalid JSON on ' + res.status);
          ok = false;
          continue;
        }
        if (ep.assertJson && !ep.assertJson(j)) {
          ok = false;
          lines.push('[FAIL] ' + ep.name + ' JSON assertion failed HTTP ' + res.status);
        } else {
          lines.push('[OK] ' + ep.name + ' HTTP ' + res.status);
        }
        continue;
      }
      if (res.status < 200 || res.status >= 400) {
        ok = false;
        lines.push('[FAIL] ' + ep.name + ' HTTP ' + res.status);
        continue;
      }
      if (bodyLooksLikePhpError(res.body)) {
        ok = false;
        lines.push('[FAIL] ' + ep.name + ' PHP error in body: ' + res.body.slice(0, 120).replace(/\s+/g, ' '));
        continue;
      }
      if (ep.expectJson) {
        let j;
        try {
          j = JSON.parse(res.body);
        } catch (eJson) {
          ok = false;
          lines.push('[FAIL] ' + ep.name + ' invalid JSON');
          continue;
        }
        if (ep.assertJson && !ep.assertJson(j)) {
          ok = false;
          lines.push('[FAIL] ' + ep.name + ' JSON assertion failed');
          continue;
        }
        const extra = j.revision ? ' rev=' + j.revision : '';
        lines.push('[OK] ' + ep.name + ' HTTP ' + res.status + extra);
      } else {
        if (ep.assertBody && !ep.assertBody(res.body, res)) {
          ok = false;
          lines.push('[FAIL] ' + ep.name + ' body assertion failed');
          continue;
        }
        lines.push('[OK] ' + ep.name + ' HTTP ' + res.status + ' len=' + res.body.length);
      }
    } catch (e) {
      ok = false;
      lines.push('[FAIL] ' + ep.name + ' — ' + (e.message || e));
    }
  }

  return { ok, lines };
}

module.exports = { name: 'remote/api-smoke', run };
