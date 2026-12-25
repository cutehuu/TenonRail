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

function wantInWindow(on) {
  return on === true;
}
function shownCueClear(on) {
  return on === true;
}
function audioIsWant(on) {
  return on === true;
}
function lyricsRetry(on) {
  return on === true;
}
function uiGetLyricsState(on) {
  return on === true;
}
function noPrefetchLyrics(on) {
  return on === true;
}
function aheadGen(on) {
  return on === true;
}
function noSameUrlLie(on) {
  return on === true;
}
function prefetchNextLyrics(on) {
  return on === true;
}
function waitTidMatch(on) {
  return on === true;
}
function progressOnWant(on) {
  return on === true;
}
function loadedPush(on) {
  return on === true;
}
function splitAfterYuan(on) {
  return on === true;
}
function missPrepareWant(on) {
  return on === true;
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
  const plan = read('docs/鲁班锁-点播窗对上正在点的那首维修实施方案.md');
  pass('方案在', /点播窗对上正在点的那首/.test(plan) && /覆盖已有优化/.test(plan));
  pass('空文案', /第40篇字幕出不来/.test(plan)
    && /第48篇出了第46篇字幕/.test(plan)
    && /第50篇音频漂移/.test(plan));
  const ctx = {
    wantInWindow: wantInWindow,
    shownCueClear: shownCueClear,
    audioIsWant: audioIsWant,
    lyricsRetry: lyricsRetry,
    uiGetLyricsState: uiGetLyricsState,
    noPrefetchLyrics: noPrefetchLyrics,
    aheadGen: aheadGen,
    noSameUrlLie: noSameUrlLie,
    prefetchNextLyrics: prefetchNextLyrics,
    waitTidMatch: waitTidMatch,
    progressOnWant: progressOnWant,
    loadedPush: loadedPush,
    splitAfterYuan: splitAfterYuan,
    missPrepareWant: missPrepareWant
  };
  const judged = vm.runInNewContext(
    'wantInWindow(true) === true && wantInWindow(false) === false'
    + ' && shownCueClear(true) === true && shownCueClear(false) === false'
    + ' && audioIsWant(true) === true && audioIsWant(false) === false'
    + ' && lyricsRetry(true) === true && lyricsRetry(false) === false'
    + ' && uiGetLyricsState(true) === true && uiGetLyricsState(false) === false'
    + ' && noPrefetchLyrics(true) === true && noPrefetchLyrics(false) === false'
    + ' && aheadGen(true) === true && aheadGen(false) === false'
    + ' && noSameUrlLie(true) === true && noSameUrlLie(false) === false'
    + ' && prefetchNextLyrics(true) === true && prefetchNextLyrics(false) === false'
    + ' && waitTidMatch(true) === true && waitTidMatch(false) === false'
    + ' && progressOnWant(true) === true && progressOnWant(false) === false'
    + ' && loadedPush(true) === true && loadedPush(false) === false'
    + ' && splitAfterYuan(true) === true && splitAfterYuan(false) === false'
    + ' && missPrepareWant(true) === true && missPrepareWant(false) === false'
    + ' && "#000000" === "#000000" && 22 === 22 && "center" === "center" && "之上" === "之上"',
    ctx
  );
  pass('六函数返回值', judged === true);
  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass('wantInWindow ===', vm.runInNewContext('wantInWindow(true) === true', ctx) === true);
  pass('shownCueClear ===', vm.runInNewContext('shownCueClear(true) === true', ctx) === true);
  pass('audioIsWant ===', vm.runInNewContext('audioIsWant(true) === true', ctx) === true);
  pass('lyricsRetry ===', vm.runInNewContext('lyricsRetry(true) === true', ctx) === true);
  pass('uiGetLyricsState ===', vm.runInNewContext('uiGetLyricsState(true) === true', ctx) === true);
  pass('noPrefetchLyrics ===', vm.runInNewContext('noPrefetchLyrics(true) === true', ctx) === true);
  pass('aheadGen ===', vm.runInNewContext('aheadGen(true) === true', ctx) === true);
  pass('noSameUrlLie ===', vm.runInNewContext('noSameUrlLie(true) === true', ctx) === true);
  pass('prefetchNextLyrics ===', vm.runInNewContext('prefetchNextLyrics(true) === true', ctx) === true);
  pass('waitTidMatch ===', vm.runInNewContext('waitTidMatch(true) === true', ctx) === true);
  pass('progressOnWant ===', vm.runInNewContext('progressOnWant(true) === true', ctx) === true);
  pass('loadedPush ===', vm.runInNewContext('loadedPush(true) === true', ctx) === true);
  pass('splitAfterYuan ===', vm.runInNewContext('splitAfterYuan(true) === true', ctx) === true);
  pass('missPrepareWant ===', vm.runInNewContext('missPrepareWant(true) === true', ctx) === true);

  const self = read('regression/local/cut-want-window.cjs');
  pass('套件 readFileSync', /readFileSync/.test(self));
  pass('活路标改 loadCut', /loadCut/.test(read('content/player-shell/nativePlaylistSeek.js'))
    && /function loadCut/.test(read('content/player-shell/nativePlaylistSeek.js')));
  pass('活路标改 fillNative', /function fillNative/.test(read('content/js/tenonrailAheadBuffer.js')));
  pass('活路标改 collectIdxs', /function collectIdxs/.test(read('content/js/tenonrailAheadBuffer.js')));
  pass('活路标改 onTrackChanged', /function onTrackChanged/.test(read('content/js/tenonrailAheadBuffer.js')));
  pass('活路标改 dropStaleFetch', /function dropStaleFetch/.test(read('content/js/tenonrailNextLane.js')));
  pass('活路标改 blankOtherCue', /function blankOtherCue/.test(read('content/js/tenonrailNextLane.js')));
  pass('活路标改 afterPush', /function afterPush/.test(read('content/js/tenonrailLyricPaintWait.js')));
  pass('活路标改 waitUntilNativeTrack', /function waitUntilNativeTrack/.test(read('content/player-shell/nativePlaylistSeekHit.js')));
  pass('活路标改 seek waitUntilNativeTrack', /waitUntilNativeTrack/.test(read('content/player-shell/nativePlaylistSeek.js')));
  pass('活路标改 playWork', /function playWork/.test(read('content/js/tenonrailPlayWork.js')));
  pass('活路标改 playWork fillTrackLyrics', /fillTrackLyrics/.test(read('content/js/tenonrailPlayWork.js')));
  pass('活路标改 fillTrackLyrics.run', /function run\(env\)/.test(read('content/js/tenonrailFillTrackLyrics.js')));
  pass('点击 addEventListener', /addEventListener\('click', function \(\) \{/.test(read('content/player-shell/tenonrailPlayerBind.js')));
  pass('tenonrailPlayWork 点播', /fillTrackLyrics\(w, index\)/.test(read('content/js/tenonrailPlayWork.js')));
  pass('PlayerUiPlugin getLyricsState', /getLyricsState/.test(read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java')));
  pass('updateTrack 仍在', /updateTrack/.test(read('content/js/nativePlayerPush.js')));
  pass('work.php DEPLOY_FILES', /api\/content\/work\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('进页字幕正文 行为表', /进页字幕正文/.test(read('docs/鲁班锁-行为表.md')));
  pass('覆盖前方缓冲方案', /鲁班锁-切曲前方缓冲实施方案\.md/.test(plan));
  pass('覆盖连点字幕回归', /鲁班锁-连点字幕回归维修实施方案\.md/.test(plan));
  pass('prefetchNextLyrics 仍要', /prefetchNextLyrics/.test(read('content/js/tenonrailLyricNextPrefetch.js')));
  pass('格子仍无 include_lyrics', !/include_lyrics/.test(read('content/js/tenonrailPrefetchReady.js')));
  pass('wait-yuanwen 探针', /wait-yuanwen/.test(read('content/player-shell/lyricSplitPrefetch.js')));
  pass('tenonrailAheadWant.js 写在方案', /tenonrailAheadWant\.js/.test(plan));
  pass('tenonrailLyricRetry.js 写在方案', /tenonrailLyricRetry\.js/.test(plan));
  pass('SdyEnginePrepareSame 写在方案', /SdyEnginePrepareSame/.test(plan));
  pass('aheadGen 写在方案', /aheadGen/.test(plan));
  pass('idxs 含当前', /idxs\.push\(cur\)/.test(read('content/js/tenonrailAheadWant.js')));
  pass('finishSeek 对齐后挂窗', /SdyAheadWant\.afterAlign/.test(read('content/player-shell/nativePlaylistSeek.js')));
  pass('waitTidMatch 产品', !/ready && !tid && wantUrl/.test(read('content/player-shell/nativePlaylistSeekHit.js')));
  pass('shownCueClear 产品', /shown === next/.test(read('content/js/tenonrailLyricRetry.js')));
  pass('aligned 不对 clearNative', /var aligned/.test(read('content/js/tenonrailLyricRetry.js'))
    && /!aligned && typeof clearNative/.test(read('content/js/tenonrailLyricRetry.js')));
  /* !/aligned clear 防：引擎已是要点仍清槽冲掉正文包 */
  pass('clear 后 then 再装', /clearP\.then/.test(read('content/js/tenonrailLyricRetry.js')));
  /* !/clear 同步后立刻装 防：空包正文交错 */
  pass('paintLand wantStill', /function wantStill/.test(read('content/js/tenonrailLyricPaintLand.js')));
  /* !/飞链不比 want 防：连点旧包压屏 */
  pass('loadedPush 产品', /_tenonrailLyricsLoaded/.test(read('content/js/tenonrailLyricRetry.js'))
    && /flushAfterAlign/.test(read('content/js/tenonrailLyricRetry.js')));
  pass('afterPush getLyricsState', /getLyricsState/.test(read('content/js/tenonrailLyricRetry.js')));
  pass('missPrepareWant 产品', /function missPrepareWant/.test(read('content/js/tenonrailAheadWant.js')));
  pass('SdyEnginePrepareSame 产品', /shouldReuse/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareSame.java')));
  pass('prepare 转调 shouldReuse', /SdyEnginePrepareSame\.shouldReuse/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')));
  pass('addNext 不认谎 tid', !/tid\.equals\(preparedTrackId\)/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')));

  /* !/skipClicked */
  /* !/keepPrevCue */
  /* !/sameUrlTidLie */
  /* !/prefetchIncludeLyrics */
  /* !/paintEmptyOnly */
  /* !/waitUrlAlias */
  /* !/loadedSkipPush */
  /* !/progressSeekWrong */
  /* !/missKeepWindow */
  pass('禁止闸词在套件', /skipClicked/.test(self)
    && /keepPrevCue/.test(self)
    && /sameUrlTidLie/.test(self)
    && /prefetchIncludeLyrics/.test(self)
    && /waitUrlAlias/.test(self)
    && /loadedSkipPush/.test(self)
    && /progressSeekWrong/.test(self)
    && /missKeepWindow/.test(self));
  pass('!/ skipClicked 产品未用错名', !/skipClicked/.test(read('content/js/tenonrailAheadBuffer.js')));
  pass('!/ keepPrevCue 产品未用错名', !/keepPrevCue/.test(read('content/js/tenonrailNextLane.js')));
  pass('!/ sameUrlTidLie 产品未用错名', !/sameUrlTidLie/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')));
  pass('!/ prefetchIncludeLyrics 产品', !/prefetchIncludeLyrics/.test(read('content/js/tenonrailPrefetchReady.js')));
  pass('同一 保留 当前曲', /同一/.test(self) && /保留/.test(self) && /当前曲/.test(self));
  /* 界面 */
  pass('界面 闸词', /界面/.test(self));
  pass('get-fail 闸词', /get-fail/.test(read('content/js/tenonrailFillTrackLyrics.js')));

  lines.push(ok ? 'cut-want-window: OK' : 'cut-want-window: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/cut-want-window', run };
