#!/usr/bin/env node
'use strict';
/**
 * 账号岛反证（2026-11-13 第 4 刀）
 *   node docs/wip/_int/_account-island-counterproof.cjs
 *
 * 反的是：岛自己取资料；复用老值 id；点击自己揭开子浮层；宿主挂到页面根；默认进首包。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..', '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
let bad = 0;
function ok(name, cond, detail) {
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + detail : '')); }
}
const host = read('content/js/vue-islands/account-host.js');
const bridge = read('content/js/vue-islands/account-bridge.js');
const island = read('content/js/vue-islands/account-island.js');
const php = read('content/partials/profile-overlays/account.php');
const accJs = read('content/js/tenonrailProfileAccount.js');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
const paintAt = accJs.indexOf('function paintAccountFields()');
const paintEnd = accJs.indexOf('function paintAccountPhone()', paintAt);
const paintFn = paintAt >= 0 && paintEnd > paintAt ? accJs.slice(paintAt, paintEnd) : '';
ok('默认 vue 且开关可覆盖（关掉回老页）', /DEFAULT_FLAG = 'vue'/.test(host) && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(host));
ok('宿主不进 12 张清单', lists.indexOf('account-host.js') < 0 && lists.indexOf('account-island.js') < 0
  && lists.indexOf('account-bridge.js') < 0);
ok('桥只允许 row', /ALLOW = \{ row: true \}/.test(bridge));
ok('岛不占用老值 id', island.indexOf('account-nickname-value') < 0
  && island.indexOf('account-phone-mask') < 0
  && island.indexOf('account-email-mask') < 0
  && island.indexOf('account-signature-value') < 0);
ok('岛不自取资料', island.indexOf('get-profile') < 0 && island.indexOf('fetch(') < 0
  && island.indexOf('updateProfile') < 0);
ok('老节点仍在浮层', php.indexOf('id="profile-account-overlay"') >= 0
  && php.indexOf('id="account-vue-host"') >= 0
  && php.indexOf('id="account-legacy-card"') >= 0
  && php.indexOf('id="account-nickname-value"') >= 0
  && php.indexOf('id="btn-change-phone"') >= 0
  && php.indexOf('id="change-password-link"') >= 0);
ok('宿主不挂页面根', host.indexOf('document.body') < 0 && host.indexOf('overlay.contains(el)') >= 0);
ok('点击点旧钮', bridge.indexOf('getElementById(id)') >= 0 && host.indexOf('MutationObserver') >= 0);
ok('paintAccountFields 仍写四格且自身不接岛',
  /function paintAccountFields\(\)/.test(paintFn)
  && paintFn.indexOf("getElementById('account-nickname-value')") >= 0
  && paintFn.indexOf('vue-island') < 0
  && paintFn.indexOf('get-profile.php') >= 0);
ok('打开浮层才按需注入宿主', accJs.indexOf('ensureAccountVue') >= 0
  && accJs.indexOf('account-host.js') >= 0);
process.exit(bad ? 1 : 0);
