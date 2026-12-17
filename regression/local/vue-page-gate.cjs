'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// reads content/js/vue-islands/island-host.js
// reads content/js/tenonrailSocialMessage.js
// reads content/version-lists/js-12-app-tail.php
// reads content/js/tenonrailUserWorks.js
// reads content/js/vue-islands/favorites-bridge.js
/**
 * Vue 页写完之后的机器判定。
 * 绿 = 接线符合手册：一份运行时、走调度器、已接上的页默认开、关于测试岛仍关、新画面不进启动包、缺导出或超包体会红。
 * 不证明画面好看、滑页手感、真机上那一眼。那是最后的手测。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const root = path.join(__dirname, '..', '..');
  function read(rel) {
    return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
  }
  const dir = path.join(baseFor(root, 'content/js/vue-islands'), 'content', 'js', 'vue-islands');
  const hosts = fs.readdirSync(dir).filter(function (f) {
    return /-host\.js$/.test(f) && f !== 'island-host.js';
  });
  const islandHost = read('content/js/vue-islands/island-host.js');
  const message = read('content/js/tenonrailSocialMessage.js');
  const tail = read('content/version-lists/js-12-app-tail.php');

  pass('调度器在启动包，且排在运行时后面', (function () {
    const rt = tail.indexOf("'js/vue-islands/vue-runtime.js'");
    const host = tail.indexOf("'js/vue-islands/island-host.js'");
    return rt >= 0 && host > rt;
  })());
  pass('调度器提供 run，并挂到 Vue.tenonrailRun / Vue.tenonrailMessage / Vue.tenonrailNotify',
    /function run\(/.test(islandHost)
    && /tenonrailRun\s*=\s*run/.test(islandHost)
    && /tenonrailMessage\s*=\s*tenonrailMessage/.test(islandHost)
    && /tenonrailNotify\s*=\s*tenonrailNotify/.test(islandHost)
    && /tenonrailWatchBlank\s*=\s*tenonrailWatchBlank/.test(islandHost)
    && /global\.SdyIslandHost\s*=/.test(islandHost));
  /* 2026-11-22 主人口径：Vue 岛只给 App。调度器 run/mount 前置 isNative，网页浏览器一律不挂、旧页面留着。 */
  pass('调度器只给 App 挂岛：run/mount 前置 isApp（网页维持原样）',
    /function isApp\(\)/.test(islandHost)
    && /SdyNativeConfig\.isNative/.test(islandHost)
    && /if \(!isApp\(\)\) return Promise\.resolve\(false\);/.test(islandHost)
    && /if \(!isApp\(\)\) return null;/.test(islandHost));

  const viewNames = [
    'player-progress-view.js', 'player-playlist-view.js', 'player-comment-view.js',
    'player-cover-view.js', 'player-title-view.js', 'player-duration-view.js',
    'player-loop-view.js', 'player-transport-view.js', 'player-mini-view.js',
    'player-act-view.js'
  ];
  pass('调度器文件不点名播放页小块', viewNames.every(function (n) {
    return islandHost.indexOf(n) < 0;
  }));

  const map = JSON.parse(read('regression/domains/path-map.json'));
  function domainOf(file) {
    const rel = 'content/js/vue-islands/' + file;
    let prefix = '';
    let exact = '';
    (map.domains || []).forEach(function (d) {
      (d.paths || []).forEach(function (p) {
        const norm = String(p).replace(/\\/g, '/');
        if (norm === rel) exact = d.id;
        else if (norm.charAt(norm.length - 1) === '/' && rel.indexOf(norm) === 0 && !prefix) prefix = d.id;
      });
    });
    return exact || prefix;
  }
  const keepRead = { 'home-host.js': 1, 'discover-host.js': 1 };
  const stayOff = { 'about-host.js': 1 };
  /* 本刀标改：content/js/vue-islands/home-host.js DEFAULT_FLAG = 'vue' */
  /* 本刀标改：content/js/vue-islands/discover-host.js DEFAULT_FLAG = 'vue' */
  /* 本刀标改：content/player-shell/tenonrailPlayerSyncUi.js function vueFlagOn */
  /* 本刀标改：regression/local/vue-page-gate.cjs stayOff only about */

  hosts.forEach(function (file) {
    const src = read('content/js/vue-islands/' + file);
    const domain = domainOf(file);
    const frozenOff = stayOff[file];
    pass(file + (frozenOff ? ' 自注册且默认关' : ' 自注册且默认开'),
      /TENONRAIL_VUE_ISLANDS/.test(src)
      && /tenonrail-vue-/.test(src)
      && (frozenOff
        ? /defaultOn:\s*false/.test(src) && !/defaultOn:\s*true/.test(src)
        : /defaultOn:\s*true/.test(src) && !/defaultOn:\s*false/.test(src)));
    pass(file + ' 不再自己插脚本', src.indexOf("createElement('script')") < 0
      && src.indexOf('createElement("script")') < 0);
    if (keepRead[file]) {
      pass(file + ' 仍走调度器（原有跨域读保留）',
        /SdyIslandHost/.test(src) && /\.run\(/.test(src));
    } else if (domain && domain !== 'profile') {
      pass(file + ' 域是 ' + domain + '，走 Vue.tenonrailRun，不读 SdyIslandHost',
        /tenonrailRun/.test(src) && src.indexOf('global.SdyIslandHost') < 0 && src.indexOf('window.SdyIslandHost') < 0);
    } else {
      pass(file + ' 走 SdyIslandHost.run', /SdyIslandHost\.run\(/.test(src) || /global\.SdyIslandHost\.run\(/.test(src));
    }
  });

  pass('消息滑页的状态块交给调度器，本文件不再 createApp',
    /Vue\.tenonrailMessage\(/.test(message) && message.indexOf('createApp') < 0
    && /easeOutCubic/.test(message));
  /* 首包留驻：点进该页之前就要发生的行为。加一条必须同时改技术手册那张表。
     不准借这个数组把新文件塞进 12 张清单。 */
  const stayPacked = [
    { file: 'js/tenonrailSocialMessage.js', list: 'content/version-lists/js-03-app-shell.php', marker: 'easeOutCubic' }
  ];
  stayPacked.forEach(function (row) {
    const packed = read(row.list);
    const body = read('content/' + row.file);
    pass('首包留驻仍在原清单且调度器不按需拉：' + row.file,
      packed.indexOf("'" + row.file + "'") >= 0
      && body.indexOf(row.marker) >= 0
      && islandHost.indexOf(row.file) < 0);
  });
  const account = read('content/js/tenonrailProfileAccount.js');
  const homeBridge = read('content/js/vue-islands/home-bridge.js');
  const homeIsland = read('content/js/vue-islands/home-island.js');
  const homeApply = read('content/js/tenonrailHomeRecommendApply.js');
  pass('首页格子按下预取仍在，按住重绘后认按下的那一首',
    /prefetchWork: true/.test(homeBridge)
    && /setPrefetchHandler/.test(homeApply)
    && homeIsland.indexOf('onPointerdown') >= 0
    && homeIsland.indexOf('prefetchWork') >= 0
    && homeIsland.indexOf('1500') >= 0
    && /12/.test(homeIsland));
  pass('全站短提示交给调度器，账号文件不再 createApp',
    /tenonrailNotify/.test(account) && account.indexOf('createApp') < 0);

  /* 急救名单是手写的，因为 ?vue=0 发生时多数 host 还没自注册。
     这里只核对：每个 host 末尾登记的键，都必须出现在那份手写名单里。 */
  function registeredKey(src) {
    const at = src.lastIndexOf('TENONRAIL_VUE_ISLANDS');
    if (at < 0) return '';
    const tail = src.slice(at);
    const literal = tail.match(/var key = '(tenonrail-vue-[^']+)'/);
    if (literal) return literal[1];
    const alias = tail.match(/var key = (FLAG_KEY|FLAG)\b/);
    if (!alias) return '';
    const decl = src.match(new RegExp('var ' + alias[1] + " = '(tenonrail-vue-[^']+)'"));
    return decl ? decl[1] : '';
  }
  const rescueBlock = islandHost.match(/\['tenonrail-vue-about'[\s\S]*?'tenonrail-vue-mini'\]/);
  const rescueKeys = {};
  if (rescueBlock) {
    (rescueBlock[0].match(/'tenonrail-vue-[^']+'/g) || []).forEach(function (q) {
      rescueKeys[q.slice(1, -1)] = 1;
    });
  }
  const missingRescue = [];
  hosts.forEach(function (file) {
    const key = registeredKey(read('content/js/vue-islands/' + file));
    if (!key || !rescueKeys[key]) missingRescue.push(file + (key ? ' ' + key : ' 没有自注册键'));
  });
  pass('自注册的键都在急救名单里' + (missingRescue.length ? '：' + missingRescue.join('，') : ''),
    !!rescueBlock && missingRescue.length === 0);

  const allowed = {
    'js/vue-islands/vue-runtime.js': 1,
    'js/vue-islands/island-host.js': 1,
    'js/vue-islands/about-host.js': 1,
    'js/vue-islands/contact-host.js': 1,
    'js/vue-islands/settings-main-host.js': 1,
    'js/vue-islands/home-host.js': 1,
    'js/vue-islands/discover-host.js': 1
  };
  const lists = fs.readdirSync(path.join(baseFor(root, 'content/version-lists'), 'content', 'version-lists')).filter(function (f) {
    return /^js-\d+.+\.php$/.test(f);
  });
  const stray = [];
  lists.forEach(function (list) {
    const src = read('content/version-lists/' + list);
    (src.match(/'js\/vue-islands\/[^']+'/g) || []).forEach(function (q) {
      const rel = q.slice(1, -1);
      if (!allowed[rel]) stray.push(list + ' → ' + rel);
    });
  });
  pass('启动包里的 Vue 只有运行时、调度器和五个宿主', stray.length === 0);

  const budget = spawnSync(process.execPath, ['scripts/tenonrail-vue-island-budget.cjs'], {
    cwd: root,
    encoding: 'utf8'
  });
  pass('包体与导出面（vue-budget）', budget.status === 0);

  /* 联系我们：老卡与岛都是「联系我们」的完整实现，同屏那一眼是用户直接看见的缺陷。
     这里锁 DOM 契约与桥白名单，不锁文案；老卡留着回退，不许删（§4.2-629 清单口径同源）。
     老卡的定位不用新 id，用「紧接宿主」这条结构关系：php 里一旦有人在宿主后面插节点，本条立刻红。 */
  const contactPhp = read('content/partials/profile-overlays/contact-privacy.php');
  const contactHost = read('content/js/vue-islands/contact-host.js');
  const contactBridge = read('content/js/vue-islands/contact-bridge.js');
  pass('联系我们老卡紧接宿主（收的是它，不误收别的卡）',
    /id="contact-vue-host" hidden><\/div>\s*<div class="tenonrail-settings-card">/.test(contactPhp));
  pass('岛挂上就藏紧随宿主的老卡、关层或挂失败就放回（两份不会同屏）',
    /function showOld\(on\)/.test(contactHost)
    && /nextElementSibling/.test(contactHost)
    && /el\.hidden = false;\s*showOld\(false\);/.test(contactHost)
    && /function close\(\)[\s\S]*?showOld\(true\);/.test(contactHost));

  /* 桥白名单不许漏岛在调的动作：从 App.vue 现抽调用名单，与 ALLOW 键做集合包含判定。
     这样岛将来多调一个动作而白名单没跟，必红；反过来白名单多留一个也由下面 invoked.length 兜住不出来的空集。 */
  const appVue = read('tools/vue-contact/src/App.vue');
  const allowBlock = contactBridge.match(/var ALLOW = \{([^}]*)\};/);
  const allowNames = allowBlock
    ? (allowBlock[1].match(/([A-Za-z]+)\s*:\s*true/g) || []).map(function (s) { return s.split(':')[0].trim(); })
    : [];
  const invoked = [];
  const callRe = /invoke\('([A-Za-z]+)'/g;
  let call = callRe.exec(appVue);
  while (call) {
    if (invoked.indexOf(call[1]) < 0) invoked.push(call[1]);
    call = callRe.exec(appVue);
  }
  const missingAllow = invoked.filter(function (n) { return allowNames.indexOf(n) < 0; });
  pass('联系我们桥白名单覆盖岛调用的每个动作（copyText 在内）',
    allowNames.indexOf('copyText') >= 0 && invoked.length >= 3 && missingAllow.length === 0);

  /* B-10：收藏岛的动作走业务一份。B-12 签收后（主人点名收藏页，2026-11-17）收藏老 DOM 与
     行按钮兜底已删，动作只剩 push 来的一条路；本段断言随老实现翻面，见下。
     桥**不许**反读业务单例：业务文件已读 host 与 bridge，桥再反读就成环，sccNodes 会顶破 207 硬锚。 */
  const favWorks = read('content/js/tenonrailUserWorks.js');
  const favBridge = read('content/js/vue-islands/favorites-bridge.js');
  const invokeAt = favBridge.indexOf('invoke: function');
  const invokeEnd = favBridge.indexOf('\n      },', invokeAt);
  const bridgeInvoke = invokeAt >= 0 && invokeEnd > invokeAt
    ? favBridge.slice(invokeAt, invokeEnd)
    : '';
  /* 2026-11-22 岛只给 App：收藏老 DOM 已恢复（网页走旧列表），但桥不读老 DOM——
     rowBtn/btn.click() 兜底保持移除，动作只走 push 来的那一份（网页端桥不挂；App 端 setActions 必已就绪）。 */
  const actsAt = bridgeInvoke.indexOf('if (!acts) return false;');
  const clickAt = bridgeInvoke.indexOf('btn.click()');
  pass('收藏桥只走 push 来的动作一份（老 DOM 兜底已随 B-12 删除）',
    !!bridgeInvoke
    && actsAt >= 0
    && /acts\.removeAt/.test(bridgeInvoke)
    && /acts\.playAt/.test(bridgeInvoke)
    && clickAt < 0
    && !/rowBtn\(/.test(favBridge));
  pass('桥不反读业务单例（读了就成环，sccNodes 硬锚 207 顶破）',
    favBridge.indexOf('TenonRailUserWorks') < 0
    && /setActions: function \(a\)/.test(favBridge)
    && /hasActions: function \(\)/.test(favBridge));
  pass('业务侧把动作一份推给桥（老页回调与桥同一实现）',
    /bridge\.setActions\(\{ removeAt: favoritesRemoveAt, playAt: favoritesPlayAt \}\)/.test(favWorks));
  const favAtAt = favWorks.indexOf('function favAt(');
  const favAtEnd = favWorks.indexOf('\n    }', favAtAt);
  const favAtBody = favAtAt >= 0 && favAtEnd > favAtAt ? favWorks.slice(favAtAt, favAtEnd) : '';
  /* 2026-11-22 主人口径：岛只给 App，网页回旧实现——收藏的 refreshFavoritesPanel 绘制支已恢复，
     网页照旧画 #profile-favorites-list；App 端岛挂上时由 favorites-host.showOld 藏老节点。
     取消动作仍然只有一份：老列表 onRemove 与岛 push 来的两条路都落 favoritesRemoveAt。 */
  const favPanelAt = favWorks.indexOf('function refreshFavoritesPanel(');
  const favPanelEnd = favWorks.indexOf('\n    }', favPanelAt);
  const favPanelBody = favPanelAt >= 0 && favPanelEnd > favPanelAt ? favWorks.slice(favPanelAt, favPanelEnd) : '';
  pass('收藏取消只有一份实现：老列表 onRemove 与岛都落 favoritesRemoveAt',
    (favWorks.match(/function favoritesRemoveAt\(/g) || []).length === 1
    && /setActions\(\{ removeAt: favoritesRemoveAt, playAt: favoritesPlayAt \}\)/.test(favWorks)
    && /acts\.removeAt/.test(favBridge)
    && !!favPanelBody
    && favPanelBody.indexOf('renderWorkRows') >= 0
    && favPanelBody.indexOf('favoritesRemoveAt') >= 0
    && !/toggleFavorite\(item\.id/.test(favPanelBody));
  pass('桥的 idx 与面板渲染序同源（取 paint 快照，不重读本机列表）',
    /var favView = \{ items: \[\], ctx: null \};/.test(favWorks)
    && /favView\.items = items \|\| \[\];/.test(favWorks)
    && /favView\.ctx = ctx \|\| \{\};/.test(favWorks)
    && /var it = \(favView\.items \|\| \[\]\)\[n\];/.test(favWorks)
    && !!favAtBody
    && favAtBody.indexOf('readJsonList') < 0);
  pass('收藏桥白名单仍是 play/remove 两条，没借这刀扩面',
    /var ALLOW = \{ play: true, remove: true \};/.test(favBridge));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'vue-page-gate', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (x) { console.log(x); });
  process.exit(r.ok ? 0 : 1);
}
