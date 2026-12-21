'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  if (norm === 'content/index.php') return require('../lib/index-src.cjs').bundle(root);
  if (norm === 'content/js/messageDetailModule.js') return require('../lib/message-detail-src.cjs').bundle(root);
  if (norm === 'content/js/content-app.js') {
    return [
      'content/js/tenonrailContentNav.js',
      'content/js/tenonrailContentPlayer.js',
      'content/js/tenonrailContentPlay.js',
      'content/js/tenonrailContentProfile.js',
      'content/js/tenonrailContentAudioCache.js',
      'content/js/tenonrailContentEnv.js',
      'content/js/tenonrail-behavior-logger.js',
      'content/js/content-app.js',
    ].map(function (rel) {
      const abs = path.join(root, rel);
      return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    }).join('\n');
  }
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'content/js/tenonrailPullRefresh.js',
    'ptr ball starts below home category nav',
    /function navBottom[\s\S]{0,220}home-category-nav/
  );

  checkNot(
    'content/js/tenonrailPullRefresh.js',
    'ptr must not location.reload',
    /location\.reload\s*\(/
  );

  check(
    'content/js/tenonrailPullRefresh.js',
    'ptr register scopes',
    /function register[\s\S]{0,180}scopes\.push/
  );

  check(
    'content/js/tenonrailPullRefresh.js',
    'web ptr binds wheel, app binds touch',
    /function bind\(\)[\s\S]{0,1600}addEventListener\('wheel'/
  );

  check(
    'content/js/tenonrailPullRefresh.js',
    'ptr only arms when scroll region is at top',
    /skipPull = true[\s\S]{0,280}accept\('skip'/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'must not abandon OSS only because HEAD failed',
    /reason=head-ftp/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'Java APK download falls back to site ftp without browser',
    /reason=dm-fail-ftp/
  );

  checkNot(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'APK path must not open system browser',
    /openApkInBrowser/
  );

  check(
    'content/js/tenonrailContentNav.js',
    'profile tab paints update dots without auto hot update',
    /function showProfileTab[\s\S]*paintUpdateDots[\s\S]*if \(name === 'profile'\) showProfileTab\(box\)/
  );

  check(
    'content/index.php',
    'settings home button has update dot',
    /id="btn-profile-settings"[\s\S]*id="update-dot-settings"/
  );

  checkNot(
    'content/js/content-app.js',
    'profile hot update must not applyNow replace',
    /applyNow:\s*true/
  );

  check(
    'content/index.php',
    'ota reload box sits below logout, not under check-update',
    /id="btn-logout"[\s\S]{0,280}id="tenonrail-settings-ota-progress"/
  );

  checkNot(
    'content/index.php',
    'check-update row must not insert reload box before auto-apk',
    /id="btn-check-update"[\s\S]{0,700}id="tenonrail-settings-ota-progress"[\s\S]{0,220}id="btn-auto-apk"/
  );

  check(
    'content/index.php',
    'mode fab uses FA6 palette like 乙项目 plugin selector',
    /id="full-btn-player-mode"[\s\S]*fa-palette/
  );

  check(
    'content/index.php',
    'player share url page emits work open-graph tags',
    /tenonrail_share_meta_html\(\$tenonrailShareMeta\)/
  );

  check(
    'content/index.php',
    'full-cover-bg has pixel placeholder src (empty src loads index.html)',
    /id="full-cover-bg"[^>]*src="data:image\/gif;base64,/
  );

  check(
    'content/index.php',
    'index icon uses deployed favicon.ico not missing /assets/',
    /rel="icon"[^>]*favicon\\.ico/
  );

  check(
    'content/js/content-app.js',
    'listen pulse inlined into content-app (no standalone Logger script)',
    /global\.SdyBehaviorLogger = \{ attach: attach, record: record \}/
  );

  check(
    'content/js/tenonrailFillTrackLyrics.js',
    'web player still fetches zhuyin/yiwen when SRT already present',
    /track\._tenonrailLyricsLoaded/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'native overlay status icons follow ModeSpec chrome',
    /function nativeOverlayWantsLightIcons[\s\S]*nativeChromeKind/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'wave ink paper keeps dark status icons',
    /nativePaperInk\(liveId\)\) \{\s*return false;/
  );

  check(
    'content/css/content-app.css',
    'native fake landscape does not use body divine-screen-rotated',
    /tenonrail-native-fake-landscape/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'native cream page icons checked before full-player-open',
    /isNativePlayerUiOpen\(\)[\s\S]*tenonrail-full-player-open/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'shell color/image status bar follows chrome luminance',
    /function chromeIsLight[\s\S]*sampleImgTop[\s\S]*light: !chromeIsLight\(\)/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'statusbar chrome accept',
    /accept\('statusbar\.chrome'/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'status bar samples mode sheet and preview before native chrome',
    /function topBarLayer[\s\S]*full-player-mode-preview[\s\S]*full-player-mode-sheet[\s\S]*function wantLightIcons[\s\S]*topBarLayer\(\)/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'moment composer max uses dark status-bar icons',
    /tenonrail-moment-composer-max[\s\S]*why: 'moment-composer'/
  );

  check(
    'content/css/content-app.css',
    'moment composer max lifts main above topbar',
    /body\.tenonrail-moment-composer-max \.main[\s\S]{0,80}z-index:\s*30/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'statusbar layer accept if light sheet keeps white icons',
    /accept\('statusbar\.layer'[\s\S]*light-bg-white-icons/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'statusbar sync coalesces without forcing overlay replay',
    /function runSync[\s\S]*requestAnimationFrame\(runSync\)[\s\S]*function syncNow/
  );

  checkNot(
    'content/js/tenonrailStatusBar.js',
    'statusbar sync must not reset lastLight every call',
    /function sync\(\) \{[\s\S]{0,280}lastLight = null/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'statusbar icons accept only on change',
    /accept\('statusbar\.icons'/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'returning from WeChat restores transparent overlay and does not paint a bar color',
    /function restoreOverlay[\s\S]*reason: 'restore'[\s\S]*visibilitychange[\s\S]*restoreOverlay/
  );

  checkNot(
    'content/index.php',
    'content page must not set theme-color that paints a solid status bar',
    /theme-color/
  );

  check(
    'content/js/content-app.js',
    'full player open does not start a second surface apply',
    /if \(box\.fullView && box\.fullView\.open\(\)\) \{\s*return;/
  );

  check(
    'content/css/content-app.css',
    'minimal playlist uses cream ink',
    /\.panel-player\.is-bg-minimal \.playlist-sidebar/
  );

  check(
    'content/css/content-app.css',
    'player search box follows header safe-area row',
    /player-search-container \{[\s\S]*top: calc\(15px \+ var\(--tenonrail-sat/
  );

  check(
    'content/index.php',
    'mode sheet tabs include 助眠 between 经典 and 沉浸',
    /data-mode-cat="classic"[\s\S]*data-mode-cat="sleep">助眠[\s\S]*data-mode-cat="immersive"/
  );

  checkNot(
    'content/css/content-app.css',
    'native sheet-open must not disable mode sheet clicks',
    /tenonrail-native-sheet-open #full-player-mode-sheet:not\(\[hidden\]\)[\s\S]{0,160}pointer-events:\s*none/
  );

  check(
    'content/css/content-app.css',
    'native sheet-open keeps mode sheet pointer-events auto',
    /tenonrail-native-sheet-open #full-player-mode-sheet:not\(\[hidden\]\)[\s\S]{0,200}pointer-events:\s*auto/
  );

  checkNot(
    'content/css/content-app.css',
    'native sheet-open must not wipe mode sheet card background',
    /tenonrail-native-sheet-open #full-player-mode-sheet:not\(\[hidden\]\)[\s\S]{0,120}background:\s*transparent/
  );

  check(
    'content/css/content-app.css',
    'minimal playlist cream also keys off body.tenonrail-mode-minimal',
    /body\.tenonrail-mode-minimal \.full-player \.playlist-sidebar/
  );

  check(
    'content/js/overlayStack.js',
    'overlay stack closer accept',
    /accept\('overlay-stack\.close'/
  );

  check(
    'content/js/overlayStack.js',
    'message layer hardware back pops history',
    /isMessageLayerOpen\(\)\) \{\s*if \(canGo\) \{\s*try \{ global\.history\.back\(\);/
  );

  check(
    'content/index.php',
    'share sheet title is 分享到 with copy and hidden wechat only',
    /分享到[\s\S]*data-act="copy"[\s\S]*data-act="wechat" hidden/
  );

  checkNot(
    'content/index.php',
    'share sheet must not include download-doc',
    /id="full-share-sheet"[\s\S]*data-act="doc"[\s\S]*id="full-study-sheet"/
  );

  check(
    'content/css/content-app.css',
    'doc body line is 18px',
    /\.tenonrail-doc-block--line \{[\s\S]{0,60}font-size: 18px;/
  );

  check(
    'content/css/content-app.css',
    'doc line pinyin stays 11.2px',
    /\.tenonrail-doc-block--line \.py-top[\s\S]{0,80}font-size: 11\.2px/
  );

  check(
    'content/css/content-app.css',
    'doc title bold only on song face',
    /data-doc-font="song"\] \.tenonrail-doc-block--title/
  );

  check(
    'content/css/content-app.css',
    'doc zoom tap does not select text',
    /\.tenonrail-doc-zoom \* \{[\s\S]{0,80}user-select: none;/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'apk allowlist includes example.invalid and OSS',
    /songdu\.yun[\s\S]*aliyuncs\.com/
  );

  checkNot(
    'content/js/tenonrailVipPay.js',
    'vip paid origin no longer trusts example.invalid',
    /paidOrigin === 'https:\/\/songdu\.yun'/
  );

  check(
    'content/js/tenonrailVipPay.js',
    'vip paid origin deny writes accept',
    /accept\('pay\.vip-paid'/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'plugin reads dakai from _fonts disk, zhuokai from APK',
    /FONTS_ID[\s\S]*fonts\/dakai\.ttf[\s\S]*SdyZhuokaiFont\.ASSET/
  );

  check(
    'content/js/overlayStack.js',
    'hardware back closes overlay stack when WebView has no history',
    /overlay-stack\.hwback/
  );

  check(
    'content/css/content-app.css',
    'doc pinyin pair shrinks to each syllable',
    /\.tenonrail-doc-export \.py-pair[\s\S]{0,360}width: auto;[\s\S]{0,40}min-width: 1\.45em;/
  );

  check(
    'content/css/content-app.css',
    'doc export bar pads status inset on white',
    /\.tenonrail-doc-export__bar \{[\s\S]{0,160}--tenonrail-sat/
  );

  check(
    'content/js/overlayStack.js',
    'doc back popstate writes stack keys',
    /overlay-stack\.pop/
  );

  check(
    'content/css/content-app.css',
    'profile ota refresh two blocks rise 5px as one',
    /tenonrail-ota-refresh-hold #profile-user[\s\S]*translateY\(5px\)[\s\S]*tenonrail-ota-refresh-in #profile-user[\s\S]*translateY\(0\)/
  );

  check(
    'content/index.php',
    'profile ota refresh hold class before first paint',
    /sdy_ota_skip_splash[\s\S]*tenonrail-ota-refresh-hold/
  );

  checkNot(
    'content/index.php',
    'share sheet must not copy 无限访问 / 生成图片 / 发到动态',
    /无限访问|生成图片|发到动态/
  );

  check(
    'content/index.php',
    'wechat share landing remembers work id',
    /tenonrail_is_weixin\(\)[\s\S]*audioAccessRememberWechatShareWork/
  );

  check(
    'content/js/tenonrailPlayWork.js',
    'wechat share play accept',
    /accept\('player-wxshare\.play'/
  );

  check(
    'content/js/content-app.js',
    'play-all sets tingdan tab and list loop',
    /__TENONRAIL_TINGDAN_FOCUS = 1[\s\S]*setLoopMode\('list'\)[\s\S]*accept\('list\.play-all'/
  );

  check(
    'content/js/tenonrailPlayWork.js',
    'guest other work opens login before queue',
    /function playWork\([\s\S]*guestMustLogin\(w\)[\s\S]*openLoginForOtherWork/
  );

  check(
    'content/css/content-app.css',
    'tingdan sheet rises from the bottom like sleep/comments',
    /#add-playlist-modal \.modal-sheet[\s\S]{0,220}translateY\(100%\)/
  );

  check(
    'content/js/config.js',
    'default apiBase is the canonical site',
    /* K37-a-1「取址初值拆纯数据源」之后，apiBase 从直给字面量改成 String(引导配置 || 站址字面量)。
       判据本意不变：默认地址必须是正站；只是允许它作为兜底出现在 String(...) 里。 */
    /var apiBase = String\([\s\S]{0,160}https:\/\/songduke\.com\/your-project/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'status bar stays on home chrome until native overlay ready',
    /nativeOpening = true;[\s\S]*!nativeOpening && body\.classList\.contains\('tenonrail-full-player-open'\)/
  );

  check(
    'content/css/content-app.css',
    'native search hides web player chrome except the search box',
    /tenonrail-native-search-open[\s\S]*full-player-shell > \*:not\(\.full-player-header\)/
  );

  check(
    'content/js/content-app.js',
    'openFullPlayer accept mini-bar.expand on early return',
    /acceptMiniOpen\('no-track'\)[\s\S]*acceptMiniOpen\('open-false'\)/
  );

  check(
    'content/index.php',
    'content index marks NativePlayer entry so OTA hash moves',
    /tenonrail-entry-np[\s\S]*renderJsTags/
  );

  check(
    'content/css/content-app.css',
    'player open hides homepage only after sheet-settled',
    /tenonrail-player-sheet-settled\.tenonrail-full-player-open:not\(\.tenonrail-native-sheet-out\) #app > main > \*:not\(#panel-player\)/
  );

  checkNot(
    'content/css/content-app.css',
    'player open must not hide homepage before sheet-settled',
    /html:not\(\.tenonrail-native-sheet-out\) body\.tenonrail-full-player-open #app > main > \*:not\(#panel-player\)/
  );

  checkNot(
    'content/css/content-app.css',
    'tenonrail-native-player-ui alone must not hide homepage',
    /html\.tenonrail-native-player-ui #app > \*:not\(main\)/
  );

  check(
    'content/js/tenonrailPlayWorkSettle.js',
    'playWork accept records total ms after progress',
    /player-start\.work[\s\S]*totalMs/
  );

  check(
    'content/index.php',
    'refresh restores cached status bar sat before first paint',
    /sessionStorage.getItem\('tenonrail-sat-px'\)/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'persist status bar sat so refresh does not start at 0',
    /sessionStorage.setItem\('tenonrail-sat-px'/
  );

  check(
    'content/index.php',
    'content first script holds splash without re-show on the living-room document',
    /function tryShow\(\)[\s\S]*__tenonrailSplashSkipShow = 1[\s\S]*setInterval/
  );

  checkNot(
    'content/index.php',
    'tryShow must not call SplashScreen.show on the first living-room document',
    /function tryShow\(\)[\s\S]*tenonrailSp\.show\(/
  );

  check(
    'content/index.php',
    'index.php splash show marks the document held',
    /__tenonrailSplashHeld = 1/
  );

  check(
    'content/index.php',
    'mode sheet title is 播放器样式',
    /播放器样式/
  );

  check(
    'content/css/content-app.css',
    'native web sheets keep clickable transparent dismiss masks',
    /tenonrail-native-sheet-open \.full-player-dim[\s\S]*visibility: visible;[\s\S]*pointer-events: auto;[\s\S]*background: transparent;/
  );

  check(
    'content/css/content-app.css',
    'sheet-open hides cloud-lyrics shell so the homepage does not flash',
    /tenonrail-native-sheet-open\.tenonrail-native-cloud-lyrics \.panel-player \.full-player-shell/
  );

  check(
    'content/css/content-app.css',
    'cloud native shows web lyrics through overlay',
    /html\.tenonrail-native-player-ui\.tenonrail-native-gl-bg \.panel-player \.full-lyrics-body/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'home nav bottom is the shared inset the page already reads',
    /rememberHomeNavBottom\(insetBottomPx\)/
  );

  check(
    'content/css/content-app.css',
    'hide home topbar only after sheet-settled unless sheet-out',
    /tenonrail-player-sheet-settled\.tenonrail-full-player-open:not\(\.tenonrail-native-sheet-out\) \.topbar/
  );

  checkNot(
    'content/css/content-app.css',
    'player open must not hide topbar before sheet-settled',
    /html:not\(\.tenonrail-native-sheet-out\) body\.tenonrail-full-player-open \.topbar/
  );

  check(
    'content/css/content-app.css',
    'keep home topbar visible while player sheet collapses',
    /#panel-player\.is-collapsing\) \.topbar/
  );

  check(
    'content/css/content-app.css',
    'native GL ID punch after full-player fill',
    /html\.tenonrail-native-gl-bg #full-immersive-host/
  );

  check(
    'content/css/content-app.css',
    'my-read fab 36px',
    /\.full-tool-btn--my-read[\s\S]{0,400}width: 36px/
  );

  check(
    'content/index.php',
    'follow-read rec confirm copy and buttons',
    /id="full-follow-rec-sheet"[\s\S]*跟读录音[\s\S]*data-act="deny"[\s\S]*data-act="allow"/
  );

  check(
    'content/index.php',
    'study sheet has four acts including share-audio',
    /data-act="read"[\s\S]*data-act="doc"[\s\S]*data-act="audio"[\s\S]*data-act="share-audio"/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'downloaded APKs sweep 20s after start on a worker thread',
    /private void scheduleSilentApkSweep\(\)[\s\S]*"tenonrail-apk-sweep"[\s\S]*purgeOlderApks\(dm, "", null\)[\s\S]*sweepAppJunk\(app, "boot-sweep"/
  );

  check(
    'content/index.php',
    'content first paint marks splash held without plugin show',
    /__tenonrailSplashSkipShow = 1/
  );

  checkNot(
    'content/index.php',
    'content page must not paint html as fake splash',
    /document\.documentElement\.style\.background = '#8EE0CF'/
  );

  check(
    'content/index.php',
    'register form dropped email option',
    /id="registerForm"(?:(?!registerEmail)[\s\S])*id="resetForm"/
  );

  check(
    'content/index.php',
    'my commission fullscreen overlay',
    /id="btn-promoter-mine"[\s\S]*id="profile-promoter-mine-overlay"/
  );

  check(
    'content/index.php',
    'promoter roster title resigned last',
    /id="promotersTable"[\s\S]*<th>已发放<\/th>[\s\S]*头衔[\s\S]*已卸任/
  );

  check(
    'content/css/content-app.css',
    'promoter payout button compact padding',
    /#promotersTable \.tenonrail-promoter-payout \{\s*padding: 4px 8px;/
  );

  check(
    'content/index.php',
    'owner promoter roster overlay',
    /id="btn-promoters"[\s\S]*id="profile-promoters-overlay"/
  );

  check(
    'content/index.php',
    'profile promoter title chip',
    /id="profile-promoter-title"/
  );

  check(
    'content/index.php',
    'generate redeem is fullscreen with records table',
    /id="redeem-generate-modal" class="profile-overlay"[\s\S]*id="btn-redeem-records"[\s\S]*id="redeem-codes-overlay"/
  );

  check(
    'content/css/content-app.css',
    'generate code input keeps modal box styles',
    /#redeem-generate-modal #generateCodeBtn \{[\s\S]*#0282ad, #04a9e1/
  );

  check(
    'content/css/content-app.css',
    'generate overlay sheet is full width',
    /#redeem-generate-modal \.profile-overlay-sheet[\s\S]*width: 100%;/
  );

  check(
    'content/css/content-app.css',
    'admin ops two buttons per row',
    /\.tenonrail-settings-row \{[\s\S]*justify-content: space-between/
  );

  check(
    'content/index.php',
    'profile settings overlay and account security',
    /(?=[\s\S]*id="btn-profile-settings")(?=[\s\S]*id="profile-settings-overlay")(?=[\s\S]*账号与安全)(?=[\s\S]*id="btn-settings-admin")(?=[\s\S]*退出登录)(?=[\s\S]*id="profile-account-overlay")/
  );

  check(
    'content/index.php',
    'avatar row above edit profile in account security',
    /id="profile-account-overlay"[\s\S]*id="change-avatar-link"[\s\S]*id="btn-edit-nickname"/
  );

  check(
    'content/index.php',
    'account rows nickname signature avatar phone email password invite',
    /id="change-avatar-link"[\s\S]*id="account-avatar-preview"[\s\S]*id="btn-edit-nickname"[\s\S]*id="btn-edit-signature"[\s\S]*id="btn-change-phone"[\s\S]*id="btn-change-email"[\s\S]*id="change-password-link"[\s\S]*id="invite-code-link"[\s\S]*id="btn-delete-account"/
  );

  check(
    'content/index.php',
    'settings check update dots',
    /id="btn-auto-apk"[\s\S]*id="btn-about-app"[\s\S]*id="btn-contact-us"[\s\S]*id="btn-settings-privacy"[\s\S]*id="btn-switch-account"[\s\S]*id="btn-logout"/
  );

  check(
    'content/index.php',
    'switch account overlay lists device accounts',
    /id="profile-switch-account-overlay"[\s\S]*id="switch-account-list"[\s\S]*id="btn-switch-account-add"/
  );

  check(
    'content/index.php',
    'about page icon current and latest version plus legal',
    /tenonrail-about-icon[\s\S]*id="about-ver-current"[\s\S]*id="about-ver-latest"[\s\S]*id="btn-legal-privacy"/
  );

  check(
    'content/index.php',
    'profile share app label',
    /id="btn-profile-download"[\s\S]*分享 App/
  );

  check(
    'content/js/content-app.js',
    'share app wechat in native copy on web',
    /function shareDownloadPage[\s\S]*shareToWeChat[\s\S]*已复制下载页链接/
  );

  check(
    'content/js/content-app.js',
    'share app entry opens overlay not share',
    /btn-profile-download[\s\S]*fillDownloadOverlay\(\)[\s\S]*openProfileOverlay\('profile-download-overlay'\)/
  );

  checkNot(
    'content/js/content-app.js',
    'share app entry must not share immediately',
    /btn-profile-download[\s\S]{0,220}shareDownloadPage/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'open system notification settings',
    /openNotificationSettings[\s\S]*ACTION_APP_NOTIFICATION_SETTINGS/
  );

  check(
    'content/css/content-app.css',
    'account avatar preview 1.4 of 36',
    /tenonrail-account-avatar-preview[\s\S]*50\.4px/
  );

  check(
    'content/css/content-app.css',
    'nickname signature email share phone input style',
    /#edit-nickname-input[\s\S]*#edit-signature-input[\s\S]*#change-email-input[\s\S]*#change-email-new-code/
  );

  check(
    'content/index.php',
    'change phone old then new',
    /id="change-phone-old-sms"[\s\S]*id="change-phone-input"/
  );

  check(
    'content/index.php',
    'change email old then new',
    /id="change-email-old-code"[\s\S]*id="change-email-input"[\s\S]*id="change-email-new-code"/
  );

  check(
    'content/index.php',
    'work statistics bar paints localStorage before module load',
    /id="work-stat-count"[\s\S]*sdy_work_stat_v1/
  );

  check(
    'content/index.php',
    'work statistics fetch does not start in head',
    /^(?![\s\S]*__tenonrailWorkStatBoot)/
  );

  check(
    'content/partials/profile-change-password.php',
    'change password overlay matches phone sheet; goOld under sms',
    /id="profile-change-password-overlay"[\s\S]*id="old-password-group"[\s\S]*id="passwordGoSms"[\s\S]*id="pwd-sms-group"[\s\S]*id="pwd-sms-phone-hint"[\s\S]*id="pwd-sms-code"[\s\S]*id="passwordGoOld"/
  );
  check(
    'content/index.php',
    'change password overlay is required partial',
    /profile-change-password\.php/
  );

  check(
    'content/css/content-app.css',
    'change password sms/old links 16px',
    /#profile-change-password-overlay \.login-alt-row[\s\S]*font-size: 16px/
  );

  check(
    'content/js/tenonrailProfileView.js',
    'refreshProfile kicks profile numbers after bootstrap',
    /function refreshProfile[\s\S]*kickNumbers/
  );

  check(
    'content/js/tenonrailVipPay.js',
    'native vip purchase opens local intro overlay',
    /function openVipPurchase[\s\S]*SdyVipIntro\.mount/
  );

  check(
    'content/partials/profile-vip-overlay.php',
    'vip overlay is local intro not iframe',
    /id="tenonrail-vip-intro"[\s\S]*id="tenonrail-vip-packages"[\s\S]*tenonrail-vip-buy-bar[\s\S]*id="tenonrail-vip-buy"/
  );

  check(
    'content/css/content-app.css',
    'bottom-nav pads tenonrail-sab',
    /\.bottom-nav[\s\S]{0,280}padding-bottom: var\(--tenonrail-sab\)/
  );

  check(
    'content/css/content-app.css',
    'vip buy bar pads system nav like bottom-nav',
    /\.tenonrail-vip-buy-bar[\s\S]*padding: 8px 16px calc\(8px \+ var\(--tenonrail-sab\)\)/
  );

  check(
    'content/css/content-app.css',
    'vip overlay title bar matches message-list header 50px plus sat',
    /#profile-vip-overlay \.profile-overlay-header \{[\s\S]*height: calc\(50px \+ var\(--tenonrail-sat/
  );

  check(
    'content/css/content-app.css',
    'vip pack title full row centered',
    /\.tenonrail-vip-pack__title \{[\s\S]*text-align: center/
  );

  check(
    'content/css/content-app.css',
    'vip privileges four columns',
    /#profile-vip-overlay \.other-project-vip-privileges__grid \{[\s\S]*repeat\(4/
  );

  check(
    'content/css/content-app.css',
    'vip discount badge is bordered brown text',
    /\.other-project-vip-discount-badge \{[\s\S]*color: #a35c3a/
  );

  check(
    'content/js/tenonrailVipGate.js',
    'in-app audio cache gated by canCacheAudio',
    /canCacheAudio[\s\S]*离线音频需高级会员|离线音频需高级会员[\s\S]*canCacheAudio|cacheDenyToast[\s\S]*离线音频需高级会员/
  );
  check(
    'content/js/content-app.js',
    'in-app audio cache calls gate or canCacheAudio',
    /canCacheAudio[\s\S]*cacheDenyToast|canCacheAudio[\s\S]*请先登录后再缓存/
  );

  check(
    'content/index.php',
    'admin page has invitees button',
    /id="btn-invitees"/
  );

  check(
    'content/index.php',
    'view users button starts hidden on admin list',
    /id="btn-app-users" hidden/
  );

  checkNot(
    'content/index.php',
    'app vip intro must not keep contact-owner',
    /id="tenonrail-vip-contact-owner"/
  );

  checkNot(
    'content/index.php',
    'last-package renew branch removed',
    /btn-vip-renew-last/
  );

  check(
    'content/css/content-app.css',
    'sheet-out unhides home under the sliding overlay',
    /html\.tenonrail-native-sheet-out body\.tenonrail-full-player-open #app > main > \*:not\(#panel-player\) \{\s*visibility: visible;/
  );

  check(
    'content/css/content-app.css',
    'native sheet-open stays transparent so overlay fog shows',
    /html\.tenonrail-native-player-ui\.tenonrail-native-sheet-open[\s\S]*background: transparent/
  );

  check(
    'content/css/content-app.css',
    'native player ui hides homepage panels, not the whole main',
    /tenonrail-native-player-ui #app > main > \*:not\(#panel-player\)/
  );

  check(
    'content/css/content-app.css',
    'sheet-open beats is-expanded dominant-color fill',
    /tenonrail-native-sheet-open \.panel-player\.is-expanded \.full-player/
  );

  check(
    'content/css/content-app.css',
    'full player playlist uses the mini-queue light sheet colors',
    /\.full-player \.playlist-sidebar \{[\s\S]*background: #fff;[\s\S]*color: #0f172a;[\s\S]*\.playlist-tab\.active \{[\s\S]*background: #0282ad;/
  );

  check(
    'content/css/content-app.css',
    'full player playlist keeps sheet fill and pads title below the status bar',
    /\.full-player \.playlist-sidebar \{[\s\S]*padding: calc\(20px \+ var\(--tenonrail-sat/
  );

  check(
    'content/js/tenonrailPlayWork.js',
    'switching works awaits pause then settles engine track',
    /playAt\(index\)[\s\S]*settlePlayCutAccept\(prevId, nextId\)/
  );
  check(
    'content/js/nativePlayIronProbe.js',
    'cut accept reads engine track',
    /accept\('native-play\.cut'[\s\S]*engine: eng/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'status bar icons accept records why',
    /function applyIcons[\s\S]*statusbar\.icons[\s\S]*why:/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'status bar sat zero accept',
    /function applyInsets[\s\S]*reason: 'held'[\s\S]*statusbar\.sat/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
    'status bar insets report ime for composer lift',
    /Type\.ime\(\)[\s\S]*ev\.put\("ime"/
  );

  check(
    'content/js/tenonrailStatusBar.js',
    'status bar exports imePx for composer',
    /imePx: function \(\) \{ return insetIme; \}/
  );

  check(
    'content/js/content-app.js',
    'wechat guest login accept',
    /accept\('login\.wx-guest'/
  );

  check(
    'content/js/tenonrailWxGuestSilence.js',
    'wechat share silence on other link',
    /silenceWxGuestShare[\s\S]*player-wxshare\.silence/
  );

  check(
    'content/js/content-app.js',
    'logout closes settings stay guest',
    /function parkPlaybackOnLogout[\s\S]*load\(null\)[\s\S]*setVisible\(false\)[\s\S]*function afterLogoutCloseSettings[\s\S]*parkPlaybackOnLogout[\s\S]*login\.after-logout[\s\S]*stay-guest/
  );

  check(
    'content/js/content-app.js',
    'bottom home nav resets recommend',
    /function goHome\(\) \{[\s\S]*goToPage\('recommend'\)[\s\S]*home\.nav-reset[\s\S]*if \(name === 'home'\) \{[\s\S]*goHome\(\)/
  );

  check(
    'content/js/content-app.js',
    'guest cannot open moments tab',
    /name === 'moments' && !box\.isAppLoggedIn\(\)/
  );

  check(
    'content/css/content-app.css',
    'guest hides moments and random nav',
    /html:not\(\.tenonrail-logged-in\) \.bottom-nav-item\[data-tab="moments"\],\s*html:not\(\.tenonrail-logged-in\) \.bottom-nav-item\[data-action="random"\]/
  );

  check(
    'content/index.php',
    'behavior overlay markup for 行为日志',
    /id="userBehaviorOverlay"/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/app-shell-debt', run };
