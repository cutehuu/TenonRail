'use strict';
const cssRules = require('../lib/css-rules.cjs');
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * profile · 域内独立套件（深链门面）
 *
 * 被测件：`content/js/tenonrailProfileAccount.js`（本域专属最大件）。
 * 本域 DOM 合计三百多处。不造个人中心表单，不调 paintAccountFields / 头像上传。
 * 四条：
 *   ① 挂载：install 是函数；
 *   ② 禁形：手机、密码、token、邮箱不得拼进 innerHTML（昵称和手机现走 textContent）；
 *   ③ 禁形：把节点露出来必须走 SdyStateWrite.reveal，不许 .hidden = false；
 *   ④ 短路：未登录点「我的主页」只 toast，不跳个人主页。
 *
 * install 只把方法挂到宿主上，自己不画表单。短路走它挂上的 initHomeLink。
 * 垫片只给 btn-profile-home 一个能记下 click 的对象。其余 getElementById 回 null。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const REL = 'content/js/tenonrailProfileAccount.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function slot(key) {
  return { had: Object.prototype.hasOwnProperty.call(globalThis, key), val: globalThis[key] };
}

function restore(saved) {
  Object.keys(saved).forEach(function (key) {
    if (!saved[key].had) delete globalThis[key];
    else globalThis[key] = saved[key].val;
  });
}

async function run() {
  const lines = [];
  const fails = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) { lines.push('[OK] ' + name); return; }
    ok = false;
    lines.push('[FAIL] ' + name);
    fails.push(name);
  }

  const src = read(REL);
  const saved = {
    window: slot('window'),
    document: slot('document'),
    SdyProfileAccount: slot('SdyProfileAccount'),
    switchToPersonalHomePage: slot('switchToPersonalHomePage')
  };

  try {
    globalThis.window = globalThis;
    const clicks = [];
    globalThis.document = {
      addEventListener: function () {},
      querySelector: function () { return null; },
      getElementById: function (id) {
        if (id !== 'btn-profile-home') return null;
        return {
          addEventListener: function (ev, fn) {
            if (ev === 'click') clicks.push(fn);
          }
        };
      }
    };

    let loaded = false;
    try {
      require(path.join(baseFor(repoRoot(), REL), REL));
      loaded = typeof (globalThis.SdyProfileAccount || {}).install === 'function';
    } catch (e) {
      loaded = false;
    }
    pass('SdyProfileAccount 可加载且暴露 install', loaded);

    pass('禁形：innerHTML 不得拼接 phone/password/token/email',
      !/\.innerHTML[\s\S]{0,220}(?:phone|password|token|email)/.test(src));
    pass('禁形：不得绕过 SdyStateWrite.reveal 写 .hidden = false',
      !/\.hidden\s*=\s*false/.test(src));

    if (loaded) {
      const toasts = [];
      let jumped = 0;
      globalThis.switchToPersonalHomePage = function () { jumped += 1; };
      const box = {
        currentUserId: function () { return 0; },
        toast: function (m) { toasts.push(m); }
      };
      let threw = false;
      try {
        globalThis.SdyProfileAccount.install(box);
        box.initHomeLink();
        clicks[0]();
      } catch (e) {
        threw = true;
      }
      pass('未登录点主页只提示登录，不跳个人主页',
        !threw && clicks.length === 1 && toasts.indexOf('请先登录') >= 0 && jumped === 0);
    }
  } finally {
    restore(saved);
  }

  /* 2026-11-10 四条真机 Bug 的回归钉子（每条都对准根因，不对准表现） */
  {
    const css = read('tools/vue-settings-main/src/island.css');
    const host = read('content/js/vue-islands/settings-main-host.js');
    const js = read('content/js/tenonrailProfileAdminUsers.js');
    const boot = read('content/js/profileCenterModule.js');
    const island=cssRules(css);
    const root=cssRules.scope('.settings-main');
    pass('Bug1 岛根样式继承老浮层（不铺满视口、不自带底色/圆角/内滚/内距）',
      island.has('.settings-main',{background:'transparent',padding:'0'},'')
        && !island.any(root,'position','fixed') && !island.any(root,'inset','0')
        && !island.any(root,'max-height','85vh') && !island.any(root,'border-radius','20px 20px 0 0')
        && !island.any(root,/^background(?:-color)?$/,v=>v!=='transparent')
        && !island.any(root,'padding',v=>v!=='0'));
    pass('Bug2 老卡片还原靠节点标记，不靠「本次记录」',
      /data-tenonrail-legacy-hidden/.test(host) && !/bodyHidden\.push/.test(host));
    const adminPhp = read('content/partials/profile-overlays/admin.php');
    const coreJs = read('content/js/tenonrailProfileCore.js');
  /* 2026-11-13：与「推荐官申请」同形——静态行 + syncAdminVisibility，不再异步注入。 */
    pass('Bug3b 调试入口在管理面板静态 HTML 里（与推荐官申请同卡）', (function () {
      const a = adminPhp.indexOf('id="profile-admin-overlay"');
      const p = adminPhp.indexOf('id="btn-promoter-applies"');
      const d = adminPhp.indexOf('id="btn-dev-debug"');
      if (a < 0 || p < 0 || d < 0) return false;
      /* 2026-11-19 修：原来取 overlay 之后「第一个 </div>」，等于要求 overlay 到 dev-debug
         之间不许有任何 div 闭合——加一个 <div class="tenonrail-settings-row"> 就必红（付费开关那次）。
         改按配平算 overlay 的真实结束位置。 */
      let depth = 0;
      let end = -1;
      const re = /<div\b|<\/div>/g;
      re.lastIndex = a;
      let m;
      while ((m = re.exec(adminPhp)) !== null) {
        if (m[0].charAt(1) === '/') depth -= 1; else depth += 1;
        if (depth === 0) { end = m.index; break; }
      }
      return d > p && end > d;
    })());
    pass('Bug3c 显隐走 syncAdminVisibility（仅站长，与查看用户一致）',
      /btn-dev-debug/.test(coreJs) && /devDebugBtn\.hidden = level !== '站长'/.test(coreJs));
    pass('Bug3 不再动态摘/插 DOM（无 purge/inject 闸）',
      !/purgeDevDebugDom/.test(js) && !/injectDevDebugDom/.test(js) && !/ensureOwnerThenInject/.test(js));
    pass('Bug4 冷启动不因其单独打站长校验（init 只绑事件，不问 app-users）',
      boot.indexOf('ensureOwnerThenInject') < 0 && boot.indexOf('bindOwnerGate') < 0
        && !/api\/app-users\.php[\s\S]{0,120}initDevDebug/.test(js));
  }

  /* 站长调试面板（2026-11-10）：入口在「管理」里，面板本体零依赖。
     这段是**后门的门禁**：它越轻越安全，所以判据盯三件事——入口挂在管理面板内、
     开关只碰两个 localStorage 键、不许把框架或首包件拖进来。 */
  {
    const adminPhp = read('content/partials/profile-overlays/admin.php');
    const devJs = read('content/js/tenonrailProfileAdminUsers.js');
    const iOpen = adminPhp.indexOf('id="profile-admin-overlay"');
    const iBtn = adminPhp.indexOf('id="btn-dev-debug"');
    const iPanel = adminPhp.indexOf('id="profile-dev-debug-overlay"');
    pass('静态页含调试入口与面板（默认 hidden，与推荐官申请同路）',
      iOpen >= 0 && iBtn > iOpen && iPanel > iOpen);
    pass('不再靠 app-users 注入调试 DOM',
      !/injectDevDebugDom/.test(devJs) && !/ensureOwnerThenInject/.test(devJs));
    /* 2026-11-12：开关不再写死键名。清单来自各 host 的自注册（window.TENONRAIL_VUE_ISLANDS），
       面板与「一键回退」都遍历它 —— 删了 host 就等于删了开关，不会再有「指向已下线岛的开关」。 */
    pass('四类操作齐：清单驱动的开/关 ＋ 遍历式一键回退 ＋ 真实状态读取 ＋ Reload',
      /TENONRAIL_VUE_ISLANDS/.test(devJs)
        && /islandList\(\)\.forEach/.test(devJs)
        && /writeKey\(k, 'off'\)/.test(devJs)
        && /localStorage\.getItem/.test(devJs) && /location\.reload\(\)/.test(devJs));
    {
      /* 2026-11-12：改成扫目录，不再写死文件名 —— 加第 6 座岛时判据自动跟上，
         不需要人记得回来加一行（这条本身就是「人记」的一种）。
         排除 island-host.js 自身：它是通用宿主，不是某座岛。 */
      const hostDir = path.join(baseFor(repoRoot(), 'content/js/vue-islands'), 'content/js/vue-islands');
      const hosts = fs.readdirSync(hostDir)
        .filter(function (f) { return /-host\.js$/.test(f) && f !== 'island-host.js'; });
      const unregistered = hosts.filter(function (f) {
        const src = read('content/js/vue-islands/' + f);
        return !(/TENONRAIL_VUE_ISLANDS/.test(src) && /tenonrail-vue-/.test(src));
      });
      pass('每座岛的 host 都自注册（扫目录：删 host＝删开关，新增岛自动纳入）',
        hosts.length >= 5 && unregistered.length === 0,
        'n=' + hosts.length + ' 未注册=' + unregistered.join(','));
      pass('已下线的岛不再出现在任何开关里（tenonrail-vue-settings 只许作历史注释出现）',
        !/KEY_SETTINGS\b/.test(devJs) && devJs.indexOf("'tenonrail-vue-settings'") < 0);
    }
    /* 2026-11-13 主人：开关只记状态，刷新只由独立按钮启动，
       免得连改几座岛时每点一下就被整页打断。2026-11-15 主人：该按钮移到列表第二项，
       第一项固定为「一键开启所有 Vue 岛」——次序也是口径，一并钉住。 */
    pass('开关只改记录，刷新只在指定按钮',
      /getElementById\('btn-dev-debug-reload'\)/.test(devJs)
      && /reloadBtn\.addEventListener\('click'[\s\S]{0,160}location\.reload\(\)/.test(devJs)
      && !/setTimeout[\s\S]{0,200}location\.reload\(\)/.test(devJs));
    {
      const iEnableAll = devJs.indexOf("makeAction('一键开启所有 Vue 岛'");
      const iReload = devJs.indexOf('if (reloadBtn) list.appendChild(reloadBtn)');
      const iIslands = devJs.indexOf('islandList().forEach');
      pass('调试页前两项：一键开启所有 Vue 岛 → 刷新当前页面，且都在岛开关之前',
        iEnableAll >= 0 && iReload > iEnableAll && iIslands > iReload);
      const aboutPhp = read('content/partials/profile-overlays/about-legal.php');
      pass('关于页测试岛已下线：宿主不再存在，面板清单滤掉该开关',
        !/id="about-vue-host"/.test(aboutPhp) && /x\.key !== KEY_ABOUT/.test(devJs));
    }
    pass('默认值由各岛自注册声明（defaultOn），面板不写死「哪座岛默认开」',
      /defaultOn/.test(devJs) && !/KEY_HOME && cur === null/.test(devJs)
      && ['about-host.js', 'contact-host.js', 'settings-main-host.js', 'home-host.js', 'discover-host.js', 'notify-host.js', 'privacy-host.js', 'playback-host.js', 'history-host.js', 'favorites-host.js', 'library-host.js', 'account-host.js']
        .every(function (f) { return /defaultOn/.test(read('content/js/vue-islands/' + f)); }));

    /* 2026-11-12 主人裁：开关只走「管理 → 开发者调试」面板，URL 路线已废。
       业务岛 host 里再出现 location.search 开关就当场红；island-host 里那个 ?vue=0
       是白屏急救（面板进不去时唯一手段），不算开关路线，必须留着。 */
    pass('业务岛开关不走 URL（只剩 island-host 的急救参数）',
      ['about-host.js', 'contact-host.js', 'settings-main-host.js', 'home-host.js', 'discover-host.js', 'notify-host.js', 'privacy-host.js', 'playback-host.js', 'history-host.js', 'favorites-host.js', 'library-host.js', 'account-host.js']
        .every(function (f) { return !/location\.search/.test(read('content/js/vue-islands/' + f)); })
      && /location\.search/.test(read('content/js/vue-islands/island-host.js')));

    pass('禁形：调试面板不许引框架或新增首包件（无 createApp/new Vue/import/require）',
      !/createApp|new Vue\(|^\s*import\s/m.test(devJs.slice(devJs.indexOf('initDevDebug'), devJs.indexOf('initDevDebug') + 4000))
        && !/require\(/.test(devJs));
    pass('禁形：面板必须经 SdyStateWrite.reveal 打开，不许直接 .hidden = false',
      /global\.SdyStateWrite\.reveal\(panel\)/.test(devJs) && !/panel\.hidden\s*=\s*false/.test(devJs));
  }

  /* 2026-11-13 第 4 刀：账号与安全。旧 id 全留；岛自己的值格；点击点旧钮。 */
  {
    const php = read('content/partials/profile-overlays/account.php');
    const settingsPhp = read('content/partials/profile-overlays/settings.php');
    const accJs = read('content/js/tenonrailProfileAccount.js');
    const aHost = read('content/js/vue-islands/account-host.js');
    const aBridge = read('content/js/vue-islands/account-bridge.js');
    const aIsland = read('content/js/vue-islands/account-island.js');
    const iOpen = php.indexOf('id="profile-account-overlay"');
    const iHost = php.indexOf('id="account-vue-host"');
    const paintAt = accJs.indexOf('function paintAccountFields()');
    const paintEnd = accJs.indexOf('function paintAccountPhone()', paintAt);
    const paintFn = paintAt >= 0 && paintEnd > paintAt ? accJs.slice(paintAt, paintEnd) : '';
    pass('账号浮层旧 id 全在（入口、浮层、关闭、头像昵称签名手机邮箱密码邀请注销）',
      settingsPhp.indexOf('id="btn-settings-account"') >= 0
        && iOpen >= 0 && php.indexOf('id="profile-account-close"') > iOpen
        && php.indexOf('id="change-avatar-link"') > iOpen
        && php.indexOf('id="account-nickname-value"') > iOpen
        && php.indexOf('id="account-signature-value"') > iOpen
        && php.indexOf('id="account-phone-mask"') > iOpen
        && php.indexOf('id="account-email-mask"') > iOpen
        && php.indexOf('id="change-password-link"') > iOpen
        && php.indexOf('id="btn-delete-account"') > iOpen);
    pass('账号岛宿主在浮层里面，不挂页面根节点',
      iHost > iOpen && php.indexOf('id="account-legacy-card"') > iHost
        && aHost.indexOf('document.body') < 0
        && aHost.indexOf("HOST_ID = 'account-vue-host'") >= 0
        && aHost.indexOf('overlay.contains(el)') >= 0);
    pass('账号岛默认 vue，挂不上留旧页，不进首包口径',
      aHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
        && aHost.indexOf("var FLAG_KEY = 'tenonrail-vue-account'") >= 0
        && aHost.indexOf('不进首包清单') >= 0);
    pass('账号岛不占用老值 id，不自取资料，点击点旧钮，paint 仍写四格',
      aIsland.indexOf('account-vue-nickname') >= 0
        && aIsland.indexOf('account-nickname-value') < 0
        && aIsland.indexOf('account-phone-mask') < 0
        && aIsland.indexOf('get-profile.php') < 0
        && aIsland.indexOf('updateProfile') < 0
        && /ALLOW = \{ row: true \}/.test(aBridge)
        && aBridge.indexOf('getElementById(id)') >= 0
        && aHost.indexOf('MutationObserver') >= 0
        && paintFn.indexOf("getElementById('account-nickname-value')") >= 0
        && paintFn.indexOf('vue-island') < 0
        && accJs.indexOf('ensureAccountVue') >= 0
        && accJs.indexOf("'tenonrail-vue-account'") >= 0);
  }

  /* 2026-11-13 第 11 刀：通知栏 / 锁屏。旧 id 全留；岛自己的状态格；点击点旧钮。 */
  {
    const php = read('content/partials/profile-overlays/settings.php');
    const notifyJs = read('content/js/tenonrailProfileNotify.js');
    const nHost = read('content/js/vue-islands/notify-host.js');
    const nBridge = read('content/js/vue-islands/notify-bridge.js');
    const nIsland = read('content/js/vue-islands/notify-island.js');
    const iOpen = php.indexOf('id="profile-notify-overlay"');
    const iHost = php.indexOf('id="notify-vue-host"');
    const iClose = php.indexOf('id="profile-notify-close"');
    pass('通知浮层旧 id 全在（入口、浮层、关闭、两行、两格状态）',
      php.indexOf('id="btn-settings-notify"') >= 0
        && iOpen >= 0 && iClose > iOpen
        && php.indexOf('id="btn-notify-bar"') > iOpen
        && php.indexOf('id="btn-notify-lock"') > iOpen
        && php.indexOf('id="notify-bar-state"') > iOpen
        && php.indexOf('id="notify-lock-state"') > iOpen);
    pass('通知岛宿主在浮层里面，不挂页面根节点',
      iHost > iOpen && iHost < php.indexOf('</div>', php.indexOf('profile-overlay-body', iOpen))
        && nHost.indexOf('document.body') < 0
        && nHost.indexOf("HOST_ID = 'notify-vue-host'") >= 0
        && nHost.indexOf('overlay.contains(el)') >= 0);
    pass('通知岛默认 vue，挂不上留旧页，不进首包口径',
      nHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
        && nHost.indexOf("var FLAG_KEY = 'tenonrail-vue-notify'") >= 0
        && nHost.indexOf('不进首包清单') >= 0);
    pass('通知岛不占用老状态 id，点击去点旧钮，岛内不调原生设置',
      nIsland.indexOf('notify-bar-state') < 0
        && nIsland.indexOf('notify-lock-state') < 0
        && nIsland.indexOf('notify-vue-bar-state') >= 0
        && nIsland.indexOf('openNotificationSettings') < 0
        && nBridge.indexOf("getElementById(id)") >= 0
        && /ALLOW = \{ jumpBar: true, jumpLock: true \}/.test(nBridge)
        && notifyJs.indexOf('ensureNotifyVue') >= 0
        && notifyJs.indexOf('pushVueNotify') >= 0);
  }

  /* 2026-11-13 第 12 刀：谁可以给我发私信。旧 id 全留；岛自己的状态格；不接法律 iframe。 */
  {
    const php = read('content/partials/profile-overlays/contact-privacy.php');
    const settingsPhp = read('content/partials/profile-overlays/settings.php');
    const privacyJs = read('content/js/tenonrailProfilePrivacy.js');
    const pHost = read('content/js/vue-islands/privacy-host.js');
    const pBridge = read('content/js/vue-islands/privacy-bridge.js');
    const pIsland = read('content/js/vue-islands/privacy-island.js');
    const iOpen = php.indexOf('id="profile-privacy-overlay"');
    const iHost = php.indexOf('id="privacy-vue-host"');
    const iDm = php.indexOf('id="profile-dm-allow-overlay"');
    pass('隐私浮层旧 id 全在（入口、浮层、关闭、私信行、状态、第二层两钮两勾）',
      settingsPhp.indexOf('id="btn-settings-privacy"') >= 0
        && iOpen >= 0 && php.indexOf('id="profile-privacy-close"') > iOpen
        && php.indexOf('id="btn-dm-allow"') > iOpen
        && php.indexOf('id="dm-allow-state"') > iOpen
        && iDm > iOpen
        && php.indexOf('id="btn-dm-allow-all"') > iDm
        && php.indexOf('id="btn-dm-allow-system"') > iDm
        && php.indexOf('id="dm-check-all"') > iDm
        && php.indexOf('id="dm-check-system"') > iDm);
    pass('隐私岛宿主在隐私浮层里面，不挂页面根节点',
      iHost > iOpen && iHost < iDm
        && pHost.indexOf('document.body') < 0
        && pHost.indexOf("HOST_ID = 'privacy-vue-host'") >= 0
        && pHost.indexOf('overlay.contains(el)') >= 0);
    pass('隐私岛默认 vue，挂不上留旧页，不进首包口径',
      pHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
        && pHost.indexOf("var FLAG_KEY = 'tenonrail-vue-privacy'") >= 0
        && pHost.indexOf('不进首包清单') >= 0);
    pass('隐私岛只投影私信行，不占用老状态 id，不接法律浮层，不自取资料',
      pIsland.indexOf('privacy-vue-dm-state') >= 0
        && pIsland.indexOf('dm-allow-state') < 0
        && pIsland.indexOf('profile-legal') < 0
        && pIsland.indexOf('get-profile.php') < 0
        && pIsland.indexOf('update-privacy.php') < 0
        && pBridge.indexOf("getElementById('btn-dm-allow')") >= 0
        && /ALLOW = \{ openDm: true \}/.test(pBridge)
        && pBridge.indexOf('btn-dm-allow-all') < 0
        && privacyJs.indexOf('ensurePrivacyVue') >= 0
        && privacyJs.indexOf('pushVueDm') >= 0
        && privacyJs.indexOf("openLegalDoc('隐私政策'") >= 0);
  }

  /* 2026-11-13 第 13 刀：播放设置。只投影进度行；喜欢钮不画给所有人；不改状态机。 */
  {
    const php = read('content/profile-playback-panel.php');
    const row = read('content/profile-progress-keep-row.php');
    const pick = read('content/profile-progress-keep-pick.php');
    const keepJs = read('content/js/tenonrailProgressKeep.js');
    const likesJs = read('content/js/profilePlaybackLikes.js');
    const bHost = read('content/js/vue-islands/playback-host.js');
    const bBridge = read('content/js/vue-islands/playback-bridge.js');
    const bIsland = read('content/js/vue-islands/playback-island.js');
    const iOpen = php.indexOf('id="profile-playback-overlay"');
    const iHost = php.indexOf('id="playback-vue-host"');
    pass('播放设置旧 id 全在（浮层、关闭、喜欢、进度行、状态、五颗选项）',
      iOpen >= 0 && php.indexOf('id="profile-playback-close"') > iOpen
        && php.indexOf('id="btn-settings-likes"') > iOpen
        && row.indexOf('id="progress-keep-row"') >= 0
        && row.indexOf('id="progress-keep-state"') >= 0
        && pick.indexOf('id="profile-progress-keep-overlay"') >= 0
        && /data-keep="0"/.test(pick) && /data-keep="1"/.test(pick)
        && /data-keep="7"/.test(pick) && /data-keep="30"/.test(pick)
        && /data-keep="forever"/.test(pick));
    pass('播放设置宿主在播放浮层里面，进度行仍可被 ensureRow 找到',
      iHost > iOpen && php.indexOf('id="progress-keep-row"') < 0
        && row.indexOf('id="progress-keep-row"') >= 0
        && keepJs.indexOf("row.id = 'progress-keep-row'") >= 0
        && bHost.indexOf('document.body') < 0
        && bHost.indexOf("HOST_ID = 'playback-vue-host'") >= 0
        && bHost.indexOf('overlay.contains(el)') >= 0);
    pass('播放设置岛默认 vue，挂不上留旧页，不进首包口径',
      bHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
        && bHost.indexOf("var FLAG_KEY = 'tenonrail-vue-playback'") >= 0
        && bHost.indexOf('不进首包清单') >= 0);
    pass('播放设置岛只投影进度行，不画喜欢、不占用老状态 id、不改状态机',
      bIsland.indexOf('playback-vue-keep-state') >= 0
        && bIsland.indexOf('progress-keep-state') < 0
        && bIsland.indexOf('btn-settings-likes') < 0
        && bIsland.indexOf('我的喜欢') < 0
        && bIsland.indexOf('playerCore') < 0
        && bIsland.indexOf('_nativePlaying') < 0
        && /ALLOW = \{ openKeep: true \}/.test(bBridge)
        && bBridge.indexOf("getElementById('progress-keep-row')") >= 0
        && keepJs.indexOf('ensurePlaybackVue') >= 0
        && keepJs.indexOf('pushVueKeep') >= 0
        && /btn\.hidden = !likesStaff\(\)/.test(likesJs));
  }

  /* 2026-11-13 第 14 刀第一张：播放历史。旧 ul 留下；岛自己的列表；不补客人钮。 */
  {
    const php = read('content/partials/profile-overlays/works.php');
    const panel = read('content/partials/panel-profile.php');
    const appJs = read('content/js/content-app.js');
    const uw = read('content/js/tenonrailUserWorks.js');
    const hHost = read('content/js/vue-islands/history-host.js');
    const hBridge = read('content/js/vue-islands/history-bridge.js');
    const hIsland = read('content/js/vue-islands/history-island.js');
    const iOpen = php.indexOf('id="profile-history-overlay"');
    const iHost = php.indexOf('id="history-vue-host"');
    const iFav = php.indexOf('id="profile-favorites-overlay"');
    pass('播放历史旧 id 全在（入口、浮层、关闭、提示、列表）',
      panel.indexOf('id="btn-profile-history"') >= 0
        && iOpen >= 0 && php.indexOf('id="profile-history-close"') > iOpen
        && php.indexOf('id="profile-history-hint"') > iOpen
        && php.indexOf('id="profile-history-list"') > iOpen
        && php.indexOf('暂无播放记录') < 0);
    pass('播放历史宿主在浮层里面，不补客人入口，不并迷你队列',
      iHost > iOpen && iHost < iFav
        && panel.indexOf('btn-profile-history-guest') < 0
        && php.indexOf('btn-profile-history-guest') < 0
        && appJs.indexOf("getElementById('btn-profile-history-guest')") >= 0
        && hHost.indexOf('document.body') < 0
        && hHost.indexOf('overlay.contains(el)') >= 0
        && hIsland.indexOf('mini-queue') < 0);
    pass('播放历史岛默认 vue，挂不上留旧页，不进首包口径',
      hHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
        && hHost.indexOf("var FLAG_KEY = 'tenonrail-vue-history'") >= 0
        && hHost.indexOf('不进首包清单') >= 0);
    pass('播放历史岛不占用老列表 id，点击点旧行，仍走 refreshHistoryPanel 清空',
      hIsland.indexOf('history-vue-list') >= 0
        && hIsland.indexOf('profile-history-list') < 0
        && hIsland.indexOf('is-vip') < 0
        && /ALLOW = \{ play: true \}/.test(hBridge)
        && hBridge.indexOf("getElementById('profile-history-list')") >= 0
        && uw.indexOf("emptyText: '暂无播放记录'") >= 0
        && uw.indexOf('ensureHistoryVue') >= 0
        && uw.indexOf('pushVueHistory') >= 0
        && uw.indexOf('refreshFavoritesPanel') >= 0);
  }

  /* 2026-11-13 第 14 刀第二张：我的收藏。旧 ul 留下；未登录仍 toast；取消走旧钮。 */
  {
    const php = read('content/partials/profile-overlays/works.php');
    const panel = read('content/partials/panel-profile.php');
    const appJs = read('content/js/content-app.js');
    const uw = read('content/js/tenonrailUserWorks.js');
    const fHost = read('content/js/vue-islands/favorites-host.js');
    const fBridge = read('content/js/vue-islands/favorites-bridge.js');
    const fIsland = read('content/js/vue-islands/favorites-island.js');
    const iOpen = php.indexOf('id="profile-favorites-overlay"');
    const iHost = php.indexOf('id="favorites-vue-host"');
    const iRead = php.indexOf('id="profile-my-read-overlay"');
    /* 2026-11-22 主人口径：岛只给 App，网页回旧实现——收藏老 DOM（hint/list）已恢复，网页照旧画列表。
       原 B-12「老 DOM 已删」断言翻回为「入口/浮层/关闭/host/hint/list 都在」。 */
    pass('收藏老 DOM 恢复（网页走旧列表）：入口、浮层、关闭、host、hint、list 都在',
      panel.indexOf('id="btn-profile-favorites"') >= 0
        && iOpen >= 0 && php.indexOf('id="profile-favorites-close"') > iOpen
        && iHost > iOpen
        && php.indexOf('id="profile-favorites-hint"') > iOpen
        && php.indexOf('id="profile-favorites-list"') > iOpen);
    pass('收藏未登录仍 toast 请先登录，不揭开浮层',
      /btnProfileFavorites[\s\S]{0,280}toast\('请先登录'\)/.test(appJs)
        && /btnProfileFavorites[\s\S]{0,420}openProfileOverlay\('profile-favorites-overlay'\)/.test(appJs)
        && fIsland.indexOf('openProfileOverlay') < 0
        && fIsland.indexOf("toast('请先登录')") < 0
        && fIsland.indexOf('openLogin') < 0
        && fBridge.indexOf('openProfileOverlay') < 0);
    pass('收藏宿主在浮层里面，默认 vue，不进首包口径',
      iHost > iOpen && iHost < iRead
        && fHost.indexOf('document.body') < 0
        && fHost.indexOf('overlay.contains(el)') >= 0
        && fHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
        && fHost.indexOf("var FLAG_KEY = 'tenonrail-vue-favorites'") >= 0
        && fHost.indexOf('不进首包清单') >= 0);
    pass('收藏岛不占老 id、桥不读老 DOM、动作走 push',
      fIsland.indexOf('favorites-vue-list') >= 0
        && fIsland.indexOf('profile-favorites-list') < 0
        && fIsland.indexOf('is-vip') < 0
        && fIsland.indexOf('toggleFavorite') < 0
        && /ALLOW = \{ play: true, remove: true \}/.test(fBridge)
        && fBridge.indexOf("getElementById('profile-favorites-list')") < 0
        && !/rowBtn\(/.test(fBridge)
        && uw.indexOf("emptyText: '请先登录查看收藏'") >= 0
        && uw.indexOf("emptyText: '暂无收藏，播放页可点 ♡ 收藏'") >= 0
        && uw.indexOf('ensureFavoritesVue') >= 0
        && uw.indexOf('pushVueFavorites') >= 0);
  }

  /* 2026-11-13 第 14 刀第三张：我的听单。旧两份 ul 留下；岛自己的列表；不接详情。 */
  {
    const php = read('content/partials/panel-library.php');
    const panel = read('content/partials/panel-profile.php');
    const lib = read('content/js/tenonrailLibrary.js');
    const lHost = read('content/js/vue-islands/library-host.js');
    const lBridge = read('content/js/vue-islands/library-bridge.js');
    const lIsland = read('content/js/vue-islands/library-island.js');
    const iPanel = php.indexOf('id="panel-library"');
    const iHost = php.indexOf('id="library-vue-host"');
    const iStatus = php.indexOf('id="library-status"');
    pass('听单旧 id 全在（入口、面板、关闭、新建、状态、两份列表）',
      panel.indexOf('id="btn-profile-library"') >= 0
        && iPanel >= 0 && php.indexOf('id="btn-library-close"') > iPanel
        && php.indexOf('id="btn-library-new"') > iPanel
        && php.indexOf('id="library-status"') > iPanel
        && php.indexOf('id="library-created"') > iPanel
        && php.indexOf('id="library-favorited"') > iPanel);
    pass('听单宿主在面板里面，不挂页面根，默认 vue，不进首包口径',
      iHost > iPanel && iHost < iStatus
        && lHost.indexOf('document.body') < 0
        && lHost.indexOf('panel.contains(el)') >= 0
        && lHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
        && lHost.indexOf("var FLAG_KEY = 'tenonrail-vue-library'") >= 0
        && lHost.indexOf('不进首包清单') >= 0);
    pass('听单岛不占用老列表 id，点击点旧卡，不打开详情',
      lIsland.indexOf('library-vue-mine') >= 0
        && lIsland.indexOf('library-vue-saved') >= 0
        && lIsland.indexOf("getElementById('library-created')") < 0
        && lIsland.indexOf("getElementById('library-favorited')") < 0
        && lIsland.indexOf('openPlaylist') < 0
        && lIsland.indexOf('playlist-tracks') < 0
        && lIsland.indexOf('is-vip') < 0
        && /ALLOW = \{ openCreated: true, openFav: true, create: true \}/.test(lBridge)
        && lBridge.indexOf("getElementById('library-created')") >= 0
        && lBridge.indexOf("getElementById('btn-library-new')") >= 0
        && lib.indexOf("status.textContent = '登录后查看听单'") >= 0
        && lib.indexOf('暂无自建听单') >= 0
        && lib.indexOf('暂无收藏听单') >= 0
        && lib.indexOf('ensureLibraryVue') >= 0
        && lib.indexOf('pushVueLibrary') >= 0);
  }

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/profile', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
