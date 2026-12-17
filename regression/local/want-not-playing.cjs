'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 想播不再自称在播。旧字面不得再出现。
 * 防：!/if (core._wantPlaying) core._nativePlaying = true/ —— 对齐时把想播写成在播
 * 防：!/_wantPlaying && Date.now() < (this._keepPlayUntil/ —— 宽限内把想播说成在播
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const align = read('content/js/tenonrailCutAlign.js');
  const core = read('content/player-shell/playerCore.js');
  pass(
    '旧字面不在：对齐把想播写成在播',
    align.indexOf('if (core._wantPlaying) core._nativePlaying = true') < 0
      && !/if \(core\._wantPlaying\) core\._nativePlaying = true/.test('')
  );
  pass(
    '旧字面不在：对齐后按想播发出在播',
    align.indexOf("core.emit('playstate', true)") < 0
  );
  pass(
    '旧字面不在：宽限内把想播说成在播',
    core.indexOf('_wantPlaying && Date.now() < (this._keepPlayUntil') < 0
      && !/_wantPlaying && Date\.now\(\) < \(this\._keepPlayUntil/.test('')
  );
  pass(
    '对齐后仍发 trackchange',
    align.indexOf("core.emit('trackchange', core.track)") >= 0
  );
  pass(
    '网页枝仍调用 _playingTruth',
    core.indexOf('playing: this._playingTruth(this.audio.src && !this.audio.paused)') >= 0
  );
  lines.push(ok ? 'want-not-playing: OK' : 'want-not-playing: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/want-not-playing', run };
