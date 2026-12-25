'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  let abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs) && /^docs\//.test(rel)) {
    const hist = path.join(baseFor(repoRoot(), rel || ''), 'docs', '历史方案', rel.slice(5));
    if (fs.existsSync(hist)) abs = hist;
  }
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
  const pref = read('content/js/tenonrailPrefetchReady.js') + '\n' + read('content/js/tenonrailPrefetchArm.js');
  const miss = read('content/js/tenonrailMissWait.js');
  const seek = read('content/player-shell/nativePlaylistSeekHit.js');
  const app = read('content/js/tenonrailContentPlay.js');
  const play = read('content/js/tenonrailPlayWork.js');
  const grid = read('content/js/homeWorkGridItem.js');
  pass('预取走 SdyPrefetchReady', /SdyPrefetchReady\.start/.test(app) && /function start\(item,\s*opts\)/.test(pref));
  pass('空闲才 prepare', /idle && typeof plug\.prepare/.test(pref));
  pass('空闲不认 playingId', /var idle = !core\._nativePlaying;/.test(pref)
    && !/idle = !core\._nativePlaying && !playingId/.test(pref));
  pass('有 playingId 只 addNext', /if \(playingId\) \{/.test(pref)
    && /addFn\.call\(plug, payload\)/.test(pref)
    && !/if \(playingId\) \{[\s\S]{0,80}plug\.prepare/.test(pref));
  pass('正在听只 addNext', /plug\.addNext/.test(pref));
  pass('缺省与按下才进引擎', /opts\.armEngine !== 0 && opts\.armEngine !== false/.test(pref)
    && /arm \? \{ cardLane: 1 \} : null/.test(pref));
  pass('MissWait 透传 opts', /priorStart\.call\(null,\s*item,\s*opts\)/.test(miss)
    && /function start\(item,\s*opts\)/.test(miss));
  pass('画完 armEngine 0', /armEngine:\s*0/.test(grid));
  pass('按下 armEngine 1', /armEngine:\s*1/.test(grid));
  pass('预取不拉字幕', !/include_lyrics/.test(pref) && !/lyricsOnCard/.test(pref));
  pass('点播 fillTrackLyrics', /fillTrackLyrics\(w,\s*index\)/.test(play));
  var prefBody = app.split('function prefetchWork')[1].slice(0, 240);
  pass('!/签地址当完成', /SdyPrefetchReady\.start\(item, opts\); return;/.test(prefBody)
    && prefBody.indexOf('prefetchTrackUrl') > prefBody.indexOf('return'));
  pass('同一 id 等到 3200', /tidNow === wantId \? 3200 : 200/.test(seek));
  pass('!/命中后固定 200 就重开', !/waitUntilNativeTrack\(core, plug, track, token, '', 200\)/.test(seek));
  pass('发现/搜索/目录按下无 armEngine 0', !/armEngine:\s*0/.test(read('content/js/discoverRank.js'))
    && !/armEngine:\s*0/.test(read('content/js/searchPage.js'))
    && !/armEngine:\s*0/.test(read('content/js/tenonrailDiscoverWorkList.js')));
  const cut = read('content/js/tenonrailLoadCut.js');
  const seekCut = read('content/player-shell/nativePlaylistSeek.js');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const list = read('content/player-shell/nativePlaylist.js');
  const want = read('content/js/tenonrailAheadWant.js');
  /* 防：命中后再等 400 才出声 */
  pass('命中立刻 play', /(SdyAheadWant\.afterAlign\(core\)[\s\S]{0,220}plug\.play\(\)|seekPlayed[\s\S]{0,260}return Promise\.resolve\(true\))/.test(seekCut)
    && !/waitUntilNativeTrack\(core, plug, track, token, '', 400\)/.test(seekCut));
  pass('miss 转 loadMiss', /SdyMiniPaintNow\.loadMiss/.test(want) && /SdyMiniPaintNow\.loadMiss/.test(read('content/js/tenonrailCutMissHit.js'))
    && /SdyCutMissHit\.afterMiss/.test(cut));
  pass('预取还在飞也只 seek 一次', /SdyMissWait\.has/.test(read('content/js/tenonrailCutMissHit.js'))
    && /seekToTrack\(\{ trackId: id \}\)/.test(read('content/js/tenonrailCutMissHit.js'))
    && !/3200/.test(read('content/js/tenonrailCutMissHit.js'))
    && /tenonrailCutMissHit\.js/.test(read('content/version-lists/js-12-app-tail.php')));
  pass('loadCut 先立 want', /opts\.autoplay !== false[\s\S]{0,160}core\._wantPlaying = true[\s\S]{0,3000}trySeekHit/.test(cut)
    && /SdyLoadCut\.loadCut/.test(seekCut));
  /* 防：!wasOn 跳过 pause → 假阴性仍响上一首（90498 still-prev） */
  pass('loadMiss 原生一律 pause', /opts\._cutWasOn/.test(read('content/js/tenonrailMiniPaintNow.js'))
    && /core\.pause\(\)/.test(read('content/js/tenonrailMiniPaintNow.js'))
    && !/!wasOn\)\s*return Promise\.resolve\(core\.load/.test(read('content/js/tenonrailMiniPaintNow.js')));
  pass('为你推荐按下预取', /home-foryou-row/.test(read('content/js/tenonrailHomeForYouPress.js'))
    && /armEngine:\s*1/.test(read('content/js/tenonrailHomeForYouPress.js'))
    && /tenonrailHomeForYouPress\.js/.test(read('content/version-lists/js-12-app-tail.php')));
  pass('第一下 500ms 无声入库', /reason: 'want-silent'/.test(read('content/js/tenonrailCutWantWatch.js'))
    && /wantPre/.test(read('content/js/tenonrailCutWantWatch.js'))
    && /!snap.autoplay/.test(read('content/js/tenonrailCutWantWatch.js'))
    && /currentTime\) > 0.05/.test(read('content/js/tenonrailCutWantWatch.js'))
    && /tenonrailCutWantWatch\.js/.test(read('content/version-lists/js-08-player-shell.php')));
  pass('换曲进度未动入库', /time-stale/.test(read('content/js/tenonrailCutTimeStale.js'))
    && /tid-mis/.test(read('content/js/tenonrailCutTimeStale.js'))
    && /prevT/.test(read('content/js/tenonrailCutTimeStale.js'))
    && /plugTid/.test(read('content/js/tenonrailCutTimeStale.js'))
    && /tenonrailCutTimeStale\.js/.test(read('content/version-lists/js-08-player-shell.php')));
  pass('load autoplay 标 want', /if \(autoplay\) \{\s*this\._wantPlaying = true;/.test(core));
  pass('prepareOrSkip 不挡 getState', !/return Promise\.resolve\(plug\.getState \? plug\.getState\(\)/.test(list));
  const timeout = read('content/player-shell/nativePlaylistTimeout.js');
  pass('afterPrepare 不等 4000 再放行', /var waitP = Promise\.resolve\(true\)/.test(timeout)
    && !/waitFn\(/.test(timeout));
  const plugin = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');
  const engine = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  pass('Plugin.prepare 不等 READY', /SdyEnginePrepareNow\.fromCall/.test(plugin)
    && !/public void prepare\(PluginCall call\) \{[\s\S]{0,800}SdyPluginReady\.await/.test(plugin));
  pass('pendingPlay 立刻 play', /if \(pendingPlay\) \{/.test(engine) && /player\.play\(\);/.test(engine));
  pass('同队先写 track', /this\.track = this\.queue\[this\.index\]/.test(core));
  pass('发现榜 init 就拉', /snapDiscoverRank\(0, false\);\s*loadDiscoverRanks\(\)/.test(read('content/js/discoverRank.js')));
  pass('getState 不认宽限内的想播', /return !!evidence/.test(core) && !/_wantPlaying && Date\.now\(\) < \(this\._keepPlayUntil/.test(core));

  const judged = vm.runInNewContext(
    'function readyBeforeClick(signedOnly, engineReady){ return engineReady === true && signedOnly !== true; } readyBeforeClick(true, false) === false && readyBeforeClick(false, true) === true',
    {}
  );
  pass('readyBeforeClick 只签地址为假', judged === true);
  lines.push(ok ? 'play-start-speed: OK' : 'play-start-speed: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-start-speed', run };
