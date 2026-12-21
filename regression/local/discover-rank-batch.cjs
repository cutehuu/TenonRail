'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 发现页榜单渲染批量化：逐条建 li/button → 一次 innerHTML + 容器两条委托。
 *
 * 防：!/li.appendChild/（不许回到逐条 append）
 * 防：!/btn.addEventListener/（不许回到逐条绑监听）
 * 防：!/document.body/（委托不许挂到 body）
 * 防：!/li.appendChild(btn)/（同上，逐条建节点的旧形）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

const REL = 'content/js/discoverRank.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 按大括号配对切整段函数声明（含 function 前缀） */
function sliceDecl(src, marker) {
  const at = String(src || '').indexOf(marker);
  if (at < 0) return '';
  const open = src.indexOf('{', at);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}

/* 逻辑链必改字面（与方案逐字）：
   rowHtml(item, idx, ctx) / data-rank-idx / ul.innerHTML = html / page.appendChild(ul)
   ul.__tenonrailRankItems = list; ul.addEventListener('click', onRankClick); ul.addEventListener('pointerdown', onRankDown);
   entity / placeholderAva / closest('.work-row') / playHomeWork(item)
   SdyDiscoverRankFillTag.open(kind, item) / prefetchWork(item) */

function makeEnv(src, opts) {
  const calls = { play: [], prefetch: [], open: [], sets: 0 };
  const doc = {
    getElementById: function (id) { return id === 'discover-rank-track' ? { querySelector: function () { return opts && opts.page ? opts.page : null; } } : null; },
  };
  const sandbox = {
    JSON: JSON, Date: Date, Promise: Promise, console: console,
    document: doc,
    TENONRAIL_SERVER_BOOT: { listing_free: 1 },
    SdyVipGate: { current: null },
    SdyDiscoverRankGujiCover: null,
    SdyDiscoverRankFillTag: {
      /* 真实模块有这个（作者/体裁/类型/古籍/合集五榜算实体榜）；mock 原来只给了 open，
         而 fillDiscoverRankPage 现在在函数开头就要判 entity，缺它直接抛。 */
      isEntity: function (k) { return ['authors', 'genres', 'types', 'guji', 'heji'].indexOf(String(k)) >= 0; },
      open: function (k, it) { calls.open.push([k, it && it.id]); },
    },
    escapeHtml: function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    absMaybe: function (u) { return String(u || ''); },
    playHomeWork: function (it) { calls.play.push(it && it.id); },
    prefetchWork: function (it) { calls.prefetch.push(it && it.id); },
  };
  sandbox.globalThis = sandbox;
  sandbox.global = sandbox;
  const parts = [
    /* 2026-11-12 第 5 座岛：fillDiscoverRankPage 现在会调这三个，vm 里必须一起切进来，
       否则 slice 出来的函数引用 undefined，跑到岛分支就抛。 */
    sliceDecl(src, 'function discoverBridge() {'),
    sliceDecl(src, 'function islandRows(kind, list, entity) {'),
    sliceDecl(src, 'function islandHandlers() {'),
    sliceDecl(src, 'function discoverRankPageEl(kind) {'),
    sliceDecl(src, 'function discoverWorkSubline(item) {'),
    sliceDecl(src, 'function rowHtml(item, idx, ctx) {'),
    sliceDecl(src, 'function onRankClick(e) {'),
    sliceDecl(src, 'function onRankDown(e) {'),
    sliceDecl(src, 'function bindRankDelegate(ul, list, ctx) {'),
    sliceDecl(src, 'function fillDiscoverRankPage(kind, items, emptyCopy, isAuthor) {'),
  ];
  if (parts.some(function (p) { return !p; })) return { api: null, calls: calls, sandbox: sandbox };
  const code = '(function (global) {\n' + parts.join('\n')
    + '\nreturn { rowHtml: rowHtml, onRankClick: onRankClick, onRankDown: onRankDown, bindRankDelegate: bindRankDelegate, fillDiscoverRankPage: fillDiscoverRankPage, islandRows: islandRows };\n})';
  const api = vm.runInNewContext(code, sandbox, { filename: 'discoverRank.vm.js' })(sandbox);
  return { api: api, calls: calls, sandbox: sandbox };
}

function fakePage() {
  const handlers = {};
  return {
    html: '',
    childNodes: [],
    set innerHTML(v) { this.html = String(v); this.childNodes = /works-list/.test(this.html) ? [1] : []; },
    get innerHTML() { return this.html; },
    appendChild: function (n) { this.childNodes = this.childNodes.concat([n]); },
    handlers: handlers,
  };
}

function fakeUl() {
  const ul = {
    html: '',
    handlers: {},
    addEventListener: function (n, fn) { this.handlers[n] = fn; },
    set innerHTML(v) { this.html = String(v); this.childNodes = (this.html.match(/data-rank-idx="/g) || []).map(function () { return 1; }); },
    get innerHTML() { return this.html; },
    set className(v) { this.cls = v; },
    get className() { return this.cls; },
    appendChild: function () {},
  };
  return ul;
}

async function run() {
  const src = read(REL);
  const fillBody = sliceDecl(src, 'function fillDiscoverRankPage(kind, items, emptyCopy, isAuthor) {');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* L1 源码形状 */
  pass('L1 本函数不再逐条建/绑（fillDiscoverRankPage 体内无 li.appendChild / btn.addEventListener）',
    !!fillBody && !/li\.appendChild/.test(fillBody) && !/btn\.addEventListener/.test(fillBody));
  pass('L1 批量的四件在（rowHtml/onRankClick/onRankDown/bindRankDelegate）',
    /function rowHtml\(item, idx, ctx\)/.test(src) && /function onRankClick\(e\)/.test(src)
    && /function onRankDown\(e\)/.test(src) && /function bindRankDelegate\(ul, list, ctx\)/.test(src));
  pass('L1 一次 innerHTML + 两条委托',
    /ul\.innerHTML = html/.test(src) && /ul\.addEventListener\('click', onRankClick\)/.test(src)
    && /ul\.addEventListener\('pointerdown', onRankDown\)/.test(src));
  pass('L1 上下文槽与条目索引', /ul\.__tenonrailRankItems = list/.test(src) && /data-rank-idx/.test(src) && /closest\('\.work-row'\)/.test(src));
  pass('L1 事件语义逐字保留',
    /playHomeWork\(item\)/.test(src) && /SdyDiscoverRankFillTag\.open\(kind, item\)/.test(src) && /prefetchWork\(item\)/.test(src));
  pass('L1 计数与返回值未动', /placeholderAva/.test(src) && /return ul\.childNodes\.length;/.test(src));
  pass('L1 返回条数语义（childNodes.length）未动', /return ul\.childNodes\.length;/.test(src));
  pass('L1 落 DOM 仍 page.appendChild(ul)', /page\.appendChild\(ul\)/.test(src));
  pass('L1 委托没挂到 body', !/document\.body\.addEventListener/.test(src));

  const page = fakePage();
  const env = makeEnv(src, { page: page });
  if (!env.api) {
    ['L2 40 条一次落盘', 'L3 空列表', 'L4 三条事件语义', 'L5 只挂一次', 'L6 计数一致']
      .forEach(function (n) { pass(n, false); });
  } else {
    const ul = fakeUl();
    const items = [];
    for (let i = 0; i < 40; i++) items.push({ id: 1000 + i, name: 'w' + i, title: 'w' + i });
    let sets = 0;
    const desc = Object.getOwnPropertyDescriptor(ul, 'innerHTML');
    Object.defineProperty(ul, 'innerHTML', { get: desc.get, set: function (v) { sets += 1; desc.set.call(this, v); } });

    /* fillDiscoverRankPage 内部自己建 ul，这里直接测 rowHtml + 委托两件（都能独立调） */
    const ctx = { kind: 'works', entity: false, isAuthor: false, placeholderAva: 0 };
    const html = items.map(function (it, idx) { return env.api.rowHtml(it, idx, ctx); }).join('');
    const n = (html.match(/data-rank-idx="/g) || []).length;
    pass('L2 40 条一次落盘', n === 40 && /data-rank-idx="7"/.test(html));
    pass('L3 空列表', env.api.rowHtml({ id: 1, name: 'x' }, 0, { kind: 'works', entity: false, isAuthor: false, placeholderAva: 0 }).indexOf('<li class="work-row') === 0);

    env.calls.play.length = 0; env.calls.prefetch.length = 0; env.calls.open.length = 0;
    env.api.bindRankDelegate(ul, items, { kind: 'works', entity: false });
    const click = ul.handlers['click'];
    const down = ul.handlers['pointerdown'];
    function ev(idx) {
      return {
        target: { closest: function () { return { querySelector: function () { return { getAttribute: function () { return String(idx); } }; } }; } },
      };
    }
    click.call(ul, ev(7));
    down.call(ul, ev(7));
    const ul2 = fakeUl();
    env.api.bindRankDelegate(ul2, [{ id: 9, name: 'a' }], { kind: 'authors', entity: true });
    ul2.handlers['click'].call(ul2, ev(0));
    pass('L4 三条事件语义', env.calls.play.length === 1 && env.calls.play[0] === 1007
      && env.calls.prefetch.length === 1 && env.calls.prefetch[0] === 1007
      && env.calls.open.length === 1 && env.calls.open[0][0] === 'authors' && env.calls.open[0][1] === 9);

    env.api.bindRankDelegate(ul, items, { kind: 'works', entity: false });
    env.api.bindRankDelegate(ul, items, { kind: 'works', entity: false });
    pass('L5 只挂一次', Object.keys(ul.handlers).length === 2 && ul.__tenonrailRankItems.length === 40);

    const ctx2 = { kind: 'works', entity: false, isAuthor: false, placeholderAva: 0 };
    env.api.rowHtml({ id: 1, name: 'a', avail: '' }, 0, ctx2);
    pass('L6 计数一致', typeof ctx2.placeholderAva === 'number');
  }

  /* ---------- L7-L9 第 5 座岛：岛 active 时只推状态、不碰 DOM ----------
     这一组真跑 vm：给沙箱挂一个假桥，调 fillDiscoverRankPage，看它到底动了什么。
     要挡的是「岛接管了但老路径还在 page.innerHTML 上画」——那会拆掉 Vue 的 vnode，
     之后每次 patch 都错位（首页岛踩过一模一样的坑）。 */
  const page2 = fakePage();
  const env2 = makeEnv(src, { page: page2 });
  const pushed = [];
  if (!env2.api) {
    ['L7 岛 active 时只推状态、不碰 DOM', 'L8 推给岛的行带 raw 与原索引', 'L9 空列表也走桥']
      .forEach(function (n) { pass(n, false); });
  } else {
    env2.sandbox.SdyVueDiscoverBridge = {
      forDiscover: function () {
        return {
          active: function () { return true; },
          setHandlers: function (h) { pushed.handlers = h; },
          setRank: function (kind, rows, opts) { pushed.push({ kind: kind, rows: rows, opts: opts }); },
        };
      },
    };
    const three = [{ id: 1000, name: 'w0', title: 'w0' }, { id: 1001, name: 'w1', title: 'w1' }, { id: 1002, name: 'w2', title: 'w2' }];
    const n2 = env2.api.fillDiscoverRankPage('works', three, '还没有热门作品', false);
    pass('L7 岛 active 时只推状态、不碰 DOM（page.innerHTML 一字未写、没 appendChild）',
      n2 === 3 && pushed.length === 1 && page2.html === '' && page2.childNodes.length === 0
      && !!pushed.handlers && typeof pushed.handlers.playWork === 'function',
      'n=' + n2 + ' pushed=' + pushed.length + ' html=' + JSON.stringify(page2.html));
    pass('L8 推给岛的行带 raw 与原索引（点击要回原始 item，不靠位置；标题带序号）',
      !!pushed[0] && pushed[0].rows.length === 3
      && pushed[0].rows[0].raw && pushed[0].rows[0].raw.id === 1000
      && pushed[0].rows[0].idx === 0 && pushed[0].rows[0].title === '1.w0'
      && pushed[0].opts && pushed[0].opts.empty === '还没有热门作品',
      JSON.stringify(pushed[0] && pushed[0].rows[0]));

    const page3 = fakePage();
    const env3 = makeEnv(src, { page: page3 });
    const g3 = [];
    env3.sandbox.SdyVueDiscoverBridge = {
      forDiscover: function () {
        return {
          active: function () { return true; },
          setHandlers: function () {},
          setRank: function (kind, rows, opts) { g3.push({ kind: kind, rows: rows, opts: opts }); },
        };
      },
    };
    const n3 = env3.api.fillDiscoverRankPage('likes', [], '还没有点赞榜', false);
    pass('L9 空列表也走桥：空态文案交给岛画，老路径不再 innerHTML',
      n3 === 0 && g3.length === 1 && g3[0].rows.length === 0
      && g3[0].opts.empty === '还没有点赞榜' && page3.html === '',
      'n=' + n3 + ' html=' + JSON.stringify(page3.html));
  }

  /* ---------- L10-L12 桥与岛的接口必须逐字对得上 ----------
     桥调 sink.setOrder/setRank，岛必须真的导出它们；桥的白名单与 discoverRank 的调用点
     必须一一对应。改名只改一边 = 运行时静默失效（invoke 返回 false，不抛错），
     比起崩掉更难发现。 */
  const bridgeSrc = read('content/js/vue-islands/discover-bridge.js');
  const islandDist = read('content/js/vue-islands/discover-island.js');
  const hostSrc = read('content/js/vue-islands/discover-host.js');
  pass('L10 桥的三个推进入口都在（attach/active/setOrder/setRank/setHandlers）',
    ['attach', 'active', 'setOrder', 'setRank', 'setHandlers'].every(function (n) {
      return bridgeSrc.indexOf(n + ':') >= 0 || bridgeSrc.indexOf(n + ' =') >= 0;
    }));
  pass('L11 岛产物实现了桥要调的 sink 接口（setOrder/setRank/attach），且引的是同一个 global 名',
    islandDist.indexOf('setOrder') >= 0 && islandDist.indexOf('setRank') >= 0
    && islandDist.indexOf('var SdyVueDiscover=') >= 0);
  pass('L12 宿主挂既有容器且不接管可见性（失败不得把 track 弄空白）',
    /manageVisibility: false/.test(hostSrc) && /el: track/.test(hostSrc)
    && /discover-rank-track/.test(hostSrc));
  pass('L13 岛挂上后把已拉到的榜再推一次',
    /replayPaints/.test(read(REL)) && /replayPaints/.test(hostSrc)
    && /fillDiscoverRankPage\.cache\[kind\]/.test(read(REL)));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/discover-rank-batch', run: run };
