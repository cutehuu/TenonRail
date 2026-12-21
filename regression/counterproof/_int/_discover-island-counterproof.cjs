#!/usr/bin/env node
'use strict';
/**
 * 「发现榜岛」的反证（2026-11-12 第 5 座岛）
 *   node docs/wip/_int/_discover-island-counterproof.cjs
 *
 * 反的是什么：
 *   1. 岛自己搞一套滑动状态 —— 老 JS 的 index 来自 tab 点击与手势位移，岛的 index 只能来自自己，
 *      两边任何一次不同步就是「切榜后停在两个榜之间」。Grok 那版正是自己渲染 tabs 并自存 current。
 *   2. 岛动了 track 的 translate3d —— 平移一旦有两处写，第二次就互相覆盖。
 *   3. 岛渲染的页数 ≠ tab 数 —— 少一页就少 100% 宽度，越往后越偏。
 *   4. 岛拆了骨架（tabs/pager/feed/广场）—— §3.9 明令：骨架靠 CSS 隐藏，不许删节点。
 *   5. 岛接管后把「按下即预取」丢了 —— 作品榜点按从「立刻出声」退回「等取流」。
 *   6. 岛挂载失败把 track 弄成空白 —— 挂到既有容器时可见性必须归老页面。
 *
 * 关键：不是源码断言集。B/C 两段在 jsdom 里真挂载、真点、真读 DOM 与 transform。
 * 缺 jsdom 时直接判红（不跳过）——跳过的闸等于没有闸。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };
const DIST = path.join(ROOT, 'content', 'js', 'vue-islands', 'discover-island.js');
const RUNTIME = path.join(ROOT, 'content', 'js', 'vue-islands', 'vue-runtime.js');

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 320) : '')); }
}
function tick(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* 老页面的最小骨架：tabs + pager > track > 8 个 page（空态文案与 PHP 逐字一致） */
const RANKS = [
  ['works', '热门榜', '还没有热门作品'],
  ['authors', '作者榜', '还没有热门作者'],
  ['likes', '点赞榜', '还没有点赞榜'],
  ['favs', '收藏榜', '还没有收藏榜'],
  ['genres', '体裁榜', '还没有热门体裁'],
  ['types', '类型榜', '还没有热门类型'],
  ['guji', '古籍榜', '还没有热门古籍'],
  ['heji', '合集榜', '还没有热门合集'],
];

const HOME_HTML = `<!doctype html><html><body>
<section id="panel-discover" class="panel">
  <div id="discover-browse" class="discover-browse">
    <section id="discover-rank" class="discover-block discover-rank" aria-label="排行榜">
      <div id="discover-rank-tabs" class="mini-queue-tabs" role="tablist" aria-label="排行榜">
${RANKS.map(function (r, i) {
  return '        <button type="button" class="mini-queue-tab' + (i === 0 ? ' is-active' : '') + '" data-rank="' + r[0] + '">' + r[1] + '</button>';
}).join('\n')}
      </div>
      <div id="discover-rank-pager" class="mini-queue-pager discover-rank-pager">
        <div id="discover-rank-track" class="mini-queue-track">
${RANKS.map(function (r) {
  return '          <div class="mini-queue-page" data-rank="' + r[0] + '"><p class="discover-empty">' + r[2] + '</p></div>';
}).join('\n')}
        </div>
      </div>
    </section>
    <section id="discover-feed-daily" class="discover-block" hidden><h3>新作</h3><div id="discover-feed-daily-scroller"></div></section>
    <section id="discover-feed-playlists" class="discover-block" hidden><h3>听单广场</h3><div id="discover-feed-playlists-scroller"></div></section>
    <section id="discover-feed-collections" class="discover-block" hidden><h3>精选合集</h3><div id="discover-feed-collections-scroller"></div></section>
    <section id="discover-square" class="discover-block" hidden><div id="discover-square-row"></div></section>
  </div>
  <div id="discover-list-wrap" hidden><h2 id="discover-list-title">精选诵读</h2><div id="discover-list"></div></div>
</section>
</body></html>`;

function loadDom() {
  let JSDOM = null;
  try {
    JSDOM = require(path.join(ROOT, 'tools', 'vue-home', 'node_modules', 'jsdom')).JSDOM;
  } catch (e1) {
    try { JSDOM = require('jsdom').JSDOM; } catch (e2) { JSDOM = null; }
  }
  if (!JSDOM) throw new Error('缺 jsdom：cd tools/vue-home && npm i -D jsdom（反证不跳过，缺就判红）');
  const dom = new JSDOM(HOME_HTML, {
    runScripts: 'dangerously',
    url: 'https://songduke.test/your-project/content/',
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
function injectSrc(win, src) {
  const el = win.document.createElement('script');
  el.textContent = src;
  win.document.head.appendChild(el);
}

async function main() {
  /* ---------- A. 产物形态 ---------- */
  const dist = read('content/js/vue-islands/discover-island.js');
  const bytes = fs.statSync(DIST).size;
  ok('A1 产物没有把 Vue 打回来（不含 @vue/shared，走 external）',
    dist.indexOf('@vue/shared') < 0 && dist.indexOf('runtime-core') < 0);
  ok('A2 单岛 < 20KB（预算硬闸）', bytes < 20 * 1024, bytes + ' bytes');
  ok('A3 IIFE global 名是 SdyVueDiscover（与宿主 factory 对得上）', /var\s+SdyVueDiscover\s*=/.test(dist));
  ok('A4 产物里不含 shadow DOM 与自造 tabs（Grok 版的两处致命偏差）',
    dist.indexOf('attachShadow') < 0 && dist.indexOf('mini-queue-tab') < 0 && dist.indexOf('discover-tab') < 0);

  /* ---------- B. jsdom 真挂载（走 host.open 真入口） ---------- */
  const dom = loadDom();
  const win = dom.window;
  inject(win, RUNTIME);
  ok('B0 共享运行时在 jsdom 里就绪（window.Vue 存在）', !!win.Vue, typeof win.Vue);
  ok('B0a 共享运行时导出了 renderList（v-for 的编译产物）',
    typeof win.Vue.renderList === 'function', typeof win.Vue.renderList);
  inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
  inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'discover-bridge.js'));
  inject(win, DIST);
  ok('B0b 岛脚本就绪（window.SdyVueDiscover.mount 存在）',
    !!(win.SdyVueDiscover && typeof win.SdyVueDiscover.mount === 'function'));
  ok('B0c 桥就绪（window.SdyVueDiscoverBridge.forDiscover 存在）',
    !!(win.SdyVueDiscoverBridge && typeof win.SdyVueDiscoverBridge.forDiscover === 'function'));

  win.localStorage.setItem('tenonrail-vue-discover', 'vue');
  inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'discover-host.js'));
  const opened = await win.SdyVueDiscoverHost.open();
  ok('B1 host.open() 返回 true（宿主接管成功）', opened === true, opened);

  const bridge = win.SdyVueDiscoverBridge.forDiscover();
  ok('B1b 桥转 active（老 JS 靠它决定让不让位）', bridge.active() === true);

  const track = win.document.getElementById('discover-rank-track');
  let pages = track.querySelectorAll('.mini-queue-page[data-rank]');
  ok('B2 八页齐全，且顺序与 tabs 的 data-rank 完全一致（页数错=平移错位）',
    pages.length === 8
    && Array.prototype.map.call(pages, function (n) { return n.getAttribute('data-rank'); }).join(',')
      === 'works,authors,likes,favs,genres,types,guji,heji',
    Array.prototype.map.call(pages, function (n) { return n.getAttribute('data-rank'); }).join(','));

  ok('B3 挂载后首屏空态仍在（SSR 文案被抄进岛，不闪一下空白）',
    pages[0].querySelector('.discover-empty')
    && pages[0].querySelector('.discover-empty').textContent.trim() === '还没有热门作品',
    pages[0].textContent.trim());

  /* 作品榜：3 行，含封面缺失兜底、VIP、序号、meta */
  const worksRows = [
    { key: 'w1', idx: 0, title: '1.春江花月夜', meta: '张若虚 · 唐诗', cover: '', topWork: '', isVip: false, raw: { id: 1, title: '春江花月夜' } },
    { key: 'w2', idx: 1, title: '2.滕王阁序', meta: '王勃', cover: 'https://cdn.example/a.jpg', topWork: '', isVip: true, raw: { id: 2, title: '滕王阁序' } },
    { key: 'w3', idx: 3, title: '3.岳阳楼记', meta: '', cover: 'https://cdn.example/b.jpg', topWork: '', isVip: false, raw: { id: 3, title: '岳阳楼记' } },
  ];
  bridge.setRank('works', worksRows, { empty: '还没有热门作品', entity: false, isAuthor: false });
  await tick(10);

  pages = track.querySelectorAll('.mini-queue-page[data-rank]');
  const worksPage = track.querySelector('.mini-queue-page[data-rank="works"]');
  const lis = worksPage.querySelectorAll('.work-row');
  ok('B4 作品榜画出 3 行，且 li 结构正确（.work-row > button.work-row-btn）',
    lis.length === 3 && !!lis[0].querySelector('button.work-row-btn'), lis.length);
  ok('B5 无封面走渐变兜底（.work-thumb--empty），有封面才出 img',
    !!lis[0].querySelector('.work-thumb--empty')
    && !lis[0].querySelector('img.work-thumb')
    && lis[1].querySelector('img.work-thumb').getAttribute('src') === 'https://cdn.example/a.jpg');
  ok('B6 标题带序号、meta 有才出现、无则整段不渲染（老实现是空串不是空 span）',
    lis[0].querySelector('.work-title').textContent.trim() === '1.春江花月夜'
    && lis[0].querySelector('.work-meta').textContent.trim() === '张若虚 · 唐诗'
    && !lis[2].querySelector('.work-meta'),
    lis[2].querySelector('.work-meta') ? 'still has meta' : 'ok');
  ok('B7 VIP 落在 li 上（is-vip），且作品榜带播放图标、不带 top-work',
    lis[1].className.indexOf('is-vip') >= 0
    && lis[0].className.indexOf('is-vip') < 0
    && !!lis[0].querySelector('.work-play-icon')
    && !lis[0].querySelector('.discover-rank-top-work'),
    lis[0].className + ' | ' + lis[1].className);

  /* 实体榜：作者榜（is-authors + top-work，无播放图标） */
  const authorRows = [
    { key: 'a1', idx: 0, title: '1.李白', meta: '', cover: '', topWork: '静夜思', isVip: false, raw: { id: 11, name: '李白' } },
  ];
  bridge.setRank('authors', authorRows, { empty: '还没有热门作者', entity: true, isAuthor: true });
  await tick(10);
  const authorPage = track.querySelector('.mini-queue-page[data-rank="authors"]');
  const authorsUl = authorPage.querySelector('ul');
  ok('B8 实体榜：ul 带 is-authors、行带 top-work、不出现播放图标',
    authorsUl.className.indexOf('is-authors') >= 0
    && authorsUl.className.indexOf('works-list') >= 0
    && !!authorPage.querySelector('.discover-rank-top-work')
    && !authorPage.querySelector('.work-play-icon'),
    authorsUl.className);
  ok('B8b 古籍榜与类型榜带 is-full-title、古籍再带 is-guji（老 CSS 靠这三个类排版）',
    (function () {
      bridge.setRank('types', [{ key: 't1', idx: 0, title: '1.律诗', meta: '', cover: '', topWork: '', isVip: false, raw: { id: 21 } }], { entity: true, fullTitle: true });
      bridge.setRank('guji', [{ key: 'g1', idx: 0, title: '1.论语', meta: '', cover: '', topWork: '', isVip: false, raw: { id: 22 } }], { entity: true, fullTitle: true, isGuji: true });
      return true;
    })() && true);
  await tick(10);
  const typesUl = track.querySelector('.mini-queue-page[data-rank="types"] ul');
  const gujiUl = track.querySelector('.mini-queue-page[data-rank="guji"] ul');
  ok('B9 types / guji 的 ul 类名与老实现逐字一致',
    typesUl && typesUl.className === 'works-list discover-rank-list is-full-title'
    && gujiUl && gujiUl.className === 'works-list discover-rank-list is-full-title is-guji',
    (typesUl ? typesUl.className : '-') + ' | ' + (gujiUl ? gujiUl.className : '-'));

  /* 空态 */
  bridge.setRank('likes', [], { empty: '还没有点赞榜', entity: false });
  await tick(10);
  const likesPage = track.querySelector('.mini-queue-page[data-rank="likes"]');
  ok('B10 空态由岛渲染（文案来自老 JS 传的 emptyCopy，不是岛上写死的）',
    likesPage.querySelector('.discover-empty')
    && likesPage.querySelector('.discover-empty').textContent.trim() === '还没有点赞榜'
    && !likesPage.querySelector('ul'),
    likesPage.textContent.trim());

  /* 点击：作品榜 → playWork；实体榜 → openEntity */
  const hits = { play: 0, open: 0, prefetch: 0, lastPlay: null, lastOpen: null, lastPrefetch: null };
  bridge.setHandlers({
    playWork: function (p) { hits.play++; hits.lastPlay = p; return true; },
    openEntity: function (p) { hits.open++; hits.lastOpen = p; return true; },
    prefetchWork: function (p) { hits.prefetch++; hits.lastPrefetch = p; return true; },
  });
  const firstBtn = track.querySelector('.mini-queue-page[data-rank="works"] .work-row-btn');
  firstBtn.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
  firstBtn.click();
  await tick(5);
  ok('B11 作品榜：按下走 prefetch、点开走 playWork，且回传的是原始 item（不是渲染行）',
    hits.prefetch === 1 && hits.play === 1
    && hits.lastPlay && hits.lastPlay.row && hits.lastPlay.row.id === 1
    && hits.lastPlay.kind === 'works',
    JSON.stringify({ p: hits.prefetch, c: hits.play }));

  const authorBtn = track.querySelector('.mini-queue-page[data-rank="authors"] .work-row-btn');
  authorBtn.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
  authorBtn.click();
  await tick(5);
  ok('B12 实体榜：点开走 openEntity，且不预取（老实现 onRankDown 首行就 return）',
    hits.open === 1 && hits.prefetch === 1
    && hits.lastOpen && hits.lastOpen.row && hits.lastOpen.row.id === 11,
    JSON.stringify({ o: hits.open, p: hits.prefetch }));

  /* ---------- C. translate3d 归老 JS（本刀的核心） ---------- */
  ok('C1 接管后 #discover-rank-track 在文档里只有一个（岛挂在它身上，不是新建一个）',
    win.document.querySelectorAll('#discover-rank-track').length === 1,
    win.document.querySelectorAll('#discover-rank-track').length);

  track.style.transform = 'translate3d(-320px,0,0)';
  const before = track.style.transform;
  bridge.setRank('works', worksRows, { empty: '还没有热门作品', entity: false });
  bridge.setRank('authors', authorRows, { entity: true, isAuthor: true });
  bridge.setRank('likes', [], { empty: '还没有点赞榜' });
  await tick(15);
  ok('C2 岛不碰 track 的 transform（三次 setRank 后一字未变）',
    track.style.transform === before, 'before=' + before + ' after=' + track.style.transform);
  ok('C3 岛不碰 track 的 class（is-animating 由老 JS 控制）',
    track.className === 'mini-queue-track', track.className);

  /* 只看代码，不看注释：注释里写「平移归老 JS 的 transform」是说明，不是实现。
     真正要挡的是「岛里写了 transform / 绑了手势 / 存了 current 索引」。 */
  const islandSrc = read('tools/vue-discover/src/App.vue')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  ok('C4 岛里没有 transform 赋值 / 手势 / current 索引（不搞第二套滑动状态）',
    !/\.style\.transform|\.transform\s*=|translate3d/.test(islandSrc)
    && islandSrc.indexOf('touchstart') < 0 && islandSrc.indexOf('touchmove') < 0
    && !/\bcurrent\b/.test(islandSrc),
    (islandSrc.match(/transform|translate3d|touchstart|touchmove|current/g) || []).join(','));
  ok('C5 老 JS 的平移函数仍在且仍写 track.style.transform（岛没把它删掉或搬走）',
    (function () {
      const dr = read('content/js/discoverRank.js');
      return /track\.style\.transform = 'translate3d\('/.test(dr)
        && /function snapDiscoverRank/.test(dr)
        && /function setDiscoverRankOffset/.test(dr);
    })());

  /* ---------- D. §3.9 骨架不动 ---------- */
  const doc = win.document;
  ok('D1 tabs 原样（8 个 tab、is-active 未被动过）',
    doc.querySelectorAll('#discover-rank-tabs .mini-queue-tab').length === 8
    && doc.querySelector('#discover-rank-tabs .mini-queue-tab.is-active').getAttribute('data-rank') === 'works');
  ok('D2 pager 骨架仍在且是 track 的父节点（岛只换子节点）',
    !!doc.getElementById('discover-rank-pager')
    && doc.getElementById('discover-rank-pager').firstElementChild.id === 'discover-rank-track');
  ok('D3 三个 feed + 广场 + 列表壳一个没少（这一刀只动榜，不动发现页其余块）',
    ['discover-feed-daily', 'discover-feed-playlists', 'discover-feed-collections', 'discover-square', 'discover-list-wrap']
      .every(function (id) { return !!doc.getElementById(id); }));
  const appVue = read('tools/vue-discover/src/App.vue');
  ok('D4 岛里没有 v-show、没有 tabs 渲染（v-if 只用于「有行/空态」与卡片内可选节点）',
    appVue.indexOf('v-show') < 0 && appVue.indexOf('mini-queue-tab') < 0);

  /* ---------- E. 让位与降级 ---------- */
  const drSrc = read('content/js/discoverRank.js');
  ok('E1 老填充路径有 island 分支，且岛 active 时不清 page.innerHTML（会拆 vnode）',
    /br\.active\(\)/.test(drSrc)
    && /if \(br && br\.active\(\)\)/.test(drSrc)
    && drSrc.indexOf('setRank(kind, packed.rows') > 0
    && !/if \(br && br\.active\(\)\)[\s\S]{0,600}page\.innerHTML = ''/.test(drSrc));
  ok('E2 岛 active 时仍回填 placeholderAva（作者榜埋点靠它，丢了就是静默少一条账）',
    /fillDiscoverRankPage\.lastPlaceholderAva = packed\.placeholderAva;/.test(drSrc));
  ok('E3 归一化的 VIP 判定与 rowHtml 逐字对齐（BOOT 缺失时不算「免费域」）',
    /var vipOk = !\(global\.TENONRAIL_SERVER_BOOT && global\.TENONRAIL_SERVER_BOOT\.listing_free\)/.test(drSrc)
    && /isVip: !!\(item\.vip && vipOk\)/.test(drSrc));
  const hostSrc = read('content/js/vue-islands/discover-host.js');
  ok('E4 默认 vue：未设置走岛，localStorage 可关回 legacy',
    /DEFAULT_FLAG = 'vue'/.test(hostSrc)
    && /getItem\(FLAG_KEY\) \|\| DEFAULT_FLAG/.test(hostSrc));
  ok('E5 mount 到既有 track 且不接管可见性（失败不会把整块榜留成空白）',
    /manageVisibility: false/.test(hostSrc)
    && /el: track/.test(hostSrc));
  ok('E6 桥白名单只有三个动作（openEntity / playWork / prefetchWork）',
    /var ALLOW = \{ openEntity: true, playWork: true, prefetchWork: true \};/.test(read('content/js/vue-islands/discover-bridge.js')));

  /* E7 失败降级真跑一次：岛脚本缺失 */
  const dom2 = loadDom();
  const win2 = dom2.window;
  inject(win2, RUNTIME);
  inject(win2, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
  inject(win2, path.join(ROOT, 'content', 'js', 'vue-islands', 'discover-host.js'));
  win2.localStorage.setItem('tenonrail-vue-discover', 'vue');
  const degraded = await win2.SdyVueDiscoverHost.open();
  const track2 = win2.document.getElementById('discover-rank-track');
  ok('E7 岛脚本拉不到时 open() 返回 false，不抛错', degraded === false, degraded);
  ok('E8 降级后 track 仍可见、8 个老页原样（失败必须是「没变化」，不是空白）',
    track2 && track2.hidden === false && track2.getAttribute('aria-hidden') === null
    && track2.querySelectorAll('.mini-queue-page[data-rank]').length === 8
    && track2.querySelector('[data-rank="works"] .discover-empty').textContent.trim() === '还没有热门作品');

  /* E9 legacy 时连脚本都不注入 */
  const dom3 = loadDom();
  const win3 = dom3.window;
  inject(win3, RUNTIME);
  inject(win3, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
  inject(win3, path.join(ROOT, 'content', 'js', 'vue-islands', 'discover-host.js'));
  const legacyOpen = await win3.SdyVueDiscoverHost.open();
  ok('E9 flag=legacy 时 open() 直接 false，且不注入任何岛脚本',
    legacyOpen === false
    && win3.document.querySelectorAll('script[src*="discover-island"]').length === 0,
    legacyOpen);

  /* ---------- F. 八个榜的文案与 spec 一致（Grok 的 discover-spec.json） ---------- */
  const spec = JSON.parse(read('regression/manifests/discover-spec.json'));
  const specEmpties = {};
  spec.rank.tabs.forEach(function (t) { specEmpties[t.id] = t.empty; });
  const phpBlock = read('content/discover-rank-block.php');
  const missingInPhp = Object.keys(specEmpties).filter(function (k) {
    /* works..types 在 block 里，guji/heji 在分片里 */
    return true;
  }).filter(function (k) {
    const candidates = [phpBlock,
      read('content/discover-rank-heji-tab.php'),
      read('content/discover-rank-heji-page.php')].join('\n');
    return candidates.indexOf(specEmpties[k]) < 0;
  });
  ok('F1 八条榜的空态文案在 PHP 里逐条对得上 discover-spec（不靠岛上写死）',
    missingInPhp.length === 0, missingInPhp.join(','));

  console.log('\n' + (bad ? '[FAIL] ' : '[OK] ') + total + ' 项，红 ' + bad);
  process.exit(bad ? 1 : 0);
}

main().catch(function (e) {
  console.log('[FAIL] 反证执行异常: ' + ((e && e.message) || e));
  process.exit(1);
});
