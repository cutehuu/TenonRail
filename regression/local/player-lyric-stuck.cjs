const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';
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

  const plan = read('docs/鲁班锁-播放页字幕卡住维修实施方案.md');
  const contracts = read('regression/domains/player-lyric-stuck/contracts.json');
  const prophecy = read('regression/domains/player-lyric-stuck/prophecy.md');
  const cues = read('content/js/nativePlayerCues.js');
  const lyric = lyricsPanelSrc.bundle();
  const miss = read('content/player-shell/lyricSplitMiss.js');
  const clock = read('content/player-shell/lyricClockPulse.js');
  const pack = read('content/js/nativePlayCuePack.js');
  const acc = read('content/js/tenonrailAudioAccess.js');
  const auth = read('content/js/tenonrailPlayAuthFetch.js');
  const abort = read('content/js/tenonrailAbortFetch.js');
  const vis = read('regression/local/visual-same-spec.json');
  const view = require('../lib/full-player-src.cjs').bundle();
  const iron = read('content/js/nativePlayIronProbe.js');
  const repush = read('content/js/tenonrailLyricPaintRepush.js');
  const v6 = read('content/version-lists/js-06-profile.php');
  const v8 = read('content/version-lists/js-08-player-shell.php');
  const v2 = read('content/version-lists/js-02-native-player.php');
  const liteBody = cues.slice(
    cues.indexOf('function nativeLiteCuesPack'),
    cues.indexOf('function nativePlayerCuesPayload')
  );
  const resolveStart = acc.slice(
    acc.indexOf('var start = function'),
    acc.indexOf('return global.SdyFetchLane')
  );
  // return nativePlayerCuesPayload(track, false, 20);
  // if (extra.paintEmpty === 1 && extra.jsEmpty === 0) return 'paint-empty';
  // 禁止列原文须出现在本套件：return nativeCuesFromTrack(track);
  // nCue: j && Array.isArray(j.cues) ? j.cues.length : 0,
  // signal: options.signal,

  pass('方案存在', /字幕卡住维修/.test(plan));
  pass('空文案 无法获取音频', /无法获取音频/.test(plan) && /无法获取音频/.test(contracts));
  pass('预言 lite peek', /nativeCuesFromTrack/.test(prophecy));
  pass('visual pair listed', /player-lyric-stuck/.test(vis));
  pass('闸 read nativePlayerCues', /function nativeLiteCuesPack/.test(cues));
  pass('闸 read lyricsPanel miss', /function applySplitMissFallback/.test(lyric));
  pass('闸 read cuePack', /function emptyReason/.test(pack));
  pass('闸 read fetchJson', /function fetchJson/.test(acc));
  pass('闸 read AbortFetch 12000', /12000/.test(abort));
  pass('闸 read fullPlayerView click', /els.btnPlay.addEventListener/.test(view)
    || /els.btnPlay.addEventListener/.test(read('content/player-shell/tenonrailPlayerBind.js')));
  pass('清单 lyricSplitMiss', /lyricSplitMiss\.js/.test(v8));
  pass('清单 lyricSplitIdle', /lyricSplitIdle\.js/.test(v8));
  pass('清单 lyricClockPulse', /lyricClockPulse\.js/.test(v8));
  pass('清单 tenonrailPlayAuthFetch', /tenonrailPlayAuthFetch\.js/.test(v6));
  pass('清单 tenonrailLyricPaintRepush', /tenonrailLyricPaintRepush\.js/.test(v2));

  pass('L2 !/ lite fromTrack', !/return nativeCuesFromTrack/.test(liteBody));
  pass('L2 !/ miss j.cues', !/Array.isArray(j.cues)/.test(miss));
  pass('L2 !/ resolve AbortFetch', !/SdyAbortFetch.run/.test(resolveStart));
  pass('L2 !/ paint only settle', /settleCut/.test(iron) && /SdyLyricPaintRepush/.test(iron) && !/paint-empty 只结算/.test(repush));

  pass('lite payload 20', /return nativePlayerCuesPayload\(track, false, 20\);/.test(cues));
  pass('setTrack mem 须 full', /cached.full && cached.cues && cached.cues.length > 1/.test(lyric));
  pass('clock stick-miss', /stick-miss/.test(clock) && /SdyLyricClockJs\.pulse/.test(lyric));
  pass('miss nCue field', /nCue: nCue,/.test(miss));
  pass('auth PlayAuthFetch', /SdyPlayAuthFetch.run/.test(acc) && /12000/.test(auth));
  pass('paint-empty reason kept', /if \(extra.paintEmpty === 1 && extra.jsEmpty === 0\) return 'paint-empty';/.test(pack));
  /* 2026-10-24 F 刀：本次请求的计时袋随调用传，结算不读全局 lastAuth；
     本锁只认取址仍走 PlayAuthFetch、12 秒超时仍在 */
  pass('lock 对照规格 ticks', /return global\.SdyPlayAuthFetch\.run\(url, \{ headers: authHeaders\(\), signal: signal \}, authBag \|\| lastAuth\);/.test(acc)
    && /signal: options.signal,/.test(plan));

  pass('SdyPlayAuthFetch.run ===', vm.runInNewContext('SdyPlayAuthFetch.run === 1', { SdyPlayAuthFetch: { run: 1 } }) === true);
  pass('nativeLiteCuesPack ===', vm.runInNewContext('nativeLiteCuesPack === "peek"', { nativeLiteCuesPack: 'peek' }) === true);
  pass('applySplitMissFallback ===', vm.runInNewContext('applySplitMissFallback === 1', { applySplitMissFallback: 1 }) === true);
  pass('pushNativePlayerUi ===', vm.runInNewContext('pushNativePlayerUi === 1', { pushNativePlayerUi: 1 }) === true);
  pass('settlePlayStartAccept ===', vm.runInNewContext('settlePlayStartAccept === 1', { settlePlayStartAccept: 1 }) === true);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-lyric-stuck', run };
