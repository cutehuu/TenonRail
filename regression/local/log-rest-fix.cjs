const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';

/**
 * 日志其余故障修复方案：开刀前锁现网挂钩仍在 + 方案合同。
 * 开刀后按 docs/鲁班锁-日志其余故障修复实施方案.md 改对应断言。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)));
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

  const planRel = 'docs/鲁班锁-日志其余故障修复实施方案.md';
  const plan = read(planRel);
  pass(
    'rest-log plan exists with standard mark',
    exists(planRel) && /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan)
  );
  pass('plan names DEPLOY_FILES php', /api\/get_audio\.php/.test(plan)
    && /api\/content\/works\.php/.test(plan)
    && /api\/follow-read\/probe\.php/.test(plan)
    && /DEPLOY_FILES/.test(plan));
  pass('plan empty copy', /暂无带字幕的作品/.test(plan)
    && /推荐加载失败/.test(plan)
    && /数据加载失败/.test(plan)
    && /验收事件表还没有行/.test(plan));
  pass('plan visual and settle', /同一套视觉规格/.test(plan)
    && /非枝特性/.test(plan)
    && /结算在开层后/.test(plan)
    && /层字段不得互斥/.test(plan));
  pass('plan does not redo splash', /开屏已修|不含开屏|本方案不含开屏/.test(plan)
    && /重做开屏/.test(plan));

  const contracts = read('regression/domains/crash-obs/contracts.json');
  pass('crash-obs contracts rest empty', /暂无带字幕的作品/.test(contracts)
    && /推荐加载失败/.test(contracts)
    && /数据加载失败/.test(contracts)
    && /暂无拼音/.test(contracts)
    && /观测已关闭/.test(contracts));

  const push = read('content/js/nativePlayerPush.js');
  const lyrics = lyricsPanelSrc.bundle();
  const crash = read('content/js/tenonrailCrashLog.js');
  const follow = require('../lib/full-player-src.cjs').bundle()
    + read('content/player-shell/tenonrailPlayerFollowChrome.js');
  const probePhp = read('api/follow-read/probe.php');
  const cloud = read('content/js/nativePlayerAcceptCloud.js');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const audio = read('content/js/tenonrailAudioAccess.js');
  const diag = read('content/js/nativePlayDiagProbe.js');
  const pack = read('content/js/nativePlayCuePack.js');
  const fog = read('content/js/nativePlayerAcceptFog.js');
  const theme = read('content/js/tenonrailThemeEngine.js');
  const nativeApp = read('content/js/tenonrailNativeApp.js') + read('content/js/tenonrailApkGate.js');
  const randomUi = read('content/js/tenonrailRandomWebProbeUi.js');
  const iron = read('content/js/nativePlayIronProbe.js') + read('content/js/nativePlayIronRandom.js');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  const phpLevel = read('includes/crash-log/crash-log-issues.php')
    + read('includes/crash-log/crash-log-ingest.php')
    + read('includes/tenonrail_crash_log_noise.php');
  const phpNoise = read('includes/tenonrail_crash_log_noise.php');
  const works = read('api/content/works.php');

  pass('lyric.yinduiyi still hooked', /lyric\.yinduiyi/.test(push) && /function acceptYinProbe/.test(lyrics));
  pass('empty reason still fail', /extra\.reason = reason/.test(crash)
    && /acceptIsFailReason/.test(crash)
    && /: 'fail'/.test(crash));
  pass('yinduiyi writes reason', /reason: skipLite \? 'defer'/.test(push)
    && /reason: extra\.deferred \? 'defer'/.test(lyrics));
  pass('sleep-shown noise + web follow', /sleep-shown/.test(follow)
    && /sleep-shown/.test(crash) && /sleep-shown/.test(phpNoise));
  pass('follow probe.php still inserts sleep probe', /follow-read\.sleep/.test(probePhp)
    && /tenonrail_accept_event_insert/.test(probePhp));
  pass('no-zhuokai only zhuokai lyric', /st\.lyric === 'zhuokai' && !st\.zhuokai/.test(cloud));
  pass('home.guji-face ff zhuokai ok', /home\.guji-face/.test(home)
    && /江西拙楷/.test(home) && /\/江西拙楷\/\.test\(ff\)/.test(home));
  const startAccept = read('content/player-shell/tenonrailPlayStartAccept.js');
  pass('player-start.load fail fields', /auth-timeout/.test(startAccept)
    && /lastAuth/.test(startAccept) && /http: http/.test(startAccept)
    && /settlePlayStartAccept/.test(core));
  pass('get_audio still used', /get_audio\.php/.test(audio) && /api\/get_audio\.php/.test(deploy)
    && /SdyAbortFetch/.test(audio) && /12000/.test(read('content/js/tenonrailAbortFetch.js')));
  const mis = read('content/js/tenonrailRepairDanAccept.js');
  pass('id-mismatch after overlay', /id-mismatch/.test(mis) && /mismatchExtra/.test(pack)
    && /!overlayOn \|\| !showing \|\| !clockOk \|\| self\._idMisNoted/.test(mis));
  pass('fog-hollow and jank hooked', /fog-hollow/.test(cloud) && /native-fog\.jank/.test(fog));
  const recPart = read('content/js/tenonrailHomeRecommendApply.js');
  pass('home.recommend fail extra', /home\.recommend/.test(recPart) && /推荐加载失败/.test(recPart)
    && /abort: recAcc\.abort/.test(recPart) && /http: recAcc\.http/.test(recPart));
  pass('home.recommend kick before lane', /reason: 'kick'/.test(read('content/js/tenonrailHomeRecommendKick.js'))
    && /loadOn:/.test(read('content/js/tenonrailHomeRecommendKick.js'))
    && /tenonrailHomeRecommendKick\.js/.test(read('content/version-lists/js-09-home.php')));
  pass('works.php recommend still built', /tenonrailBuildHomeRecommend/.test(works) && /api\/content\/works\.php/.test(deploy));
  pass('random ui-miss both branches', /ui-miss/.test(randomUi) && /ui-miss/.test(iron)
    && /searchV/.test(randomUi) && /rPlayW/.test(iron));
  pass('disk-miss not before fetch', !/disk-miss/.test(theme) && /ensurePackFetch/.test(theme));
  pass('apk.oss custom domain', /apk\.oss/.test(nativeApp) && /oss\.songdu\.yun/.test(nativeApp)
    && /blocked: oss \? 0 : 1/.test(nativeApp));
  pass('php noise bucket still lists ok', /tenonrail_crash_log_reason_bucket/.test(phpLevel)
    && /return 'ok /.test(phpLevel) && /cut-ok/.test(phpNoise) && /defer/.test(phpNoise));
  const jsBlob = (crash.match(/'ok ok-ui[\s\S]*?'/) || [''])[0];
  const phpBlob = (phpNoise.match(/return 'ok ok-ui[\s\S]*?'/) || [''])[0].replace(/^return /, '');
  pass('js php noise blob identical', jsBlob !== '' && jsBlob === phpBlob);
  pass('accept insert skips noise row', /function tenonrail_accept_event_insert[\s\S]*tenonrail_accept_event_is_noise_row/.test(phpLevel)
    && /stable prefetch-ok net-ok after-ok unauth hidden dead work-slow/.test(phpNoise));
  pass('presence messages skip crash table', /function tenonrail_crash_log_is_presence_message[\s\S]*\[login\] app/.test(phpNoise)
    && /tenonrail_crash_log_is_presence_message/.test(read('api/crash-log.php')));
  const paint = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyLyricChromeBind.java');
  const lyricsPlugin = read('mobile/android/app/src/main/java/com/tenonrail/app/PlayerUiPlugin.java');
  const lyricsJs = read('content/js/nativePlayerAcceptLyrics.js');
  pass('immersive canYi', /lyricImmersive\(\)/.test(paint) && /boolean canYi = SdyLyricPaint\.hasTransData/.test(paint));
  pass('chrome extra layout modeId', /settleNativeChromeAccept/.test(lyricsJs)
    && /getLyricsState/.test(lyricsPlugin)
    && /!st\.showing/.test(read('content/js/nativePlayerCues.js')));
  pass('hotfiles lock php', /api\/get_audio\.php/.test(hot)
    && /api\/content\/works\.php/.test(hot)
    && /api\/follow-read\/probe\.php/.test(hot));
  pass('plan chinese meaning columns', /日志的解释/.test(plan) && /怎么解决/.test(plan));
  pass('plan covers unnamed log rows', /无论点没点名/.test(plan) && /§1\.2/.test(plan));
  pass('guji already zhuokai not ota font', /ff=江西拙楷/.test(plan)
    && /OTA 不带 ttf/.test(plan)
    && /fonts\/\*\.ttf/.test(plan));

  return { name: 'local/log-rest-fix', ok: ok, lines: lines };
}

module.exports = { name: 'local/log-rest-fix', run };
