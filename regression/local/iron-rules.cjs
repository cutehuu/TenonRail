'use strict';
const cssRules = require('../lib/css-rules.cjs');

/**
 * 只锁铁律里能扫到的禁项，不锁某次事故的色值。
 * 一层只涂自己的底；主题默认透明；开屏/揭页不许改 html/body。
 * 一行一证、Q6：脚本判不了。不许把本轮补丁写成 check() 必须存在。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function readRel(root, rel) {
  /* 2026-12-10（拆家后读根）：产品面一律读产品仓（机器根留旧副本会与正式壳号锁冲突）。 */
  const rRel = String(rel).replace(/\\/g, '/');
  let base;
  if (/^(?:content|api|includes|mobile|pay|download|share|legal|tools)\//.test(rRel)) {
    try { base = require('../lib/product-root.cjs').productRoot(root); } catch (ePr) { base = baseFor(root, rel); }
  } else {
    base = baseFor(root, rel);
  }
  const abs = path.join(base, rel);
  if (!fs.existsSync(abs)) return null;
  let src = fs.readFileSync(abs, 'utf8');
  if (/SdyNativePlayerSession.current\(\).java$/.test(rel.replace(/\\/g, '/'))) {
    const session = path.join(baseFor(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java');
    if (fs.existsSync(session)) src += '\n' + fs.readFileSync(session, 'utf8');
    const action = path.join(baseFor(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java');
    if (fs.existsSync(action)) src += '\n' + fs.readFileSync(action, 'utf8');
  }
  return src;
}

function immersivePond(items) {
  if (!Array.isArray(items)) return false;
  const ponds = items.filter(item => item?.id === 'pond');
  return ponds.length === 1 && ponds[0].theme?.id === 'pond'
    && ponds[0].theme.chrome === 'immersive' && ponds[0].spec?.chrome === 'immersive';
}

function firstColor(src, keyRe) {
  const m = src && src.match(keyRe);
  return m ? String(m[1] || '').toLowerCase() : '';
}

function functionBody(src, name) {
  const start = src.search(new RegExp('function\\s+' + name + '\\s*\\('));
  if (start < 0) return '';
  const brace = src.indexOf('{', start);
  if (brace < 0) return '';
  let n = 0;
  for (let i = brace; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') n += 1;
    else if (ch === '}') {
      n -= 1;
      if (n === 0) return src.slice(brace, i + 1);
    }
  }
  return '';
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;

  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) {
      ok = false;
      lines.push('[FAIL] missing ' + rel);
      return;
    }
    if (re.test(src)) {
      ok = false;
      lines.push('[FAIL] ' + name);
    } else {
      lines.push('[OK] ' + name);
    }
  }

  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) {
      ok = false;
      lines.push('[FAIL] missing ' + rel);
      return;
    }
    if (re.test(src)) {
      lines.push('[OK] ' + name);
    } else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  function pass(name, cond) {
    if (cond) {
      lines.push('[OK] ' + name);
    } else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  check(
    'mobile/android/app/src/main/res/values/styles.xml',
    'theme view default is transparent, not a product color every View inherits',
    /<style name="AppTheme\.NoActionBar"[\s\S]*<item name="android:background">@null<\/item>/
  );
  checkNot(
    'regression/local/crash-log-accept.cjs',
    'accept suite must not require a solid theme view color (that froze a patch)',
    /styles\.xml'[\s\S]{0,240}android:background">@color/
  );
  const appJs = (function () {
    const dir = path.join(root, 'content', 'js', 'native');
    const parts = fs.readdirSync(dir).filter((n) => n.endsWith('.js')).sort().map((n) => {
      return fs.readFileSync(path.join(dir, n), 'utf8');
    });
    parts.push(readRel(root, 'content/js/tenonrailNativeApp.js') || '');
    return parts.join('\n');
  })();
  const showBody = functionBody(appJs, 'showNativeSplash');
  const hideBody = functionBody(appJs, 'hideNativeSplash');
  pass('showNativeSplash exists', !!showBody);
  pass(
    'showNativeSplash must not paint html/body',
    !!showBody && !/\.style\.background/.test(showBody)
  );
  pass('hideNativeSplash exists', !!hideBody);
  pass(
    'hideNativeSplash must not paint html/body',
    !!hideBody && !/\.style\.background/.test(hideBody)
  );
  const revealBody = functionBody(appJs, 'revealHomeAfterPaint');
  pass(
    'revealHomeAfterPaint must not show splash again',
    !!revealBody && !/showNativeSplash\s*\(/.test(revealBody)
  );
  const indexPhp = require('../lib/index-src.cjs').bundle() || '';
  const tryShowBody = functionBody(indexPhp, 'tryShow');
  pass('content splash hold tryShow exists', !!tryShowBody);
  pass(
    'content splash hold must not paint html/body',
    !!tryShowBody && !/\.style\.background/.test(tryShowBody)
  );
  pass(
    'tryShow must not call plugin show on the first living-room document',
    !!tryShowBody && !/tenonrailSp\.show\s*\(/.test(tryShowBody) && /__tenonrailSplashSkipShow/.test(tryShowBody)
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java',
    'accepted cold start opens living room via setServerPath',
    /SdyBootEntry\.livingRoomServerPath/
  );
  check(
    'mobile/www/bootstrap.js',
    'boot does not download OTA before first paint',
    /function enterExistingApp\([\s\S]*resolveLocalEntry/
  );
  checkNot(
    'mobile/www/bootstrap.js',
    'boot must not call ensureUpdated',
    /function enterExistingApp\([\s\S]*ensureUpdated/
  );
  check(
    'mobile/capacitor.config.ts',
    'splash plugin stays launchAutoHide false',
    /launchAutoHide:\s*false/
  );
  check(
    /* 2026-11-19：壳号 698 起 API31 开屏属性迁到 values-v31（installSplashScreen 那条路），
       基础 values/styles.xml 只留不带 android: 前缀的同一项。判据跟着文件走——
       否则读到的是 vitals 那份「有这项但不是 android: 前缀」，恒红。 */
    'mobile/android/app/src/main/res/values-v31/styles.xml',
    'Android 12 splash icon is the transparent cloud mark, not the launcher plate',
    /android:windowSplashScreenAnimatedIcon">@drawable\/sdy_splash_mark</
  );
  check(
    'mobile/android/app/src/main/res/values/styles.xml',
    'base values still names the same splash mark（迁移别把旧路径丢成空）',
    /name="windowSplashScreenAnimatedIcon">@drawable\/sdy_splash_mark</
  );
  pass(
    'must not invent splash_icon.png beside the mark',
    readRel(root, 'mobile/android/app/src/main/res/drawable/splash_icon.png') == null
      && readRel(root, 'mobile/android/app/src/main/res/drawable/splash_icon.xml') == null
  );
  pass(
    'transparent splash mark is in the repo',
    fs.existsSync(path.join(require('../lib/product-root.cjs').productRoot(root), 'assets', 'tenonrail-splash-mark.png'))
  );
  pass(
    'Android splash drawable is the synced transparent mark',
    fs.existsSync(path.join(require('../lib/product-root.cjs').productRoot(root), 'mobile', 'android', 'app', 'src', 'main', 'res', 'drawable', 'sdy_splash_mark.png'))
  );
  check(
    'mobile/capacitor.config.ts',
    'launch splash stays until hide (duration not 0)',
    /launchShowDuration:\s*[1-9]\d*/
  );
  checkNot(
    'mobile/capacitor.config.ts',
    'launchShowDuration must not be 0 (that skips Android keep-on-screen)',
    /launchShowDuration:\s*0\b/
  );

  const cap = readRel(root, 'mobile/capacitor.config.ts') || '';
  const webBg = firstColor(cap, /android:\s*\{\s*backgroundColor:\s*'#([0-9A-Fa-f]{6})'/);
  const splashBg = firstColor(cap, /SplashScreen:[\s\S]*?backgroundColor:\s*'#([0-9A-Fa-f]{6})'/);
  pass(
    'WebView color and splash plugin color are different layers',
    !!(webBg && splashBg && webBg !== splashBg)
  );

  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'must not open a second enter door beside attach',
    /ViaPlugin/
  );
  check(
    'content/js/tenonrailNativePlayer.js',
    'native player still enters through attach',
    /TenonRailNativePlayer = \{ attach: attach \}/
  );
  checkNot(
    'content/js/tenonrailNativeApp.js',
    'must not setProperty important',
    /setProperty\([^)]*['"]important['"]/
  );
  check(
    'content/js/divineModeEarlyInit/mixins/char-wrapping.js',
    'divine chars still appear from random top/bottom like the committed createCharSpan',
    /appearOffset = Math\.random\(\) > 0\.5 \? '-10px' : '10px'/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyDivineCharAnim.java',
    'native wrap keeps the same appear-then-float as web createCharSpan',
    /appearPx = \(\(Math\.random\(\) > 0\.5\) \? -10f : 10f\)/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    'rare-glyph drop is 15 percent of glyph height',
    /int drop = Math\.round\(h \* 0\.15f\)/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    'miss glyphs use Songti like web, not HarmonyOS Sans',
    /systemCjk[\s\S]*Songti SC[\s\S]*STSong[\s\S]*serif/
  );
  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyZhuokaiFont.java',
    'miss glyphs must not use HarmonyOS Sans as the Songti fallback',
    /function systemCjk|static Typeface systemCjk[\s\S]*HarmonyOS Sans SC/
  );
  const catalog = JSON.parse(readRel(root, 'skins/catalog.json') || 'null');
  pass('pond store theme and its catalog spec both select immersive chrome', immersivePond(catalog?.items));
  const pond = { id: 'pond', theme: { id: 'pond', chrome: 'immersive' }, spec: { chrome: 'immersive' } };
  const cloud = { ...pond, id: 'cloud' };
  pass('a different skin, duplicate pond, or mismatched theme may not satisfy the pond rule',
    !immersivePond([cloud]) && !immersivePond([pond, pond])
    && !immersivePond([cloud, { ...pond, theme: { ...pond.theme, id: 'cloud' } }])
    && !immersivePond([cloud, { ...pond, theme: { ...pond.theme, chrome: 'classic' } }])
    && !immersivePond([{ ...pond, spec: { chrome: 'classic' } }]));
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyAppJunk.java',
    'junk sweep prunes OTA current against ota-manifest and drops previous',
    /tenonrail-ota\/previous[\s\S]*pruneCurrent\([\s\S]*ota-manifest\.json/
  );
  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyAppJunk.java',
    'junk sweep must not delete store skins or OTA staging',
    /deleteTree\([^\)]*staging|new File\([^\)]*skins/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyAmbientAudio.java',
    'skin ambient must not take AUDIOFOCUS_GAIN',
    /setAudioAttributes\(attrs, false\)/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'audio toggle paints volume-up and volume-off',
    /paintCloudAudioIcon\(\)[\s\S]*VOLUME : SdyFaIcons\.VOLUME_OFF/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java',
    'seek colors come from the mode table, not a hardcoded white branch',
    /int seekBarFillInt\(\) \{[\s\S]*seekFill[\s\S]*int seekBarTrackInt\(\) \{[\s\S]*seekTrack/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java',
    'land audio sits below lock; long audio stays at 110/10',
    /void pinCloudAudio\([\s\S]*topMargin = dp\(ctx, 112\)[\s\S]*setMarginStart\(dp\(ctx, 110\)/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFxChrome.java',
    'short immersive audio sits under loop on the sleep row',
    /void pinShortFxRow\([\s\S]*sdy_native_player_loop[\s\S]*sdy_native_cloud_sleep[\s\S]*placeShortFx/
  );
  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java',
    'audio toggle must not sit in JIAOHU_IDS',
    /JIAOHU_IDS = \{[^}]*sdy_native_cloud_audio/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyStudyChromePart.java',
    'study fab only on short chrome',
    /void apply\([\s\S]*SdyPlayerState\.studyAllowed[\s\S]*"short"\.equals\(SdyOverlayMetrics\.chromeLayout\(\)\)[\s\S]*pin\(/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyMyReadChromePart.java',
    'my-read fab copies study short chrome',
    /void apply\([\s\S]*SdyPlayerState\.myReadAllowed[\s\S]*"short"\.equals\(SdyOverlayMetrics\.chromeLayout\(\)\)[\s\S]*pin\(/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyStudyQueuePin.java',
    'study fab pins under transport_queue center on short chrome',
    /static void pin\([\s\S]*sdy_native_transport_queue[\s\S]*queueCenter[\s\S]*Gravity\.BOTTOM \| Gravity\.END/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java',
    'short transport play is larger than skip and has room in the row',
    /int play = SdyOverlayMetrics.cssClampPx\(ctx, screenH, 64, 10\.5f, 86\);[\s\S]*transportH = Math\.max/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerFabs.java',
    'land and long play fabs are 56dp inset from the corner',
    /sdy_native_cloud_play, Gravity\.START \| Gravity\.BOTTOM, 56[\s\S]*sdy_native_long_play, Gravity\.BOTTOM \| Gravity\.END, 56/
  );
  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java',
    'sheet suspend must not hide the fog surface',
    /void pauseFogSurface\(\)[\s\S]{0,280}setVisibility\(View\.GONE\)/
  );
  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java',
    'immersive sleep off uses the web 0.22 fill',
    /pill\.setColor\(0x38FFFFFF\)/
  );
  checkNot(
    'content/js/tenonrailNativePlayer.js',
    'native audio toggle must not play HTML Audio',
    /kind === 'audio'[\s\S]{0,400}backgroundAudio\.play/
  );
  const lyricRules = cssRules(readRel(root, 'content/css/player-lyrics-chazuo.css') || '');
  const mainGlyph = '.panel-player.is-bg-immersive .full-lyrics-body .lyric-line.active:not(.translation)';
  pass('web immersive hit glyphs stay 拙楷 then sans, Songti is not the main stack',
    lyricRules.has(mainGlyph, { 'font-family': /江西拙楷.*Noto Sans SC.*sans-serif/ }, ''));
  pass('immersive main family must not put Songti before miss class',
    !lyricRules.any(sel => sel === mainGlyph || sel.endsWith(' ' + mainGlyph), 'font-family', /Songti SC/));
  pass('web immersive miss glyphs fall to 宋体 not Heiti',
    ['.panel-player', 'body.tenonrail-immersive-active'].every(parent =>
      lyricRules.has(parent + ' .full-lyrics-body .divine-char.tenonrail-glyph-sys', { 'font-family': /Songti SC.*serif/ }, '')));
  check(
    'content/js/divineModeEarlyInit/plugins/background/pondBackgroundPlugin.js',
    'pond ambient must not play HTML Audio on the native engine',
    /startBackgroundAudio\(\) \{\s*if \(window\.SdyPlayerCore[\s\S]*usesNativeEngine\(\)\) \{\s*return;/
  );
  check(
    'content/js/tenonrailChazuoAssetBase.js',
    'App 荷塘 RandomFont uses APK zhuokai, not OTA localhost path',
    /android_asset\/public\/app\/tenonrail\/fonts\/zhuokai\.ttf/
  );
  check(
    'legal/privacy.html',
    'privacy lists crash log, SMS, notice, dual host, self-delete',
    /崩溃日志[\s\S]*阿里云短信[\s\S]*POST_NOTIFICATIONS[\s\S]*songduke\.com[\s\S]*自助注销账号/
  );
  checkNot(
    'legal/privacy.html',
    'privacy must not say no self-service deletion',
    /未提供自助注销/
  );
  check(
    'legal/paid/terms.html',
    'paid terms say Android only, Lantu, not a community store pitch',
    /不提供 iOS[\s\S]*不作为已完善的社区[\s\S]*蓝兔/
  );
  checkNot(
    'legal/terms.html',
    'free terms must not sell Lantu membership',
    /高级会员等套餐通过蓝兔支付/
  );
  check(
    'legal/terms.html',
    'terms public links use example.com/tenonrail',
    /https:\/\/songduke\.com\/tenonrail\/download\/[\s\S]*https:\/\/songduke\.com\/tenonrail\//
  );
  checkNot(
    'legal/terms.html',
    'terms must not point back to example.invalid',
    /https:\/\/songdu\.yun\//
  );
  check(
    'includes/sdy_app_state.php',
    'bootstrap legal docs use canonical site',
    /'privacy' => 'https:\/\/songduke\.com\/tenonrail\/legal\/privacy\.html'[\s\S]*'terms' => 'https:\/\/songduke\.com\/tenonrail\/legal\/terms\.html'/
  );
  {
    const cp = require('node:child_process');
    const scratch = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-apk-suite-order-'));
    const driver = path.join(root, 'scripts', 'ship-native-app.cjs');
    const child = `
      const [driver, scratch, outcome] = process.argv.slice(1);
      const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
      const script = path.join(scratch, 'scripts', 'ship-native-app.cjs');
      const isolated = new Module(script);
      isolated.filename = script;
      const originalRequire = isolated.require.bind(isolated);
      isolated.require = request => request === './lib/tenonrail-release-env.cjs'
        ? { applyReleaseEnv() {}, describeReleaseEnv: () => 'fixture', patchChildEnv: extra => extra }
        : request === './tenonrail-quality-receipt.cjs'
          ? { isFresh: () => false }
          : originalRequire(request);
      const seen = [];
      const nativeSpawn = require('node:child_process').spawnSync;
      const gate = require(path.join(scratch, 'scripts/lib/tenonrail-console-gate.cjs'));
      require('node:child_process').spawnSync = (_cmd, args, opts) => {
        if (_cmd === 'git' && ['worktree', 'rev-parse'].includes(args[0])) return nativeSpawn(_cmd, args, opts);
        const script = String(args[0]).replaceAll(String.fromCharCode(92), '/');
        if (script.endsWith('/tenonrail-ci-clean-smoke.cjs')) {
          if (!gate.verifyAction(scratch, 'tenonrail-ci-clean-smoke', args.slice(1), opts.env).ok) process.exit(7);
          seen.push('qa:' + args.slice(1).join(' '));
          return {status: outcome === 'red' ? 1 : 0, stdout: ''};
        }
        if (script.endsWith('/tenonrail-quality-scan.cjs')) {
          if (opts.cwd !== scratch || !args.includes('--strict')) process.exit(2);
          seen.push('quality');
          return {status: 0, stdout: ''};
        }
        if (script.endsWith('/assert-native-apk-version.cjs')) {
          seen.push('apk-version');
          return {status: 0, stdout: ''};
        }
        if (script.endsWith('/build-mobile-app.cjs')) {
          seen.push('apk-build');
          process.exit(0);
        }
        if (script === 'rev-parse' || script.endsWith('/tenonrail-suite-machine.cjs') ||
            script.endsWith('/assert-syntax-changed.cjs') || script.endsWith('/tenonrail-virus-clock.cjs') ||
            script.endsWith('/tenonrail-ship-door1.cjs')) {
          return {status: 0, stdout: ''};
        }
        seen.push('unexpected:' + script);
        process.exit(7);
      };
      process.on('exit', () => console.log('ORDER=' + JSON.stringify(seen)));
      process.argv.push('--apk-only');
      delete process.env.TENONRAIL_GRADLE_HOME;
      isolated._compile(fs.readFileSync(driver, 'utf8') + String.fromCharCode(10) + 'main();', script);
    `;
    try {
      fs.mkdirSync(path.join(scratch, 'scripts/lib'), { recursive: true });
      require('../lib/fixture-tree.cjs').copyRuntime(root,scratch,['scripts/lib/tenonrail-console-gate.cjs']);
      cp.execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: scratch, windowsHide: true });
      const invoke = outcome => cp.spawnSync(process.execPath, ['-e', child, driver, scratch, outcome],
        { encoding: 'utf8', timeout: 15000 });
      const green = invoke('green');
      const red = invoke('red');
      pass('APK 施工按套件机 ship 范围执行回归，回归红即不进入打包', green.status === 0 && red.status === 1
        && green.stdout.includes('ORDER=["quality","qa:--tree=. --only-rail=ship","apk-version","apk-build"]')
        && red.stdout.includes('ORDER=["quality","qa:--tree=. --only-rail=ship"]'));
    } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
  }
  check(
    'scripts/deploy-orchestrator.cjs',
    'ota-only runs regression:local before publish',
    /* 2026-11-12：链首加了 preflight（自动收口：提交/时钟/镜像/报告/成熟度下线跳过/keepset）。
       语义没变——仍是「先五检、再质检、最后才发布」，只是前面多了一步记账。
       这里只放行这一个前缀，别的一概不行。 */
    /id: 'ship_ready'[\s\S]*id: 'qa_local'[\s\S]*ota_fast: \[(?:'preflight', )?'ship_ready', 'qa_local'/
  );
  check(
    'regression/remote/sync-auth-legal.cjs',
    'sync unauth POST retries once on timeout, not on PHP/JSON fail',
    /async function postJsonRetryOnceOnTimeout[\s\S]*!== 'timeout'[\s\S]*pull\.php[\s\S]*postJsonRetryOnceOnTimeout[\s\S]*push\.php/
  );
  const appRules = cssRules(readRel(root, 'content/css/content-app.css') || '');
  pass('bottom-nav pads --tenonrail-sab (㉒); missing = local red, ota-only/deploy:fast stop',
    appRules.has('.bottom-nav', { 'padding-bottom': 'var(--tenonrail-sab)' }, ''));
  pass('vip buy bar pads --tenonrail-sab like bottom-nav (㉒)',
    appRules.has('.tenonrail-vip-buy-bar', { padding: '8px 16px calc(8px + var(--tenonrail-sab))' }, ''));
  check(
    'regression/locks/app-shell-debt.cjs',
    'crash-log-accept still locks ㉒ bottom-nav and vip buy bar',
    /bottom-nav pads tenonrail-sab[\s\S]*vip buy bar pads system nav/
  );
  check(
    'regression/run.cjs',
    'local suite includes tenonrail-sab-bar (㉒ ship gate)',
    /require\('\.\/local\/tenonrail-sab-bar\.cjs'\)/
  );
  check(
    '.cursor/rules/tenonrail-sab-bar.mdc',
    'tenonrail-sab-bar rule is alwaysApply',
    /alwaysApply:\s*true[\s\S]*padding-bottom: var\(--tenonrail-sab\)/
  );
  check(
    'content/js/tenonrailApkGate.js',
    'in-app apk prefers OSS then returns ftp (㉕)',
    /function pickInAppApkUrl\([\s\S]{0,900}return oss;[\s\S]{0,200}return ftp;/
  );
  check(
    'content/js/tenonrailApkGate.js',
    'APK OSS URL must not use default aliyuncs host',
    /function ossApkQueryUrlAllowed\([\s\S]{0,400}oss-accelerate/
  );
  /* 2026-12-05：旧断言钉 `aliyuncs.com → apkFtpUrl → ftpApkHref` 的连续旧形态，
     8b99a79b4 重构 tenonrailApkGate.js 后回落链路被拆成两个函数，功能仍在但旧正则不再匹配。
     翻向认真实形态：selectedApkFallback 的 apkFtpUrl||ftpApkHref 回落 +
     apkFtpFromRemote 里 aliyuncs→ftpApkHref（反例：去掉任一段即红）。 */
  check(
    'content/js/tenonrailApkGate.js',
    'OSS plugin fail falls back to site ftp (㉕)',
    /function selectedApkFallback\([\s\S]{0,120}apkGate\.apkFtpUrl \|\| ftpApkHref\(apkGate\.remoteCode\)[\s\S]{0,400}function apkFtpFromRemote\([\s\S]{0,300}aliyuncs\\\.com[\s\S]{0,120}ftpApkHref\(code\)/
  );
  check(
    'mobile/android/app/build.gradle',
    'APK versionName is 2.0.120 and versionCode is 800',
    /versionCode\s+800[\s\S]{0,40}versionName "2\.0\.120"/
  );
  check(
    'includes/tenonrail_app_version.php',
    'PHP version_name and version_code must equal the shell number',
    /'version_name'\s*=>\s*'2\.0\.120'[\s\S]{0,80}'version_code'\s*=>\s*800/
  );

  return { ok, lines };
}

module.exports = { name: 'local/iron-rules', run };
