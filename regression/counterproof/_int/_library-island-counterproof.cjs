#!/usr/bin/env node
'use strict';
/**
 * 听单岛反证（2026-11-13 第 14 刀第三张）
 *   node docs/wip/_int/_library-island-counterproof.cjs
 *
 * 反的是：岛复用会被 innerHTML 清掉的老 ul；岛自己打开听单详情；默认进首包。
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
const host = read('content/js/vue-islands/library-host.js');
const bridge = read('content/js/vue-islands/library-bridge.js');
const island = read('content/js/vue-islands/library-island.js');
const php = read('content/partials/panel-library.php');
const panel = read('content/partials/panel-profile.php');
const lib = read('content/js/tenonrailLibrary.js');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
ok('默认 vue 且开关可覆盖（关掉回老页）', /DEFAULT_FLAG = 'vue'/.test(host) && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(host));
ok('宿主不进 12 张清单', lists.indexOf('library-host.js') < 0 && lists.indexOf('library-island.js') < 0);
ok('桥只允许 openCreated / openFav / create', /ALLOW = \{ openCreated: true, openFav: true, create: true \}/.test(bridge));
ok('岛不占用老列表 id', island.indexOf("getElementById('library-created')") < 0
  && island.indexOf("getElementById('library-favorited')") < 0
  && island.indexOf('library-vue-mine') >= 0
  && island.indexOf('library-vue-saved') >= 0);
ok('老节点仍在', php.indexOf('id="library-created"') >= 0 && php.indexOf('id="library-favorited"') >= 0
  && php.indexOf('id="library-status"') >= 0 && php.indexOf('id="library-vue-host"') >= 0
  && php.indexOf('id="btn-library-new"') >= 0 && php.indexOf('id="btn-library-close"') >= 0
  && panel.indexOf('id="btn-profile-library"') >= 0);
ok('岛不打开详情、不读付费位', island.indexOf('openPlaylist') < 0
  && island.indexOf('playlist-tracks') < 0
  && island.indexOf('is-vip') < 0);
ok('宿主不挂页面根', host.indexOf('document.body') < 0 && host.indexOf('panel.contains(el)') >= 0);
ok('空文案仍在老脚本', lib.indexOf("status.textContent = '登录后查看听单'") >= 0
  && lib.indexOf('暂无自建听单') >= 0
  && lib.indexOf('暂无收藏听单') >= 0);
ok('点击点旧卡和旧新建钮', bridge.indexOf("getElementById('library-created')") >= 0
  && bridge.indexOf("getElementById('library-favorited')") >= 0
  && bridge.indexOf("getElementById('btn-library-new')") >= 0);
ok('绘制路径仍走 renderList', lib.indexOf('ensureLibraryVue') >= 0 && lib.indexOf('pushVueLibrary') >= 0);
process.exit(bad ? 1 : 0);
