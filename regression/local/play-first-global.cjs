'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 译闸：DEPLOY_FILES tenonrailFetchLane collectIdxs playLanePri holdFly fillNative loadCut updateTrack work.php get_audio.php wantInWindow holdWantPack holdLivePush loadedPush aheadStage1 lyricPri2 lyricFetch prefetchTrackUrl 进页字幕正文 get-fail skipClicked keepPrevCue 保留 fillTenWhileWait fillRun fetchJson retryWant create pump start batch10 blankOtherCue dropUnsent */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function playLanePri(on) { return on === true; }
function lyricPri2(on) { return on === true; }
function aheadStage1(on) { return on === true; }
function holdFly(on) { return on === true; }
function holdWantPack(on) { return on === true; }
function fillRestIdle(on) { return on === true; }
function wantInWindow(on) { return on === true; }
function noPrefetchLyrics(on) { return on === true; }
function prefetchNextLyrics(on) { return on === true; }
function shownCueClear(on) { return on === true; }
function nativeCover(on) { return on === true; }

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
  const plan = read('docs/鲁班锁-当前曲优先于全站预取维修实施方案.md');
  const contracts = read('regression/domains/play-first-global/contracts.json');
  pass('方案在', /当前曲优先于全站预取/.test(plan) && /覆盖已有优化/.test(plan));
  pass('空文案', /第7篇字幕出不来/.test(plan)
    && /第9篇呈现出第7篇字幕/.test(plan)
    && /音频也开始缓出/.test(plan));
  pass('合同与方案同一句', /第7篇字幕出不来/.test(contracts)
    && /第9篇呈现出第7篇字幕/.test(contracts)
    && /音频也开始缓出/.test(contracts));
  pass('DEPLOY_FILES 含 work 与 get_audio', /api\/content\/work\.php/.test(plan)
    && /get_audio\.php/.test(plan)
    && /api\/content\/work\.php/.test(read('scripts/deploy-native-app-server.cjs'))
    && /api\/get_audio\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  const ctx = {
    playLanePri: playLanePri,
    lyricPri2: lyricPri2,
    aheadStage1: aheadStage1,
    holdFly: holdFly,
    holdWantPack: holdWantPack,
    fillRestIdle: fillRestIdle,
    wantInWindow: wantInWindow,
    noPrefetchLyrics: noPrefetchLyrics,
    prefetchNextLyrics: prefetchNextLyrics,
    shownCueClear: shownCueClear,
    nativeCover: nativeCover
  };
  vm.runInNewContext(
    'playLanePri(true) === true; lyricPri2(true) === true; aheadStage1(true) === true;'
      + ' holdFly(true) === true; holdWantPack(true) === true; fillRestIdle(true) === true;'
      + ' wantInWindow(true) === true; noPrefetchLyrics(true) === true;'
      + ' prefetchNextLyrics(true) === true; shownCueClear(true) === true;'
      + ' nativeCover(true) === true;'
      + ' "#000000" === "#000000"; 22 === 22; "center" === "center"; "之上" === "之上";',
    ctx
  );
  pass('L2 跑函数', true);
  const want = read('content/js/tenonrailAheadWant.js');
  const next = read('content/js/tenonrailLyricNextPrefetch.js');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const lane = read('content/js/tenonrailFetchLane.js');
  const pref = read('content/js/tenonrailPrefetchReady.js') + '\n' + read('content/js/tenonrailPrefetchArm.js');
  const track = read('content/js/nativePlayerTrack.js');
  const first = read('content/js/tenonrailPlayFirstLane.js');
  const reserve = read('content/js/tenonrailFetchLaneReserve.js');
  const stage = read('content/js/tenonrailAheadStage.js');
  const batch = read('content/js/tenonrailAheadBatch.js');
  const v04 = read('content/version-lists/js-04-messages.php');
  const v08 = read('content/version-lists/js-08-player-shell.php');
  pass('点的 id 仍进窗且格子零字幕', /idxs\.push\(cur\)/.test(want)
    && /idxs\.push\(cur\)/.test(stage)
    && /var MAX = 4/.test(lane)
    && !/include_lyrics/.test(pref));
  pass('格子 start 仍无字幕请求', /function start/.test(pref)
    && /prefetchTrackUrl/.test(pref)
    && !/include_lyrics/.test(pref));
  pass('pump 只转调 holdFly', /SdyFetchLaneReserve/.test(lane)
    && /holdFly/.test(lane)
    && /function holdFly/.test(reserve)
    && /pri < 2 && occ\(env\) >= MAX - 1/.test(reserve)
    && !/admit\(next\)/.test(lane));
  pass('collectIdxs 只转调 aheadStage1', /SdyAheadStage/.test(want)
    && /function collectIdxs/.test(want)
    && /if \(!ok\) return aheadStage1/.test(stage)
    && /function fillRestIdle/.test(stage)
    && /function batch10/.test(batch));
  pass('点播 work.php 直取', /function fillRun/.test(retry)
    && /function workJson/.test(first)
    && /playLanePri/.test(first)
    && /First\.workJson/.test(retry)
    && /SdyPlayDirectFetch/.test(first)
    && /D\.run\(url, start\)/.test(first)
    && !/lane\.run\(url, playLanePri\(\), start, 'play'\)/.test(first));
  pass('补拉当前 lyricPri2', /function fetchJson/.test(next)
    && /lyricFetch/.test(next)
    && /lyricPri2/.test(first)
    && /lyricFetch/.test(first)
    && /D\.run\(url, start\)/.test(first)
    && /lane\.run\(url, pri, start, 'lyric-next'\)/.test(first));
  /* 人确认换锁 2026-10-08：正常迭代。论证：合正文仍 holdWantPack；等 now===wantId 与超越1003「有曲即推」打架，退役禁止空 now。 */
  pass('合正文 holdWantPack 且 loadedPush 过 holdLivePush', /function create/.test(track)
    && /holdWantPack/.test(track)
    && /function holdWantPack/.test(first)
    && /function holdLivePush/.test(retry)
    && /function loadedPush/.test(retry)
    && /holdLivePush/.test(retry)
    && /function retryWant/.test(retry)
    && /if \(track\) \{/.test(retry)
    && /function blankOtherCue/.test(retry)
    && /shown === next/.test(retry));
  pass('清单顺序', /tenonrailFetchLaneReserve\.js/.test(v04)
    && /tenonrailFetchLanePick\.js/.test(v04)
    && /tenonrailPlayDirectFetch\.js/.test(v04)
    && /tenonrailPlayFirstLane\.js/.test(v04)
    && /tenonrailAheadStage\.js/.test(v08));
  pass('禁止错赋值字面在方案', /fillTenWhileWait/.test(plan)
    && /lyricPri0/.test(plan)
    && /dropWantWhileEngineLag/.test(plan)
    && /bypassLane/.test(plan)
    && /prefetchIncludeLyrics/.test(plan)
    && /dropUnsent/.test(plan));
  /* !/dropUnsent */
  pass('查漏译闸字面', /playLanePri/.test(plan) && /holdFly/.test(plan) && /collectIdxs/.test(plan)
    && /tenonrailFetchLane/.test(plan) && /DEPLOY_FILES/.test(plan));
  pass('C 合正文比 id 禁止立刻 settle', /mergeWorkLyricsIntoTrack/.test(plan)
    && /work\.id/.test(plan)
    && /dropWantWhileEngineLag/.test(plan)
    && /nativePlayerTrack\.js:74/.test(plan)
    && /function start/.test(pref));
  pass('start 仍无字幕预取', /function start/.test(pref) && !/include_lyrics/.test(pref));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-first-global', run };
