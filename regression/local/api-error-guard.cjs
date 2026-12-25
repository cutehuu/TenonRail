'use strict';

/**
 * 全局错误守卫与错误码表锁（阶段 5-1）。
 * 活路动作：tenonrail_api_install_guards / tenonrail_api_errors.php
 * 改后应绿；改前红（无守卫件/入口未装/清单未加）。
 * 防：!/echo \$e->getMessage\(\)/（异常原文回客户端）
 * 防：异常原文回客户端 echo $e->getMessage()（旧形，改后不得出现）
 * 防：!/var_dump\(\$e\)/（直接打印异常对象）
 * 防：直接打印异常对象 var_dump($e)（旧形，改后不得出现）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const GUARD = 'includes/tenonrail_api_errors.php';
const JSON = 'api/_json.php';
const SESSION = 'api/_session.php';
const BOOT = 'api/app_bootstrap.php';
const DEPLOY = 'scripts/deploy-native-app-server.cjs';
const HOT = 'regression/manifests/web-hotfiles.cjs';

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
  const guard = read(GUARD);
  const json = read(JSON);
  const session = read(SESSION);
  const boot = read(BOOT);
  const deploy = read(DEPLOY);
  const hot = read(HOT);

  pass('现网 JSON 出口在盘', /function tenonrail_api_json\(/.test(json));
  pass('L2 须 三 handler', /set_exception_handler\s*\(/.test(guard)
    && /set_error_handler\s*\(/.test(guard)
    && /register_shutdown_function\s*\(/.test(guard));
  pass('L2 须 错误码表', /function tenonrail_api_error_spec\(/.test(guard)
    && /server_error/.test(guard)
    && /db_unavailable/.test(guard)
    && /upstream_timeout/.test(guard)
    && /rate_limited/.test(guard));
  pass('L2 须 请求号与已发头自保', /X-Sdy-Request-Id/.test(guard)
    && /Access-Control-Expose-Headers/.test(guard)
    && /tenonrail_api_send_cors/.test(guard)
    && /headers_sent\(\)/.test(guard)
    && /PHP_SAPI/.test(guard)
    && /emitting/.test(guard));
  pass('L2 须 尊重 @ 与错误级别', /error_reporting\(\)\s*&\s*\$errno/.test(guard));
  pass('L2 禁 异常原文回客户端', !/echo \$e->getMessage\(\)/.test(guard));
  pass('L2 禁 直接打印异常对象', !/var_dump\(\$e\)/.test(guard));
  pass('L2 禁 开显示错误', !/ini_set\(\s*['"]display_errors['"]\s*,\s*['"]?1/.test(guard));
  pass('L2 须 三入口安装', [json, session, boot].every(function (s) {
    return /tenonrail_api_errors\.php/.test(s) && /tenonrail_api_install_guards\(\)/.test(s);
  }));
  pass('L2 须 两清单同笔', deploy.indexOf('includes/tenonrail_api_errors.php') >= 0
    && hot.indexOf('includes/tenonrail_api_errors.php') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/api-error-guard', run: run };
