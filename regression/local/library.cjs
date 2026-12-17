'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * library · 域内独立套件（Q2 第 8 个）
 *
 * 域级判「深链」（663 行、31 处 getElementById），但**列表这一层的链很浅**：
 * `setCachedPlaylists(data)` 是**已导出的**入口，它内部调 `renderList()`，
 * 而 `renderList` 只碰 3 个节点：`#library-created` / `#library-favorited` / `#library-status`
 * （每个只用 `innerHTML` 与 `textContent`）。
 * ⇒ **DOM mock = 1 个 API（getElementById）+ 3 个假节点**，在「三段法则」的 3 个预算内，
 *    不需要插桩、不需要猜 10 个字段类型，深测。
 *
 * 六条业务契约：
 *   ① 未登录**不许把缓存里的听单画出来**（退出登录／切号后必须清屏，只留「登录后查看听单」）。
 *   ② 空态文案两两不同：自建「暂无自建听单」／收藏「暂无收藏听单」——串台会让用户以为数据丢了。
 *   ③ 卡片数与数据条数一致（自建 + 收藏分开渲染，不重复不丢）。
 *   ④ 听单名必须转义（`<img onerror>` 不许原样进 innerHTML）。
 *   ⑤ 封面兜底：没有 `cover_url` 时给默认封面，不许输出空 `src`（空 src 会按当前页地址再请求一次）。
 *   ⑥ `setCachedPlaylists` 对缺字段容错（`{}` 也要变成空数组而不是 undefined），
 *      且离线库写入失败不许拖垮渲染。
 *
 * 已知缺陷 → **已于 SEC-ESCAPE-4 修掉并锁死在下方断言里**（2026-11-09）：
 *   a. `escapeHtml` 曾只转 `& < >`、**不转引号**，却用来拼 `src="..."` 属性
 *      ⇒ 封面 URL 里带 `"` 可打断属性。现：五字符全转。
 *   b. `data-pl-id="' + pl.id + '"` 里的 id **完全未转义**。现：包 `escapeHtml`。
 *   **谁把这两处改回去，本套件立刻红。**
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

const MOD = 'content/js/tenonrailLibrary.js';
const DEFAULT_COVER = 'https://example.com/avafav/default_tingdan.png';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 造一个最小运行环境：1 个 DOM API（getElementById）+ 假 app + 假离线库 */
function makeEnv(opts) {
  const o = opts || {};
  const nodes = {
    'library-created': { innerHTML: '', textContent: '' },
    'library-favorited': { innerHTML: '', textContent: '' },
    'library-status': { innerHTML: '', textContent: '' },
  };
  const rec = { storeCalls: [], loggedIn: o.loggedIn !== false, nodes: nodes };

  const win = {};
  win.TenonRailNativeApp = {
    fetchJson: function () { return Promise.resolve({}); },
    apiBase: function () { return '/api'; },
    currentUser: function () { return { logged_in: rec.loggedIn }; },
  };
  if (o.store !== false) {
    win.TenonRailOfflineStore = {
      setPlaylistsList: function (payload) {
        rec.storeCalls.push(payload);
        if (o.storeThrows) return Promise.reject(new Error('idb boom'));
        return Promise.resolve(1);
      },
      getPlaylistsList: function () { return Promise.resolve({ created: [], favorited: [] }); },
    };
  }

  const sandbox = {
    window: win,
    document: {
      getElementById: function (id) { return nodes[id] || null; },
      body: {}, documentElement: {}, querySelector: function () { return null; },
      createElement: function () { return {}; },
    },
    console: console, Date: Date, Math: Math, String: String, Object: Object, JSON: JSON,
    Number: Number, Array: Array, RegExp: RegExp, parseInt: parseInt, isNaN: isNaN,
    Promise: Promise, setTimeout: setTimeout, URLSearchParams: URLSearchParams,
    alert: function () {}, location: { href: '' },
    localStorage: { getItem: function () { return null; }, setItem: function () {} },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read(MOD), sandbox, { filename: 'tenonrailLibrary.js' });
  rec.api = win.TenonRailLibrary;
  rec.win = win;
  return rec;
}

function countCards(html) {
  return (String(html || '').match(/class="library-card"/g) || []).length;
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

  const src = read(MOD);

  /* ── ⓪ 域在册 ───────────────────────────────────────────── */
  const map = JSON.parse(read('regression/domains/path-map.json') || '{}');
  const d = (map.domains || []).filter(function (x) { return x.id === 'library'; })[0];
  const paths = (d && d.paths) || [];
  pass('域 library 在册', !!d);
  pass('paths 覆盖 tenonrailLibrary.js（入口件）', paths.indexOf(MOD) >= 0);
  pass('paths 覆盖 tenonrailCatalogWorksScroll.js（滚动件同域）',
    paths.indexOf('content/js/tenonrailCatalogWorksScroll.js') >= 0);

  let env = null;
  try { env = makeEnv({ loggedIn: true }); } catch (e) { env = null; }
  pass('入口件可在最小环境加载（1 个 DOM API + 3 个假节点即可测）', !!env);
  pass('导出面含 setCachedPlaylists（本套件用它驱动渲染）',
    !!env && typeof env.api.setCachedPlaylists === 'function');
  if (!env) return { ok: false, lines: lines, fails: fails };

  const DATA = {
    created: [{ id: 11, name: '我的听单甲', track_count: 3, is_mine: true }],
    favorited: [{ id: 22, name: '收藏听单乙', track_count: 7, cover_url: 'https://cdn.x/c.png' }],
  };

  /* ── ① 未登录不许画出缓存 ───────────────────────────────── */
  env.loggedIn = true;
  env.api.setCachedPlaylists(DATA);
  pass('已登录：两张卡片都渲染出来（前置条件）',
    countCards(env.nodes['library-created'].innerHTML) === 1
    && countCards(env.nodes['library-favorited'].innerHTML) === 1);

  env.loggedIn = false;
  env.api.setCachedPlaylists(DATA);      // 退出登录后同一份缓存再渲染一次
  pass('未登录：状态位显示「登录后查看听单」',
    env.nodes['library-status'].textContent === '登录后查看听单');
  pass('未登录：自建列表必须清屏（缓存不许漏出来）',
    env.nodes['library-created'].innerHTML === '');
  pass('未登录：收藏列表必须清屏（缓存不许漏出来）',
    env.nodes['library-favorited'].innerHTML === '');

  /* ── ② 空态文案两两不同 ─────────────────────────────────── */
  const e2 = makeEnv({ loggedIn: true });
  e2.api.setCachedPlaylists({});         // 缺字段：必须容错成空数组
  pass('空缓存：自建空态文案正确', e2.nodes['library-created'].innerHTML.indexOf('暂无自建听单') >= 0);
  pass('空缓存：收藏空态文案正确', e2.nodes['library-favorited'].innerHTML.indexOf('暂无收藏听单') >= 0);
  pass('空缓存：两个空态文案不串台（自建里不许出现「收藏」）',
    e2.nodes['library-created'].innerHTML.indexOf('收藏') < 0);
  pass('setCachedPlaylists({}) 不抛、且清掉状态位',
    e2.nodes['library-status'].textContent === '');

  /* ── ③④ 卡片数与转义 ───────────────────────────────────── */
  const e3 = makeEnv({ loggedIn: true });
  e3.api.setCachedPlaylists({
    created: [{ id: 1, name: 'A', track_count: 1 }, { id: 2, name: 'B', track_count: 2 }],
    favorited: [],
  });
  pass('卡片数与数据条数一致（自建 2 条 → 2 张卡）',
    countCards(e3.nodes['library-created'].innerHTML) === 2);
  pass('元信息渲染：首数',
    e3.nodes['library-created'].innerHTML.indexOf('1 首') >= 0);
  /* 「我的」标记只应出现在 is_mine 为真的卡上（上面两条数据都没带这个字段，故单独造一条）*/
  const e3b = makeEnv({ loggedIn: true });
  e3b.api.setCachedPlaylists({
    created: [{ id: 4, name: 'M', track_count: 5, is_mine: true }],
    favorited: [{ id: 5, name: 'N', track_count: 6 }],
  });
  pass('「我的」标记只出现在自建且 is_mine 的卡上',
    e3b.nodes['library-created'].innerHTML.indexOf('· 我的') >= 0
    && e3b.nodes['library-favorited'].innerHTML.indexOf('· 我的') < 0);

  const e4 = makeEnv({ loggedIn: true });
  e4.api.setCachedPlaylists({
    created: [{ id: 3, name: '<img src=x onerror=alert(1)>', track_count: 1 }], favorited: [],
  });
  const xssHtml = e4.nodes['library-created'].innerHTML;
  pass('听单名必须转义（<img onerror> 不许原样进 innerHTML）',
    xssHtml.indexOf('<img src=x onerror=alert(1)>') < 0 && xssHtml.indexOf('&lt;img') >= 0);

  /* ── ⑤ 封面兜底 ─────────────────────────────────────────── */
  pass('无 cover_url 时给默认封面（不许输出空 src）',
    e3.nodes['library-created'].innerHTML.indexOf(DEFAULT_COVER) >= 0);
  /* 封面带值那条必须用**新环境**：上面 env 已经被「未登录清屏」那一步清成空串了，
     拿它读 innerHTML 只会读到空（我第一次就是这么写错的）。 */
  const e5b = makeEnv({ loggedIn: true });
  e5b.api.setCachedPlaylists({ created: [], favorited: [{ id: 6, name: 'C', track_count: 2, cover_url: 'https://cdn.x/c.png' }] });
  pass('有 cover_url 时原样使用（不套默认封面）',
    e5b.nodes['library-favorited'].innerHTML.indexOf('https://cdn.x/c.png') >= 0
    && e5b.nodes['library-favorited'].innerHTML.indexOf(DEFAULT_COVER) < 0);

  /* ── ⑥ 离线库写入 ───────────────────────────────────────── */
  const e5 = makeEnv({ loggedIn: true });
  e5.api.setCachedPlaylists(DATA);
  pass('缓存会同步写离线库（created/favorited 两数组都带）',
    e5.storeCalls.length === 1
    && Array.isArray(e5.storeCalls[0].created) && Array.isArray(e5.storeCalls[0].favorited)
    && e5.storeCalls[0].created.length === 1 && e5.storeCalls[0].favorited.length === 1);
  const e6 = makeEnv({ loggedIn: true, storeThrows: true });
  let threw = false;
  try { e6.api.setCachedPlaylists(DATA); } catch (e) { threw = true; }
  pass('离线库写入失败不许拖垮渲染（catch 掉、卡片照出）',
    !threw && countCards(e6.nodes['library-created'].innerHTML) === 1);
  const e7 = makeEnv({ loggedIn: true, store: false });
  let threw7 = false;
  try { e7.api.setCachedPlaylists(DATA); } catch (e) { threw7 = true; }
  pass('没有离线库（隐私模式）也要能渲染',
    !threw7 && countCards(e7.nodes['library-created'].innerHTML) === 1);

  /* ── ⑥b 修好之后的锁：引号必须转、id 必须转（SEC-ESCAPE-4）──
     这两条是**以前不敢写**的（写了就等于把坏行为锁死）。修完必须写死。 */
  const e8 = makeEnv({ loggedIn: true });
  e8.api.setCachedPlaylists({
    created: [{ id: '9" onmouseover="alert(1)', name: 'a"b', track_count: 1 }], favorited: [],
  });
  const attrHtml = e8.nodes['library-created'].innerHTML;
  pass('属性位：pl.id 带引号时 data-pl-id 里不许出现裸引号（不许打断属性）',
    attrHtml.indexOf('onmouseover="alert(1)"') < 0 && attrHtml.indexOf('9&quot;') >= 0);
  pass('文本位：听单名里的引号必须转成实体（a&quot;b），不许原样吐引号',
    attrHtml.indexOf('a&quot;b') >= 0);

  /* ── ⑦ 禁形（纯 ASCII，!/…/.test() 形态，长度足以避开「裸标识符判假」）── */
  pass('禁形：听单名不得绕过 escapeHtml 直接拼进 HTML',
    !/\+\s*pl\.name\s*\+/.test(src));
  pass('禁形：本模块不得用 document.write 注入内容',
    !/document\s*\.\s*write\s*\(/.test(src));

  /* ── ⑧ 第 14 刀第三张：听单岛只投影，旧节点留下 ── */
  const php = read('content/partials/panel-library.php');
  const lHost = read('content/js/vue-islands/library-host.js');
  const lBridge = read('content/js/vue-islands/library-bridge.js');
  const lIsland = read('content/js/vue-islands/library-island.js');
  pass('paths 覆盖听单岛产物', paths.indexOf('content/js/vue-islands/library-island.js') >= 0);
  pass('听单面板仍含旧 id 与宿主节点',
    php.indexOf('id="panel-library"') >= 0
      && php.indexOf('id="btn-library-new"') >= 0
      && php.indexOf('id="library-status"') >= 0
      && php.indexOf('id="library-created"') >= 0
      && php.indexOf('id="library-favorited"') >= 0
      && php.indexOf('id="library-vue-host"') >= 0);
  pass('听单岛默认 vue，挂不上留旧列表，点击点旧卡',
    lHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
      && lHost.indexOf("var FLAG_KEY = 'tenonrail-vue-library'") >= 0
      && lHost.indexOf('不进首包清单') >= 0
      && lIsland.indexOf('library-vue-mine') >= 0
      && lIsland.indexOf("getElementById('library-created')") < 0
      && lIsland.indexOf('openPlaylist') < 0
      && /ALLOW = \{ openCreated: true, openFav: true, create: true \}/.test(lBridge)
      && src.indexOf('ensureLibraryVue') >= 0
      && src.indexOf('pushVueLibrary') >= 0);

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/library', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
