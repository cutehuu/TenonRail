'use strict';

/**
 * API 鉴权守卫棘轮（阶段 5-4）。
 * 活路动作：tenonrail_api_require_login
 * 现网基线：regression/manifests/api-dialect-baseline.json（sessionUserId 计数）。
 * 改后应绿；改前在 favorites 迁移项上红。
 * 防：!/\$_SESSION\['user_id'\]/（favorites 仍直读会话）
 * 防：favorites 仍直读 $_SESSION['user_id']（旧形，改后不得出现）
 * 防：!/\$userId = \(int\) \$_SESSION/（仍旧写法取 userId）
 * 防：旧写法 $userId = (int) $_SESSION（改后不得出现）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect-baseline.cjs');

const AUTH = 'includes/tenonrail_api_auth.php';
const HOT = 'api/library/favorites.php';

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) {
    const abs = path.join(baseFor(root, rel), rel);
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  }
  const base = dialect.readBaseline(root);
  const snap = dialect.scan(root);
  pass('基线在盘（含 sessionUserId）', !!base && !!base.totals && typeof base.totals.sessionUserId === 'number');

  let deepened = [];
  if (base && base.files) {
    Object.keys(snap.files).forEach(function (rel) {
      const b = base.files[rel];
      const c = snap.files[rel];
      if (!b) {
        if (c.sessionUserId) deepened.push(rel + ':new');
        return;
      }
      if (c.sessionUserId > b.sessionUserId) deepened.push(rel + ':sessionUserId');
    });
  }
  pass('L2 禁 会话直读变多', deepened.length === 0);
  pass('L2 禁 总量回涨', !!base && snap.totals.sessionUserId <= base.totals.sessionUserId);

  const auth = read(AUTH);
  pass('L2 须 守卫函数', /function tenonrail_api_require_login\(/.test(auth)
    && /tenonrail_api_error\('请先登录',\s*401\)/.test(auth)
    && /_json\.php/.test(auth));
  const hot = read(HOT);
  pass('L2 禁 favorites 直读会话', /tenonrail_api_require_login\(\)/.test(hot)
    && !/\$_SESSION\['user_id'\]/.test(hot));
  pass('L2 禁 旧写法取 userId', !/\$userId = \(int\) \$_SESSION/.test(hot));
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hotfiles = read('regression/manifests/web-hotfiles.cjs');
  pass('L2 须 两清单同笔', deploy.indexOf('includes/tenonrail_api_auth.php') >= 0
    && hotfiles.indexOf('includes/tenonrail_api_auth.php') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/api-auth-guard', run: run };
