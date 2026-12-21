const { baseFor } = require('../lib/product-root.cjs');
'use strict';
// regression/local/p5-05-cover-island.cjs
// reads content/player-shell/tenonrailPlayerSyncUi.js
// reads content/player-shell/tenonrailPlayerSyncCover.js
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
  const ui = load('content/player-shell/tenonrailPlayerSyncUi.js');
  const cover = load('content/player-shell/tenonrailPlayerSyncCover.js');
  const bridge = load('content/js/vue-islands/player-cover-bridge.js');
  pass('cover-island', ui.indexOf('pushVueCover()') >= 0 && ui.indexOf('播放页封面') >= 0 && cover.indexOf('function syncCover(ctx, track) {') >= 0 && bridge.indexOf("getElementById('full-cover-art-large')") >= 0 && bridge.indexOf('function syncCover') < 0);
  lines.forEach(function (ln) { console.log(ln); });
  /* 2026-11-15 收编准入：两把对产品体的真禁形，旧写法回潮即红。
     扫描面与本件 anchor-held 同源（读本套件声明的产品件原文），不复制判据。 */
  var guardRoot = path.join(__dirname, '..', '..');
  var guardSrc = '';
  ["content/player-shell/tenonrailPlayerSyncUi.js","content/player-shell/tenonrailPlayerSyncCover.js"].forEach(function (relG) {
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
module.exports = { name: 'p5-05-cover-island', run: run };
