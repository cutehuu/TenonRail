#!/usr/bin/env node
'use strict';
/**
 * 播放设置岛反证（2026-11-13 第 13 刀）
 *   node docs/wip/_int/_playback-island-counterproof.cjs
 *
 * 反的是：岛复用老状态 id；把喜欢画给所有人；删掉进度行让 ensureRow 去设置页补钮；改播放状态机；默认进首包。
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
const host = read('content/js/vue-islands/playback-host.js');
const bridge = read('content/js/vue-islands/playback-bridge.js');
const island = read('content/js/vue-islands/playback-island.js');
const php = read('content/profile-playback-panel.php');
const row = read('content/profile-progress-keep-row.php');
const pick = read('content/profile-progress-keep-pick.php');
const keep = read('content/js/tenonrailProgressKeep.js');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
ok('默认 vue 且开关可覆盖（关掉回老页）', /DEFAULT_FLAG = 'vue'/.test(host) && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(host));
ok('宿主不进 12 张清单', lists.indexOf('playback-host.js') < 0 && lists.indexOf('playback-island.js') < 0);
ok('桥只允许 openKeep', /ALLOW = \{ openKeep: true \}/.test(bridge));
ok('岛不占用老状态 id', island.indexOf('progress-keep-state') < 0);
ok('进度行仍在盘上', row.indexOf('id="progress-keep-row"') >= 0 && keep.indexOf("row.id = 'progress-keep-row'") >= 0);
ok('五颗选项仍在', /data-keep="0"/.test(pick) && /data-keep="forever"/.test(pick));
ok('宿主在播放浮层里', php.indexOf('id="playback-vue-host"') >= 0 && host.indexOf('document.body') < 0
  && host.indexOf('overlay.contains(el)') >= 0);
ok('不画喜欢、不改状态机', island.indexOf('我的喜欢') < 0 && island.indexOf('playerCore') < 0
  && island.indexOf('_nativePlaying') < 0);
ok('点击点旧进度行', bridge.indexOf("getElementById('progress-keep-row')") >= 0);
process.exit(bad ? 1 : 0);
