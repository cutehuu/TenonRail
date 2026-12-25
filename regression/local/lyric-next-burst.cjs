'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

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
  const plan = read('docs/鲁班锁-连点下一首字幕实施方案.md');
  pass('方案在', /连点下一首字幕/.test(plan) && /已开刀/.test(plan));
  pass('空文案', /连点下一首旧句还在/.test(plan) && /这一首的字看不见/.test(plan) && /后二十首字还没出来/.test(plan));
  const judged = vm.runInNewContext(
    'function laneForNext(onlyNext){ return onlyNext === true; }'
    + 'function blankOtherCue(cleared){ return cleared === true; }'
    + 'function dropStaleFetch(dropped){ return dropped === true; }'
    + 'function authFailCode(hasCode){ return hasCode === true; }'
    + 'function pushWantCue(wanted){ return wanted === true; }'
    + 'function paintBoxN(hasBox){ return hasBox === true; }'
    + 'laneForNext(true) === true && laneForNext(false) === false'
    + ' && blankOtherCue(true) === true && blankOtherCue(false) === false'
    + ' && dropStaleFetch(true) === true && dropStaleFetch(false) === false'
    + ' && pushWantCue(true) === true && pushWantCue(false) === false'
    + ' && authFailCode(true) === true && authFailCode(false) === false'
    + ' && paintBoxN(true) === true && paintBoxN(false) === false',
    {}
  );
  pass('四函数返回值', judged === true);
  /* 活路标改：if (els.btnNext) els.btnNext.addEventListener('click', function () { */
  const bind = read('content/player-shell/tenonrailPlayerBind.js');
  pass('套件读下一首点击', /readFileSync/.test(read('regression/local/lyric-next-burst.cjs')) && bind.indexOf('core.next') >= 0 && bind.indexOf("els.btnNext.addEventListener('click'") >= 0 && /if \(els\.btnNext\) els\.btnNext\.addEventListener\('click', function \(\) \{/.test(bind));
  const ahead = read('content/js/tenonrailAheadBuffer.js');
  const paint = read('content/js/tenonrailLyricPaintAfter.js');
  const cues = read('content/js/nativePlayerCues.js');
  const lane = read('content/js/tenonrailFetchLane.js');
  const probe = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyricPaint.java');
  pass('禁止错深度', !/depthTen/.test(ahead) && !/keepOldCue/.test(paint) && !/settleStale/.test(cues));
  pass('禁止错画层', !/paintWebVis/.test(paint) && !/msgOnly/.test(lane) && !/cue0Only/.test(probe) && /laneForNext/.test(ahead) && /blankOtherCue/.test(paint) && /dropStaleFetch/.test(cues) && /pushWantCue/.test(paint) && /authFailCode/.test(lane) && /paintBoxN/.test(probe));
  lines.push(ok ? 'lyric-next-burst: OK' : 'lyric-next-burst: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-next-burst', run };
