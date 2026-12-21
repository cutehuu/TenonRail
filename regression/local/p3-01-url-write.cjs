const { baseFor } = require('../lib/product-root.cjs');
'use strict';
// regression/local/p3-01-url-write.cjs
// reads content/js/tenonrailPrefetchArmSync.js
// reads content/player-shell/playerCore.js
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
  const sync = load('content/js/tenonrailPrefetchArmSync.js');
  const allowed = { 'playerCore.js': 1, 'tenonrailPlayerNative.js': 1, 'tenonrailPrefetchArmSync.js': 1 };
  const bad = [];
  function walk(dir) {
    fs.readdirSync(dir).forEach(function (name) {
      const abs = path.join(dir, name);
      if (fs.statSync(abs).isDirectory()) { walk(abs); return; }
      if (!/\.js$/.test(name) || allowed[name]) return;
      if (fs.readFileSync(abs, 'utf8').indexOf('_nativeUrl =') >= 0) bad.push(name);
    });
  }
  walk(path.join(root, 'content'));
  pass('anchor-held', sync.indexOf('core._nativeUrl = url') >= 0 && bad.length === 0);
  lines.forEach(function (ln) { console.log(ln); });
  /* 2026-11-15 收编准入：两把对产品体的真禁形，旧写法回潮即红。
     扫描面与本件 anchor-held 同源（读本套件声明的产品件原文），不复制判据。 */
  var guardRoot = path.join(__dirname, '..', '..');
  var guardSrc = '';
  ["content/js/tenonrailPrefetchArmSync.js","content/player-shell/playerCore.js"].forEach(function (relG) {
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
module.exports = { name: 'p3-01-url-write', run: run };
