'use strict';
/* 播放器长会话退化：B=备用播放器复用，C=代际+看门狗，D=音频焦点（未落）。
   防：!/releaseStandby\(\);\s*\n\s*Context app/
   防：!/Thread\.sleep\(/
   防：!/while \(true\)/
   防：!/player\.play\(\)[^\n]*焦点/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const LANDED = { b: true, c: true, d: false };

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const standbyJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java');
  const prepareNow = read('mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java');
  const engine = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  const service = read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java');
  const homeWarm = read('content/js/tenonrailHomeWarmPull.js');

  pass('第二入口仍在：首页预热调用点', /SdyAudioStandby\.warm\(random, 'standby'\)/.test(homeWarm));

  pass('B：warm 内不再 releaseStandby 后新建',
    LANDED.b
      ? !/releaseStandby\(\);\s*\n\s*Context app/.test(standbyJava)
      : /releaseStandby\(\);\s*\n\s*Context app/.test(standbyJava));
  pass('B：warm 复用同一 standby 实例',
    LANDED.b
      ? /if \(standby == null\) \{/.test(standbyJava) && /standby\.setMediaItem\(/.test(standbyJava)
      : /standby = new ExoPlayer\.Builder\(app\)/.test(standbyJava));
  pass('B：释放入口挪到服务销毁', /SdyAudioStandby\.releaseStandby\(\);/.test(service));

  pass('C：prepare 代际只让最新落地',
    LANDED.c
      ? /PREPARE_GEN/.test(prepareNow) && /gen != PREPARE_GEN\.get\(\)/.test(prepareNow)
      : prepareNow.indexOf('PREPARE_GEN') < 0);
  pass('C：看门狗 IDLE 重建一次',
    LANDED.c
      ? /armReadyWatch/.test(engine) && /rebuildFromWatchdog/.test(engine) && /Player\.STATE_IDLE/.test(engine)
      : !/armReadyWatch/.test(engine));
  pass('C：反锁不许 sleep / 无限重建',
    !/Thread\.sleep\(/.test(engine + prepareNow) && !/while \(true\)/.test(engine));

  pass('E：备用播放器失败有回退（Java 通知 + JS 重载）',
    /failAudible\(/.test(standbyJava)
      && /standbyFail/.test(read('content/player-shell/tenonrailPlayerNative.js'))
      && /resetHeld/.test(read('content/js/tenonrailAudioStandby.js')));
  pass('E：adopt 前验 READY', /getPlaybackState\(\) != Player\.STATE_READY\) return false/.test(standbyJava));
  pass('反向：去掉 failAudible 必须被认红', !/failAudible\(/.test('static void warm(Context ctx, String url, String id, String nextTitle, String nextArtist) {'));

  const lyricCues = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricCues.java');
  pass('F：字幕 JSON 不许按字符数截断',
    !/substring\(0, 65536\)/.test(lyricCues)
      && /Math\.min\(arr\.length\(\), 400\)/.test(lyricCues));
  pass('反向：65536 截断夹具会被认红', /substring\(0, 65536\)/.test('cuesJson = cuesJson.substring(0, 65536);'));

  const cutJs = read('content/js/tenonrailLoadCut.js');
  const natJs = read('content/player-shell/tenonrailPlayerNative.js');
  pass('G：切曲一按下先停旧声',
    /_silenceNative = function/.test(natJs)
      && /core\._silenceNative\((?:true)?\)/.test(cutJs)
      && cutJs.indexOf('_silenceNative') < cutJs.indexOf('var plugCut'));
  pass('G2：切曲先丢掉备用播放器', /SdyAudioStandby\.drop\(\)/.test(cutJs)
    && cutJs.indexOf('SdyAudioStandby.drop') < cutJs.indexOf('_silenceNative'));
  pass('反向：去掉 standby.drop 会被认红', !/SdyAudioStandby\.drop\(\)/.test('var plugCut = core._nativePlug();'));

  pass('反向：去掉先停旧声会被认红', !/_silenceNative/.test('var plugCut = core._nativePlug();'));

  const plugJava = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');
  pass('H：seekToTrack 回 tid 供 JS 命中判据', /out\.put\("trackId", ok \?/.test(plugJava)
    && /tid === wantId/.test(read('content/player-shell/nativePlaylistSeekHit.js')));
  pass('反向：seek 不回 tid 会被认红', !/out\.put\("trackId", ok \?/.test('out.put("ok", ok);'));

  pass('I：play 后停住会用新签名重载一次', /_armPlayWatch = function/.test(natJs)
    && /_armPlayWatch\(track, token, plug\)/.test(natJs) && /_reloadNativeFreshUrl\(track\)/.test(natJs));
  pass('反向：没有 play 看门狗会被认红', !/_armPlayWatch/.test('self.emit("playstate", true);'));

  pass('J：切曲立起即开轮询（play 卡住也能超时退出）', /_startNativePoll\(\)/.test(cutJs)
    && cutJs.indexOf('_startNativePoll') > 0);
  pass('反向：没有立起轮询会被认红', !/_startNativePoll/.test('core._cutPending = 1;'));

  /* 命中路径：目标 id 必须先写死；seek 后不得按旧 currentItem 回写（会长期卡在上一首） */
  pass('K1 seek 命中先写目标 id', /SdyPlayerState\.curId = tid;[\s\S]{0,400}player\.seekTo\(i, 0\);/.test(engine));
  pass('K2 seek 后不得 syncFromCurrentItem 回写旧项', !/player\.seekTo\(i, 0\);[\s\S]{0,120}syncFromCurrentItem\(\)/.test(engine));
  pass('K3 状态 trackId 取播放器当前项（主引擎）',
    /MediaItem cur = player\.getCurrentMediaItem\(\);/.test(engine) && /s\.trackId = cur\.mediaId;/.test(engine));
  pass('K4 状态 trackId 取播放器当前项（备用播放器）',
    /MediaItem cur = standby\.getCurrentMediaItem\(\);/.test(standbyJava)
      && /cur\.mediaId != null && !cur\.mediaId\.isEmpty\(\) \? cur\.mediaId : trackId/.test(standbyJava));
  pass('K5 备用媒体项必须带 mediaId（否则当前项读不到 id）',
    /String mid = id == null \? "" : id;/.test(standbyJava) && /setMediaId\(mid\)/.test(standbyJava));
  pass('反向：fromUri 裸媒体项会被认红',
    !/setMediaId\(mid\)/.test('standby.setMediaItem(MediaItem.fromUri(Uri.parse(target)));'));

  pass('K6 旧曲曲终 id 不等于目标曲时整条忽略（javaNext 放行）',
    /var nativeNext = !!\(ev && \(ev\.javaNext === 1 \|\| ev\.javaNext === '1'/.test(natJs)
      && /!nativeNext && endWant && ev && ev\.trackId && String\(ev\.trackId\) !== String\(endWant\)/.test(natJs));
  const seekHitJs = read('content/player-shell/nativePlaylistSeekHit.js');
  pass('K10 服务起来就建好播放器',
    /engine\.ensure\(svc\)/.test(service) && /!SdyNativePlayerEngine\.isPrefOff\(this\)/.test(service));
  pass('K11 prepare 初始化失败会重试且不无限',
    /retryPrepare\(appCtx, target/.test(engine) && /initRetry >= 6/.test(engine) && /postDelayed\(\(\) -> prepare\(/.test(engine));
  pass('反向：懒建播放器会被认红',
    !/engine\.ensure\(svc\)/.test('if (player == null) return;'));

  const coreJs = read('content/player-shell/playerCore.js');
  const paintNow = read('content/js/tenonrailMiniPaintNow.js');
  const standbyJs = read('content/js/tenonrailPaintStandby.js');
  pass('K14 备用交接失败按按下 id 回槽',
    /function fallback\(i\)/.test(standbyJs) && /String\(q\[k\]\.id\) === id/.test(standbyJs)
      && /return fallback\(i\);/.test(standbyJs));
  pass('反向：备用失败按旧 index 播会被认红',
    !/function fallback\(i\)/.test('player.playAt = function (i) { return orig(i); };'));

  pass('K13 旧预取 miss 不得改可见曲',
    /var want = core\._loadWantId != null \? String\(core\._loadWantId\) : '';/.test(paintNow)
      && /String\(track\.id\) !== want\) return false;/.test(paintNow)
      && /if \(!paint\(core, track\)\) return Promise\.resolve\(false\);/.test(paintNow));
  pass('反向：paint 不看目标曲会被认红',
    !/_loadWantId/.test('function paint(core, track){ core.track = track; }'));

  pass('K12 playAt 按点中 id 找回槽位，找不到就只播点中曲',
    /_playWantId/.test(coreJs) && /String\(this\.queue\[pi\]\.id\) === wantPlay/.test(coreJs)
      && /if \(!found\)/.test(coreJs) /* 2026-12-10（断言过期）：产品 0e16ac239 把 miss 分支抽成 loadAfterStandby(wantTrack)
   （内里仍是 selfPlay.load(track, opts)，找不到就只播点中曲）；旧字面未跟改 ⇒ 假红。 */
&& /(return this\.load\(wantTrack, opts\)|return selfMiss\.load\(wantTrack, opts\)|return loadAfterStandby\(wantTrack\))/.test(coreJs)
      && /_playWantTrack = w/.test(read('content/js/tenonrailContentPlay.js'))
      && /_playWantTrack = w/.test(read('content/js/tenonrailPlayWork.js')));
  pass('反向：只按旧 index 播会被认红',
    !/_playWantId/.test('PlayerCore.prototype.playAt = function (index) { return this.load(this.queue[index]); };'));

  const telemetry = read('content/js/tenonrailAudioAccess.js') + read('content/js/tenonrail-behavior-logger.js');
  pass('K16 每次切曲都让 native 判断并还原备用',
    /function drop\(\) \{[\s\S]{0,300}restore\(false\);/.test(read('content/js/tenonrailAudioStandby.js'))
      && !/if \(was\) restore\(false\);/.test(read('content/js/tenonrailAudioStandby.js')));
  pass('反向：只按 held 还原会被认红',
    !/restore\(false\);/.test('if (was) { held=false; }'));

  pass('K15 遥测同用户合并，最多 5 秒一次',
    /lastReportAt/.test(read('content/js/tenonrailAudioAccess.js'))
      && /Date\.now\(\) - lastReportAt < 5000/.test(read('content/js/tenonrailAudioAccess.js'))
      && /postQueue/.test(read('content/js/tenonrail-behavior-logger.js'))
      && /5000 - \(Date\.now\(\) - lastPostAt\)/.test(read('content/js/tenonrail-behavior-logger.js')));
  pass('反向：逐格直发会被认红',
    !/lastReportAt/.test('function flushReport(){ fetch(api); }'));

  pass('K8 seek 命中必须等原生真到目标曲',
    /waitUntilNativeTrack\(core, plug, track, (?:core\._loadToken|token), '', [^)]*\)/.test(seekHitJs));
  pass('反向：只认即时 ok 会被认红',
    !/waitUntilNativeTrack\(core, plug, track, core\._loadToken/.test('return !!(res && res.ok && tid === wantId);'));
  pass('K7 曲终同步只认目标曲',
    /core\._cutPending && core\.track && core\.track\.id != null/.test(read('content/player-shell/nativeLockEnd.js')));
  pass('反向：曲终不设 id 闸会被认红',
    !/var endWant = self\._loadWantId/.test("plug.addListener('engineEnded', function (ev) { self._onTrackEnded(); });"));

  pass('反向：只用记账 trackId 会被认红',
    !/s\.trackId = cur\.mediaId;/.test('s.trackId = preparedTrackId;'));

  pass('反向：seek 后回写旧项必须被认红',
    /player\.seekTo\(i, 0\);[\s\S]{0,120}syncFromCurrentItem\(\)/.test(
      'player.seekTo(i, 0);\n    preparedTrackId = tid;\n    syncFromCurrentItem();'
    ));

  const focusJs = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineFocus.java');
  pass('D：音频焦点由 Media3 接管（失焦暂停/回焦恢复/拔耳机）',
    /setAudioAttributes\(attrs, true\)/.test(focusJs) && /setHandleAudioBecomingNoisy\(true\)/.test(focusJs));
  pass('反向：关掉焦点处理会被认红',
    !/setAudioAttributes\(attrs, true\)/.test('b.setAudioAttributes(attrs, false);'));

  /* 反向夹：把旧形拼回去，判据必须咬住 */
  pass('反向：warm 里 releaseStandby 旧形必须被认红', /releaseStandby\(\);\s*\n\s*Context app/.test(
    'releaseStandby();\n        Context app = ctx.getApplicationContext();'
  ));
  pass('反向：无 PREPARE_GEN 必须被认红', !/PREPARE_GEN/.test('static void run(MediaPlaybackService svc, Intent intent) {'));
  pass('反向：无看门狗必须被认红', !/armReadyWatch/.test('void prepare('));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-long-session', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
