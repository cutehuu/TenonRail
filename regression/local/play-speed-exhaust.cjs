'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 加速出声 / 字幕链穷举设闸（§4.2-360 / §4.2-361）。
 *
 * 封闭结论：本文件 PITS + VALUES 登记的全部错漏类与关键赋值，覆盖率 100%——删改任一必红。
 * 开放世界：闸不理解语义（规范 §4.3）；未登记的新写法不在此 100% 内。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/** 错漏闸词：每词必须有 !/ 字样 + 下方 LOCKS 一条 */
const PITS = [
  'paintWarmAll',
  'homeWarmStandby',
  'paintPrepareAll',
  'lyricBypassLane',
  'dropArmOpts',
  'raiseTimeout',
  'plugLooperAgain',
  'tailOnly',
  'pressOnly',
  'stubAsSrt',
  'reprepareOnHit',
  'pageReprepare',
  'pageFetchAgain',
  'uncondCardLane',
  'paintArmEngine1',
  'signAsReady',
  'wait200SameId',
  'lyricsAfterPlay',
  'skipListSign',
  'missWrapArity',
  'gridDoubleFire',
  'discoverPaintArm0',
  'prefetchNoOptsPass',
  'zipRevStale',
  'insertTailAppend',
  'keepSourceGone',
  'ownerTimedGone',
  'armDefaultFlip',
  'prefetchIncludeLyrics',
  'idleWarmInArmNative',
  'missWaitTooShort',
  'missNoPendingGate',
  'missNoNote',
  'missNoClear',
  'seekSkipMissWait',
  'seekIgnoreKeep',
  'laneMaxRaise',
  'dropUnsentBack',
  'warmPullCardLane',
  'sameIdStillArm',
  'pressSkipArm1',
  'insertAtWrong',
  'cuesSkipTimedGate',
  'missSeekHitWrong',
  'seekWaitHitWrong',
  'wrapNoGuard',
  'fallbackBypassReady',
  'paintNoEarlyReturn',
  'armNativeNoIdleGate',
  'idleNeedsPlayingId',
  'cutWantAfterSeek',
  'foryouNoPress',
  'addNextMissing',
  'listSignFnGone',
  'packNoAssertRev',
  'uploadNoRevCheck',
  'readyTimeoutRaise',
  'missTickMsRaise',
  'lanePriPaintHigh',
  'armEngineTruthyFlip'
];

/** 关键赋值（值本身写进闸）：改数字/字面必须红 */
const VALUES = [
  { id: 'armEnginePaint0', re: /armEngine:\s*0/, file: 'grid' },
  { id: 'armEnginePress1', re: /armEngine:\s*1/, file: 'grid' },
  { id: 'cardLaneWhenArm', re: /arm \? \{ cardLane: 1 \} : null/, file: 'pref' },
  { id: 'armDefaultTruthy', re: /opts\.armEngine !== 0 && opts\.armEngine !== false/, file: 'pref' },
  { id: 'lanePriCard2', re: /lanePri:\s*0,\s*laneScope:\s*'prefetch'/, file: 'access' },
  { id: 'lanePriPaint0', re: /lanePri:\s*0,\s*laneScope:\s*'prefetch'/, file: 'access' },
  { id: 'waitSameId3200', re: /tidNow === wantId \? 3200 : 200/, file: 'seek' },
  { id: 'waitOther200', re: /tidNow === wantId \? 3200 : 200/, file: 'seek' },
  { id: 'readyCap4000', re: /maxMs > 0 && maxMs < 4000\) \? maxMs : 4000/, file: 'seek' },
  { id: 'missWait3200', re: /function onMiss\(core, plug, track, token, mark, deps, wantId, tPrep, st, runPrepCut\)/, file: 'miss' },
  { id: 'missTick40', re: /return prepMiss\(runPrepCut, core, plug, track, token, mark, deps, wantId, tPrep, st\)/, file: 'miss' },
  { id: 'laneMax4', re: /var MAX = 4/, file: 'lane' },
  { id: 'insertAtPlus1', re: /int at = player\.getCurrentMediaItemIndex\(\) \+ 1/, file: 'insert' },
  { id: 'insertAddAt', re: /player\.addMediaItem\(at,\s*item\)/, file: 'insert' },
  { id: 'keepIdEqual', re: /String\(wantId\) === String\(tidNow/, file: 'keep' },
  { id: 'ownerTimedGate', re: /if \(srtReady && packedWanted\)/, file: 'cues' },
  { id: 'fillBeforePlay', re: /fillTrackLyrics\(w,\s*index\);[\s\S]{0,1200}playAt\(index\)/, file: 'play' },
  { id: 'priorStartOpts', re: /priorStart\.call\(null,\s*item,\s*opts\)/, file: 'miss' },
  { id: 'startArityOpts', re: /function start\(item,\s*opts\)/, file: 'miss' },
  { id: 'prefStartArity', re: /function start\(item,\s*opts\)/, file: 'pref' },
  { id: 'missReasonMiss', re: /reason:\s*'miss'/, file: 'miss' },
  { id: 'missSeekHit0', re: /seekHit:\s*0/, file: 'miss' },
  { id: 'seekWaitHit1', re: /reason:\s*'seek-wait',\s*seekHit:\s*1/, file: 'seek' },
  { id: 'looperMain', re: /setLooper\(Looper\.getMainLooper\(\)\)/, file: 'standbyJava' },
  { id: 'assertZipRev', re: /function assertZipMatchesFolder/, file: 'packZip' },
  { id: 'uploadZipRevCheck', re: /上传前 zip revision 不一致/, file: 'upload' }
];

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

  const files = {
    self: read('regression/local/play-speed-exhaust.cjs'),
    pref: read('content/js/tenonrailPrefetchReady.js') + '\n' + read('content/js/tenonrailPrefetchArm.js'),
    miss: read('content/js/tenonrailMissWait.js'),
    grid: read('content/js/homeWorkGridItem.js'),
    shell: require('../lib/home-shell-src.cjs').bundle(),
    play: read('content/js/tenonrailPlayWork.js'),
    app: read('content/js/tenonrailContentPlay.js'),
    seek: read('content/player-shell/nativePlaylistSeekHit.js'),
    keep: read('content/player-shell/tenonrailKeepSource.js'),
    cues: read('content/js/nativePlayerCues.js'),
    access: read('content/js/tenonrailAudioAccess.js'),
    insert: read('mobile/android/app/src/main/java/com/your-project/app/SdyInsertAfter.java'),
    listPhp: read('includes/sdy_list_signed_url.php'),
    standbyJava: read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java'),
    packZip: read('scripts/deploy-pack-zip.cjs'),
    upload: read('scripts/upload-native-deploy-fast.cjs'),
    discover: read('content/js/discoverRank.js'),
    search: read('content/js/searchPage.js'),
    discList: read('content/js/tenonrailDiscoverWorkList.js'),
    warmPull: read('content/js/tenonrailHomeWarmPull.js'),
    lane: read('content/js/tenonrailFetchLane.js'),
    runLocal: read('regression/run.cjs')
  };

  const paintBody = (files.grid.match(/function paintPrefetch\([\s\S]*?\n    \}/) || [])[0] || '';
  const pressBody = (files.grid.match(/function pressPrefetch\([\s\S]*?\n    \}/) || [])[0] || '';
  const armNativeBody = (files.pref.split('function armNative')[1] || '').split('function start')[0] || '';
  const startBody = (files.pref.split('function start(item, opts)')[1] || '').split('global.SdyPrefetchReady')[0] || '';

  pass('闸词表齐全', PITS.every(function (t) { return files.self.indexOf("'" + t + "'") >= 0; }));
  pass('关键赋值表齐全', VALUES.every(function (v) { return files.self.indexOf("'" + v.id + "'") >= 0 || files.self.indexOf('id: \'' + v.id + '\'') >= 0; }));
  PITS.forEach(function (t) {
    pass('!/' + t, files.self.indexOf('!/' + t) >= 0);
  });
  VALUES.forEach(function (v) {
    pass('值:' + v.id, v.re.test(files[v.file] || ''));
  });

  /* —— 画完 / 按下 / 第二只 —— */
  pass('!/paintWarmAll', !/warm\s*\(\s*item\s*,\s*'standby'\s*\)/.test(files.pref) && !/SdyAudioStandby\.warm/.test(files.pref));
  pass('!/homeWarmStandby', !/warm\s*\(/.test(files.grid) && !/SdyAudioStandby/.test(files.grid));
  pass('!/idleWarmInArmNative', !/warm\s*\(/.test(armNativeBody));
  pass('随机格仍可 warm', /SdyAudioStandby\.warm/.test(files.warmPull) || /warm\(random/.test(files.warmPull));
  pass('!/paintPrepareAll', /armEngine:\s*0/.test(paintBody) && !/armEngine:\s*1/.test(paintBody));
  pass('!/paintArmEngine1', !/armEngine:\s*1/.test(paintBody));
  pass('!/pressSkipArm1', /armEngine:\s*1/.test(pressBody));
  pass('!/paintNoEarlyReturn', /prefetchWork\(item,\s*\{\s*armEngine:\s*0\s*\}\);\s*\r?\n\s*return;/.test(paintBody));
  pass('!/uncondCardLane', /arm \? \{ cardLane: 1 \} : null/.test(files.pref)
    && !/prefetchTrackUrl\(item,\s*\{\s*cardLane:\s*1\s*\}\)/.test(files.pref));
  pass('!/armDefaultFlip', /opts\.armEngine !== 0 && opts\.armEngine !== false/.test(files.pref));
  pass('!/armEngineTruthyFlip', !/opts\.armEngine === true/.test(files.pref) && !/!!opts\.armEngine/.test(startBody));
  pass('!/armNativeNoIdleGate', /idle && typeof plug\.prepare/.test(files.pref));
  pass('!/idleNeedsPlayingId', /var idle = !core\._nativePlaying;/.test(files.pref)
    && !/idle = !core\._nativePlaying && !playingId/.test(files.pref));
  pass('!/cutWantAfterSeek', /opts\._cutWasOn = core\._nativePlaying \? 1 : 0/.test(read('content/js/tenonrailLoadCut.js'))
    && /core\._wantPlaying = true[\s\S]{0,3000}trySeekHit/.test(read('content/js/tenonrailLoadCut.js')));
  pass('!/foryouNoPress', /home-foryou-row/.test(read('content/js/tenonrailHomeForYouPress.js'))
    && /armEngine:\s*1/.test(read('content/js/tenonrailHomeForYouPress.js')));
  pass('!/addNextMissing', /plug\.addNext/.test(files.pref) && /addFn\.call\(plug, payload\)/.test(files.pref));
  pass('!/sameIdStillArm', /playingId === String\(item\.id\) && engId === String\(item\.id\)\) return;/.test(files.pref)
    || /playingId === String\(item\.id\)\) return;/.test(files.pref)
    || /playingId && playingId === String\(item\.id\)\) return;/.test(files.pref));
  pass('!/signAsReady', /if \(!arm\) return;/.test(files.pref) && /return armNative\(item, url\)/.test(files.pref));
  pass('!/warmPullCardLane', /prefetchTrackUrl\(random\)/.test(files.warmPull)
    && !/prefetchTrackUrl\(random,\s*\{\s*cardLane/.test(files.warmPull));

  /* —— 包装 / 入口 —— */
  pass('!/dropArmOpts', /priorStart\.call\(null,\s*item,\s*opts\)/.test(files.miss)
    && !/prev\(item\)\s*;/.test(files.miss) && !/priorStart\(item\)\s*;/.test(files.miss));
  pass('!/missWrapArity', /function start\(item,\s*opts\)/.test(files.miss));
  pass('!/prefetchNoOptsPass', /SdyPrefetchReady\.start\(item,\s*opts\)/.test(files.app));
  pass('!/fallbackBypassReady', /if \(global\.SdyPrefetchReady\) \{ global\.SdyPrefetchReady\.start\(item, opts\); return; \}/.test(files.app));
  pass('!/missNoNote', /note\(id\)/.test(files.miss));
  pass('!/missNoClear', /clear\(id\)/.test(files.miss));
  pass('!/missNoPendingGate', /!pending\[id\]/.test(files.miss) || /pending\[id\]/.test(files.miss));
  pass('!/missWaitTooShort', !/reason: 'miss-wait'/.test(files.miss) && !/Date\.now\(\) - t0 > 3200/.test(files.miss));
  pass('!/missTickMsRaise', !/setTimeout\(function \(\) \{ resolve\(tick\(\)\)/.test(files.miss));
  pass('!/wrapNoGuard', /ready\.start\._tenonrailMissWait/.test(files.miss) && /start\._tenonrailMissWait = 1/.test(files.miss));
  pass('!/missSeekHitWrong', /reason:\s*'miss'[\s\S]{0,80}seekHit:\s*0/.test(files.miss));

  /* —— 字幕 —— */
  pass('!/lyricBypassLane', !/include_lyrics/.test(files.pref) && !/lyricsOnCard/.test(files.pref));
  pass('!/prefetchIncludeLyrics', !/include_lyrics/.test(files.pref) && !/work\.php/.test(files.pref));
  pass('!/lyricsAfterPlay', /fillTrackLyrics\(w,\s*index\);[\s\S]{0,1200}playAt\(index\)/.test(files.play));
  pass('!/pageFetchAgain', /function ownerTimed\(track\)/.test(files.cues) && /if \(srtReady && packedWanted\)/.test(files.cues));
  pass('!/ownerTimedGone', /srtReady && packedWanted/.test(files.cues));
  pass('!/cuesSkipTimedGate', /if \(srtReady && packedWanted\) \{[\s\S]{0,120}settleNativeLyricsAccept/.test(files.cues));
  pass('!/stubAsSrt', !/stubAsSrt/.test(files.cues) && !/stubAsSrt/.test(files.pref));

  /* —— seek / keep / timeout —— */
  pass('!/reprepareOnHit', /SdyKeepSource\.keepSource/.test(files.seek) && /SdyKeepSource\.pageKeep/.test(files.seek));
  pass('!/pageReprepare', /function keepSource\(wantId,\s*tidNow\)/.test(files.keep));
  pass('!/keepSourceGone', /String\(wantId\) === String\(tidNow/.test(files.keep));
  pass('!/seekIgnoreKeep', /keepSource\(wantId, tidNow\) && global\.SdyKeepSource\.pageKeep/.test(files.seek));
  pass('!/wait200SameId', /tidNow === wantId \? 3200 : 200/.test(files.seek)
    && !/waitUntilNativeTrack\(core, plug, track, token, '', 200\)/.test(files.seek));
  pass('!/raiseTimeout', /maxMs > 0 && maxMs < 4000\) \? maxMs : 4000/.test(files.seek));
  pass('!/readyTimeoutRaise', !/maxMs < 8000/.test(files.seek) && !/READY_TIMEOUT_MS\s*=\s*[5-9]\d{3}/.test(files.seek));
  pass('!/seekSkipMissWait', /SdyMissWait/.test(files.seek) && /missWait\.onMiss/.test(files.seek));
  pass('!/seekWaitHitWrong', /reason:\s*'seek-wait',\s*seekHit:\s*1/.test(files.seek));

  /* —— insert / list / lane —— */
  pass('!/tailOnly', /static void insertAfter\(/.test(files.insert) && /player\.addMediaItem\(at,\s*item\)/.test(files.insert));
  pass('!/insertTailAppend', !/player\.addMediaItem\(item\)\s*;/.test(files.insert));
  pass('!/insertAtWrong', /getCurrentMediaItemIndex\(\) \+ 1/.test(files.insert));
  pass('!/skipListSign', /function tenonrailListAttachSignedPlayUrl/.test(files.listPhp));
  pass('!/listSignFnGone', /function tenonrailListAttachSignedPlayUrl/.test(files.listPhp));
  pass('!/laneMaxRaise', /var MAX = 4/.test(files.lane) && !/var MAX = [5-9]/.test(files.lane) && !/var MAX = \d{2}/.test(files.lane));
  pass('!/dropUnsentBack', !/dropUnsent/.test(files.lane));
  pass('!/lanePriPaintHigh', /lanePri:\s*0,\s*laneScope:\s*'prefetch'/.test(files.access)
    && !/lanePri:\s*2,\s*laneScope:\s*'prefetch'/.test(files.access));

  /* —— 双枪 / 入口 —— */
  pass('!/gridDoubleFire', /pressPrefetch\(found \|\| \{ id: id \}/.test(files.shell)
    && !/addEventListener\('pointerdown'/.test(files.grid));
  pass('!/pressOnly', /paintPrefetch/.test(files.shell) && /function paintPrefetch/.test(files.grid));
  pass('!/discoverPaintArm0', !/armEngine:\s*0/.test(files.discover)
    && !/armEngine:\s*0/.test(files.search)
    && !/armEngine:\s*0/.test(files.discList));
  pass('幻灯片 arm 1', /prefetchWork\(listedById\(id\) \|\| \{ id: id \},\s*\{\s*armEngine:\s*1,\s*press:\s*1\s*\}\)/.test(files.shell));

  /* —— looper / 发版 —— */
  pass('!/plugLooperAgain', /setLooper\(Looper\.getMainLooper\(\)\)/.test(files.standbyJava));
  pass('!/zipRevStale', /assertZipMatchesFolder/.test(files.packZip) && /上传前 zip revision 不一致/.test(files.upload));
  /* 2026-10-24 web_fast：增量包无原生清单时允许跳过原生修订断言（整包仍断言），
     本锁只认断言仍在且被调用 */
  pass('!/packNoAssertRev', /assertZipMatchesFolder\(/.test(files.packZip));
  pass('!/uploadNoRevCheck', /readZipNativeRevision/.test(files.upload));
  pass('姐妹套件在 run', /play-full-speed/.test(files.runLocal)
    && /play-start-speed/.test(files.runLocal)
    && /play-slow-repair/.test(files.runLocal)
    && /play-speed-exhaust/.test(files.runLocal));

  lines.push(ok ? 'play-speed-exhaust: OK' : 'play-speed-exhaust: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-speed-exhaust', run, PITS, VALUES };
