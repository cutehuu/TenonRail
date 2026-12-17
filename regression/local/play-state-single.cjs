'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 播放态（P）：App 内 getState().playing 只读原生出声位 _nativePlaying（2026-11-12 起与出声回调同一字段）。网页枝仍走 _playingTruth。
 * 防：!/playing: !!\(this\._nativePlaying/（原生分支不许退回各算一套）
 * 防：!/playing: !!\(this\.audio\.src/（HTML 分支同上）
 * 防：!/_usingNative/（本刀只收状态算法，不许删链路标志）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const OPENED = true;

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

  const core = read('content/player-shell/playerCore.js');
  /* 证据入参：audio.src && !audio.paused；原生证据：_nativePlaying */
  pass('防：_usingNative 仍存在', /this\._usingNative\s*=\s*false/.test(core) && !/delete this\._usingNative/.test(core));

  if (!OPENED) {
    pass('P 错走法仍在：原生分支自己算 playing', /playing: !!\(this\._nativePlaying/.test(core));
    pass('P 错走法仍在：HTML 分支自己算 playing', /playing: !!\(this\.audio\.src && !this\.audio\.paused\)/.test(core));
    pass('P 尚未出现 _playingTruth', core.indexOf('_playingTruth') < 0);
  } else {
    pass('P 原生分支只读原生出声位 _nativePlaying', /playing: !!this\._nativePlaying/.test(core));
    pass('P 原生分支不再自算', !/playing: !!\(this\._nativePlaying/.test(core));
    pass('P HTML 分支仍走 _playingTruth', /playing: this\._playingTruth\(this\.audio\.src && !this\.audio\.paused\)/.test(core));
    pass('P 网页只返回证据', /return !!evidence/.test(core));
    pass('P 宽限返回已离开函数', !/_wantPlaying && Date\.now\(\) < \(this\._keepPlayUntil/.test(core));
    pass('P 宽限赋值仍在', /_keepPlayUntil = Date\.now\(\) \+ 1600/.test(core));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-state-single', run };
