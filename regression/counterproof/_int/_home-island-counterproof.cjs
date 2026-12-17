#!/usr/bin/env node
'use strict';
/**
 * 「首页推荐岛」的反证（2026-11-12 第 4 座岛）
 *   node docs/wip/_int/_home-island-counterproof.cjs
 *
 * 反的是什么：
 *   1. 岛把整块页面都接管 —— 于是 #home-work-grid 在文档里出现两份，getElementById 拿到隐藏那份，
 *      老 JS 往空气里画，页面看着是空的；
 *   2. 用 v-if / v-show 代替 CSS 隐藏 —— 下拉槽 #home-ptr-slot 被拿掉，
 *      手册 §3.9 明令禁止（节点可能被旧手势或以后的下拉依赖）；
 *   3. 岛接管后把「前两格预签」丢了 —— 首页第一格点按从「立刻出声」退回「等取流」；
 *   4. 岛挂载失败不降级 —— 白屏或半截页面，而不是原样回到老路径；
 *   5. 产物把 Vue 又打回去 —— 单岛 70KB，共享运行时白做。
 *
 * 关键：这不是源码断言集。A/B 两段在 jsdom 里真挂载、真点、真读 DOM。
 * 缺 jsdom 时直接判红（不跳过）——跳过的闸等于没有闸。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };
const DIST = path.join(ROOT, 'content', 'js', 'vue-islands', 'home-island.js');
const RUNTIME = path.join(ROOT, 'content', 'js', 'vue-islands', 'vue-runtime.js');

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 320) : '')); }
}

/* 老页面的最小骨架：只放这一刀必须保住的那几个节点 */
const HOME_HTML = `<!doctype html><html><body>
<div id="home-page-recommend">
  <div class="home-ptr-slot" id="home-ptr-slot" aria-hidden="true">
    <svg class="home-ptr-arc" id="home-ptr-arc" viewBox="0 0 48 48" width="28" height="28">
      <circle class="home-ptr-arc-stroke" cx="24" cy="24" r="14"></circle>
    </svg>
  </div>
  <div class="home-ptr-shift" id="home-ptr-shift">
    <div class="home-tingdan-rec" id="home-tingdan-rec" hidden>
      <h3 class="home-tingdan-rec-title">推荐听单</h3>
      <div class="home-tingdan-rec-scroller" id="home-tingdan-rec-scroller"></div>
    </div>
    <div class="home-guji-rec" id="home-guji-rec" hidden><div id="home-guji-rec-scroller"></div></div>
    <div class="home-author-rec" id="home-author-rec" hidden><div id="home-author-rec-scroller"></div></div>
    <div class="home-heji-rec" id="home-ticai-rec" hidden><div id="home-ticai-rec-scroller"></div></div>
    <div class="home-foryou" id="home-foryou" hidden><div id="home-foryou-scroller"></div></div>
    <div class="home-heji-rec" id="home-heji-rec" hidden><div id="home-heji-rec-scroller"></div></div>
    <div class="home-type-rec" id="home-type-rec" hidden><div id="home-type-rec-scroller"></div></div>
    <div class="home-page-loading" id="home-recommend-loading">
      <span class="home-loading-spinner" aria-hidden="true"></span><span>加载推荐作品…</span>
    </div>
    <div id="home-vue-host" hidden aria-hidden="true"></div>
    <div class="home-work-grid" id="home-work-grid"><button class="home-work-item" data-work-id="900">SSR 老卡</button></div>
    <button type="button" class="home-load-more" id="home-load-more" hidden>加载更多</button>
  </div>
</div>
</body></html>`;

function loadDom(urlOpt) {
  let JSDOM = null;
  try {
    JSDOM = require(path.join(ROOT, 'tools', 'vue-home', 'node_modules', 'jsdom')).JSDOM;
  } catch (e1) {
    try { JSDOM = require('jsdom').JSDOM; } catch (e2) { JSDOM = null; }
  }
  if (!JSDOM) {
    throw new Error('缺 jsdom：cd tools/vue-home && npm i -D jsdom（反证不跳过，缺就判红）');
  }
  const dom = new JSDOM(HOME_HTML, {
    runScripts: 'dangerously',
    url: urlOpt || 'https://songduke.test/your-project/content/',
  });
  /* 2026-11-22 岛只给 App：调度器 run/mount 前置 isApp()。反证在 jsdom 里模拟 App 端，
     让岛照常挂；网页端不挂的判据由 island-host 自己的自检/套件守。 */
  dom.window.SdyNativeConfig = { isNative: function () { return true; } };
  return dom;
}

function inject(win, file) {
  const el = win.document.createElement('script');
  el.textContent = fs.readFileSync(file, 'utf8');
  win.document.head.appendChild(el);
}

/* Vue 的 patch 是微任务：写完 state 立刻读 DOM，读到的是 patch 前的空容器。
   这不是产品 bug，是测试要等一拍。少这一拍，反证会把「还没画」误判成「画不出来」。 */
function tick() { return new Promise(function (r) { setTimeout(r, 10); }); }

async function main() {
  /* ---------- A. 产物形态 ---------- */
  const dist = read('content/js/vue-islands/home-island.js');
  const bytes = fs.statSync(DIST).size;
  ok('A1 产物没有把 Vue 打回去（不含 @vue/shared，走 external）',
    dist.indexOf('@vue/shared') < 0 && dist.indexOf('runtime-core') < 0);
  ok('A2 单岛 < 20KB（预算硬闸）', bytes < 20 * 1024, bytes + ' bytes');
  ok('A3 IIFE global 名是 SdyVueHome（与宿主 factory 对得上）',
    /var\s+SdyVueHome\s*=/.test(dist));

  /* ---------- B. jsdom 真挂载（走 host.open，真实入口） ---------- */
  const dom = loadDom();
  const win = dom.window;
  inject(win, RUNTIME);
  ok('B0 共享运行时在 jsdom 里就绪（window.Vue 存在）', !!win.Vue, typeof win.Vue);
  ok('B0a 共享运行时导出了 renderList（v-for 的编译产物；漏了它，渲染期 TypeError 而 mount 照样成功）',
    typeof win.Vue.renderList === 'function', typeof win.Vue.renderList);
  inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
  inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-bridge.js'));
  inject(win, DIST);
  ok('B0b 岛脚本就绪（window.SdyVueHome.mount 存在）',
    !!(win.SdyVueHome && typeof win.SdyVueHome.mount === 'function'));
  ok('B0c 桥就绪（window.SdyVueHomeBridge.forHome 存在）',
    !!(win.SdyVueHomeBridge && typeof win.SdyVueHomeBridge.forHome === 'function'));

  win.localStorage.setItem('tenonrail-vue-home', 'vue');
  inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-host.js'));
  const opened = await win.SdyVueHomeHost.open();
  ok('B1 host.open() 返回 true（宿主接管成功）', opened === true, opened);

  const bridge = win.SdyVueHomeBridge.forHome();
  ok('B1b 桥转 active（老 JS 靠它决定让不让位）', bridge.active() === true);

  const items = [
    { id: 1, title: '春江花月夜', cover_url: '', artist: '张若虚', duration_label: '3:20' },
    { id: 2, title: '滕王阁序', cover_url: 'https://cdn.example/x.jpg', rec_text: '王勃 · 古文' },
  ];
  bridge.setItems(items, { replace: true });
  await tick();
  const grid = win.document.getElementById('home-work-grid');
  ok('B1c 拿到的是岛渲染的 grid（挂载后 #home-work-grid 归岛）',
    !!grid && grid.querySelectorAll('.home-work-item').length === 2,
    grid ? grid.querySelectorAll('.home-work-item').length : 'no grid');
  const cards = grid.querySelectorAll('.home-work-item');
  ok('B2 渲染出 2 张卡片（v-for 真的跑通了）', cards.length === 2, cards.length);
  ok('B3 卡片结构与老渲染器一致（data-work-id / 封面 / 标题 / eq 图标）',
    cards[0] && cards[0].getAttribute('data-work-id') === '1'
    && !!cards[0].querySelector('.home-work-image')
    && cards[0].querySelector('.home-work-title').textContent.trim() === '春江花月夜'
    && !!cards[0].querySelector('.home-work-eq'),
    cards[0] ? cards[0].outerHTML.slice(0, 200) : 'no card');
  ok('B4 无封面时走渐变兜底（home-work-cover--grad 里是「诵」）',
    !!cards[0].querySelector('.home-work-cover--grad')
    && cards[0].querySelector('.home-work-cover--grad').textContent.trim() === '诵');
  ok('B5 描述优先用 rec_text，否则拼 artist/genre/duration',
    cards[0].querySelector('.home-work-desc').textContent.trim() === '张若虚 · 3:20'
    && cards[1].querySelector('.home-work-desc').textContent.trim() === '王勃 · 古文',
    JSON.stringify([cards[0].querySelector('.home-work-desc').textContent, cards[1].querySelector('.home-work-desc').textContent]));

  bridge.setItems([{ id: 3, title: '续页' }], { replace: false });
  await tick();
  ok('B6 续页是追加（去重仍归老 JS 管，岛不自作主张）',
    grid.querySelectorAll('.home-work-item').length === 3,
    grid.querySelectorAll('.home-work-item').length);

  bridge.setPlaying(2, true);
  await tick();
  const c2 = grid.querySelector('[data-work-id="2"]');
  ok('B7 播放态：is-playing 落在正在播的那张（由 Vue 按 state 算，不靠外部 toggle）',
    !!c2 && c2.className.indexOf('is-playing') >= 0, c2 && c2.className);
  bridge.setPlaying(2, false);
  await tick();
  ok('B8 停播后 is-playing 撤掉',
    grid.querySelector('[data-work-id="2"]').className.indexOf('is-playing') < 0);

  let played = null;
  bridge.setPlayHandler(function (item) { played = item; return true; });
  grid.querySelector('[data-work-id="3"]').click();
  ok('B9 点卡片走桥回宿主（岛不发请求、不跳路由）',
    !!played && String(played.id) === '3', played && played.id);

  bridge.setItems([], { replace: true, emptyCopy: '暂无带字幕的作品' });
  await tick();
  const empty = grid.querySelector('.home-empty-inline');
  ok('B10 空态文案由岛渲染（老路径的 paintEmpty 会 innerHTML 拆掉 Vue，必须让开）',
    !!empty && empty.textContent.trim() === '暂无带字幕的作品', empty && empty.textContent);

  /* ---------- C. §3.9 铁律 ---------- */
  const doc = win.document;
  ok('C1 接管后 #home-work-grid 在文档里只有一个（重复 id 会让老 JS 抓到隐藏那份）',
    doc.querySelectorAll('#home-work-grid').length === 1,
    doc.querySelectorAll('#home-work-grid').length);
  ok('C2 老 grid 被改名保留（不是删掉）：#home-work-grid-legacy 还在，SSR 卡还在里面',
    !!doc.getElementById('home-work-grid-legacy')
    && !!doc.getElementById('home-work-grid-legacy').querySelector('[data-work-id="900"]'));
  ok('C3 下拉槽 #home-ptr-slot 原样在 DOM（class 未改、SVG 未丢、aria-hidden 未动）',
    (function () {
      const s = doc.getElementById('home-ptr-slot');
      return !!s && s.className === 'home-ptr-slot' && !!s.querySelector('.home-ptr-arc')
        && s.getAttribute('aria-hidden') === 'true';
    })());
  ok('C4 加载圈节点仍在且仍归老 JS 控制（岛不渲染它，也没有第二份）',
    doc.querySelectorAll('#home-recommend-loading').length === 1
    && !!doc.querySelector('#home-recommend-loading .home-loading-spinner'));
  ok('C5 加载更多按钮仍只有一个（岛不接管它的文案，setLoadMoreText 照旧有效）',
    doc.querySelectorAll('#home-load-more').length === 1);
  const SLOTS = ['home-tingdan-rec', 'home-guji-rec', 'home-author-rec', 'home-ticai-rec', 'home-foryou', 'home-heji-rec', 'home-type-rec'];
  ok('C6 7 个横滑槽容器一个没少、hidden 状态没被岛碰过（这一刀不动它们）',
    SLOTS.filter(function (id) {
      var n = doc.getElementById(id);
      return n && n.hidden === true;
    }).length === 7,
    SLOTS.filter(function (id) { return !doc.getElementById(id); }).join(','));
  const appVue = read('tools/vue-home/src/App.vue');
  ok('C7 岛里没有拿 v-if 隐藏槽/槽容器（v-if 只用于卡片内的可选节点与空态）',
    !/v-if="visible\(/.test(appVue) && !/v-show=/.test(appVue));

  /* ---------- D. 让位与降级 ---------- */
  const applySrc = read('content/js/tenonrailHomeRecommendApply.js');
  ok('D1 applyOk 有 island 分支，且 island 时不清 innerHTML（那会清掉 vnode）',
    applySrc.indexOf('br.active') >= 0
    && applySrc.indexOf("if (gridEl && !island) gridEl.innerHTML = '';") >= 0);
  ok('D2 island 分支仍补「前两格预签」（丢了它，点按从立刻出声退回等取流）',
    /island\)[\s\S]{0,400}paintPrefetch/.test(applySrc));
  ok('D3 island 时空态交给 Vue（不走 paintEmpty 的 innerHTML）',
    /else if \(island\)[\s\S]{0,200}br\.setEmpty/.test(applySrc));
  const gridSrc = read('content/js/home/home-grid.js');
  ok('D4 播放高亮 island 时走桥并 return（两边各写一遍会「时有时无」）',
    /br\.setPlaying\(state\.playingWorkId, state\.playingActive\);[\s\S]{0,40}return;/.test(gridSrc));
  const hostSrc = read('content/js/vue-islands/home-host.js');
  /* 2026-11-12 主人裁决：默认打开。开关三档（URL > localStorage > 默认），
     默认值一旦写错，线上要么全走老路径（等于没落刀），要么全走新渲染（无法回退）。 */
  ok('D5 默认打开（DEFAULT_FLAG=vue），localStorage 可关回 legacy',
    /DEFAULT_FLAG = 'vue'/.test(hostSrc)
    && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(hostSrc)
    && /if \(flag\(\) === 'vue'\) open\(\);/.test(hostSrc));
  /* 2026-11-12 主人裁：开关只走「管理 → 开发者调试」面板，**不再给 URL 参数**。
     给过 ?vue-home=1/0，实际结果是没人去面板点、都去拼地址。这条改成禁形，
     以后再往 host 里塞 location.search 开关会当场红。 */
  ok('D5c 开关不走 URL（只读 localStorage，写入口只在调试面板）',
    !/location\.search/.test(hostSrc) && !/vue-home=/.test(hostSrc)
    && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(hostSrc));
  ok('D5b 岛脚本不在首包清单里（首包只放 5KB 的 host，bridge/island 按需注入）',
    read('content/version-lists/js-12-app-tail.php').indexOf('home-island.js') < 0
    && read('content/version-lists/js-12-app-tail.php').indexOf('home-host.js') >= 0);
  ok('D6 先给老 grid 改名再挂载（后改会认错节点），挂载失败必须把名字还回去',
    hostSrc.indexOf('var legacy = takeLegacyGrid();') > 0
    && hostSrc.indexOf('var legacy = takeLegacyGrid();') < hostSrc.indexOf('.mount({')
    && /if \(!app\) \{[\s\S]{0,220}legacyGridOn\(\);/.test(hostSrc));
  ok('D6b open() 幂等：已挂上就不再走「改名」那一趟（第二次会把岛自己改名藏起来）',
    /mounted\['home'\]/.test(hostSrc) && /return Promise\.resolve\(true\)/.test(hostSrc));
  const bridgeSrc = read('content/js/vue-islands/home-bridge.js');
  ok('D7 桥白名单只有 playWork 与 prefetchWork（不给岛任何别的入口）',
    /var ALLOW = \{ playWork: true, prefetchWork: true \};/.test(bridgeSrc));

  /* ---------- E. 失败降级真跑一次 ---------- */
  const dom2 = loadDom();
  const win2 = dom2.window;
  inject(win2, RUNTIME);
  /* 故意不加载岛脚本：模拟 404 或 语法错误 */
  inject(win2, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-host.js'));
  /* legacy 时不加载、不挂载、不碰老节点 —— 默认形态必须是「什么都没发生」 */
  ok('E0 flag=legacy 时 open() 直接 false，且不注入任何脚本',
    (await win2.SdyVueHomeHost.open()) === false
    && win2.document.querySelectorAll('script[src*="home-island"]').length === 0);
  win2.localStorage.setItem('tenonrail-vue-home', 'vue');
  const openedDegraded = await win2.SdyVueHomeHost.open();
  ok('E1 岛脚本拉不到（404/弱网）时 open() 返回 false，不抛错、不白屏',
    openedDegraded === false, openedDegraded);
  ok('E2 降级后老 grid 仍是 #home-work-grid（没被改名、没被藏）',
    !!win2.document.getElementById('home-work-grid')
    && !win2.document.getElementById('home-work-grid-legacy')
    && win2.document.getElementById('home-work-grid').hidden === false);

  /* ---------- F. 开关实测：只认 localStorage（面板就是写这个键） ---------- */
  const dom3 = loadDom();
  const win3 = dom3.window;
  inject(win3, RUNTIME);
  inject(win3, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
  inject(win3, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-bridge.js'));
  inject(win3, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-island.js'));
  win3.localStorage.setItem('tenonrail-vue-home', 'off');
  inject(win3, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-host.js'));
  const openedOff = await win3.SdyVueHomeHost.open();
  ok('F1 面板写 off ⇒ 不接管（open 直接 false，flag 读成 off）',
    openedOff === false && win3.SdyVueHomeHost.flag() === 'off',
    String(openedOff) + '/' + win3.SdyVueHomeHost.flag());
  ok('F2 off 时老 grid 原样、没有被岛接管（页面必须是原样，不是半截）',
    !!win3.document.getElementById('home-work-grid')
    && !win3.document.getElementById('home-work-grid-legacy')
    && win3.document.querySelectorAll('.home-work-item').length === 1);

  const dom4 = loadDom();
  const win4 = dom4.window;
  inject(win4, RUNTIME);
  inject(win4, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
  inject(win4, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-bridge.js'));
  inject(win4, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-island.js'));
  win4.localStorage.setItem('tenonrail-vue-home', 'vue');
  inject(win4, path.join(ROOT, 'content', 'js', 'vue-islands', 'home-host.js'));
  /* open() 是异步的（要按需注入脚本），挂载完成要走几个微任务 */
  await tick(50);
  ok('F3 面板写 vue ⇒ 接管（flag=vue 且老 grid 已让位）',
    win4.SdyVueHomeHost.flag() === 'vue'
    && !!win4.document.getElementById('home-work-grid-legacy'),
    win4.SdyVueHomeHost.flag());

  console.log('\n' + (bad ? '[FAIL] ' : '[OK] ') + total + ' 项，红 ' + bad);
  process.exit(bad ? 1 : 0);
}

main().catch(function (e) {
  console.log('[FAIL] 反证执行异常: ' + ((e && e.message) || e));
  process.exit(1);
});
