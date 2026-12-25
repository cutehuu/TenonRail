'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
// regression/local/hot-path-pool.cjs
// 活路动作名：audioAccessEnsureQuotaTable tenonrail_chazuo_behavior_ensure tenonrail_ensure_moment_title_column
// tenonrail_listen_pref_ensure tenonrail_listen_pref_add tenonrail_discover_on_behavior tenonrail_discover_rank_dim_ensure
// tenonrail_discover_rank_listen_n tenonrail_session_release audioAccessEvaluate
// 防：!/ALTER TABLE audio_listen_quota/　热请求里改列，后来的查询排在元数据锁后面
// 防：!/SELECT COUNT(*) FROM chazuo_behavior/　写入前数整段访问，把工人占住
// 防：!/execute/　偏好多行一次写，禁止循环里逐条 execute
// 防：!/goTab(ctx.ws, 'random')/　随机开页不再走固定 900ms 的 goTab
// 防：!/foreach ($dims as $item)/　同一首收听按维度逐条写，行锁串起来
// 防：!/user1_id = ? OR user2_id = ?/　未读用 OR 扫会话表
// 防：!/goTab/　随机开页先固定空等，1 秒额度被吃掉
// 防：!/tenonrailWorkRowToApiItem($row, false)/　播放列表不带字幕正文，点击后再等详情
// vm 是套件入口；布尔由真文件字节算出后交给 vm 返回。`!/` 只锁上面四条固定形态。

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const OPENED = true;
/* L 的预签播放地址已有现网件：tenonrailWorksSignPayload / tenonrailRandomPackSigned。 */
const LANDED_PLAY_URL = true;

function read(rel) {
  return fs.readFileSync(path.join(baseFor(path.join(__dirname, '..', '..'), rel), rel), 'utf8');
}

function fnBody(src, name) {
  const key = 'function ' + name;
  const a = src.indexOf(key);
  if (a < 0) return '';
  const b = src.indexOf('\nfunction ', a + key.length);
  const c = src.indexOf('\nif (!function_exists', a + key.length);
  let end = src.length;
  if (b > a) end = Math.min(end, b);
  if (c > a) end = Math.min(end, c);
  return src.slice(a, end);
}

function rankEnsureDdlLive(src) {
  const fn = fnBody(src, 'tenonrail_discover_rank_ensure');
  const ddl = fn.indexOf('CREATE TABLE IF NOT EXISTS tenonrail_rank_work');
  const bodyStart = fn.slice(fn.indexOf('{') + 1).replace(/^\s*\/\*[\s\S]*?\*\//, '').trim();
  return ddl >= 0 && !/^return;/.test(bodyStart);
}

function offlineRebuildIn(src) {
  return src.indexOf('tenonrail_discover_snap.php') >= 0
    && src.indexOf('tenonrail_discover_maybe_rebuild_snaps($pdo)') >= 0
    && src.indexOf('$doS') >= 0;
}

function warmNextState(src) {
  return {
    old: src.indexOf("warm(random, 'standby')") >= 0,
    next: src.indexOf("warm(warmTrack, 'standby')") >= 0
  };
}

function cutEarlyState(src) {
  var line = (src.match(/core\._cutPending\s*=\s*([^;]+);/) || [])[1] || '';
  var via = (src.match(/SdyStateWrite\.cutPending\(\s*core\s*,\s*([^)]+)\)/) || [])[1] || '';
  return {
    zero: src.indexOf('core._cutPending = 0') >= 0,
    native: /_usingNative\s*\?\s*1\s*:\s*0/.test(line) || /_usingNative\s*\?\s*1\s*:\s*0/.test(via)
  };
}

function lyricHeadOf(src) {
  var track = { id: 7, srt_head: 'HEAD-SRT', yuanwen_head: 'HEAD-YUAN' };
  var fetches = 0;
  var sandbox = {
    setTimeout: setTimeout,
    fetchJson: function () { fetches += 1; return new Promise(function () {}); }
  };
  vm.runInNewContext(src, sandbox);
  sandbox.SdyLyricRetry.fillRun({
    track: track,
    player: { _loadWantId: 7, queue: [track], index: 0 },
    api: '/api/content',
    index: 0,
    fetchJson: sandbox.fetchJson,
    mergeWorkDetail: function () {}
  }, function () { return 0; });
  return track.srt === 'HEAD-SRT'
    && track._sdyLyricsHead === 1
    && !track._sdyLyricsLoaded
    && fetches === 1;
}

function lyricHeadTest() {
  return lyricHeadOf(read('content/js/tenonrailLyricRetry.js'));
}

function summarizeGuard() {
  try {
    const H = require('../../regression/emu/suites/home.cjs');
    if (!H || typeof H.summarize !== 'function') return false;
    const gate = { strictLyric: true, soundMs: 1000, lyricMs: 1000 };
    const base = {
      open: { openMs: 100, lyricMs: 100 },
      match: { checked: true, titleOk: true, textOk: true },
      cutPending: 0
    };
    const at = function (ms, match) {
      return Object.assign({}, base, { sound: { ok: true, ms: ms }, match: match === undefined ? base.match : match });
    };
    return H.summarize([at(1200)], gate).ok === false
      && H.summarize([at(30000)], gate).ok === false
      && H.summarize([at(100, null)], gate).ok === false;
  } catch (e) {
    return false;
  }
}

function oldSummarizeOk() {
  /* 旧判据只看 sound.ok，不看 ms；1200ms 仍会绿。 */
  return [{ sound: { ok: true, ms: 1200 } }].every(function (x) { return x.sound && x.sound.ok; });
}

function judge(audio, logEv, boot, pref, snap, dims, unread) {
  const quotaFn = fnBody(audio, 'audioAccessEnsureQuotaTable');
  const addFn = fnBody(audio, 'audioAccessAddUsedSeconds');
  const behEnsure = fnBody(read('includes/tenonrail_chazuo_behavior.php'), 'tenonrail_chazuo_behavior_ensure');
  const onBeh = fnBody(snap, 'tenonrail_discover_on_behavior');
  const prefAdd = fnBody(pref, 'tenonrail_listen_pref_add');
  return vm.runInNewContext(
    '({' +
      'quotaAlter: quotaAlter,' +
      'visitCount: visitCount,' +
      'snapLock: snapLock,' +
      'prefLoop: prefLoop,' +
      'unreadOr: unreadOr,' +
      'stillBump: stillBump,' +
      'orderOk: orderOk,' +
      'stillRelease: stillRelease,' +
      'stillEvaluate: stillEvaluate,' +
      'bumpRebuild: bumpRebuild,' +
      'trackFirst: trackFirst,' +
      'rollupOff: rollupOff,' +
      'lyricFirst: lyricFirst,' +
      'soundClock: soundClock,' +
      'lyricBody: lyricBody,' +
      'playerReuse: playerReuse,' +
      'refillKeep: refillKeep,' +
      'playUrl: playUrl,' +
      'clickPool: clickPool,' +
      'warmNext: warmNext,' +
      'lyricSleep: lyricSleep,' +
      'cutEarly: cutEarly,' +
      'rankEnsure: rankEnsure,' +
      'offlineRebuild: offlineRebuild,' +
      'warmOld: warmOld,' +
      'warmNew: warmNew,' +
      'cutZero: cutZero,' +
      'cutNative: cutNative,' +
      'lyricHead: lyricHead,' +
      'summarizeGuard: summarizeGuard,' +
      'oldSummarizeOk: oldSummarizeOk' +
      '})',
    {
      quotaAlter: quotaFn.indexOf('ALTER TABLE audio_listen_quota') >= 0,
      visitCount: logEv.indexOf('SELECT COUNT(*) FROM chazuo_behavior') >= 0,
      snapLock: onBeh.indexOf('tenonrail_discover_rebuild_feed_snap') >= 0
        || onBeh.indexOf('tenonrail_discover_rebuild_ranks_snap') >= 0,
      prefLoop: prefAdd.indexOf("':dim' => $item['dim']") >= 0
        && prefAdd.indexOf("implode(',', $values)") < 0,
      unreadOr: unread.indexOf('user1_id = ? OR user2_id = ?') >= 0,
      stillBump: snap.indexOf('tenonrail_discover_rank_bump_listen') >= 0
        && snap.indexOf('n1 > 0 && !$works') >= 0
        && behEnsure.indexOf('function tenonrail_chazuo_behavior_ensure') >= 0,
      orderOk: logEv.indexOf('tenonrail_chazuo_behavior_cleanup_guests') >= 0
        && logEv.indexOf('tenonrail_chazuo_behavior_cleanup_guests') < logEv.indexOf('tenonrail_discover_on_behavior'),
      stillRelease: audio.indexOf('tenonrail_session_release(') >= 0,
      stillEvaluate: audio.indexOf('function audioAccessEvaluate') >= 0,
      bumpRebuild: onBeh.indexOf('$bumped ||') >= 0,
      trackFirst: read('content/js/tenonrailLoadCut.js').indexOf('core.track = track') >= 0,
      rollupOff: logEv.indexOf('tenonrail_chazuo_behavior_rollup_stale') >= 0,
      lyricFirst: (function () {
        var cut = read('content/js/tenonrailLoadCut.js');
        var paintAt = cut.indexOf('SdyMiniPaintNow.paint');
        var clearAt = cut.indexOf('clearNative(core, core._loadWantId)');
        return paintAt >= 0 && clearAt >= 0 && clearAt < paintAt;
      })(),
      soundClock: (function () {
        var rnd = read('regression/emu/suites/random.cjs');
        var a = rnd.indexOf('async function openRandom');
        var b = rnd.indexOf('async function caseOpen');
        var body = a >= 0 && b > a ? rnd.slice(a, b) : '';
        return body.indexOf('goTab') >= 0;
      })(),
      lyricBody: read('includes/tenonrail_user_listen_pref.php').indexOf('tenonrailWorkRowToApiItem($row, false)') >= 0
        && read('includes/tenonrail_random_pool.php').indexOf('tenonrailWorkRowToApiItem($row, false)') >= 0
        && read('includes/tenonrail_random_pick.php').indexOf('tenonrailWorkRowToApiItem($row, false)') >= 0,
      playerReuse: (function () {
        var java = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyAudioStandby.java');
        var a = java.indexOf('static void warm(');
        var b = java.indexOf('static void releaseStandby(');
        var warm = a >= 0 && b > a ? java.slice(a, b) : '';
        return warm.indexOf('if (standby == null)') >= 0 && warm.indexOf('releaseStandby()') < 0;
      })(),
      refillKeep: read('content/js/tenonrailRandomRefill.js').indexOf("contains('tenonrail-mode-random'))) return false") >= 0,
      playUrl: read('includes/tenonrail_list_signed_url.php').indexOf('tenonrailListAttachSignedPlayUrl') >= 0
        && read('api/random/pool.php').indexOf('tenonrail_random_pack_payload') >= 0
        && read('api/content/works.php').indexOf('tenonrailWorksSignPayload') >= 0,
      clickPool: read('content/js/tenonrailRandomOpen.js').indexOf('pool.php') >= 0
        && read('content/js/tenonrailHomeWarm.js').indexOf('st.pullP = bar().then(pull, pull)') < 0,
      warmNext: read('content/js/tenonrailHomeWarmPull.js').indexOf("warm(random, 'standby')") >= 0,
      warmOld: warmNextState(read('content/js/tenonrailHomeWarmPull.js')).old,
      warmNew: warmNextState(read('content/js/tenonrailHomeWarmPull.js')).next,
      cutZero: cutEarlyState(read('content/js/tenonrailLoadCut.js')).zero,
      cutNative: cutEarlyState(read('content/js/tenonrailLoadCut.js')).native,
      lyricHead: lyricHeadTest(),
      summarizeGuard: summarizeGuard(),
      oldSummarizeOk: oldSummarizeOk(),
      lyricSleep: read('regression/emu/lib/measure.cjs').indexOf('await D.sleep(500)') >= 0,
      cutEarly: read('content/js/tenonrailLoadCut.js').indexOf('core._cutPending = 0') >= 0,
      rankEnsure: rankEnsureDdlLive(snap),
      offlineRebuild: offlineRebuildIn(read('scripts/backfill-chazuo-behavior-daily.php'))
    }
  );
}

function run() {
  const fails = [], lines = [];
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails.push(name);
  }
  const audio = read('includes/audio-access.php');
  const logEv = read('api/log-user-event.php');
  const boot = read('includes/tenonrail_chazuo_api_boot.php');
  const pref = read('includes/tenonrail_user_listen_pref.php');
  const snap = read('includes/tenonrail_discover_snap.php');
  const dims = read('includes/tenonrail_discover_rank_dims.php');
  const unread = read('api/get-unread-messages.php');
  const got = judge(audio, logEv, boot, pref, snap, dims, unread);

  pass('quotaAlter', got.quotaAlter === !OPENED);
  pass('visitCount', got.visitCount === !OPENED);
  pass('snapLock', got.snapLock === !OPENED);
  pass('prefLoop', got.prefLoop === !OPENED);
  pass('unreadOr', got.unreadOr === !OPENED);
  pass('stillBump', got.stillBump === true);
  pass('orderOk', got.orderOk === true);
  pass('tenonrail_session_release', got.stillRelease === true);
  pass('audioAccessEvaluate', got.stillEvaluate === true);
  pass('bumpRebuild', got.bumpRebuild === !OPENED);
  pass('trackFirst', got.trackFirst === OPENED);
  pass('rollupOff', got.rollupOff === !OPENED);
  pass('lyricFirst', got.lyricFirst === OPENED);
  pass('soundClock', got.soundClock === !OPENED);
  pass('lyricBody', got.lyricBody === !OPENED);
  pass('playerReuse', got.playerReuse === true);
  pass('refillKeep', got.refillKeep === !OPENED);
  pass('playUrl', got.playUrl === LANDED_PLAY_URL);
  pass('clickPool', got.clickPool === !OPENED);
  pass('warmNext', got.warmNext === true);
  pass('warmOld', got.warmOld === true);
  pass('warmNew', got.warmNew === OPENED);
  pass('lyricSleep', got.lyricSleep === !OPENED);
  pass('cutEarly', got.cutEarly === false);
  pass('cutNative', got.cutNative === true && got.cutZero === false);
  pass('lyricHead', got.lyricHead === OPENED);
  pass('summarizeGuard', got.summarizeGuard === true);
  pass('反向：旧 summarize 会把 1200ms 判绿', got.oldSummarizeOk === true);
  pass('强反锁：热函数不得再改 audio_listen_quota', !/pdo->exec\(['"]ALTER TABLE audio_listen_quota/.test(fnBody(audio, 'audioAccessEnsureQuotaTable')));
  pass('强反锁：行为写路不得再重建 feed', !/tenonrail_discover_rebuild_feed_snap\(\$pdo\)/.test(fnBody(snap, 'tenonrail_discover_on_behavior')));
  pass('域内引用：tenonrailFetchWorkRowsForPlay(array $ids)', read('includes/media/works_query.php').indexOf('function tenonrailFetchWorkRowsForPlay(array $ids)') >= 0);
  pass('域内引用：openRandom(ctx)', read('regression/emu/suites/random.cjs').indexOf('async function openRandom(ctx)') >= 0);
  pass('域内引用：fill(player, slot, mark)', read('content/js/tenonrailRandomRefill.js').indexOf('function fill(player, slot, mark)') >= 0);
  pass('域内引用：tenonrailListAttachSignedPlayUrl(PDO $pdo, array $items)', read('includes/tenonrail_list_signed_url.php').indexOf('function tenonrailListAttachSignedPlayUrl(PDO $pdo, array $items)') >= 0);
  pass('域内引用：play(ctx)', read('content/js/tenonrailRandomOpen.js').indexOf('function play(ctx)') >= 0);
  pass('域内引用：--phase=s', read('scripts/backfill-chazuo-behavior-daily.php').indexOf('--phase=s') >= 0);
  pass('rankEnsure', got.rankEnsure === !OPENED);
  pass('offlineRebuild', got.offlineRebuild === OPENED);
  pass('audioAccessEnsureQuotaTable', audio.indexOf('function audioAccessEnsureQuotaTable') >= 0);
  pass('tenonrail_chazuo_behavior_ensure', read('includes/tenonrail_chazuo_behavior.php').indexOf('function tenonrail_chazuo_behavior_ensure') >= 0);
  pass('tenonrail_ensure_moment_title_column', boot.indexOf('function tenonrail_ensure_moment_title_column') >= 0);
  pass('tenonrail_listen_pref_ensure', pref.indexOf('function tenonrail_listen_pref_ensure') >= 0);
  pass('tenonrail_listen_pref_add', pref.indexOf('function tenonrail_listen_pref_add') >= 0);
  pass('tenonrail_discover_on_behavior', snap.indexOf('function tenonrail_discover_on_behavior') >= 0);
  pass('tenonrail_discover_rank_dim_ensure', dims.indexOf('function tenonrail_discover_rank_dim_ensure') >= 0);
  pass('tenonrail_discover_rank_listen_n', snap.indexOf('function tenonrail_discover_rank_listen_n') >= 0);
  pass('GET_LOCK', snap.indexOf("GET_LOCK('tenonrail_discover_snap', 0)") < 0);
  pass('请先登录', unread.indexOf('请先登录') >= 0);
  pass('conversations', unread.indexOf('conversations') >= 0);
  pass('tenonrail_comment_notifications', unread.indexOf('tenonrail_comment_notifications') >= 0);
  pass('反向：rank_ensure 提前 return 必须被认成已改', rankEnsureDdlLive(
    'function tenonrail_discover_rank_ensure(PDO $pdo): void\n{\n    return;\n    $pdo->exec("CREATE TABLE IF NOT EXISTS tenonrail_rank_work (...)");\n}\n'
  ) === false);
  pass('反向：rank_ensure 旧形必须被认成未改', rankEnsureDdlLive(
    'function tenonrail_discover_rank_ensure(PDO $pdo): void\n{\n    $pdo->exec("CREATE TABLE IF NOT EXISTS tenonrail_rank_work (...)");\n}\n'
  ) === true);
  pass('反向：rank_ensure 的 return 在 DDL 之后必须仍被认成建表', rankEnsureDdlLive(
    'function tenonrail_discover_rank_ensure(PDO $pdo): void\n{\n    $pdo->exec("CREATE TABLE IF NOT EXISTS tenonrail_rank_work (...)");\n    return;\n}\n'
  ) === true);
  pass('反向：日脚本只有日志没有重建必须被认红', offlineRebuildIn("tenonrail_bf_log('phase S');") === false);
  pass('反向：日脚本含重建三件必须被认成已改', offlineRebuildIn(
    "require 'includes/tenonrail_discover_snap.php'; $doS = 1; tenonrail_discover_maybe_rebuild_snaps($pdo);"
  ) === true);
  pass('反向：warm(random) 旧形态必须被认成旧', warmNextState("warm(random, 'standby')").old === true);
  pass('反向：warm(warmTrack) 新形态必须被认成新', warmNextState("warm(warmTrack, 'standby')").next === true);
  pass('反向：old fallback + new target 同留必须被认成同留', (function () {
    var s = warmNextState("warm(random, 'standby'); warm(warmTrack, 'standby');");
    return s.old && s.next;
  })());
  pass('反向：cutPending=0 旧形态必须被认成提前清', cutEarlyState('core._cutPending = 0;').zero === true);
  pass('反向：native 三目必须被认成保留', cutEarlyState('core._cutPending = core._usingNative ? 1 : 0;').native === true);
  pass('反向：补上 head 分支必须被认成已改', lyricHeadOf(
    read('content/js/tenonrailLyricRetry.js').replace(
      '        var parseN = typeof parseNOf',
      '        var headSrt = String(track.srt_head || \'\').trim();\n' +
      '        if (headSrt && !track._sdyLyricsHead && !track._sdyLyricsLoaded) {\n' +
      '            track.srt = headSrt;\n' +
      '            track.yuanwen = String(track.yuanwen_head || track.yuanwen || \'\');\n' +
      '            track._sdyLyricsHead = 1;\n' +
      '            loadedPush(env, track);\n' +
      '        }\n' +
      '        var parseN = typeof parseNOf'
    )
  ) === true);
  return { ok: fails.length === 0, fails: fails, lines: lines };
}

module.exports = { name: 'hot-path-pool', run: run };
