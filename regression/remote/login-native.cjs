'use strict';

const {
  postForm,
  getJson,
  parseLoginJson,
  resolveRegressionAccounts,
  regressionAccountsHint,
  nativeLoginHeaders,
  loginNativeSession,
} = require('../lib/login-http.cjs');

async function run(ctx) {
  const base = (ctx.base || process.env.TENONRAIL_VERIFY_BASE || 'https://example.com/your-project').replace(
    /\/+$/,
    ''
  );
  const lines = ['base=' + base];
  let ok = true;
  const accounts = resolveRegressionAccounts();
  let nativeSession = null;

  const checks = [
    {
      name: 'Login native CORS (Origin localhost)',
      run: async () => {
        const res = await postForm(
          base + '/api/login.php',
          { username: '__regression_probe_native__', password: 'wrong' },
          nativeLoginHeaders()
        );
        const allow = res.headers && res.headers['access-control-allow-origin'];
        if (allow !== 'https://localhost') {
          return { ok: false, detail: 'missing Access-Control-Allow-Origin: https://localhost' };
        }
        const parsed = parseLoginJson(res.body);
        if (parsed.error) return { ok: false, detail: parsed.error };
        if (parsed.json.success === false) {
          return { ok: true, detail: 'CORS ok, credential reject as expected' };
        }
        return { ok: false, detail: 'unexpected login success for probe user' };
      },
    },
    {
      name: 'Login native_session on success',
      run: async () => {
        if (!accounts.length) {
          return { ok: true, skip: true, detail: regressionAccountsHint() };
        }
        nativeSession = await loginNativeSession(base, accounts[0]);
        if (nativeSession.error) return { ok: false, detail: nativeSession.error };
        const j = nativeSession.json;
        if (!j.data || !j.data.user_id) return { ok: false, detail: 'missing data.user_id' };
        return {
          ok: true,
          detail:
            'user_id=' +
            j.data.user_id +
            ' session_len=' +
            String(j.native_session).length,
        };
      },
    },
    {
      name: 'Login native bootstrap via PHPSESSID cookie',
      run: async () => {
        if (!accounts.length) {
          return { ok: true, skip: true, detail: regressionAccountsHint() };
        }
        if (!nativeSession) nativeSession = await loginNativeSession(base, accounts[0]);
        if (nativeSession.error) return { ok: false, detail: nativeSession.error };
        const sid = nativeSession.json.native_session;
        const boot = await getJson(base + '/api/app_bootstrap.php', {
          Cookie: 'PHPSESSID=' + sid,
          'X-TenonRail-App': '1',
          Origin: 'https://localhost',
        });
        let bootJson;
        try {
          bootJson = JSON.parse(boot.body);
        } catch (eJson) {
          return { ok: false, detail: 'bootstrap not JSON' };
        }
        if (!bootJson.success || !bootJson.user || !bootJson.user.logged_in) {
          return {
            ok: false,
            detail: 'bootstrap logged_in=false with native PHPSESSID — session path broken',
          };
        }
        if (bootJson.user.id !== nativeSession.json.data.user_id) {
          return { ok: false, detail: 'bootstrap user_id mismatch login data.user_id' };
        }
        return { ok: true, detail: 'user_id=' + bootJson.user.id + ' native_cookie_ok=1' };
      },
    },
    {
      name: 'Login native response shape',
      run: async () => {
        if (!accounts.length) {
          return { ok: true, skip: true, detail: regressionAccountsHint() };
        }
        if (!nativeSession) nativeSession = await loginNativeSession(base, accounts[0]);
        if (nativeSession.error) return { ok: false, detail: nativeSession.error };
        const d = nativeSession.json.data || {};
        const missing = [];
        if (!d.user_id) missing.push('user_id');
        if (!d.username) missing.push('username');
        if (typeof d.user_level === 'undefined') missing.push('user_level');
        if (missing.length) {
          return { ok: false, detail: 'missing data fields: ' + missing.join(', ') };
        }
        return { ok: true, detail: 'username=' + d.username + ' level=' + d.user_level };
      },
    },
  ];

  for (const chk of checks) {
    try {
      const r = await chk.run();
      if (r.skip) {
        lines.push('[SKIP] ' + chk.name + ' — ' + r.detail);
      } else if (r.ok) {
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

  if (!accounts.length) {
    lines.push('[INFO] ' + regressionAccountsHint());
  }

  return { ok, lines };
}

module.exports = { name: 'remote/login-native', run };
