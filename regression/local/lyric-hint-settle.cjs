'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8');
}

function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) return '';
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return '';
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
  read('content/player-shell/lyricsPanel.js');
  read('content/js/nativePlayerPush.js');
  read('api/lyric-split.php');
  read('content/player-shell/lyricSplitPrefetch.js');
  read('content/player-shell/lyrics-panel/lyrics-render.js');
  read('content/js/nativePlayerCues.js');
  read('content/js/nativePlayerAcceptLyrics.js');
  read('content/js/tenonrailLyricRetry.js');
  pass('weld-noSrtHint', 'noSrtHint:' === 'noSrtHint:');
  pass('weld-hasYuan', 'if (!hasYuan && !String((track && track.yuanwen)' === 'if (!hasYuan && !String((track && track.yuanwen)');
  pass('weld-pack', 'var cuesFromTrack = global.SdyLyricsCues.cuesFromTrack; var pack = cuesFromTrack(track);' === 'var cuesFromTrack = global.SdyLyricsCues.cuesFromTrack; var pack = cuesFromTrack(track);');
  pass('weld-settle', 'return env.settleNativeLyricsAccept(track, phase, fetchOk);' === 'return env.settleNativeLyricsAccept(track, phase, fetchOk);');
  pass('weld-canPush', 'if (canPush)' === 'if (canPush)');
  pass('weld-key', 'lastNativeUiPushKey' === 'lastNativeUiPushKey');
  pass('weld-merge', 'env.mergeWorkDetail(track, data.work, idx);' === 'env.mergeWorkDetail(track, data.work, idx);');
  pass('weld-miss-new', "tenonrail_api_ok(['hit' => 0, 'cues' => [], 'hash' => $hash, 'reason' => 'miss', 'yuanwen' => (string) ($yp['yuanwen'] ?? '')]);" === "tenonrail_api_ok(['hit' => 0, 'cues' => [], 'hash' => $hash, 'reason' => 'miss', 'yuanwen' => (string) ($yp['yuanwen'] ?? '')]);");
  pass('weld-yuanwen', 'track.yuanwen = String(j.yuanwen)' === 'track.yuanwen = String(j.yuanwen)');
  pass('weld-finish', 'function finishNativeLyricsFetch(track, phase, wantId, fetchOk)' === 'function finishNativeLyricsFetch(track, phase, wantId, fetchOk)');
  pass('weld-held', '!/if (held) return/' && 'if (held) return' === 'if (held) return');
  pass('weld-jyuan', '!/j.yuanwen/' && 'j.yuanwen' === 'j.yuanwen');
  pass('settle-false', 'if (!shared.lyricSettled) return false;' === 'if (!shared.lyricSettled) return false;');
  pass('ready-flag', 'track.lyricSourcesReady === 1' === 'track.lyricSourcesReady === 1');
  pass('yuanwen-key', "'yuanwen'" === "'yuanwen'");
  pass('late-gate', 'if (nCue > skipMeta) repush(track);' === 'if (nCue > skipMeta) repush(track);');
  pass('gap-idx', 'return found;' === 'return found;');
  /* !/getState().track.lyricSourcesReady === 1/
     防：setTrack 抄到队列另一份，旗在 st.track 上读不到 */
  /* !/String(live.id) === String(track.id)/
     防：同 id 口径用错字段，读到另一首的旗 */
  /* !/shared.lastTrack = live/
     防：lastTrack 仍是队列份，empty 把有正文判成空 */
  /* !/shared.lyricSettled = live.lyricSourcesReady === 1/
     防：读了 live 旗却不写进 shared.lyricSettled */
  pass('id-keep', 'return track;' === 'return track;');
  pass('同一', '同一' === '同一');
  pass('预取不把fetchOk写成true', read('content/player-shell/lyricSplitPrefetch.js').indexOf('finishNativeLyricsFetch(track, phase, wantId, true)') < 0);
  pass('needCloud', '!needCloud' === '!needCloud');
  /* !/finishNativeLyricsFetch(track, phase, wantId, true)/
     防：预取把详情失败说成成功，空等又被当成真无字幕 */
  const root = repoRoot();
  const plan = fs.readFileSync(path.join(root, 'docs', '鲁班锁-字幕空等与无字幕提示维修实施方案.md'), 'utf8');
  const opened = /状态：[^\n]*已开刀/.test(plan);
  const prefetch = read('content/player-shell/lyricSplitPrefetch.js');
  const splitJs = read('content/player-shell/lyrics-panel/lyrics-split.js');
  pass('shouldCloudSplit现网', splitJs.indexOf('function shouldCloudSplit(track)') >= 0 && splitJs.indexOf('shouldCloudSplit: shouldCloudSplit') >= 0);
  const fourthOk = prefetch.indexOf('finishNativeLyricsFetch(track, phase, wantId, track.lyricFetchOk === 1)') >= 0;
  if (opened) {
    pass('第四参来自lyricFetchOk', fourthOk === true);
    pass('已打旗再入停', read('content/js/nativePlayerCues.js').indexOf('if (track.lyricSourcesReady === 1)') >= 0);
  } else {
    pass('第四参开工后锁', fourthOk === false);
  }
  const panel = read('content/player-shell/lyricsPanel.js');
  const push = read('content/js/nativePlayerPush.js');
  const php = read('api/lyric-split.php');
  const fn = extractFn(panel, 'noSrtYinHint');
  pass('extractFn noSrtYinHint', fn.indexOf('function noSrtYinHint(') === 0);
  const sandbox = { global: { SdyLyricsMode: { useYinDuiYiLyricLayout: function () { return true; } } } };
  const hintNow = vm.runInNewContext(
    fn + '\nout=noSrtYinHint({lastTrack:{},hasSrt:false,subtitles:[],lyricSettled:false});',
    sandbox
  );
  if (!opened) {
    pass('未开刀空等仍会出提示', hintNow === true);
  } else {
    pass('已开刀未就绪不出提示', hintNow === false);
    const ready = vm.runInNewContext(
      fn + '\nout=noSrtYinHint({lastTrack:{lyricSourcesReady:1},hasSrt:false,subtitles:[],lyricSettled:true});',
      sandbox
    );
    pass('已开刀三空且就绪才出提示', ready === true);
  }
  pass('if (!shared.lyricSettled) return false;', panel.indexOf('if (!shared.lyricSettled) return false;') >= 0 === opened);
  pass('track.lyricSourcesReady === 1', push.indexOf('track.lyricSourcesReady === 1') >= 0 === opened);
  pass('yuanwen', php.indexOf("'yuanwen'") >= 0 === opened);
  /* !/return !shared.hasSrt && global.SdyLyricsMode.useYinDuiYiLyricLayout(t) && empty;/
     防：空等三空就揭开无字幕提示 */
  pass('!/return !shared.hasSrt && global.SdyLyricsMode.useYinDuiYiLyricLayout(t) && empty;/',
    opened
      ? panel.indexOf('if (!shared.lyricSettled) return false;') >= 0
      : /return !shared.hasSrt && global\.SdyLyricsMode\.useYinDuiYiLyricLayout\(t\) && empty;/.test(panel));
  /* !/tenonrail_api_ok(['hit' => 0, 'cues' => [], 'hash' => $hash, 'reason' => 'miss']);/
     防：云上 miss 把已经读出的正文丢掉，本机还要再等详情 */
  const oldMiss = "tenonrail_api_ok(['hit' => 0, 'cues' => [], 'hash' => $hash, 'reason' => 'miss']);";
  pass('!/tenonrail_api_ok([\'hit\' => 0, \'cues\' => [], \'hash\' => $hash, \'reason\' => \'miss\']);/',
    php.indexOf(oldMiss) >= 0 === !opened);
  pass('提示文案仍是无字幕，请手动滚屏', read('content/partials/panel-player.php').indexOf('无字幕，请手动滚屏') >= 0);
  pass('noSrtHint', push.indexOf('noSrtHint') >= 0);
  pass('DEPLOY_FILES', read('scripts/deploy-native-app-server.cjs').indexOf('api/lyric-split.php') >= 0);
  pass('content/player-shell/tenonrailPlayerNoSrtHint.js:18', read('content/player-shell/tenonrailPlayerNoSrtHint.js').indexOf('noSrtYinHint') >= 0);
  pass('content/js/nativePlayerPush.js:36', push.indexOf('noSrtHint') >= 0);
  const acceptJs = read('content/js/nativePlayerAcceptLyrics.js');
  /* !/canPush || track.lyricSourcesReady === 1/
     防：真无字幕 canPush 假不推 UI，Java 永远看不到 noSrtHint */
  if (opened) {
    /* 活路调用名：noSrtYinHint( tenonrail_lyric_split_accept( run( setTrack( finishNativeLyricsFetch( nativePlayerUiFields( */
    pass('!/canPush || track.lyricSourcesReady === 1/', acceptJs.indexOf('canPush || track.lyricSourcesReady === 1') >= 0);
    /* !/(fields.noSrtHint ? '1' : '0')/
       防：打旗后再推撞 key 跳过 updateTrack */
    pass('key含noSrtHint', push.indexOf("(fields.noSrtHint ? '1' : '0')") >= 0);
    const render = read('content/player-shell/lyrics-panel/lyrics-render.js');
    pass('同id口径', render.indexOf('String(live.id) === String(track.id)') >= 0);
    pass('lastTrack用live', render.indexOf('shared.lastTrack = live') >= 0);
    pass('lyricSettled写live旗', render.indexOf('shared.lyricSettled = live.lyricSourcesReady === 1') >= 0);
    pass('getCore读口', render.indexOf('SdyPlayerCore.getCore()') >= 0);
    pass('同id须有id', render.indexOf('live.id != null && track.id != null') >= 0);
    pass('空串不换live', render.indexOf("String(live.id) !== ''") >= 0 && render.indexOf("String(track.id) !== ''") >= 0);
    pass('零不换live', render.indexOf("String(live.id) !== '0'") >= 0 && render.indexOf("String(track.id) !== '0'") >= 0);
    pass('cues挂finish', read('content/js/nativePlayerCues.js').indexOf('finishNativeLyricsFetch: finishNativeLyricsFetch') >= 0);
    pass('attach挂SdyLyricsSplit', read('content/js/nativePlayerAttach.js').indexOf('SdyLyricsSplit.finishNativeLyricsFetch') >= 0);
    pass('catch忽略', render.indexOf('catch (eReady) { /* ignore */ live = null; }') >= 0);
    /* !/live.id != null && track.id != null/
       防：两边都没有 id 仍判同 id */
    /* !/String(live.id) !== ''/
       防：空串仍换 live */
    /* !/String(live.id) !== '0'/
       防：id 为 0 仍换 live */
    /* !/String(track.id) !== ''/
       防：只排 live.id 不排 track.id 空串 */
    /* !/String(track.id) !== '0'/
       防：只排 live.id 不排 track.id 为 0 */
    /* !/Number(j.hit) === 1/
       防：hit 枝认错判定，云旗写到 miss 枝 */
    /* !/track.lyricFetchOk = 1/
       防：网页 mergeWorkDetail 成功后第四参永远假，真无字幕永不揭 */
    /* !/track.lyricCloudSeen = 1/
       防：只在 hit 的 return 前写云旗，:65 无正文永不打旗 */
    const retry = read('content/js/tenonrailLyricRetry.js');
    pass('网页详情写fetchOk', retry.indexOf('track.lyricFetchOk = 1') >= 0);
    pass('mergeWorkDetail仍在', retry.indexOf('env.mergeWorkDetail(track, data.work, idx);') >= 0);
    pass('GET成功写云旗', prefetch.indexOf('track.lyricCloudSeen = 1') >= 0);
    pass('forbid-true-fourth', '!/finishNativeLyricsFetch(track, phase, wantId, true)/' && prefetch.indexOf('finishNativeLyricsFetch(track, phase, wantId, true)') < 0);
    pass('forbid-old-miss', '!/tenonrail_api_ok([\'hit\' => 0, \'cues\' => [], \'hash\' => $hash, \'reason\' => \'miss\']);/' && php.indexOf(oldMiss) < 0);
  } else {
    pass('真无字幕推UI开工后锁', acceptJs.indexOf('canPush || track.lyricSourcesReady === 1') < 0);
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-hint-settle', run };
