#!/usr/bin/env node
'use strict';
/**
 * 播放页岛反证（2026-11-13 第 10 刀）
 *   node docs/wip/_int/_player-island-counterproof.cjs
 *
 * 反的是：岛把迷你条或字幕同步一起接管；默认进首包；点击不走旧 #full-btn-play。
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
const host = read('content/js/vue-islands/player-host.js');
const bridge = read('content/js/vue-islands/player-bridge.js');
const island = read('content/js/vue-islands/player-island.js');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
ok('默认 vue', host.indexOf("DEFAULT_FLAG = 'vue'") >= 0);
ok('宿主不进 12 张清单', lists.indexOf('player-host.js') < 0 && lists.indexOf('player-island.js') < 0);
ok('桥只允许 togglePlay', /ALLOW = \{ togglePlay: true \}/.test(bridge));
ok('迷你条节点名不进岛和桥', bridge.indexOf('mini-player') < 0 && island.indexOf('mini-player') < 0);
ok('字幕节点名不进岛和桥', bridge.indexOf('full-lyrics-body') < 0 && island.indexOf('full-lyrics-body') < 0);
ok('点击点旧钮', bridge.indexOf("getElementById('full-btn-play')") >= 0);
ok('只画 playLabel', island.indexOf('playLabel') >= 0 && island.indexOf('full-time-current') < 0);
process.exit(bad ? 1 : 0);
