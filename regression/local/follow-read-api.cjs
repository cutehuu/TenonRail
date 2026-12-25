'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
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

  const files = [
    'includes/tenonrail_follow_read.php',
    'api/follow-read/list.php',
    'api/follow-read/has.php',
    'api/follow-read/audio.php',
    'api/follow-read/delete.php',
    'api/follow-read/upload.php',
    'api/follow-read/probe.php',
    'uploads/tenonrail_follow_read/.gitkeep',
  ];
  files.forEach(function (rel) {
    pass(rel + ' exists', fs.existsSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep))));
  });

  const inc = read('includes/tenonrail_follow_read.php');
  pass('CREATE TABLE tenonrail_follow_read', /CREATE TABLE IF NOT EXISTS tenonrail_follow_read/.test(inc));
  pass('unauth 请先登录', /请先登录/.test(inc));
  pass('follow-read.list probe', /'follow-read\.list'/.test(read('api/follow-read/list.php')));
  pass('list cover uses tenonrailWorkCoverUrl', /tenonrailWorkCoverUrl/.test(read('api/follow-read/list.php')));
  const probePhp = read('api/follow-read/probe.php');
  pass('follow-read.tap via probe.php', /'follow-read\.tap'/.test(probePhp));
  [
    'follow-read.sleep',
    'follow-read.lock',
    'follow-read.glyph',
    'follow-read.fab',
    'follow-read.nav',
    'follow-read.export',
    'follow-read.close-save',
    'follow-read.state',
    'follow-read.last',
    'follow-read.cue',
    'follow-read.webmic',
  ].forEach(function (p) {
    pass(p + ' via probe.php', probePhp.indexOf("'" + p + "'") !== -1);
  });
  pass('crashLog posts follow probe.php', /follow-read\/probe\.php/.test(read('content/js/tenonrailCrashLog.js')));
  pass('follow probe keepalive', /keepalive:\s*true/.test(read('content/js/tenonrailCrashLog.js')));
  pass('probe.php inserts accept events', /tenonrail_accept_event_insert/.test(probePhp) && /tenonrail_crash_log_should_skip_sample/.test(probePhp));
  pass('list unauth reason', /'unauth'/.test(read('api/follow-read/list.php')));
  pass('list empty copy in app', /还没有录音/.test(read('content/js/tenonrailUserWorks.js')));
  pass('playlist myread tab', /type: 'myread'/.test(read('content/player-shell/miniPlayerBar.js')));
  pass('web mic getUserMedia', /getUserMedia/.test(read('content/player-shell/followReadWebMic.js')) && /visibilitychange/.test(read('content/player-shell/followReadWebMic.js')));
  pass('web mic in version.php', /followReadWebMic\.js/.test(versionJsText()));
  pass('has calls require_login', /tenonrail_follow_read_require_login/.test(read('api/follow-read/has.php')));
  pass('audio calls require_login', /tenonrail_follow_read_require_login/.test(read('api/follow-read/audio.php')));
  pass('audio 404 JSON not work audio', /还没有录音/.test(read('api/follow-read/audio.php')));
  pass('audio json ticket for exo', /json=1/.test(read('api/follow-read/audio.php')) && /tenonrail_follow_read_mint_ticket/.test(read('api/follow-read/audio.php')));
  pass('resolveFollowReadUrl', /function resolveFollowReadUrl/.test(read('content/js/tenonrailAudioAccess.js')));
  pass('playbackSource myRead', /setPlaybackSource/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')) && /resolveFollowReadUrl/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('follow passHeld after last', /passHeld/.test(read('content/player-shell/followRead.js')) && /holdPass\(\)/.test(read('content/player-shell/followRead.js')));
  pass('pauseStart duration rounded', /Math\.round\(Number\(durationMs\)/.test(require('../lib/full-player-src.cjs').bundle()));
  pass('enterFollowReadMode not toggle-off', /function enterFollowReadMode/.test(require('../lib/full-player-src.cjs').bundle()) && /function leaveFollowReadMode/.test(require('../lib/full-player-src.cjs').bundle()));
  pass('same-track reload keeps follow', (/followTrackBound/.test(require('../lib/full-player-src.cjs').bundle())
    || /followTrackBound/.test(read('content/player-shell/tenonrailPlayerBind.js')))
    && /enter: function \(\) \{ return setOn\(true\); \}/.test(read('content/player-shell/followRead.js')));
  pass('upload empty file message', /没有上传文件/.test(read('api/follow-read/upload.php')));
  pass('upload transcodes ffmpeg m4a', /ffmpeg/.test(read('api/follow-read/upload.php')) && /\$takeId \. '\.m4a'/.test(read('api/follow-read/upload.php')));
  pass('upload writes wav-check', /'follow-read\.wav-check'/.test(read('api/follow-read/upload.php')));
  pass('upload writes stitch', /'follow-read\.stitch'/.test(read('api/follow-read/upload.php')));
  pass('wave_check on m4a', /function tenonrail_follow_read_wave_check/.test(read('includes/tenonrail_follow_read.php')));
  pass('save url uses /api/follow-read/upload', /api\/follow-read\/upload\.php/.test(read('content/player-shell/tenonrailPlayerFollowSaveSheet.js')));
  pass('audio Accept-Ranges', /Accept-Ranges/.test(read('api/follow-read/audio.php')));
  const getAudio = read('api/get_audio.php');
  pass('get_audio must not serve follow-read', !/follow-read/.test(getAudio) && !/tenonrail_follow_read/.test(getAudio));
  const listJs = read('content/player-shell/nativePlaylist.js')
    + read('content/player-shell/nativePlaylistPrepare.js');
  const viewJs = require('../lib/full-player-src.cjs').bundle()
    + read('content/player-shell/tenonrailMyReadFabSync.js')
    + read('content/player-shell/tenonrailPlayerMyRead.js')
    + read('content/player-shell/tenonrailPlayerFollowSaveResult.js')
    + read('content/player-shell/tenonrailPlayerFollowSaveSheet.js')
    + read('content/player-shell/tenonrailPlayerReadAloud.js');
  pass('L2 我读禁止同 id skip prepare', /playbackSource \|\| 'work'\) === 'myRead'/.test(listJs)
    && /return doPrepare\(core, plug, track/.test(listJs));
  pass('L2 退出朗读刷新我读钮', /function leave\(ctx\)[\s\S]{0,900}syncMyReadFab/.test(viewJs));
  pass('L2 保存写入 take 粘性', /_myReadTakeByWork\[workId\] = takeN/.test(viewJs)
    && /SdyPlayerFollowSaveResult\.afterSave/.test(read('content/player-shell/tenonrailPlayerFollowSaveSheet.js')));
  pass('L2 跟读朗读仍显副钮', /myRead: counting \? false : has/.test(viewJs)
    && !/followOn \? false : has/.test(viewJs));
  pass('L2 副钮只播 latest_id', /function toggle\(ctx\)[\s\S]{0,1600}latest_id/.test(viewJs)
    && !/function toggle\(ctx\)[\s\S]{0,1600}sticky/.test(viewJs));
  pass('L2 列表我的录音带 takeId', /setPlaybackSource\('myRead', takeOpt\)/.test(read('content/js/tenonrailPlayWork.js')));
  const recLoop = read('content/js/tenonrailRecordLoop.js');
  pass('L2 录音循环零件切 once', /function sync\(core\)/.test(recLoop)
    && /src === 'myRead' \|\| src === 'square'/.test(recLoop)
    && /setLoopMode\('once'\)/.test(recLoop)
    && /_loopBeforeRecord/.test(recLoop)
    && /accept\('record\.loop'/.test(recLoop)
    && /_resolvePlayUrl/.test(recLoop)
    && !/setLoopMode\('list'\)/.test(recLoop));
  pass('L2 录音循环在 playerCore 之后加载', versionJsIndex('js/tenonrailRecordLoop.js') > versionJsIndex('player-shell/playerCore.js'));

  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  ['api/follow-read/list.php', 'api/follow-read/has.php', 'api/follow-read/audio.php', 'api/follow-read/upload.php', 'api/follow-read/probe.php', 'api/follow-read/delete.php', 'includes/tenonrail_follow_read.php'].forEach(function (rel) {
    pass('DEPLOY_FILES ' + rel, deploy.indexOf("'" + rel + "'") !== -1);
    pass('WEB_HOTFILES ' + rel, hot.indexOf("'" + rel + "'") !== -1);
  });

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/follow-read-api', run };
