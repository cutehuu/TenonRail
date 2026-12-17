#!/usr/bin/env node
'use strict';
/**
 * 收藏岛反证（2026-11-13 第 14 刀第二张）
 *   node docs/wip/_int/_favorites-island-counterproof.cjs
 *
 * 反的是：岛复用会被 innerHTML 清掉的老 ul；未登录自己揭开浮层；岛里直接改收藏；默认进首包。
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
const host = read('content/js/vue-islands/favorites-host.js');
const bridge = read('content/js/vue-islands/favorites-bridge.js');
const island = read('content/js/vue-islands/favorites-island.js');
const php = read('content/partials/profile-overlays/works.php');
const panel = read('content/partials/panel-profile.php');
const app = read('content/js/content-app.js');
const uw = read('content/js/tenonrailUserWorks.js');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
ok('默认 vue 且开关键可覆盖（关岛走旧列表）', /DEFAULT_FLAG = 'vue'/.test(host) && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(host));
ok('宿主不进 12 张清单', lists.indexOf('favorites-host.js') < 0 && lists.indexOf('favorites-island.js') < 0);
ok('桥只允许 play / remove', /ALLOW = \{ play: true, remove: true \}/.test(bridge));
ok('岛不占用老列表 id', island.indexOf('profile-favorites-list') < 0 && island.indexOf('favorites-vue-list') >= 0);
/* 2026-11-22 主人口径：岛只给 App，网页保留旧实现。B-12 真删的收藏老 DOM 已恢复。 */
ok('老节点已恢复（网页走旧列表，App 端岛挂上时由 showOld 藏）', php.indexOf('id="profile-favorites-list"') >= 0
  && php.indexOf('id="profile-favorites-hint"') >= 0
  && php.indexOf('id="favorites-vue-host"') >= 0
  && panel.indexOf('id="btn-profile-favorites"') >= 0);
ok('未登录仍 toast 不揭开', /toast\('请先登录'\)/.test(app)
  && island.indexOf('openProfileOverlay') < 0 && island.indexOf('toggleFavorite') < 0);
ok('宿主不挂页面根', host.indexOf('document.body') < 0 && host.indexOf('overlay.contains(el)') >= 0);
ok('空文案仍在老脚本', uw.indexOf("emptyText: '请先登录查看收藏'") >= 0
  && uw.indexOf("emptyText: '暂无收藏，播放页可点 ♡ 收藏'") >= 0);
ok('动作只走 push 来的那一份（老行兜底已删）',
  bridge.indexOf("getElementById('profile-favorites-list')") < 0
  && !/rowBtn\(/.test(bridge)
  && /acts\.removeAt/.test(bridge) && /acts\.playAt/.test(bridge));
process.exit(bad ? 1 : 0);
