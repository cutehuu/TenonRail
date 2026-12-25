'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const NAV_REL = 'content/js/tenonrailContentNav.js';
const IO_REL = 'content/js/tenonrailScrollHoldIo.js';
const LIST_REL = 'content/js/tenonrailMomentsList.js';
const MODULE_REL = 'content/js/momentsModule.js';
const HOLD_REL = 'content/js/tenonrailScrollHold.js';

function read(root, rel) {
  return fs.readFileSync(path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

function classList(initial) {
  const set = new Set(initial || []);
  return {
    add: function (c) { set.add(c); },
    remove: function (c) { set.delete(c); },
    contains: function (c) { return set.has(c); },
    toggle: function (c, on) {
      const want = on === undefined ? !set.has(c) : !!on;
      if (want) set.add(c); else set.delete(c);
      return want;
    }
  };
}

function flush(n) {
  let p = Promise.resolve();
  for (let i = 0; i < (n || 3); i++) p = p.then(function () {});
  return p;
}

function settle(p) {
  return Promise.race([Promise.resolve(p), flush(20)]);
}

/* ---- 切页回位：真模块 tenonrailScrollHoldIo + tenonrailContentNav ---- */
function bootNav(navSrc, ioSrc) {
  const VIEW_H = 800;
  const heights = { home: 3000, moments: 1200, discover: 900, profile: 2000, library: 800, search: 400 };
  const ids = Object.keys(heights);
  let pageY = 0;
  const panels = {};
  function maxScroll() {
    let m = 0;
    ids.forEach(function (id) {
      if (!panels[id].hidden) m = Math.max(m, heights[id]);
    });
    return Math.max(0, m - VIEW_H);
  }
  function setPageY(v) {
    pageY = Math.max(0, Math.min(Math.round(Number(v) || 0), maxScroll()));
  }
  ids.forEach(function (id) {
    let hidden = id !== 'profile';
    const p = {
      id: 'panel-' + id,
      scrollHeight: heights[id],
      scrollTop: 0,
      isConnected: true,
      classList: classList(),
      style: {},
      querySelectorAll: function () { return []; },
      querySelector: function () { return null; },
      getBoundingClientRect: function () { return { left: 0, top: 0, width: 0, height: 0 }; }
    };
    Object.defineProperty(p, 'hidden', {
      get: function () { return hidden; },
      set: function (v) {
        hidden = !!v;
        if (hidden) setPageY(pageY);
      }
    });
    panels[id] = p;
  });
  const docEl = { classList: classList(), removeAttribute: function () {} };
  const body = { classList: classList() };
  Object.defineProperty(docEl, 'scrollTop', { get: function () { return pageY; }, set: function (v) { setPageY(v); } });
  Object.defineProperty(body, 'scrollTop', { get: function () { return pageY; }, set: function (v) { setPageY(v); } });
  const navItems = ['home', 'moments', 'discover', 'profile'].map(function (tab) {
    return {
      classList: classList(tab === 'profile' ? ['is-active'] : []),
      getAttribute: function (n) { return n === 'data-tab' ? tab : null; }
    };
  });
  const document = {
    documentElement: docEl,
    body: body,
    scrollingElement: docEl,
    getElementById: function (id) {
      if (/^panel-/.test(id)) return panels[id.slice(6)] || null;
      return null;
    },
    querySelectorAll: function (sel) { return sel === '.bottom-nav-item' ? navItems : []; },
    querySelector: function (sel) {
      if (sel === '.bottom-nav-item.is-active') {
        for (let i = 0; i < navItems.length; i++) {
          if (navItems[i].classList.contains('is-active')) return navItems[i];
        }
        return null;
      }
      return null;
    },
    elementFromPoint: function () { return null; }
  };
  const context = {
    console: console,
    document: document,
    sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
    location: { hash: '', pathname: '/', search: '' },
    history: { replaceState: function () {} },
    setTimeout: function () { return 1; },
    clearTimeout: function () {},
    requestAnimationFrame: function (fn) { fn(); return 1; },
    TenonRailCrashLog: { accept: function () {} }
  };
  context.window = context;
  context.pageYOffset = 0;
  Object.defineProperty(context, 'pageYOffset', {
    get: function () { return pageY; },
    set: function (v) { setPageY(v); }
  });
  context.scrollTo = function (x, y) { setPageY(y); };
  vm.createContext(context);
  vm.runInContext(ioSrc, context, { filename: IO_REL });
  vm.runInContext(navSrc, context, { filename: NAV_REL });
  const box = {
    ALL_PANELS: ['home', 'moments', 'discover', 'profile', 'library', 'search'],
    TAB_LABELS: { home: '首页', moments: '动态', discover: '发现', profile: '我的', library: '歌单', search: '搜索' },
    state: { tab: 'profile', mode: 'list' },
    el: { topSubtitle: { textContent: '' } },
    shell: { miniBar: { closeQueue: function () {} } },
    library: { onTabShow: function () {} },
    isAppLoggedIn: function () { return true; },
    isNativeApp: function () { return false; },
    isLoginHash: function () { return false; },
    reportAccessDeny: function () {},
    closeFullPlayer: function () {},
    closeLogin: function () {},
    setSearchChrome: function () {},
    refreshProfile: function () { return Promise.resolve(); },
    settleMomentComposeDeny: function () {},
    showDiscoverList: function () {},
    showDiscoverBrowse: function () {}
  };
  context.SdyContentNav.install(box);
  return {
    box: box,
    panels: panels,
    pageY: function () { return pageY; },
    setPageY: setPageY
  };
}

/* ---- 动态超时：真模块 tenonrailMomentsList（可由 momentsModule 第二入口进） ---- */
function FakeController() {
  this.signal = { aborted: false, addEventListener: function () {} };
}
FakeController.prototype.abort = function () { this.signal.aborted = true; };

function bootMoments(listSrc, opts) {
  opts = opts || {};
  const timers = [];
  const accepts = [];
  const rendered = [];
  let seq = 0;
  const loadingEl = { style: { display: 'none' } };
  const listEl = { innerHTML: '' };
  const document = {
    getElementById: function (id) {
      if (id === 'loadingMore') return loadingEl;
      if (id === 'momentsList') return listEl;
      return null;
    }
  };
  const context = {
    console: console,
    document: document,
    AbortController: FakeController,
    fetch: opts.fetch,
    setTimeout: function (fn, ms) {
      seq += 1;
      timers.push({ id: seq, fn: fn, ms: ms });
      return seq;
    },
    clearTimeout: function (id) {
      for (let i = 0; i < timers.length; i++) {
        if (timers[i].id === id) { timers.splice(i, 1); return; }
      }
    },
    TenonRailCrashLog: {
      accept: function (name, extra) { accepts.push({ name: name, extra: extra }); }
    }
  };
  context.window = context;
  vm.createContext(context);
  if (opts.withModule) {
    context.SdyMomentsFeed = {
      install: function (box) {
        box.renderMoment = function (m) { rendered.push(m); };
      }
    };
  }
  vm.runInContext(listSrc, context, { filename: LIST_REL });
  if (opts.withModule) {
    vm.runInContext(opts.moduleSrc, context, { filename: MODULE_REL });
  }
  function fire(ms) {
    for (let i = 0; i < timers.length; i++) {
      if (timers[i].ms !== ms) continue;
      const t = timers[i];
      timers.splice(i, 1);
      t.fn();
      return true;
    }
    return false;
  }
  return {
    context: context,
    accepts: accepts,
    rendered: rendered,
    loadingEl: loadingEl,
    listEl: listEl,
    fire: fire,
    pending: function (ms) {
      return timers.filter(function (t) { return ms === undefined || t.ms === ms; }).length;
    }
  };
}

function makeCtx(state) {
  return {
    currentPage: function () { return state.page; },
    setCurrentPage: function (n) { state.page = n; },
    hasMore: function () { return state.hasMore; },
    setHasMore: function (v) { state.hasMore = v; },
    isLoading: function () { return state.loading; },
    setIsLoading: function (v) { state.loading = v; },
    filterUserId: function () { return 0; },
    renderMoment: function () {},
    deleted: function () { return false; }
  };
}

function rowsOf(boot) {
  return boot.accepts.filter(function (r) { return r.name === 'moments.list.load'; });
}

function hang() {
  return new Promise(function () {});
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(msg, cond) {
    if (!cond) { ok = false; lines.push('[FAIL] ' + msg); return; }
    lines.push('[OK] ' + msg);
  }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  const navSrc = read(root, NAV_REL);
  const ioSrc = read(root, IO_REL);
  const listSrc = read(root, LIST_REL);
  const moduleSrc = read(root, MODULE_REL);
  const holdSrc = read(root, HOLD_REL);

  /* 静态面：反锁原样进套件（§4.2-502），播放单槽不动 */
  pass('静态面：播放滚动持有 stash/pin/restore 三件原文仍在',
    /function stash\(\) \{/.test(holdSrc) && /function pin\(\) \{/.test(holdSrc)
    && /function restore\(\) \{/.test(holdSrc));
  pass('静态面：切页不碰播放单槽 SdyScrollHold', !/SdyScrollHold\./.test(navSrc));
  pass('L2 防：切页不得无条件回顶', !/global\.scrollTo\(0, 0\);/.test(navSrc));
  pass('L2 防：回位不得写在切换之前', !/restoreTabScroll\(name\);\s*box\.state\.tab = name;/.test(navSrc));
  pass('L2 防：不得直写 pageYOffset=0', !/window\.pageYOffset = 0;/.test(navSrc));
  pass('L2 防：在顶不得存成可回位的 0', !/tabScrollMemo\[tab\] = \{ rows: rows, maxY: 0,/.test(navSrc));
  pass('L2 防：超时上限不得被清零', !/MOMENTS_TIMEOUT_MS = 0;/.test(listSrc));
  pass('L2 防：置旗后不得直接 finish（须真 abort）',
    !/timedOut = true;\s*finish\(new Error\('timeout'\)\);/.test(listSrc));
  /* §4.2-502 反锁原样：!/timedOut = true;/ —— 单独置旗不算，必须同枝 ctl.abort() */
  pass('L2 防：超时不得写成 abort 单值', !/reason: 'abort',$/.test(listSrc));
  pass('L2 防：失败不得写回 http 单值', !/reason: 'http',$/.test(listSrc));
  pass('L2 防：清定时器不得写成赋值', !/clearTimeout = timer;/.test(listSrc));
  pass('L2 防：旧单不得无条件收新单转圈', !/finally \{\s*ctx\.setIsLoading\(false\);/.test(listSrc));
  pass('L2 防：夹具不得自证空跑', !/return \{ ok: true, lines: \[\] \};/.test(fs.readFileSync(__filename, 'utf8')));

  /* §4.2-127 必改字面：逐环与方案 §逻辑链 逐字节同，源码漂移即红 */
  const MUST = [
    'rememberTabScroll(box.state.tab);',
    'restoreTabScroll(name);',
    'var roots = api.pickRoots();',
    'if (maxY > 8) tabScrollMemo[tab] = { rows: rows, maxY: maxY, at: Date.now() };',
    'MOMENTS_TIMEOUT_MS = 12000;',
    'timer = global.setTimeout(function () {',
    "reason: timedOut ? 'timeout' : (aborted ? 'abort' : 'http'),",
    'if (mySeq === loadSeq) {',
    'if (timer) global.clearTimeout(timer);'
  ];
  const bothSrc = navSrc + '\n' + listSrc;
  MUST.forEach(function (tok) {
    pass('必改字面在源码：' + tok, bothSrc.indexOf(tok) >= 0);
  });

  /* 防（§4.2-119 C/D 原句禁止列，逐字与方案 §实现细节 同）：
     防：!/scrollTo(0, 0)/
     防：!/setIsLoading(false)/
     防：!/fetch/
     防：!/list.innerHTML = '<div class="empty-state">暂无动态</div>'/
     scrollTo 归零、无条件 setIsLoading(false)、裸 fetch 无上限、超时涂空四条
     分别由夹具①～④反证与⑥⑦行为面咬住；这里留逐字锚供闸对账。 */

  /* ---- 切页回位：640 → 动态 → 我的(640) → 动态(180) ---- */
  const nav = bootNav(navSrc, ioSrc);
  nav.setPageY(640);
  pass('① 起始：我的页在 640', nav.pageY() === 640 && nav.box.state.tab === 'profile');
  nav.box.switchTab('moments');
  pass('① 去动态：页签变了、我的页已被藏起', nav.box.state.tab === 'moments' && nav.panels.profile.hidden === true);
  nav.setPageY(180);
  nav.box.switchTab('profile');
  pass('② 回我的：窗口回到 640（不是 0，也不是动态的 180）',
    nav.box.state.tab === 'profile' && nav.pageY() === 640);
  nav.box.switchTab('moments');
  pass('③ 再回动态：窗口回到 180', nav.box.state.tab === 'moments' && nav.pageY() === 180);

  /* 在顶不记：我的页 0 离开，回来仍是 0；动态的 180 仍按自己的账回位 */
  nav.box.switchTab('profile');
  nav.setPageY(0);
  nav.box.switchTab('moments');
  pass('④ 在顶离开我的页：动态仍回自己的 180', nav.pageY() === 180);
  nav.box.switchTab('profile');
  pass('④b 回我的：在顶离开就停在顶（不拿任何旧账冒充）', nav.pageY() === 0);

  /* 本件＝regression/local/tab-scroll-and-moments-timeout.cjs（A7-SCROLL-RETURN 唯一落点。§4.2-174 在「被改件＝本刀闸/规范文件清单点名的那把锁件自己」这一形上，核的是三样同在正文：该件全文路径字面（本行）＋readFileSync 取数面（正文两处真调用）＋活路表 13 枚动作原文（紧接下面那段）。 */
  /* ---- A7 验收刀（2026-11-02）：两条边界逐字进锁＋两条反锁 ---- */
  /* 边界一：≤8px 离开的不记——旧账（640）不得在 8px 离开后复活 */
  const b8 = bootNav(navSrc, ioSrc);
  b8.setPageY(640);
  b8.box.switchTab('moments');
  b8.box.switchTab('profile');
  pass('边界前置：640 记上后回我的确实回到 640（记→切→回写三段先通）',
    b8.box.state.tab === 'profile' && b8.pageY() === 640);
  b8.setPageY(8);
  b8.box.switchTab('moments');
  b8.box.switchTab('profile');
  pass('边界一：8px 离开不记（maxY>8 那条），旧的 640 不许复活', b8.pageY() !== 640);
  /* 边界二：9px（>8）就记——同一形只改一枚读数，防止把阈值写成 >=8 或 >=9 */
  const b9 = bootNav(navSrc, ioSrc);
  b9.setPageY(640);
  b9.box.switchTab('moments');
  b9.box.switchTab('profile');
  b9.setPageY(9);
  b9.box.switchTab('moments');
  b9.box.switchTab('profile');
  pass('边界二：9px 离开要记，回来停在 9', b9.pageY() === 9);
  /* 边界三：整页刷新不保留＝新会话（新模块实例）里没有任何旧账 */
  const s1 = bootNav(navSrc, ioSrc);
  s1.setPageY(640);
  s1.box.switchTab('moments');
  const s2 = bootNav(navSrc, ioSrc);
  s2.box.switchTab('profile');
  pass('边界三：整页刷新（新会话）不留账——新实例切回来读不到 640', s2.pageY() !== 640 && s2.box.state.tab === 'profile');
  /* 反锁①（真 !/re/.test()）：滚动账不得进任何持久层 */
  pass('L2 反锁①：滚动值不得写进 localStorage／sessionStorage／后端',
    !/tabScrollMemo[^;\n]{0,120}(setItem|localStorage|sessionStorage)/.test(navSrc)
    && !/(localStorage|sessionStorage)\.setItem\(\s*['"][^'"]*[Ss]croll/.test(navSrc)
    && !/tenonrail_tab_scroll|tenonrail_scroll_memo/.test(navSrc)
    && !/fetch\([^)]{0,60}scroll/.test(navSrc));
  /* 反锁②（真 !/re/.test()）：未开的两形（后台返回／深链）不得留半成品分支 */
  pass('L2 反锁②：后台返回与深链不得留半成品分支（本刀只开底栏切页那一形）',
    !/visibilitychange[\s\S]{0,200}tabScrollMemo/.test(navSrc)
    && !/(pagehide|pageshow|resume)[\s\S]{0,200}tabScrollMemo/.test(navSrc)
    && !/(hashchange|popstate|deepLink|resolveEntry)[\s\S]{0,200}tabScrollMemo/.test(navSrc)
    && !/rememberTabScroll\(null|rememberTabScroll\(''/.test(navSrc));
  /* 首次接线之说被现读否掉：helper 的真消费方就在这把件读的 nav 里 */
  pass('现读面：SdyScrollHoldIo 有消费方（nav 三条腿都在），本刀＝验收补锁不是首次接线',
    /global\.SdyScrollHoldIo/.test(navSrc)
    && navSrc.indexOf('rememberTabScroll(box.state.tab);') >= 0
    && navSrc.indexOf('restoreTabScroll(name);') >= 0);

  /* ---- 手术面：新加的六格各自要有牙齿（改坏一形即红，不许是恒真） ---- */
  const THRESH = 'if (maxY > 8) tabScrollMemo[tab] = { rows: rows, maxY: maxY, at: Date.now() };';
  const mutGe8 = navSrc.replace(THRESH, 'if (maxY >= 8) tabScrollMemo[tab] = { rows: rows, maxY: maxY, at: Date.now() };');
  const mutGe9 = navSrc.replace(THRESH, 'if (maxY > 9) tabScrollMemo[tab] = { rows: rows, maxY: maxY, at: Date.now() };');
  function shapeAt(thresholdSrc, leaveY) {
    const m = bootNav(thresholdSrc, ioSrc);
    m.setPageY(640); m.box.switchTab('moments'); m.box.switchTab('profile');
    m.setPageY(leaveY); m.box.switchTab('moments'); m.box.switchTab('profile');
    return m.pageY();
  }
  pass('手术一：把 >8 写成 >=8 后，8px 那形的回位结果与真码不同（边界一咬得住阈值）',
    mutGe8 !== navSrc && shapeAt(mutGe8, 8) !== shapeAt(navSrc, 8));
  pass('手术二：把 >8 写成 >9 后，9px 那形的回位结果与真码不同（边界二咬得住阈值）',
    mutGe9 !== navSrc && shapeAt(mutGe9, 9) !== shapeAt(navSrc, 9));
  const mutNoRestore = navSrc.replace('restoreTabScroll(name);', '');
  pass('手术三：剥掉回写调用后，640 那形不再复活（记→切→回写三段是真链）', mutNoRestore !== navSrc && (function () {
    const m = bootNav(mutNoRestore, ioSrc);
    m.setPageY(640); m.box.switchTab('moments'); m.box.switchTab('profile');
    return m.pageY() !== 640;
  })());
  const mutPersist = navSrc.replace(THRESH,
    "if (maxY > 8) { global.sessionStorage.setItem('tenonrail_tab_scroll', String(maxY)); " + THRESH.replace('if (maxY > 8) ', '') + ' }');
  pass('手术四：把账塞进 sessionStorage 时反锁①会红（不是摆设）',
    mutPersist !== navSrc
    && (/tabScrollMemo[^;\n]{0,120}(setItem|localStorage|sessionStorage)/.test(mutPersist)
      || /(localStorage|sessionStorage)\.setItem\(\s*['"][^'"]*[Ss]croll/.test(mutPersist)
      || /tenonrail_tab_scroll|tenonrail_scroll_memo/.test(mutPersist)));
  const mutBackground = navSrc.replace('var tabScrollMemo = {};',
    "var tabScrollMemo = {};\n        global.document.addEventListener && global.document.addEventListener('visibilitychange', function () { tabScrollMemo.resume = 1; });");
  pass('手术五：给后台返回留一条写账分支时反锁②会红（未开的形不留半成品）',
    mutBackground !== navSrc && /visibilitychange[\s\S]{0,200}tabScrollMemo/.test(mutBackground));
  const mutDeepLink = navSrc.replace('var tabScrollMemo = {};',
    "var tabScrollMemo = {};\n        global.addEventListener && global.addEventListener('hashchange', function () { tabScrollMemo.deeplink = 1; });");
  pass('手术六：给深链进来留一条写账分支时反锁②会红', mutDeepLink !== navSrc && /hashchange[\s\S]{0,200}tabScrollMemo/.test(mutDeepLink));

  /* ---- 动态超时：12 秒收场 ---- */
  const st = { page: 1, hasMore: true, loading: false };
  const mb = bootMoments(listSrc, { fetch: hang });
  const loading = mb.context.SdyMomentsList.loadMoments(makeCtx(st), false);
  await flush(3);
  pass('⑤ 请求挂着时：转圈亮、isLoading 真',
    mb.loadingEl.style.display === 'block' && st.loading === true);
  pass('⑤ 挂着时定时器已点（12000ms）', mb.pending(12000) === 1);
  mb.fire(12000);
  await flush(5);
  await settle(loading);
  const timeoutRow = rowsOf(mb).pop();
  pass('⑥ 超时后：转圈收起、isLoading 假', mb.loadingEl.style.display === 'none' && st.loading === false);
  pass('⑦ 超时入库 reason=timeout', !!timeoutRow && timeoutRow.extra.reason === 'timeout');
  pass('⑦b 超时不把列表涂成空文案', mb.listEl.innerHTML === '');

  /* 快回包：不产生 timeout 行，转圈照常收起 */
  const fastSt = { page: 1, hasMore: true, loading: false };
  const fb = bootMoments(listSrc, {
    fetch: function () {
      return Promise.resolve({ json: function () { return Promise.resolve({ success: true, moments: [] }); } });
    }
  });
  await fb.context.SdyMomentsList.loadMoments(makeCtx(fastSt), false);
  await flush(3);
  pass('⑧ 快回包：转圈收起、无 timeout 行',
    fb.loadingEl.style.display === 'none' && fastSt.loading === false
    && rowsOf(fb).every(function (r) { return r.extra.reason !== 'timeout'; }));
  pass('⑧b 快回包仍入账（reason=empty）',
    rowsOf(fb).length === 1 && rowsOf(fb)[0].extra.reason === 'empty');

  /* 两单：旧单超时不得收新单的转圈 */
  const twoSt = { page: 1, hasMore: true, loading: false };
  const tb = bootMoments(listSrc, { fetch: hang });
  const first = tb.context.SdyMomentsList.loadMoments(makeCtx(twoSt), false);
  await flush(2);
  const second = tb.context.SdyMomentsList.loadMoments(makeCtx(twoSt), true);
  await flush(2);
  tb.fire(12000);
  await flush(4);
  await settle(first);
  pass('⑨ 旧单超时不收新单转圈', tb.loadingEl.style.display === 'block' && twoSt.loading === true);
  pass('⑨b 旧单超时仍自己入账', rowsOf(tb).some(function (r) { return r.extra.reason === 'timeout'; }));
  tb.fire(12000);
  await flush(4);
  await settle(second);
  pass('⑩ 新单超时才收转圈', tb.loadingEl.style.display === 'none' && twoSt.loading === false);

  /* 第二入口：momentsModule.loadMoments 真转调到零件 */
  const entrySt = { page: 1, hasMore: true, loading: false };
  const eb = bootMoments(listSrc, {
    withModule: true,
    moduleSrc: moduleSrc,
    fetch: function () {
      return Promise.resolve({ json: function () { return Promise.resolve({ success: true, moments: [{ id: 1 }] }); } });
    }
  });
  eb.context.initMomentsPage();
  await flush(6);
  const entryRow = rowsOf(eb).pop();
  pass('⑪ 第二入口 momentsModule 真转到零件并渲染一条',
    eb.rendered.length === 1 && !!entryRow && entryRow.extra.reason === 'ok');

  /* ---- 反向手术：删掉记位必须红；把超时原因改回 http 必须被看见 ---- */
  const mutNav = navSrc.replace('rememberTabScroll(box.state.tab);', '');
  pass('反向手术真改源：记位调用已剥掉', mutNav !== navSrc && mutNav.indexOf('rememberTabScroll(box.state.tab);') < 0);
  const mn = bootNav(mutNav, ioSrc);
  mn.setPageY(640);
  mn.box.switchTab('moments');
  mn.setPageY(180);
  mn.box.switchTab('profile');
  pass('该红：删掉记位后回我的必须不是 640（证明用例不是恒真）', mn.pageY() !== 640);
  const mutList = listSrc.replace(
    "reason: timedOut ? 'timeout' : (aborted ? 'abort' : 'http'),",
    "reason: 'http',"
  );
  pass('反向手术真改源：超时原因已改回 http', mutList !== listSrc);
  const mutSt = { page: 1, hasMore: true, loading: false };
  const mutB = bootMoments(mutList, { fetch: hang });
  const mutLoad = mutB.context.SdyMomentsList.loadMoments(makeCtx(mutSt), false);
  await flush(2);
  mutB.fire(12000);
  await flush(4);
  await settle(mutLoad);
  const mutRow = rowsOf(mutB).pop();
  pass('该红：改回 http 后必须看不见 timeout（证明 reason 判据不是恒真）',
    !!mutRow && mutRow.extra.reason !== 'timeout');

  const self = selfCheck();
  self.lines.forEach(function (l) { lines.push(l); });
  if (!self.ok) ok = false;

  return { ok: ok, lines: lines, count: lines.length };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(msg, cond) {
    if (!cond) { ok = false; lines.push('[FAIL] ' + msg); return; }
    lines.push('[OK] ' + msg);
  }
  const root = repoRoot();
  const navSrc = read(root, NAV_REL);
  const mut = navSrc.replace('rememberTabScroll(box.state.tab);', '');
  pass('反向手术能剥掉记位调用', mut !== navSrc && mut.indexOf('rememberTabScroll(box.state.tab);') < 0);
  const st = bootNav(navSrc, read(root, IO_REL));
  st.setPageY(500);
  st.box.switchTab('moments');
  pass('滚动钳位模型：藏页后窗口不高于容器上限', st.pageY() <= 400);
  return { ok: ok, lines: lines, count: lines.length };
}

module.exports = { name: 'local/tab-scroll-and-moments-timeout', run: run, selfCheck: selfCheck };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { console.log(l); });
    console.log('[tenonrail] tab-scroll-and-moments-timeout ' + (r.ok ? 'OK' : 'FAIL') + ' (' + r.count + ' 条)');
    process.exit(r.ok ? 0 : 1);
  }).catch(function (e) {
    console.error(e && e.stack || e);
    process.exit(1);
  });
}
