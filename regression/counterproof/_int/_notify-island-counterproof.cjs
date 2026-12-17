#!/usr/bin/env node
'use strict';
/**
 * 通知岛反证（2026-11-13 第 11 刀）
 *   node docs/wip/_int/_notify-island-counterproof.cjs
 *
 * 反的是：岛复用老状态 id；点击自己调原生设置；宿主挂到 body；默认进首包。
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
const host = read('content/js/vue-islands/notify-host.js');
const bridge = read('content/js/vue-islands/notify-bridge.js');
const island = read('content/js/vue-islands/notify-island.js');
const php = read('content/partials/profile-overlays/settings.php');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
ok('默认 vue 且开关可覆盖（关掉回老页）', /DEFAULT_FLAG = 'vue'/.test(host) && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(host));
ok('宿主不进 12 张清单', lists.indexOf('notify-host.js') < 0 && lists.indexOf('notify-island.js') < 0);
ok('桥只允许 jumpBar / jumpLock', /ALLOW = \{ jumpBar: true, jumpLock: true \}/.test(bridge));
ok('岛不占用老状态 id', island.indexOf('notify-bar-state') < 0 && island.indexOf('notify-lock-state') < 0);
ok('老节点仍在浮层', php.indexOf('id="btn-notify-bar"') >= 0 && php.indexOf('id="notify-bar-state"') >= 0
  && php.indexOf('id="btn-notify-lock"') >= 0 && php.indexOf('id="notify-lock-state"') >= 0
  && php.indexOf('id="profile-notify-overlay"') >= 0 && php.indexOf('id="notify-vue-host"') >= 0);
ok('宿主不挂页面根', host.indexOf('document.body') < 0 && host.indexOf('overlay.contains(el)') >= 0);
ok('岛不调原生设置', island.indexOf('openNotificationSettings') < 0 && bridge.indexOf('openNotificationSettings') < 0);
ok('点击点旧钮', bridge.indexOf("id = name === 'jumpBar' ? 'btn-notify-bar' : 'btn-notify-lock'") >= 0);
process.exit(bad ? 1 : 0);
