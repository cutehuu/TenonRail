#!/usr/bin/env node
'use strict';
/**
 * 隐私岛反证（2026-11-13 第 12 刀）
 *   node docs/wip/_int/_privacy-island-counterproof.cjs
 *
 * 反的是：岛复用老状态 id；自己去取资料或保存；接上法律 iframe；宿主挂到页面根；默认进首包。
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
const host = read('content/js/vue-islands/privacy-host.js');
const bridge = read('content/js/vue-islands/privacy-bridge.js');
const island = read('content/js/vue-islands/privacy-island.js');
const php = read('content/partials/profile-overlays/contact-privacy.php');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
ok('默认 vue 且开关可覆盖（关掉回老页）', /DEFAULT_FLAG = 'vue'/.test(host) && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(host));
ok('宿主不进 12 张清单', lists.indexOf('privacy-host.js') < 0 && lists.indexOf('privacy-island.js') < 0);
ok('桥只允许 openDm', /ALLOW = \{ openDm: true \}/.test(bridge));
ok('岛不占用老状态 id', island.indexOf('dm-allow-state') < 0);
ok('老节点仍在两层浮层', php.indexOf('id="btn-dm-allow"') >= 0 && php.indexOf('id="dm-allow-state"') >= 0
  && php.indexOf('id="profile-privacy-overlay"') >= 0 && php.indexOf('id="privacy-vue-host"') >= 0
  && php.indexOf('id="btn-dm-allow-all"') >= 0 && php.indexOf('id="dm-check-system"') >= 0);
ok('宿主不挂页面根', host.indexOf('document.body') < 0 && host.indexOf('overlay.contains(el)') >= 0);
ok('不接法律浮层、不自取资料', island.indexOf('profile-legal') < 0 && island.indexOf('get-profile.php') < 0
  && bridge.indexOf('update-privacy.php') < 0);
ok('点击点旧钮', bridge.indexOf("getElementById('btn-dm-allow')") >= 0);
process.exit(bad ? 1 : 0);
