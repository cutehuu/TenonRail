'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { aheadPair } = require('../lib/ahead-window.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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
  const plan = read('docs/鲁班锁-切曲前方缓冲实施方案.md');
  const contracts = read('regression/domains/player-ahead-buffer/contracts.json');
  const prophecy = read('regression/domains/player-ahead-buffer/prophecy.md');
  const engine = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  const seek = read('content/player-shell/nativePlaylistSeek.js');
  const skip = read('content/js/tenonrailRandomSkip.js');
  const buf = read('content/js/tenonrailAheadBuffer.js');
  const access = read('content/js/tenonrailAudioAccess.js');

  pass('空文案 没有可预取的下一首', /没有可预取的下一首/.test(plan) && /没有可预取的下一首/.test(contracts));
  pass('空文案 下一首还没准备好', /下一首还没准备好/.test(plan) && /下一首还没准备好/.test(contracts));
  pass('空文案 前方缓冲失败', /前方缓冲失败，点下一首可能要等/.test(plan)
    && /前方缓冲失败，点下一首可能要等/.test(contracts));
  pass('否决只改 depth', /否决乙/.test(plan) && /只改 depth/.test(plan) && /只改 depth/.test(prophecy));
  pass('窗深两端同号', aheadPair(buf, engine));
  pass('预取不得挡 play', /laneScope: 'prefetch'/.test(access) && /lanePri: 0/.test(access));
  pass('预言点名清队风险', /清成一首|只保留当前曲|MAX_AHEAD/.test(prophecy) || /addNext/.test(prophecy));

  const opened = /刀 A–E 已开|状态：\*\*刀 A–E 已开\*\*/.test(plan);
  pass('方案已开刀状态', opened);
  if (opened) {
    pass('开刀后引擎可保留多邻居', /MAX_AHEAD/.test(engine) && !/只保留当前曲，再挂下一首/.test(engine));
    pass('开刀后切曲可再预取', /onTrackChanged/.test(buf) && /_prefetchTried = false/.test(seek + buf));
    pass('开刀后窗深', /DEPTH/.test(skip) || /depth: depth/.test(skip));
    pass('Seek 走 AheadBuffer', /SdyAheadBuffer\.fillNative/.test(seek));
    pass('禁止 early 仍要 t>=0.4', !/t >= 0\.4/.test(seek) || /earlySeq = !!core\._nativePlaying/.test(seek));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-ahead-buffer', run };
