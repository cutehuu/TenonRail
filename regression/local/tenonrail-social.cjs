'use strict';
const cssRules = require('../lib/css-rules.cjs');
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(root, rel) {
  const abs = path.join(baseFor(root, rel), rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

/* 换锁：个人主页入口认现在的直接调用，也认门牌 social.home。两样都没有才红。这一笔不改页面。 */
function personalHomeOpened(src) {
  const s = String(src || '');
  if (/initPersonalHomePage/.test(s)) return true;
  return /SdySocialDoor\.get\(\s*['"]social\.home['"]\s*\)/.test(s);
}

// 固定一个主题，改变时钟、电量下面的颜色。用真实状态栏代码判断，避免把主题名称当亮度。
function inspectContrast(status, android, layout) {
  const html={clientWidth:390,getAttribute:()=> 'light'};
  const bar={offsetHeight:64};
  const page={classList:{contains:()=>false}};
  const doc={readyState:'loading',documentElement:html,body:page,addEventListener(){},
    querySelector:()=>bar,querySelectorAll:()=>[],getElementById:()=>null};
  const window={document:doc,getComputedStyle:el=>({backgroundColor:el.bg,opacity:'1'})};
  const result={};
  require('node:vm').runInNewContext(status,{window},{timeout:1000});
  const icon=bg=>{
    bar.bg=bg;
    doc.elementsFromPoint=()=>[bar];
    return window.SdyStatusBar.wantDecision().light;
  };
  result.contrast=icon('rgb(255,255,255)')===false && icon('rgb(16,16,16)')===true
    && icon('rgb(0,255,0)')===false && icon('rgb(0,0,255)')===true;
  const layer={bg:'rgba(0,0,0,0)'};
  bar.bg='rgb(255,255,255)';
  doc.elementsFromPoint=()=>[layer,bar];
  result.transparent=window.SdyStatusBar.wantDecision().light===false;
  layer.bg='rgba(0,0,0,0.8)';
  result.scrim=window.SdyStatusBar.wantDecision().light===true;
  result.singleWriter=!layout.includes('setAppearanceLightStatusBars(')
    && layout.includes('setAppearanceLightNavigationBars(creamPage)')
    && android.includes('setAppearanceLightStatusBars(!light)');
  result.windowSample=android.includes('PixelCopy.request(getActivity().getWindow(), area, strip')
    && android.includes('calculateLuminance(') && android.includes('preferLightIcons(level, appliedLight)')
    && android.includes('removeOnDrawListener(onPaint)') && android.includes('MAIN.removeCallbacks(readStrip)');
  return result;
}

// 顶栏只改外观。独立检查入口、图标轮廓、两种主题与透明系统栏的联动。
function inspectHeader(html, css, status) {
  const keys=['tenonrail-home-logo','user-search','search-input','btn-search','theme-toggle','theme-icon','message-bubble','message-badge','btn-search-back'];
  const styles=cssRules(css),top='.topbar.header',search=top+' .user-search ';
  const theme=styles.has(top+' .logo',{color:'var(--header-brand)'},'');
  return {
    entries: keys.every(id=>html.split('id="'+id+'"').length===2) && html.includes('>鲁班锁</a>'),
    day: theme && styles.has(':root',{'--primary-color':'#059669'},'') &&
      styles.has(top,{background:'#fff','--header-brand':'var(--primary-color)','--header-ink':'#000'},''),
    night: theme && styles.has('[data-theme="dark"] '+top,
      {'--header-brand':'#fff','--header-ink':'#fff',background:'#1a1a1a'},''),
    position: styles.has(search+'button',{right:'8px','min-height':'27px'},'')
      && styles.has(search+'input',{padding:'0 32px 0 12px'},'') && !styles.any(cssRules.scope(search+'button'),'left',/.+/),
    outline: (html.match(/<svg\b/g)||[]).length===4 && !/<(?:svg|path|circle|rect)\b[^>]*\bfill=/.test(html) &&
      styles.has(top+' #btn-search svg') && styles.has(search+'input',{border:/^1px solid var\(--header-ink\b/},'') &&
      styles.has(top+' svg',{fill:'none',stroke:'currentColor','stroke-width':'1.6'},''),
    status: status.includes('var dec = wantLightDecision(true);') &&
      status.includes("global.addEventListener('themechange', sync);")
  };
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;

  function fail(msg) {
    ok = false;
    lines.push('[FAIL] ' + msg);
  }
  function pass(msg) {
    lines.push('[OK] ' + msg);
  }

  const required = [
    'includes/tenonrail_chazuo_api_boot.php',
    'api/moments.php',
    'api/get-unread-messages.php',
    'api/get-conversations.php',
    'api/get-title-suggestions.php',
    'content/js/themeManager.js',
    'content/js/tenonrailChazuoSocialAdapter.js',
    'content/js/momentsModule.js',
    'content/js/messageListModule.js',
    'content/js/personalHomeModule.js',
    'content/js/profileCenterModule.js',
    'content/moments-container.php',
    'content/message-list-container.php',
    'content/personal-home-container.php',
    'content/css/tenonrail-chazuo-social.css',
  ];
  required.forEach(function (rel) {
    if (!fs.existsSync(path.join(root, rel))) fail('missing ' + rel);
    else pass('exists ' + rel);
  });

  const momentsApi = (read(root, 'api/moments.php') || '') + (read(root, 'api/moments/helpers.php') || '') + (read(root, 'api/moments/actions/publish.php') || '');
  if (momentsApi.indexOf('tenonrail_moments') === -1) fail('moments.php must query tenonrail_moments');
  else pass('moments.php uses tenonrail_moments');
  if (/\bFROM moments\b/.test(momentsApi) || /\bINTO moments\b/.test(momentsApi)) {
    fail('moments.php still queries tea house moments table');
  } else {
    pass('moments.php does not query tea house moments');
  }

  const unread = read(root, 'api/get-unread-messages.php') || '';
  if (unread.indexOf('conversations') === -1) fail('unread API must reuse conversations table');
  else pass('unread API reuses conversations');
  if (unread.indexOf('tenonrail_comment_notifications') === -1) fail('unread API must count tenonrail_comment_notifications');
  else pass('unread API uses sdy moment notifications');

  const conv = read(root, 'api/get-conversations.php') || '';
  if (conv.indexOf('FROM') !== -1 && conv.indexOf('conversations') === -1) fail('get-conversations must use conversations');
  else pass('get-conversations uses shared conversations table');

  const index = require('../lib/index-src.cjs').bundle() || '';
  if (!/id="tenonrail-home-logo"/.test(index) || !/id="theme-toggle"/.test(index) || !/id="message-bubble"/.test(index)) {
    fail('header must have logo, theme toggle, message bubble');
  } else {
    pass('header has logo / theme / messages');
  }
  if (!/id="search-input"/.test(index)) fail('header must keep search input');
  else pass('header search input present');

  if (!/data-tab="moments"/.test(index)) fail('bottom nav must include 动态');
  else pass('bottom nav has 动态');
  if (/data-tab="discover" hidden/.test(index) || !/data-tab="discover"/.test(index)) fail('discover tab must be visible');
  else pass('discover tab visible');

  const shortcuts = (index.match(/btn-discover-search|搜索作品|全部作品/g) || []).length;
  if (/id="btn-discover-search"/.test(index)) fail('discover shortcut icons must be removed');
  else pass('discover shortcut icons removed');

  const adapter = [
    'content/js/tenonrailSocialCore.js',
    'content/js/tenonrailSocialUser.js',
    'content/js/tenonrailSocialOverlay.js',
    'content/js/tenonrailSocialMessage.js',
    'content/js/tenonrailSocialNav.js',
    'content/js/tenonrailSocialPlay.js',
    'content/js/tenonrailSocialMoment.js',
    'content/js/tenonrailSocialChrome.js',
    'content/js/tenonrailChazuoSocialAdapter.js',
  ].map(function (rel) { return read(root, rel) || ''; }).join('\n');
  if (!/SdySocialSpa/.test(adapter) || !/rewriteApiUrl/.test(adapter)) fail('adapter must rewrite /api/ to tenonrail');
  else pass('adapter rewrites /api/');

  if (!/id="tenonrail-message-root"/.test(index) || !/message-detail-container/.test(index)) {
    fail('index must mount message list/detail in tenonrail-message-root');
  } else {
    pass('message stack lives in tenonrail-message-root');
  }

  const exported = read(root, 'mobile/www/app/tenonrail/index.html') || '';
  if (!/id="messageList"/.test(exported) || !/id="notificationEntries"/.test(exported)) {
    fail('exported index.html must inline message-list-container.php (App otherwise opens a blank overlay)');
  } else {
    pass('exported index.html inlines message list markup');
  }

  const css = read(root, 'content/css/tenonrail-chazuo-social.css') || '';
  const header=inspectHeader(read(root,'content/partials/topbar.php') || '',css,read(root,'content/js/tenonrailStatusBar.js') || '');
  const contrast=inspectContrast(read(root,'content/js/tenonrailStatusBar.js'),
    read(root,'mobile/android/app/src/main/java/com/tenonrail/app/StatusBarPlugin.java'),
    read(root,'mobile/android/app/src/main/java/com/tenonrail/app/SdyPageLayout.java'));
  for(const [key,value] of Object.entries(contrast)) (value ? pass : fail)('status '+key);
  for(const [key,value] of Object.entries(header)) (value ? pass : fail)('header '+key);
  if (!cssRules(css).has('#tenonrail-message-root .message-detail-page .message-header',{top:'auto'},'')) {
    fail('message detail header must pin to the overlay top, not 60px below home header');
  } else {
    pass('message detail header is flush to overlay top');
  }

  if (!/isMessageSubPane/.test(adapter) || /tenonrailMessagePane/.test(adapter)
      || /armListBackGuard/.test(adapter) || /suppressRootCloseUntil/.test(adapter)) {
    fail('detail back must switch to the list in UI, not push/pop a second history pane');
  } else {
    pass('detail back does not use a second history pane');
  }
  if (!/ViewerInfo/.test(adapter) || !/SdySocialAvatar/.test(adapter)
      || !/switchToPersonalHomePage/.test(adapter) || !/switchToCommentDetailPage/.test(adapter)
      || !personalHomeOpened(adapter) || !/show-personal-home/.test(adapter)) {
    fail('adapter must expose ViewerInfo, avatars, and keep social navigation inside tenonrail');
  } else {
    pass('adapter wires ViewerInfo / avatars / in-app social navigation');
  }
  if (!personalHomeOpened("var home = global.SdySocialDoor && global.SdySocialDoor.get('social.home');")) {
    fail('personal home door social.home must count as the entry');
  } else {
    pass('personal home door social.home counts as the entry');
  }
  if (personalHomeOpened("overlay().showOverlay('personal-home-container', 'show-personal-home');")) {
    fail('personal home entry must be red when the direct call and the door are both absent');
  } else {
    pass('personal home entry is red without a direct call or a door');
  }
  if (!/id="work-statistics-bar"/.test(index) || !/id="btn-profile-home"/.test(index)
      || !/id="change-avatar-link"/.test(index) || !/id="btn-edit-nickname"/.test(index)
      || !/id="change-password-link"/.test(index)) {
    fail('profile must keep work stats and tea-house account actions');
  } else {
    pass('profile has work stats and account actions');
  }
  if (!/class="user-levels"/.test(index) || !/class="user-level/.test(index)
      || !/id="btn-profile-vip"/.test(index) || /profile-vip-cta/.test(index)) {
    fail('profile level must be a tea-house badge with a compact action, not a huge VIP CTA');
  } else {
    pass('profile level badge sits beside upgrade/renew/view');
  }
  if (/id="btn-profile-offline"/.test(index) || /id="btn-profile-sync"/.test(index)) {
    fail('profile must not show offline cache or sync progress');
  } else {
    pass('profile dropped offline cache / sync progress');
  }
  if (!/浏览历史/.test(index) || !/分享 App/.test(index) || !/我的听单/.test(index) || !/我的收藏/.test(index)) {
    fail('profile must keep library, favorites, history, and download app');
  } else {
    pass('profile keeps library / favorites / history / download app');
  }

  const overlayStack = read(root, 'content/js/overlayStack.js') || '';
  if (!/SdyOverlayStack/.test(overlayStack) || !/rememberResumeTab/.test(overlayStack)
      || !/tenonrail_resume_tab/.test(overlayStack)) {
    fail('overlayStack must remember resume tab and close overlays on popstate');
  } else {
    pass('overlay stack coordinates back-to-close');
  }
  const modeSheet = read(root, 'content/player-shell/mode/playerModeSheet.js') || '';
  if (/push\(['"]player-mode-sheet['"]/.test(modeSheet)
      || !/push\(MODE_KEY/.test(modeSheet)
      || !/function hideNow/.test(modeSheet)) {
    fail('player mode sheet must not push overlay history; picking a mode would history.back() and close the player');
  } else {
    pass('player mode sheet does not use overlay history');
  }
  const versionPhp = versionJsText(root) || '';
  if (!/js\/overlayStack\.js/.test(versionPhp)) {
    fail('version.php must load overlayStack.js before login/social overlays');
  } else {
    pass('overlayStack.js is in the content script list');
  }
  if (!/SdyOverlayStack\.push/.test(adapter) || !/personal-home-container/.test(adapter)) {
    fail('personal home / moment detail must push overlay history');
  } else {
    pass('social overlays push overlay history');
  }
  const socialCss = read(root, 'content/css/tenonrail-chazuo-social.css') || '';
  if (!cssRules(socialCss).has('body.show-moment-detail #moment-detail-container.moment-detail-page',
      {position:'fixed','z-index':'400'},'')) {
    fail('moment detail must be a full-screen overlay, not a block under the moments list');
  } else {
    pass('moment detail is a full-screen overlay');
  }
  const contentApp = read(root, 'content/js/content-app.js') || '';
  const nativeAppVip = read(root, 'content/js/tenonrailNativeApp.js') || '';
  const nativeNavVip = read(root, 'content/js/native/native-nav.js') || '';
  if (!/openProfileOverlay\('profile-vip-overlay'/.test(contentApp)
      && !/rememberResumeTab\('profile'\)/.test(nativeAppVip)
      && !/rememberResumeTab\('profile'\)/.test(contentApp)
      && !/rememberResumeTab\('profile'\)/.test(nativeNavVip)
      && !/rememberProfileForReturn/.test(contentApp)) {
    fail('VIP purchase must remember profile tab before leaving the SPA');
  } else {
    pass('VIP purchase remembers profile tab');
  }
  const vipPhp = read(root, 'pay/vip.php') || '';
  if (!/history\.back\(\)/.test(vipPhp) || !/tenonrail-vip-back/.test(vipPhp)) {
    fail('VIP page back must history.back into the App instead of loading web home');
  } else {
    pass('VIP page back returns via history');
  }

  const ph = (read(root, 'content/js/personalHomeModule.js') || '')
    + (read(root, 'content/js/personal-home/personal-home-moments.js') || '')
    + (read(root, 'content/js/personal-home/personal-home-message.js') || '');
  if (!/window\.initPersonalHomePage/.test(ph) || !/SdyPlayTrackFromMoment/.test(ph) || !/SdySocialAvatar/.test(ph)) {
    fail('personal home must stay in tenonrail SPA with local avatars and playback');
  } else {
    pass('personal home is localized to tenonrail SPA');
  }

  const detailMod = require('../lib/message-detail-src.cjs').bundle();
  if (!/function updateUrlWithConversationId[\s\S]{0,180}if \(window\.SdySocialSpa\) \{\s*return;/.test(detailMod)) {
    fail('message detail must not replaceState when running inside tenonrail SPA');
  } else {
    pass('message detail skips replaceState in tenonrail SPA');
  }
  if (/!messageDetailContainer\.classList\.contains\('show'\)/.test(detailMod)) {
    fail('detail back button must not require a .show class the overlay never adds');
  } else if (!/messageDetailContainer\.querySelector\('\.back-button'\)/.test(detailMod)
      && !/closest\('\.back-button'\)/.test(detailMod)) {
    fail('detail back button must be resolved inside the detail container');
  } else {
    pass('detail back button is scoped to the detail pane');
  }
  if (!/chazuo_theme/.test(read(root, 'content/js/themeManager.js') || '')) fail('themeManager must keep chazuo_theme key');
  else pass('themeManager uses chazuo_theme');

  return { name: 'local/tenonrail-social', ok, lines };
}

module.exports = { name: 'local/tenonrail-social', run, inspectHeader, inspectContrast };
