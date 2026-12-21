'use strict';
/**
 * moments · 域内独立套件（Q2 第 3 个新写的，第一个「带后端的大业务域」）
 *
 * 这个域 39 个 path、含完整 PHP API 层，没法像 user-works 那样全函数调用。
 * 所以只钉**筛选条 init 的四条行为契约**——它们都是"错了会真出事"的点：
 *
 *   ① 没有 #filterContainer 就**直接返回，不许发请求**（挂在首页/详情页也会加载这个文件，
 *      每个页面都发一次 get_users 就是纯浪费，且会把筛选条塞进不该有的页面）；
 *   ② 有 SdyFetchLane 时必须**走 lane**（lane 管并发/去重/取消），不许裸 fetch 绕过去；
 *   ③ `data.success` 为假或 `users` 不是数组时**不许 setFilterUsers**（脏数据不许进 UI）；
 *   ④ 失败的验收事件要 **persist:true**——失败要留痕，成功且快（<800ms）才不落库。
 *
 * 怎么测：文件是 IIFE 挂 `window`，Node 里先 `globalThis.window = globalThis`、
 * 再 mock `document` / `fetch` / `SdyFetchLane` / `TenonRailCrashLog`，就能真调 `init()`。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/tenonrailMomentsFilter.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 够用的假 DOM 节点：render 会碰 textContent / innerHTML / appendChild / classList 等 */
function fakeNode() {
  const n = {
    textContent: '', innerHTML: '', className: '', value: '',
    style: {}, dataset: {}, children: [],
    classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
    appendChild: function () {}, removeChild: function () {}, remove: function () {},
    setAttribute: function () {}, getAttribute: function () { return null; },
    addEventListener: function () {}, querySelector: function () { return null; },
    querySelectorAll: function () { return []; }
  };
  return n;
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
  const d = (map.domains || []).filter(function (x) { return x.id === 'moments'; })[0];
  pass('域 moments 在册且含 filter 件', !!d && (d.paths || []).indexOf(REL) >= 0);

  /* 在 Node 里把 window 指成 globalThis，再加载 */
  globalThis.window = globalThis;
  let loaded = false;
  try {
    require(path.join(repoRoot(), REL));
    loaded = typeof (globalThis.SdyMomentsFilter || {}).init === 'function';
  } catch (e) {
    loaded = false;
  }
  pass('SdyMomentsFilter 可加载且暴露 init', loaded);
  if (!loaded) return { ok: ok, lines: lines, fails: fails };

  const M = globalThis.SdyMomentsFilter;

  /* ── 契约① 没有容器 ⇒ 直接返回，不发请求 ─────────────── */
  let fetchCalls = 0;
  let laneCalls = 0;
  globalThis.document = { getElementById: function () { return null; } };
  globalThis.fetch = function () { fetchCalls += 1; return Promise.resolve({ json: function () { return Promise.resolve({ success: true, users: [] }); } }); };
  globalThis.SdyFetchLane = { run: function () { laneCalls += 1; return Promise.resolve({ success: true, users: [] }); } };
  globalThis.TenonRailCrashLog = { accept: function () {} };

  await M.init({});
  pass('无 #filterContainer 时 init 直接返回，不发 fetch、不走 lane', fetchCalls === 0 && laneCalls === 0);

  /* ── 契约② 有容器时必须走 SdyFetchLane ──────────────── */
  fetchCalls = 0; laneCalls = 0;
  let laneArgs = null;
  globalThis.document = {
    getElementById: function (id) { return fakeNode(); },
    createElement: function () { return fakeNode(); }
  };
  globalThis.SdyFetchLane = {
    run: function (url, tries, fn, tag) {
      laneCalls += 1;
      laneArgs = { url: url, tries: tries, tag: tag };
      return Promise.resolve({ success: true, users: [{ id: 1 }] });
    }
  };
  let setUsers = null;
  let rendered = 0;
  try {
    await M.init({ setFilterUsers: function (u) { setUsers = u; } });
  } catch (e) {
    /* render 内部可能因假 DOM 缺字段抛错；init 外层有 try/catch，不该冒到调用方 */
    rendered = -1;
  }
  pass('有 lane 时走 SdyFetchLane，不裸 fetch', laneCalls === 1 && fetchCalls === 0);
  pass('lane 收到 (url, 2, fn, \'moments\') 四参', !!laneArgs && /action=get_users/.test(laneArgs.url)
    && laneArgs.tries === 2 && laneArgs.tag === 'moments');
  pass('success 且 users 是数组时 setFilterUsers 收到数据', Array.isArray(setUsers) && setUsers.length === 1);

  /* ── 契约③ success 为假 ⇒ 不许 setFilterUsers ───────── */
  setUsers = null;
  globalThis.SdyFetchLane = {
    run: function () { return Promise.resolve({ success: false, users: [{ id: 9 }] }); }
  };
  try { await M.init({ setFilterUsers: function (u) { setUsers = u; } }); } catch (e) { /* 同上 */ }
  pass('success 为假时不 setFilterUsers（脏数据不进 UI）', setUsers === null);

  /* ── 契约④ 失败要 persist，成功且快不落库 ────────────── */
  let accepts = [];
  globalThis.TenonRailCrashLog = { accept: function (name, meta) { accepts.push({ name: name, meta: meta }); } };

  accepts = [];
  globalThis.SdyFetchLane = { run: function () { return Promise.resolve({ success: false }); } };
  try { await M.init({ setFilterUsers: function () {} }); } catch (e) { /* ignore */ }
  pass('失败时打验收事件且 persist=true',
    accepts.length > 0 && accepts[0].meta && accepts[0].meta.persist === true);

  /* 成功分支的 persist 依赖耗时，只能验"事件里有 persist 字段且是布尔" */
  accepts = [];
  globalThis.SdyFetchLane = { run: function () { return Promise.resolve({ success: true, users: [] }); } };
  try { await M.init({ setFilterUsers: function () {} }); } catch (e) { /* ignore */ }
  pass('成功时验收事件带布尔 persist（快则不落库）',
    accepts.length > 0 && typeof accepts[0].meta.persist === 'boolean');

  /* 禁形（纯 ASCII） */
  const src = read(REL);
  pass('禁形：不得绕过 fetch lane 直接裸 fetch 请求 get_users',
    !/fetch\(\s*'api\/moments\.php\?action=get_users'/.test(src));
  /* 真禁形：必须是 !/…/.test() 形态（少了 ! 就成了正向断言，analyzeSuiteL2 不认） */
  pass('禁形：无容器时不得继续往下走',
    !/if\s*\(!\s*filterContainer\s*\)\s*\{\s*var\s+t0/.test(src));
  pass('禁形：不得把 setFilterUsers 提到 success 判断之前',
    !/setFilterUsers\([^)]*\)\s*;\s*\n[^\n]*if\s*\(data\.success/.test(src));

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/moments', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
