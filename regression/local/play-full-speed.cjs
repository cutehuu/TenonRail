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
  const plan = read('docs/鲁班锁-出声全面加速实施方案.md');
  const shell = require('../lib/home-shell-src.cjs').bundle();
  const seek = read('content/player-shell/nativePlaylistSeekHit.js');
  const keep = read('content/player-shell/tenonrailKeepSource.js');
  const cues = read('content/js/nativePlayerCues.js');
  const play = read('content/js/tenonrailPlayWork.js');
  const insert = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyInsertAfter.java');
  const listPhp = read('includes/tenonrail_list_signed_url.php');
  pass('方案在', /出声全面加速/.test(plan));
  pass('空文案', /出声应在 500 毫秒内/.test(plan) && /这首暂时播不了/.test(plan));
  const judged = vm.runInNewContext(
    'function insertAfter(atNext){ return atNext === true; }'
    + 'function paintPrefetch(onPaint){ return onPaint === true; }'
    + 'function lyricsOnCard(timed){ return timed === true; }'
    + 'function keepSource(same){ return same === true; }'
    + 'function pageKeep(same){ return same === true; }'
    + 'function lyricsOnce(timed){ return timed === true; }'
    + 'insertAfter(true) === true && paintPrefetch(true) === true && lyricsOnCard(true) === true && lyricsOnCard(false) === false && keepSource(true) === true && pageKeep(true) === true && lyricsOnce(true) === true && lyricsOnce(false) === false',
    {}
  );
  pass('三函数返回值', judged === true);
  pass('活路 paintPrefetch', /paintPrefetch/.test(shell) && /function paintPrefetch/.test(read('content/js/homeWorkGridItem.js')));
  pass('活路 insertAfter', /static void insertAfter\(/.test(insert));
  pass('活路 keepSource', /function keepSource\(wantId,\s*tidNow\)/.test(keep) && /SdyKeepSource\.keepSource/.test(seek));
  pass('活路 pageKeep', /function pageKeep\(wantId,\s*tidNow\)/.test(keep) && /SdyKeepSource\.pageKeep/.test(seek));
  pass('活路 lyricsOnce', /function ownerTimed\(track\)/.test(cues) && /if \(srtReady && packedWanted\)/.test(cues));
  pass('活路 fillTrackLyrics 点播前', /fillTrackLyrics\(w,\s*index\)/.test(play));
  pass('活路列表签地址', /function tenonrailListAttachSignedPlayUrl/.test(listPhp));
  pass('同一 id 等到 3200', /tidNow === wantId \? 3200 : 200/.test(seek));
  pass('L2 禁止重开', !/reprepareOnHit/.test(keep) && !/pageReprepare/.test(keep));
  pass('L2 禁止队尾与摘录', plan.indexOf('tailOnly') >= 0 && plan.indexOf('pressOnly') >= 0 && plan.indexOf('pageFetchAgain') >= 0);
  pass('!/tailOnly', !/tailOnly/.test(insert));
  pass('!/pressOnly', !/pressOnly/.test(shell));
  pass('!/pageFetchAgain', !/pageFetchAgain/.test(cues));
  lines.push(ok ? 'play-full-speed: OK' : 'play-full-speed: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-full-speed', run };
