'use strict';

/**
 * 引导合并与 App 状态端点迁移锁（阶段 5-3）。
 * 活路动作：_boot.php / tenonrail_app_state_payload / api/app-state.php
 * 改后应绿；改前红（两套引导/载荷内联/JS 仍旧端）。
 * 防：!/tenonrail_session_start\(\);/（乙项目引导仍自起会话）
 * 防：旧形 tenonrail_session_start();（改后引导不得再出现）
 * 防：!/tenonrail_api_send_cors_headers\(\);/（端点再发一套 CORS）
 * 防：旧形 tenonrail_api_send_cors_headers();（改后不得再出现）
 * 防：!/\$payload = \[/（旧端仍内联载荷）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const BOOT = 'includes/tenonrail_chazuo_api_boot.php';
const STATE = 'includes/tenonrail_app_state.php';
const OLD = 'api/app_bootstrap.php';
const NEW = 'api/app-state.php';
const JS = 'content/js/native/native-bootstrap.js';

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
  const boot = read(BOOT);
  const state = read(STATE);
  const old = read(OLD);
  const neu = read(NEW);
  const js = read(JS);

  pass('现网 乙项目引导在盘', /tenonrail_ensure_moments_tables/.test(boot));
  pass('L2 禁 引导自起会话', /api\/_boot\.php/.test(boot)
    && /tenonrail_api_send_cors_preflight/.test(boot)
    && !/tenonrail_session_start\(\);/.test(boot)
    && !/tenonrail_api_send_cors_headers\(\);/.test(boot));
  pass('L2 须 载荷单源', /function tenonrail_app_state_payload\(/.test(state)
    && /tenonrail_app_state_payload/.test(old)
    && !/\$payload = \[/.test(old));
  pass('L2 须 新端与 JS 切换', /tenonrail_app_state_payload/.test(neu)
    && /api\/app-state\.php/.test(js)
    && !/api\/app_bootstrap\.php/.test(js));
  pass('L2 须 旧端别名保留', /app_bootstrap_alias_hit/.test(old));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/chazuo-boot-merge', run: run };
