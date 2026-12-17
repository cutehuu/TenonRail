const { baseFor } = require('../lib/product-root.cjs');
'use strict';
// regression/local/p2-01-queue-mirror.cjs
// reads content/player-shell/playerCore.js
// reads content/player-shell/tenonrailPlayerNative.js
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
  const core = load('content/player-shell/playerCore.js');
  const nat = load('content/player-shell/tenonrailPlayerNative.js');
  pass('anchor-held', core.indexOf('this.queue = global.SdyPlaySlots') >= 0 && nat.indexOf('self.queue = snap.queue.slice()') >= 0);
  const skip = { 'playerCore.js': 1, 'tenonrailPlayerNative.js': 1 };
  function walk(dir, bad) {
    fs.readdirSync(dir).forEach(function (name) {
      const abs = path.join(dir, name);
      if (fs.statSync(abs).isDirectory()) { walk(abs, bad); return; }
      if (!/\.js$/.test(name) || skip[name]) return;
      const src = fs.readFileSync(abs, 'utf8');
      if (/\.queue\s*=/.test(src)) bad.push(name);
    });
  }
  const bad = [];
  walk(path.join(root, 'content'), bad);
  pass('anchor-held-only-two-files', bad.length === 0);
  lines.forEach(function (ln) { console.log(ln); });
  /* 2026-11-15 收编准入：两把对产品体的真禁形，旧写法回潮即红。
     扫描面与本件 anchor-held 同源（读本套件声明的产品件原文），不复制判据。 */
  var guardRoot = path.join(__dirname, '..', '..');
  var guardSrc = '';
  ["content/player-shell/playerCore.js","content/player-shell/tenonrailPlayerNative.js"].forEach(function (relG) {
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
module.exports = { name: 'p2-01-queue-mirror', run: run };
