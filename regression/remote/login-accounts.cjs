'use strict';

const {
  postForm,
  getJson,
  parseLoginJson,
  resolveRegressionAccounts,
  regressionAccountsHint,
  cookieHeader,
  loginWebSession,
} = require('../lib/login-http.cjs');

async function run(ctx) {
  const base = (ctx.base || process.env.TENONRAIL_VERIFY_BASE || 'https://example.com/your-project').replace(
    /\/+$/,
    ''
  );
  const lines = ['base=' + base];
  let ok = true;
  const accounts = resolveRegressionAccounts();
  let webSession = null;

  const checks = [
    {
      name: 'Login DB reachable (wrong user)',
      run: async () => {
        const res = await postForm(base + '/api/login.php', {
          username: '__regression_probe_user__',
          password: 'wrong',
        });
        const parsed = parseLoginJson(res.body);
        if (parsed.error) return { ok: false, detail: parsed.error };
        const j = parsed.json;
        if (j.success === false && j.message === '用户名或密码错误') {
          return { ok: true, detail: 'DB query ok (credential reject)' };
        }
        if (j.success === false && j.message === '登录失败，请稍后重试') {
          return {
            ok: false,
            detail: 'DB/connect failure — check tenonrail_db_config.local.php on server',
          };
        }
        return { ok: false, detail: 'unexpected message=' + (j.message || '?') };
      },
    },
    {
      name: 'Login empty fields',
      run: async () => {
        const res = await postForm(base + '/api/login.php', { username: '', password: '' });
        const parsed = parseLoginJson(res.body);
        if (parsed.error) return { ok: false, detail: parsed.error };
        if (parsed.json.success === false && parsed.json.message === '用户名和密码不能为空') {
          return { ok: true, detail: 'validation ok' };
        }
        return { ok: false, detail: 'expected empty-field validation' };
      },
    },
    {
      name: 'Login wrong password message',
      run: async () => {
        const res = await postForm(base + '/api/login.php', {
          username: '__regression_no_such_user__',
          password: 'wrong',
        });
        const parsed = parseLoginJson(res.body);
        if (parsed.error) return { ok: false, detail: parsed.error };
        const j = parsed.json;
        if (j.success === false && j.message === '用户名或密码错误') {
          return { ok: true, detail: 'message ok' };
        }
        return { ok: false, detail: 'message=' + (j.message || '?') };
      },
    },
    {
      name: 'Login web success',
      run: async () => {
        if (!accounts.length) {
          return { ok: true, skip: true, detail: regressionAccountsHint() };
        }
        webSession = await loginWebSession(base, accounts[0]);
        if (webSession.error) return { ok: false, detail: webSession.error };
        const j = webSession.json;
        if (j.native_session && String(j.native_session).length < 8) {
          return { ok: false, detail: 'native_session too short' };
        }
        return { ok: true, detail: 'username=' + (j.data && j.data.username ? j.data.username : '?') };
      },
    },
    {
      name: 'Login web session persists (bootstrap)',
      run: async () => {
        if (!accounts.length) {
          return { ok: true, skip: true, detail: regressionAccountsHint() };
        }
        if (!webSession) webSession = await loginWebSession(base, accounts[0]);
        if (webSession.error) return { ok: false, detail: webSession.error };
        if (!webSession.jar.PHPSESSID) {
          return { ok: false, detail: 'login ok but no PHPSESSID Set-Cookie — session broken' };
        }
        const boot = await getJson(base + '/api/app_bootstrap.php', {
          Cookie: cookieHeader(webSession.jar),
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
            detail: 'bootstrap logged_in=false after login — cookie/session path issue',
          };
        }
        return {
          ok: true,
          detail: 'user_id=' + bootJson.user.id + ' session_ok=1',
        };
      },
    },
    {
      name: 'Login web bootstrap user matches login data',
      run: async () => {
        if (!accounts.length) {
          return { ok: true, skip: true, detail: regressionAccountsHint() };
        }
        if (!webSession) webSession = await loginWebSession(base, accounts[0]);
        if (webSession.error) return { ok: false, detail: webSession.error };
        const j = webSession.json;
        const boot = await getJson(base + '/api/app_bootstrap.php', {
          Cookie: cookieHeader(webSession.jar),
        });
        let bootJson;
        try {
          bootJson = JSON.parse(boot.body);
        } catch (eJson) {
          return { ok: false, detail: 'bootstrap not JSON' };
        }
        if (!bootJson.user || bootJson.user.id !== j.data.user_id) {
          return {
            ok: false,
            detail: 'bootstrap id=' + (bootJson.user && bootJson.user.id) + ' login id=' + j.data.user_id,
          };
        }
        return { ok: true, detail: 'username=' + bootJson.user.username };
      },
    },
  ];

  for (let ai = 1; ai < accounts.length; ai++) {
    const acc = accounts[ai];
    checks.push({
      name: 'Login account ' + acc.label,
      run: async () => {
        const session = await loginWebSession(base, acc);
        if (session.error) return { ok: false, detail: session.error };
        return { ok: true, detail: 'user_id=' + session.json.data.user_id };
      },
    });
  }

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

module.exports = { name: 'remote/login-accounts', run };
