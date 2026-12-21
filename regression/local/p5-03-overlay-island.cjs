const { baseFor } = require('../lib/product-root.cjs');
'use strict';
// regression/local/p5-03-overlay-island.cjs
// reads content/player-shell/tenonrailPlayerSyncUi.js
const fs = require('fs');
const path = require('path');
function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const root = path.join(__dirname, '..', '..');
  function load(rel) { return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8'); }
  const src = load('content/player-shell/tenonrailPlayerSyncUi.js');
  const ui = load('content/player-shell/tenonrailPlayerSyncUi.js');
  const bridge = load('content/js/vue-islands/player-playlist-bridge.js');
  pass('playlist-island', ui.indexOf('pushVuePlaylist()') >= 0 && ui.indexOf('播放页列表钮') >= 0 && ui.indexOf('submitQueue') < 0 && bridge.indexOf("getElementById('mini-playlist')") >= 0 && bridge.indexOf('submitQueue') < 0);
  lines.forEach(function (ln) { console.log(ln); });
  /* 2026-11-15 收编准入：两把对产品体的真禁形，旧写法回潮即红。
     扫描面与本件 anchor-held 同源（读本套件声明的产品件原文），不复制判据。 */
  var guardRoot = path.join(__dirname, '..', '..');
  var guardSrc = '';
  ["content/player-shell/tenonrailPlayerSyncUi.js"].forEach(function (relG) {
    guardSrc += fs.readFileSync(path.join(guardRoot, relG.replace(/\//g, path.sep)), 'utf8') + '\n';
  });
  pass('L2 禁 播放用户意图被引擎态反向点亮',
    !/_wantPlaying\s*=\s*st\.playing/.test(guardSrc)
    && !/_wantPlaying\s*=\s*this\._nativePlaying/.test(guardSrc));
  pass('L2 禁 动态执行与 DOM 直写入侵',
    !/eval\s*\(/.test(guardSrc)
    && !/document\.write\s*\(/.test(guardSrc)
    && !/getElementById\([^)]*\)\.onclick\s*=/.test(guardSrc));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'p5-03-overlay-island', run: run };
