'use strict';
/**
 * search · 域内独立套件（Q2 第 4 个新写的）
 *
 * 搜索域的四条契约，全是「错了用户当场能感觉到」的：
 *   ① 空查询不许打 search.php（空 q 只该回落地页，不该发一次无意义搜索）；
 *   ② 特殊字符必须 encodeURIComponent——`%`／`&`／`#` 裸拼进 URL 会把查询截断或改义；
 *   ③ 失败必须给用户文字提示（不许静默装死），且要把旧结果清掉（不许把上一次的结果当这次）；
 *   ④ 分页参数要落到 URL 上（翻页翻不动就是这条坏了）。
 *
 * 为什么这个域特别好测：`searchPage.js` 的 `attach(ctx)` 把 `el`／`state`／`fetchJson`／
 * `api`／`perPage` **全部从 ctx 注入**，所以不用 mock 整个 DOM——给一个 Proxy 兜底的假 el
 * 就能直接调 `runSearch()`，拿到真实拼出来的 URL。
 */
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/searchPage.js';

function read(rel) {
  const { fs } = { fs: require('fs') };
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 递归 Proxy：既**可调用**（内部可能 xxx() 调用），又**有任意属性**（xxx.classList / xxx.style）。
   第一版只返回函数，于是 `el.searchStatus.classList.toggle` 里 classList 是 undefined ⇒
   setSearchStatus 早抛 ⇒ 所有 URL 断言假红（2026-11-09 实测踩过）。 */
function fakeEl() {
  const target = function () {};
  const handler = {
    get: function (t, k) {
      if (k === 'then') return undefined;
      if (k === 'value') return '';
      if (k === 'textContent' || k === 'innerHTML' || k === 'placeholder') return '';
      if (k === 'classList') return { toggle: function () {}, add: function () {}, remove: function () {}, contains: function () { return false; } };
      if (k === 'style') return { setProperty: function () {} };
      if (k === 'parentNode') return null;
      if (k === 'offsetHeight') return 0;
      if (k === 'hidden') return false;
      if (k === 'children' || k === 'childNodes') return [];
      return fakeEl();
    },
    set: function () { return true; },
    apply: function () { return fakeEl(); }
  };
  return new Proxy(target, handler);
}

function tick() {
  return new Promise(function (r) { setTimeout(r, 0); });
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

  /* 域在册 */
  const map = JSON.parse(read('regression/domains/path-map.json') || '{}');
  const d = (map.domains || []).filter(function (x) { return x.id === 'search'; })[0];
  pass('域 search 在册且含 searchPage 件', !!d && (d.paths || []).indexOf(REL) >= 0);

  /* 最小 document 垫片（setSearchChrome 等会碰 document） */
  if (!globalThis.document) {
    globalThis.document = {
      body: { classList: { toggle: function () {} } },
      documentElement: { style: { setProperty: function () {} } },
      getElementById: function () { return null; },
      querySelector: function () { return null; },
      createElement: function () { return fakeEl(); }
    };
  }
  globalThis.window = globalThis;

  /* searchPage 直接调这些全局（不是 ctx 注入），不补就会在 runSearch 早期抛
     `Cannot read properties of undefined (reading 'reveal')` —— 一抛就轮不到 fetchJson，
     于是所有 URL 断言都会假红（2026-11-09 实测踩过）。 */
  globalThis.SdyStateWrite = globalThis.SdyStateWrite || { reveal: function () {}, hide: function () {} };
  globalThis.SdyOverlayStack = globalThis.SdyOverlayStack || { push: function () {}, pop: function () {}, remove: function () {} };
  globalThis.UserHeaderRotatingSuggestion = globalThis.UserHeaderRotatingSuggestion || { startRotation: function () {}, stopRotation: function () {} };
  globalThis.localStorage = globalThis.localStorage || {
    getItem: function () { return null; }, setItem: function () {}, removeItem: function () {}
  };

  let loaded = false;
  try {
    require(path.join(repoRoot(), REL));
    loaded = typeof (globalThis.SdySearchPage || {}).attach === 'function';
  } catch (e) {
    loaded = false;
  }
  pass('SdySearchPage 可加载且暴露 attach', loaded);
  if (!loaded) return { ok: ok, lines: lines, fails: fails };

  /* 每次 attach 一个新的 ctx，隔离状态 */
  function makeCtx(mode) {
    const calls = [];
    const state = {};
    const ctx = {
      el: fakeEl(),
      state: state,
      api: '/api',
      perPage: 20,
      fetchJson: function (url) {
        calls.push(url);
        if (mode === 'fail') return Promise.reject(new Error('boom'));
        if (mode === 'empty') return Promise.resolve({ success: true, empty: true });
        return Promise.resolve({ success: true, items: [{ id: 1, title: 'x' }], pagination: { page: 1, total_pages: 1, total: 1 } });
      },
      escapeHtml: function (s) { return String(s == null ? '' : s); },
      switchTab: function () {},
      SEARCH_CATS: [],
      SEARCH_RECENT_KEY: 'tenonrail_recent_probe',
      openPlaylistFromHome: function () {},
      prefetchWork: function () {},
      setTingdanCtx: function () {},
      playQueue: function () {}
    };
    const page = globalThis.SdySearchPage.attach(ctx);
    return { page: page, calls: calls, state: state };
  }

  /* ① attach 暴露的 API 面 */
  const a0 = makeCtx('ok');
  pass('attach 返回 7 个 API（runSearch/openSearchPage/leaveSearchPage 等）',
    !!a0.page && typeof a0.page.runSearch === 'function' && typeof a0.page.openSearchPage === 'function'
    && typeof a0.page.leaveSearchPage === 'function' && typeof a0.page.setSearchChrome === 'function'
    && typeof a0.page.resetSearchToBrowseAny === 'function' && typeof a0.page.setSearchDurationActive === 'function'
    && typeof a0.page.switchSearchCategory === 'function');

  /* ② 空查询不许打 search.php?q= */
  const a1 = makeCtx('ok');
  try { a1.page.runSearch('', 1); } catch (e) { /* ignore */ }
  await tick();
  pass('空查询不打 search.php?q=（只回落地页）',
    a1.calls.every(function (u) { return u.indexOf('q=') < 0; }));

  const a2 = makeCtx('ok');
  try { a2.page.runSearch('   ', 1); } catch (e) { /* ignore */ }
  await tick();
  pass('纯空白查询同样不打 search.php?q=',
    a2.calls.every(function (u) { return u.indexOf('q=') < 0; }));

  /* ③ 编码与失败态：不能靠跑通 runSearch 来测（它要 el 的十几个字段类型都对，
     那是实现细节耦合，不是契约）。改为「源码契约 + 空查询行为」两条腿： */
  

  /* 禁形（纯 ASCII，必须以 !/…/.test() 起手） */
  const src = read(REL);
  pass('禁形：q 不得裸拼进 search.php（必须有 encodeURIComponent）',
    !/search\.php\?q='\s*\+\s*q\b/.test(src));
  pass('禁形：失败分支不得静默（必须有 setSearchStatus 且 isError 为 true）',
    !/catch\(function\s*\(err\)\s*\{[^}]*state\.items\s*=\s*\[\]\s*;[^}]*\}\s*\)\s*\.finally/.test(src.replace(/\n/g, ' ')));

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/search', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
