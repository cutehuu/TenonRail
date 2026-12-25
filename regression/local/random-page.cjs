'use strict';
const cssRules = require('../lib/css-rules.cjs');
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { aheadPair } = require('../lib/ahead-window.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)));
}

function phpFn(src, name) {
  const needle = 'function ' + name;
  const start = src.indexOf(needle);
  if (start < 0) return '';
  const next = src.indexOf('\nfunction ', start + needle.length);
  return next < 0 ? src.slice(start) : src.slice(start, next);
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

  const cover = phpFn(read('includes/media/category_query.php'), 'tenonrailWorkCoverUrl');
  pass('cover scenic first', /tenonrailWorkScenicCoverUrl/.test(cover));
  pass('cover no author_ava', !/author_ava/.test(cover));
  pass('cover avasuiji last', /avasuiji/.test(cover));
  pass('fromRow uses background', /background/.test(phpFn(read('includes/media/category_query.php'), 'tenonrailWorkCoverFromRow')));
  pass('proxy allows background', /background/.test(read('api/cover-proxy.php')));

  const poolApi = read('api/random/pool.php');
  pass('pool GET exists', poolApi.length > 0);
  pass('pool no rebuild ranks', !/tenonrail_discover_rebuild_ranks_snap/.test(poolApi));
  pass('pool no SUM listen', !/SUM\s*\(\s*listen_seconds/i.test(poolApi));
  pass('pool empty copy', poolApi.indexOf('还没有可播的随机作品') >= 0);

  const rebuild = phpFn(read('includes/tenonrail_random_pool.php'), 'tenonrail_random_rebuild_seed_snap');
  pass('seed LIMIT 10 authors', /LIMIT 10/.test(rebuild));
  pass('seed per author 10', />= 10/.test(rebuild));
  pass('fog hex not stale lastNatural', /lastNaturalHexUrl/.test(read('content/js/nativePlayerColor.js')));
  pass('fog map hexByUrl', /hexByUrl/.test(read('content/player-shell/mode/coverColorExtractor.js')));
  pass('fog bind waits resolveFogHex', /spec\.bg === 'fog'/.test(read('content/js/nativePlayerPush.js')));
  pass('pool next.hex pack', /tenonrail_random_pack_payload/.test(read('api/random/pool.php')));
  pass('cover hex helper', /function tenonrail_cover_dominant_hex/.test(read('includes/tenonrail_cover_hex.php')));

  const spec = read('content/player-shell/mode/playerModeRegistry.js');
  pass('spec random chrome', /random: \{ nativeUi: true, chrome: 'random'/.test(spec));
  pass('random not stored', /if \(id === 'random'\) \{\s*return;/.test(spec));
  pass('listModes skip random', /id === 'random'/.test(spec));
  pass('register random dummy', /id: 'random', label: '随机'/.test(spec));
  const playJs = read('content/js/tenonrailRandomPage.js') + read('content/js/tenonrailRandomStart.js') + read('content/js/tenonrailRandomOpen.js');
  const appJs = read('content/js/content-app.js');
  pass('playRandom /api/random/pool.php', /['"]\/api\/random\/pool\.php['"]/.test(playJs));
  pass('playRandom body in tenonrailRandomPage', /function play\(ctx\)/.test(playJs)
    && /SdyRandomRoomDoor\.part\('rand\.play'\)/.test(read('content/js/tenonrailRandomPage.js'))
    && /SdyRandomPage\.play/.test(read('content/js/tenonrailContentPlay.js'))
    && !/n=100&exclude=/.test(read('content/js/tenonrailContentPlay.js'))
    && playJs.indexOf('还没有可播的随机作品') >= 0
    && /reason: 'unauth'/.test(playJs)
    && /openLogin/.test(playJs)
    && !exists('content/js/tenonrailRandomPlay.js'));
  pass('playRandom no loading toast', !/toast\('随机一首/.test(playJs + appJs));
  pass('web fog plugin map', /random: 'volumetric-cloud-webgl'/.test(read('content/player-shell/mode/chazuoPluginRunner.js')));
  pass('web fog skip immersive chrome', /SdyImmersiveChrome && modeId !== 'random'/.test(read('content/player-shell/mode/chazuoPluginRunner.js')));
  const ui = 'content/js/tenonrailRandomWebUi.js';
  const cue = 'content/js/tenonrailRandomWebCue.js';
  const probe = 'content/js/tenonrailRandomWebProbe.js';
  const probeUi = 'content/js/tenonrailRandomWebProbeUi.js';
  const queue = 'content/js/tenonrailRandomQueue.js';
  pass('web fog mode module', /SdyRandomWebFog/.test(read('content/js/tenonrailRandomWebFog.js')) && /js\/tenonrailRandomWebFog\.js/.test(versionJsText()));
  pass('web fog miss probe', /fog-miss/.test(read(probe)));
  pass('web ui geom probe', /ui-miss/.test(read(probeUi))
    && /searchV/.test(read(probeUi))
    && /favT/.test(read(probeUi))
    && /likeL/.test(read('content/js/tenonrailWorkLikeBtn.js'))
    && /playW/.test(read(probeUi))
    && /vinylL/.test(read(probeUi))
    && /getBoundingClientRect/.test(read(probeUi)));
  pass('version lists tenonrailRandomWebUi', /js\/tenonrailRandomWebUi\.js/.test(versionJsText()) && /js\/tenonrailRandomWebProbe\.js/.test(versionJsText())
    && /js\/tenonrailRandomQueue\.js/.test(versionJsText()) && /js\/tenonrailRandomSkip\.js/.test(versionJsText()) && /js\/tenonrailRandomWebCue\.js/.test(versionJsText())
    && /js\/tenonrailRandomWebProbeUi\.js/.test(versionJsText())
    && /js\/tenonrailWorkLikeBtn\.js/.test(versionJsText()));
  pass('path-map random-page has WebUi', /tenonrailRandomWebUi\.js/.test(read('regression/domains/path-map.json')) && /tenonrailRandomWebProbe\.js/.test(read('regression/domains/path-map.json')));
  pass('web layout no contents header', !/tenonrail-mode-random \.full-player-header \{\s*display: contents/.test(read('content/css/player-modes.css')));
  pass('web jiaohu static not relative lift', /tenonrail-mode-random[\s\S]{0,1200}full-player-jiaohu[\s\S]{0,200}position:\s*static/.test(read('content/css/player-modes.css')));
  pass('web progress static', /tenonrail-mode-random[\s\S]{0,1800}full-player-progress[\s\S]{0,200}bottom:\s*auto/.test(read('content/css/player-modes.css')));
  pass('web play ring thicker', /#full-btn-play[\s\S]{0,220}border:\s*3\.5px solid/.test(read('content/css/player-modes.css')));
  pass('web prev next center gap', /tenonrail-mode-random \.full-player-transport \{[\s\S]{0,280}justify-content:\s*center[\s\S]{0,80}gap:\s*40px/.test(read('content/css/player-modes.css')));
  pass('web progress lift', /full-player-progress[\s\S]{0,220}translateY\(-14px\)/.test(read('content/css/player-modes.css')));
  pass('web cue body only', /tenonrail-random-cue/.test(read('content/css/player-modes.css'))
    && /function paintCue/.test(read(cue))
    && /pack\.timed/.test(read(cue))
    && /cue\.text/.test(read(cue))
    && !/cue\.py/.test(read(cue))
    && !/cue\.yi/.test(read(cue)));
  pass('app cluster prev next', /GAP_DP = 40/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('app progress lift 14', /PROG_LIFT_DP = -14f/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('app cue text only', /paintCue/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java'))
    && /cue\.text/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java'))
    && /lyricsTimed/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('app clock paints cue', /SdyRandomChromePart\.paintCue/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerClock.java')));
  pass('web vinyl stage full width center', /#full-vinyl-stage \{\s*width: 100%/.test(read('content/css/player-modes.css'))
    && /justify-content: center/.test(read('content/css/player-modes.css')));
  pass('web transport static above sleep', /tenonrail-mode-random \.full-player-transport \{\s*padding-bottom: 0;\s*position: static/.test(read('content/css/player-modes.css')));
  pass('web progress above play', /full-player-progress[\s\S]{0,180}margin-top: auto/.test(read('content/css/player-modes.css')));
  pass('app random icon ink white', /usesRandomChrome\(\)\) \{\s*return 0xFFFFFFFF/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyOverlayMetrics.java')));
  pass('app random mode ink white', /usesRandomChrome\(\) \? 0xFFFFFFFF/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPageVisual.java')));
  pass('app lift transport off sleep', /tenonrail_native_random_sleep/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('app lyrics scroll gone', /tenonrail_native_player_column/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('app vinyl copies 72vw', /vw \* 0\.72f/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java'))
    && /dp\(overlay, 280\)/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('app vinyl below close', /pinVinyl/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java'))
    && !/SdyRandomChromePart\.pinVinyl/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyVinyl.java')));
  pass('app random white ink', /usesRandomChrome\(\)/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyOverlayMetrics.java'))
    && /0xFFFFFFFF/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyOverlayMetrics.java')));
  pass('app hide cream sleep', /tenonrail_native_random_sleep/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('app play ring 3.5', /3\.5f/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('plan-gate same visual', /人未点名两端不同/.test(read('scripts/tenonrail-plan-gate.cjs')));
  pass('plan-gate overlay settle', /层字段不得互斥/.test(read('scripts/tenonrail-plan-gate.cjs'))
    && /开层\/揭页/.test(read('docs/鲁班锁-实施方案标准规范.md')));
  pass('web wait expanded then fog-empty', /is-expanded/.test(read(probe))
    && /fog-empty/.test(read(probe))
    && /n >= 1/.test(read(probeUi)));
  pass('visual-same-spec suite listed', /visual-same-spec\.cjs/.test(read('regression/run.cjs')));
  pass('visual cssScope exhaust', /cssScope/.test(read('regression/local/visual-same-spec.cjs'))
    && /cssScope/.test(read('regression/local/visual-same-spec.json'))
    && /appRe/.test(read('regression/local/visual-same-spec.cjs')));
  pass('plan no app vinyl skip', !/唱片尺寸 App 本轮不改/.test(read('docs/鲁班锁-随机页实施方案.md'))
    && /两端同一套视觉规格/.test(read('docs/鲁班锁-随机页实施方案.md')));
  pass('web vinyl stage uses var', /#full-vinyl-stage \{\s*width: 100%[\s\S]{0,80}height: var\(--fp-vinyl\)/.test(read('content/css/player-modes.css')));
  pass('web hide search img', /#player-search-trigger img/.test(read('content/css/player-modes.css')));
  pass('web fog host not stock green', /tenonrail-mode-random[\s\S]{0,2800}full-immersive-host[\s\S]{0,80}transparent/.test(read('content/css/player-modes.css')));
  pass('web no placeholder host green', !/host\.style\.background = paintFogHex\(\) \|\| '#bbc7a4'/.test(read('content/js/tenonrailRandomWebUi.js')));
  pass('webgl draw before loop', /this\.ok = true;\s*this\.shaderTime = 0;\s*this\.draw\(\);/.test(read('content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js')));
  pass('app fog skip cream flash', /usesFogBg\(\)/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPageVisual.java')));
  pass('app fog no black clear', !/glClearColor\(0f, 0f, 0f/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyGlCloudRenderer.java')));
  pass('web times on seek sides', /grid-template-areas: "cur bar dur"/.test(read('content/css/player-modes.css')));
  pass('web hide search by id', /#player-search-trigger/.test(read('content/css/player-modes.css')));
  pass('web fav icon larger', /#full-btn-favorite i/.test(read('content/css/player-modes.css')));
  pass('web transport lift off sleep', /margin-bottom: calc\(16px \+ var\(--tenonrail-sab\)\)/.test(read('content/css/player-modes.css')));
  pass('web fog activate at call', /SdyRandomWebFog; return f && f\.activate/.test(read('content/player-shell/mode/playerModeRegistry.js')));
  pass('web fog layer extras', /hostH/.test(read(probeUi)) && /canvasN/.test(read(probeUi))
    && /hostT/.test(read(probeUi)) && /sheet-miss/.test(read(probeUi))
    && /is-expanded/.test(read(probe)));
  pass('web meta after vinyl', /placeMeta/.test(read(ui)));
  const placeMetaSrc = read(ui);
  pass('leave-random meta before search', /insertBefore\(meta, before\)/.test(placeMetaSrc)
    && /player-search-container/.test(placeMetaSrc)
    && !/else if \(hdr && meta\.parentNode !== hdr\) hdr\.appendChild\(meta\)/.test(placeMetaSrc));
  const openChain = playJs + '\n' + read('content/js/tenonrailActCommit.js') + read('content/js/tenonrailRandomFinishOpen.js');
  pass('random hold mini before playAt', /__sdyHoldMiniBar = 1/.test(playJs)
    && /finishOpen\(null/.test(playJs)
    && /function go/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && /kickPage/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && /return playP\.then/.test(read('content/js/tenonrailRandomFinishOpen.js')));
  const miniJs = read('content/player-shell/miniPlayerBar.js') + read('content/player-shell/miniPlayerCover.js') + read('content/player-shell/tenonrailMiniSyncTrack.js');
  pass('mini holdMini', /function holdMini/.test(miniJs));
  pass('L2 mini paint cover then unhide', /coverH\.wait\(env\.coverUrl\(track\)/.test(miniJs)
    && /paint\(liveUrl\(trackId\) \|\| url \|\| ''\)/.test(miniJs)
    && !/new Image\(\)/.test(miniJs)
    && /if \(!env\.holdMini\(\) && env\.mini\.hidden\) global\.SdyStateWrite\.reveal\(env\.mini\)/.test(miniJs));
  pass('L2 mini skip same cover css', /if \(!albumArt \|\| on === c\) return/.test(miniJs));
  pass('L2 mini skip same play src', /getAttribute\('src'\) !== nextSrc/.test(miniJs));
  pass('L2 resume skip plug.play if already playing',
    /if \(this\._nativePlaying\) \{ this\._startNativePoll\(\); return; \}/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('random is builtin not store', /wave: 1, random: 1/.test(read('content/js/tenonrailThemeEngine.js')));
  pass('setMode builtin spec before store', /NATIVE_MODE_SPEC\[id\]\) return enqueueSwitch/.test(read('content/player-shell/mode/playerModeRegistry.js')));
  pass('playRandom not contentApiBase pool', !/\bapi \+ ['"]\/random\/pool\.php['"]/.test(playJs + appJs));
  pass('refill /api/random/pool.php', /['"]\/api\/random\/pool\.php/.test(read(queue)));
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  ['api/random/pool.php', 'api/work-like.php', 'api/work-like-get.php', 'includes/tenonrail-work-likes.php', 'includes/tenonrail_random_pool.php', 'includes/tenonrail_random_mix.php', 'includes/tenonrail_random_skip.php', 'includes/tenonrail_random_like_share.php', 'includes/tenonrail_random_like_share_map.php', 'includes/tenonrail_random_like_share_items.php', 'includes/tenonrail_cover_hex.php', 'api/lyric-split.php', 'includes/tenonrail_lyric_split.php'].forEach(function (rel) {
    pass('DEPLOY_FILES ' + rel, deploy.indexOf("'" + rel + "'") !== -1);
    pass('WEB_HOTFILES ' + rel, hot.indexOf("'" + rel + "'") !== -1);
  });
  pass('remote smoke has random-pool', /id: 'random-pool'/.test(read('regression/manifests/api-smoke-endpoints.cjs')));
  pass('playRandom play-fail', /reason: 'play-fail'/.test(openChain));
  pass('换曲后才打开随机页', /finishOpen\(null/.test(playJs));
  pass('出声后再开页', /function go/.test(openChain) && /kickPage/.test(openChain) && /return playP\.then/.test(openChain));
  pass('random playAt force', /playAt\(0, \{ force: true \}\)/.test(openChain));
  pass('resume only if full open', /tenonrail-full-player-open/.test(playJs) && /consumeResume\(\)/.test(playJs));
  pass('openFullPlayer after playAt', /playAt\(0, \{ force: true \}\)/.test(openChain) && /openFullPlayer/.test(openChain) && /function go/.test(openChain));
  pass('refill n=3 pool', /poolUrl\(3/.test(read('content/js/tenonrailRandomSkip.js')));
  pass('afterAdvance random only', /tenonrail-mode-random/.test(read(queue)));
  pass('skip-class', /skip-class/.test(read('content/js/tenonrailRandomSkip.js')));
  pass('wrap-block', /wrap-block/.test(read('content/js/tenonrailRandomSkip.js')));
  pass('pool php accept', /tenonrail_random_pool_accept/.test(read('api/random/pool.php'))
    && /function tenonrail_random_pool_accept/.test(read('includes/tenonrail_random_pool.php')));
  pass('refill fetch-fail httpStatus', /httpStatus: r\.status/.test(read('content/js/tenonrailRandomPoolFetch.js')));
  pass('web hide tonearm', /body\.tenonrail-mode-random \.full-tonearm/.test(read('content/css/player-modes.css')));
  pass('tenonrailRandomPage leave', /function leave/.test(read('content/js/tenonrailRandomPage.js')));
  pass('version lists tenonrailRandomPage', /js\/tenonrailRandomPage\.js/.test(versionJsText()));
  pass('version lists tenonrailRandomPlay', /js\/tenonrailRandomStart\.js/.test(versionJsText()));
  pass('version lists nativePlayDiagProbe', /js\/nativePlayDiagProbe\.js/.test(versionJsText()));
  const javaMode = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerMode.java');
  pass('java CHROME_RANDOM', /CHROME_RANDOM/.test(javaMode));
  pass('java of random', /case "random":/.test(javaMode));
  pass('RandomChromePart', /SdyRandomChromePart/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyChromeParts.java')));
  pass('vinyl hide arm random', /\.full-tonearm/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java')));
  pass('KIND_ROWS random', /usesRandomChrome/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerChrome.java')));
  pass('applyRandom after cockpit', /applyRandom/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerChrome.java'))
    && /applyRandom/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyChromeParts.java')));
  pass('lyricNone skips layout', /lyricNone\(\)/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyLyricLayout.java')));
  pass('leave pauses', /pauseLeave/.test(playJs) && /consumeResume/.test(playJs)
    && /!== 'random'/.test(read('content/js/tenonrailRandomPage.js')));
  pass('web vinylW probe', /vinylW/.test(read(probeUi)));
  pass('nativeMode fallback random', /key === 'random'/.test(read('content/js/nativePlayerMode.js')));
  pass('ended advances via _advanceTo', /_advanceTo\(i\)/.test(read('content/player-shell/tenonrailPlayerCoreNext.js')));
  pass('next uses _advanceTo', /PlayerCore\.prototype\.next[\s\S]*_advanceTo/.test(read('content/player-shell/tenonrailPlayerCoreNext.js')));
  pass('recordPlay skips empty id', /if \(!track \|\| !track\.id\)/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('advance not fav', /_recordUpcoming/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')) && !/toggleFavorite/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('mix items fn', /function tenonrail_random_mix_items/.test(read('includes/tenonrail_random_mix.php')));
  pass('pool n max 100', /\$limit > 100/.test(read('api/random/pool.php')));
  pass('pool mix no pref-exit', /tenonrail_random_mix_items/.test(read('api/random/pool.php'))
    && !/if \(\$pref\) \{[\s\S]{0,80}exit;/.test(read('api/random/pool.php')));
  pass('playRandom n=10 exclude', /n=10&exclude=/.test(playJs)
    && !/n=100&exclude=/.test(read('content/js/tenonrailRandomStart.js'))
    && /n=10|Math\.min\(10/.test(read('content/js/tenonrailRandomRefill.js')));
  pass('window localStorage', /tenonrail_random_win_v1/.test(read(queue)));
  pass('pref cap 100', /min\(100, \$limit\)/.test(read('includes/tenonrail_random_skip.php')));
  pass('next_item no wrap', /if \(\$j >= \$n\) \{\s*return null;/.test(read('includes/tenonrail_random_pool.php')));
  pass('repair plan exists', /tenonrail_native_random_host/.test(read('docs/鲁班锁-随机页独立组件修复实施方案.md'))
    && /随机页控件还没挂上/.test(read('docs/鲁班锁-随机页独立组件修复实施方案.md')));
  const randPart = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomChromePart.java');
  const chrome = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerChrome.java');
  const vinyl = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyVinyl.java');
  pass('random host xml', read('mobile/android/app/src/main/res/layout/tenonrail_native_random_host.xml').indexOf('tenonrail_native_random_play') >= 0);
  pass('random part no official play id', !/tenonrail_native_player_play/.test(randPart));
  pass('random part no official title id', !/tenonrail_native_player_title/.test(randPart));
  pass('vinyl no pinVinyl from random', !/SdyRandomChromePart\.pinVinyl/.test(vinyl));
  pass('chrome apply no trailing applyRandom', !/applyPinyinChrome\(\);\s*SdyChromeParts\.applyStudy\(s\);\s*SdyChromeParts\.applyMyRead\(s\);\s*SdyChromeParts\.applyRandom\(s\);/.test(chrome));
  pass('random skip cockpit', /usesRandomChrome\(\)[\s\S]{0,48}return;/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyCockpitChromePart.java')));
  pass('random skip cream paint', /paintCreamPage[\s\S]{0,160}usesRandomChrome\(\)[\s\S]{0,48}return;/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPageVisual.java')));
  pass('random pin waits hostW', /hostReady\(host\) \? host\.getWidth\(\)/.test(randPart)
    && /vw <= 0/.test(randPart)
    && !/widthPixels/.test(randPart));
  pass('random title 500', /sans-serif-medium/.test(randPart));
  pass('random artist 4dp', /layout_marginTop="4dp"/.test(read('mobile/android/app/src/main/res/layout/tenonrail_native_random_host.xml')));
  pass('random host sab', /padHostSab/.test(randPart) && /navBottomPx/.test(randPart));
  pass('probe rPlayW not playVisW', /rPlayW/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomProbeGeom.java'))
    && /SdyRandomProbeGeom\.fill/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerProbeLayout.java')));
  pass('compose skip random persist', /usesRandomChrome\(\) \{\s*return;/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyChromeParts.java'))
    || /usesRandomChrome\(\)[\s\S]{0,40}return;/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyChromeParts.java')));
  pass('accept random geom module', /settleRandomPageAccept/.test(read('content/js/nativePlayerAcceptRandom.js'))
    && /rTitleT/.test(read('content/js/nativePlayIronRandom.js'))
    && /host-miss/.test(read('content/js/nativePlayIronRandom.js')));
  pass('attach ACCEPT_MODS random', /TenonRailNativePlayerAcceptRandom/.test(read('content/js/nativePlayerAttach.js')));
  pass('version lists accept random', /js\/nativePlayerAcceptRandom\.js/.test(versionJsText()));
  pass('random vinyl oval clip', /clipOval/.test(randPart));
  pass('random fav wrap center', /tenonrail_native_random_acts[\s\S]{0,220}layout_gravity="center_horizontal"/.test(read('mobile/android/app/src/main/res/layout/tenonrail_native_random_host.xml')));
  pass('random prev 40dp', /tenonrail_native_random_prev[\s\S]{0,80}40dp/.test(read('mobile/android/app/src/main/res/layout/tenonrail_native_random_host.xml')));
  pass('random hide status after settle',
    !/usesRandomChrome\(\)[\s\S]{0,48}return true;/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPageLayout.java')));
  pass('lyricNone does not hide official scroll', !/lyricNone\(\) \{[\s\S]{0,280}INVISIBLE/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyLyricLayout.java')));
  pass('native-empty layer fields', /lyricNone: st\.lyricNone/.test(read('content/js/nativePlayCuePack.js')));

  const skipPlan = read('docs/鲁班锁-随机播放换人错落实施方案.md');
  const prophecy = read('regression/domains/random-page/prophecy.md');
  const contracts = read('regression/domains/random-page/contracts.json');
  pass('skip mix plan exists', /已开/.test(skipPlan) && /早切/.test(skipPlan));
  pass('prophecy early skip', /早切/.test(prophecy) && /skipFromSnap/.test(prophecy));
  pass('contracts skip authors empty', /最近十人里没有别的作者了，先播这一首/.test(contracts));
  pass('DEPLOY listen_pref', deploy.indexOf("'includes/tenonrail_user_listen_pref.php'") !== -1);
  pass('DEPLOY skip mix', deploy.indexOf("'includes/tenonrail_random_skip.php'") !== -1);
  pass('path-map playerCore random-page', /player-shell\/playerCore\.js/.test(read('regression/domains/path-map.json')));
  pass('earlySkip fn', /function earlySkip/.test(read('content/js/tenonrailRandomSkip.js')));
  pass('endedStay fn', /function endedStay/.test(read('content/js/tenonrailRandomSkip.js')));
  pass('live next is index plus', /var i = core\.index \+ 1/.test(read(queue)));
  pass('early route', /kind === 'early'\) return sk\.earlySkip/.test(read(queue)));
  pass('next early vs ended', /nextKind\(this\)/.test(read('content/player-shell/tenonrailPlayerCoreNext.js'))
    && /randomNextIndex\(this, 'ended'\)/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('pool skip_zid', /skip_zid/.test(read('includes/tenonrail_random_skip.php'))
    && /tenonrail_random_parse_skip_get/.test(read('includes/tenonrail_random_skip.php'))
    && /tenonrail_random_pick_merge_get/.test(read('api/random/pool.php')));
  pass('mix pref full like', /\$prefCap = \$limit;/.test(read('includes/tenonrail_random_skip.php')) && !/0\.6/.test(read('includes/tenonrail_random_skip.php')));
  pass('stagger pref', /function tenonrail_random_pref_items_stagger/.test(read('includes/tenonrail_random_skip.php'))
    && /function tenonrail_random_like_share_items/.test(read('includes/tenonrail_random_like_share_items.php'))
    && /require_once __DIR__ \. '\/tenonrail_random_like_share_items\.php'/.test(read('includes/tenonrail_random_skip.php')));
  pass('empty/fetch-fail 须松开迷你条', /__sdyHoldMiniBar = 0;[\s\S]{0,120}pool-empty/.test(read('content/js/tenonrailRandomOpen.js'))
    && /catch\(function \(err\) \{[\s\S]{0,80}__sdyHoldMiniBar = 0/.test(read('content/js/tenonrailRandomOpen.js')));
  pass('like share top20 keywords', /count\(\$order\) >= 20/.test(read('includes/tenonrail_random_like_share_map.php'))
    && /tenonrail_random_like_share_map\(\$rows\)/.test(read('includes/tenonrail_random_like_share_items.php'))
    && !/array_slice\(\$ids, 0, 20\)/.test(read('includes/tenonrail_random_like_share_items.php'))
    && /duration/.test(read('includes/tenonrail_random_like_share_map.php'))
    && !/tenonrail_listen_pref_weights/.test(read('includes/tenonrail_random_like_share.php')));
  pass('prefetch no random plus', /prefetchKind/.test(read('content/js/tenonrailRandomSkip.js'))
    && (/collectIdxs|idxs\.length < depth/.test(read('content/js/tenonrailAheadBuffer.js'))
      || /if \(!pf\.live && depth > 1/.test(read('content/player-shell/nativePlaylistSeek.js'))));
  pass('lock skip JS', /randomLive/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyLockEnd.java'))
    && /emitEngine\("engineSkip"/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyLockEnd.java'))
    && /SdyLockEnd\.skipFromSnap/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyEngineQueue.java')));
  pass('snap randomLive', /randomLive:/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));

  // L2：缓冲轨 + 随机关钮让出状态栏
  const seekCss = read('content/css/content-app.css');
  const track='.full-seek-bar::-webkit-slider-runnable-track';
  pass('L2 web seek buf gradient', cssRules(seekCss).has(track,{
    background:v=>v.includes('--tenonrail-buf-pct') && /rgba\(255,\s*255,\s*255,\s*0\.45\)/.test(v)},'')
    && !cssRules(seekCss).any(cssRules.scope(track),'background',/^rgba\(255,\s*255,\s*255,\s*0\.22\)$/));
  pass('L2 paintSeekBuf js', /function paint\(/.test(read('content/js/tenonrailSeekBufPaint.js'))
    && /setProperty\('--tenonrail-buf-pct'/.test(read('content/js/tenonrailSeekBufPaint.js')));
  pass('L2 getState buffered', /buffered: this\._nativeBuffered/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n'))
    && /SdyAudioBuffered\.end/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  const eng = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerEngine.java');
  pass('L2 exo buffered', /getBufferedPosition\(\)/.test(eng) && /double buffered;/.test(eng));
  pass('L2 secondaryProgress paint', /void buf\(SeekBar/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdySeekPaint.java'))
    && /setSecondaryProgress/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdySeekPaint.java'))
    && /static int bufferInt\(/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdySeekPaint.java')));
  pass('L2 seek track secondary whiter', /@android:id\/secondaryProgress[\s\S]*#99FFFFFF/.test(read('mobile/android/app/src/main/res/drawable/tenonrail_seek_track.xml')));
  pass('L2 random close sat pad', /padTopMargin\(v, R\.id\.tenonrail_native_random_close/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerLife.java'))
    && /void padTopMargin\(/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPageSafe.java'))
    && /cutTopPx/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyTopPad.java')));
  pass('禁止随机页 hideStatusBar',
    !/usesRandomChrome\(\)\) \{\s*return true;/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPageLayout.java')));
  pass('L2 web random header sat', /body\.tenonrail-mode-random \.full-player-header[\s\S]*padding-top:\s*calc\(15px \+ var\(--tenonrail-sat/.test(read('content/css/player-modes.css')));
  pass('L2 close under cutTop ui-miss', /rCloseT < cutTop/.test(read('content/js/nativePlayIronRandom.js'))
    && /rCloseT: edge\.close\.t/.test(read('content/js/tenonrailRandomWebProbeUi.js')));
  const cssRand = read('content/css/player-modes.css');
  const hostXml = read('mobile/android/app/src/main/res/layout/tenonrail_native_random_host.xml');
  const randomStyles=cssRules(cssRand);
  pass('L2 artist white not faded', randomStyles.has('body.tenonrail-mode-random .full-player-artist',{color:'#fff'},'')
    && /tenonrail_native_random_artist[\s\S]{0,280}#FFFFFFFF/.test(hostXml)
    && !/#B8FFFFFF/.test(hostXml));
  pass('L2 vinyl stage pad 0', randomStyles.has('body.tenonrail-mode-random .full-stage',{'padding-top':'0px'},'')
    && /tenonrail_native_random_vinyl[\s\S]{0,200}layout_marginTop="0dp"/.test(hostXml));
  pass('L2 like left of fav', /insertBefore\(el, fav\)/.test(read('content/js/tenonrailWorkLikeBtn.js'))
    && /tenonrail_native_random_like[\s\S]{0,1200}tenonrail_native_random_fav/.test(hostXml)
    && randomStyles.has('body.tenonrail-mode-random .full-player-jiaohu',{gap:'36px'},''));
  pass('L2 cue wraps not nowrap', randomStyles.has('body.tenonrail-mode-random .tenonrail-random-cue',{'white-space':'normal'},'')
    && !randomStyles.any(cssRules.scope('body.tenonrail-mode-random .tenonrail-random-cue'),'white-space','nowrap')
    && !/android:maxLines="4"/.test(hostXml));
  pass('L2 work like POST', /api\/work-like\.php/.test(read('content/js/tenonrailWorkLikeBtn.js'))
    && /work-like-get\.php/.test(read('content/js/tenonrailWorkLikeBtn.js'))
    && /emitAction\("like"\)/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomLikeChrome.java')));
  pass('L2 refill 10 窗深两端同号', /要 10 首/.test(read('content/js/tenonrailRandomRefill.js'))
    && aheadPair(read('content/js/tenonrailAheadBuffer.js'), read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerEngine.java'))
    && /qN/.test(read('content/player-shell/nativePlaylistSeekQueue.js'))
    && /randomLive/.test(read('content/player-shell/nativePlaylistSeekQueue.js')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-page', run };
