const { baseFor } = require('../lib/product-root.cjs');
'use strict';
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
  const player = load('content/js/tenonrailContentPlayer.js');
  const push = load('content/js/nativePlayerPush.js');
  const accept = load('content/js/nativePlayerAcceptLyrics.js');
  const cues = load('content/js/nativePlayerCues.js');
  pass('closed-next-pushes', player.indexOf('isNativePlayerUiOpen') < 0 && player.indexOf('!box.player._cutPending') >= 0 && push.indexOf("if (!opts.forceRepush) env.ensureNativePlayerLyrics(track, 'skip');") >= 0 && push.indexOf('if (!uiOpen) return') > push.indexOf('ensureNativePlayerLyrics') && push.indexOf('fv.notifyTrack(track)') >= 0 && accept.indexOf('if (!env.nativePlayerUiOpen || !track)') < 0 && accept.indexOf('if (!env.nativePlayerUiOpen) return;') >= 0 && cues.indexOf('if (env.nativePlayerUiOpen && fv && typeof fv.syncUi') >= 0);
  lines.forEach(function (ln) { console.log(ln); });
  pass('L2 禁 播放用户意图被引擎态反向点亮',
    !/_wantPlaying\s*=\s*st\.playing/.test(player + push + accept + cues)
    && !/_wantPlaying\s*=\s*this\._nativePlaying/.test(player + push + accept + cues));
  pass('L2 禁 动态执行与 DOM 直写入侵',
    !/eval\s*\(/.test(player + push + accept + cues)
    && !/document\.write\s*\(/.test(player + push + accept + cues)
    && !/getElementById\([^)]*\)\.onclick\s*=/.test(player + push + accept + cues));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/p1-02c-closed-next-lyric', run: run };
