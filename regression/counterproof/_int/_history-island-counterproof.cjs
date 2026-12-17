#!/usr/bin/env node
'use strict';
/**
 * 播放历史岛反证（2026-11-13 第 14 刀第一张）
 *   node docs/wip/_int/_history-island-counterproof.cjs
 *
 * 反的是：岛复用会被 innerHTML 清掉的老 ul；补客人入口；并进迷你队列；默认进首包。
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
const host = read('content/js/vue-islands/history-host.js');
const bridge = read('content/js/vue-islands/history-bridge.js');
const island = read('content/js/vue-islands/history-island.js');
const php = read('content/partials/profile-overlays/works.php');
const panel = read('content/partials/panel-profile.php');
const uw = read('content/js/tenonrailUserWorks.js');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
ok('默认 vue 且开关可覆盖（关掉回老页）', /DEFAULT_FLAG = 'vue'/.test(host) && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(host));
ok('宿主不进 12 张清单', lists.indexOf('history-host.js') < 0 && lists.indexOf('history-island.js') < 0);
ok('桥只允许 play', /ALLOW = \{ play: true \}/.test(bridge));
ok('岛不占用老列表 id', island.indexOf('profile-history-list') < 0 && island.indexOf('history-vue-list') >= 0);
ok('老节点仍在', php.indexOf('id="profile-history-list"') >= 0 && php.indexOf('id="profile-history-hint"') >= 0
  && php.indexOf('id="history-vue-host"') >= 0 && panel.indexOf('id="btn-profile-history"') >= 0);
ok('不补客人入口', panel.indexOf('btn-profile-history-guest') < 0 && php.indexOf('btn-profile-history-guest') < 0);
ok('不并迷你队列', island.indexOf('mini-queue') < 0 && host.indexOf('mini-queue') < 0);
ok('宿主不挂页面根', host.indexOf('document.body') < 0 && host.indexOf('overlay.contains(el)') >= 0);
ok('老脚本仍写暂无播放记录', uw.indexOf("emptyText: '暂无播放记录'") >= 0);
ok('点击点旧行', bridge.indexOf("getElementById('profile-history-list')") >= 0);
process.exit(bad ? 1 : 0);
