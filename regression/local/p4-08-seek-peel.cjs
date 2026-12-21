const { baseFor } = require('../lib/product-root.cjs');
'use strict';
// regression/local/p4-08-seek-peel.cjs
// reads content/player-shell/playerCore.js
// reads content/version-lists/js-08-player-shell.php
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
  const src = load('content/player-shell/playerCore.js');
  const list = load('content/version-lists/js-08-player-shell.php');
  const core = load('content/player-shell/playerCore.js');
  const peeled = load('content/player-shell/tenonrailPlayerCoreSeek.js');
  const corridor = load('regression/local/corridor-one-way.cjs');
  pass('seek-peeled', core.indexOf('PlayerCore.prototype.seek = function (time)') < 0 && core.indexOf('SdyPlayerCoreSeek.attach(PlayerCore)') >= 0 && core.indexOf('PlayerCore.prototype.seekRatio = function (ratio)') >= 0 && peeled.indexOf('PlayerCore.prototype.seek = function (time)') >= 0 && list.indexOf("player-shell/tenonrailPlayerCoreSeek.js") >= 0 && corridor.indexOf('SdyPlayerCoreSeek') >= 0 && corridor.indexOf('CEIL[play].length === 24') >= 0);
  lines.forEach(function (ln) { console.log(ln); });
  /* 2026-11-15 收编准入：两把对产品体的真禁形，旧写法回潮即红。
     扫描面与本件 anchor-held 同源（读本套件声明的产品件原文），不复制判据。 */
  var guardRoot = path.join(__dirname, '..', '..');
  var guardSrc = '';
  ["content/player-shell/playerCore.js","content/version-lists/js-08-player-shell.php"].forEach(function (relG) {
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
module.exports = { name: 'p4-08-seek-peel', run: run };
