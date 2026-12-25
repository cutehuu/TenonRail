'use strict';

/**
 * 首页推荐条渲染批量化：99 条逐条建 DOM → 一次 innerHTML + 容器委托。
 *
 * 防：!/appendChild/（不许回到逐条 append）
 * 防：!/reason/（accept 的 reason 字段形状不许改）
 * 防：!/innerHTML/（逐条 innerHTML 解析不许回来：串只赋一次）
 * 防：!/paintKind/（本刀不碰 extras 循环）
 * 防：!/tenonrailHomeRecStripVis.js/（本刀不碰结算件）
 */
/* 逻辑链必改字面（与方案逐字）：itemHtml(ctx, spec, pl) / scroller.innerHTML = html / bindDelegate(scroller, spec)
   / scroller.addEventListener('click', onRecClick) / closest('.home-work-item') / spec.catalogKind
   / accept(spec.probe / wrap.hidden / SdyHomeRecStripVis.extra */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/homeHejiTypeRec.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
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

function makeEnv(src) {
  const handlers = {};
  const scroller = {
    __html: '',
    handlers: {},
    addEventListener: function (n, fn) { this.handlers[n] = fn; handlers[n] = fn; },
    get innerHTML() { return this.__html; },
    set innerHTML(v) { this.__html = String(v); },
    get children() { return (String(this.__html || '').match(/data-rec-id="/g) || []).map(function () { return 1; }); },
  };
  const wrap = { hidden: false, id: 'w', getBoundingClientRect: function () { return { top: 10, bottom: 40, height: 30, left: 0, right: 300 }; }, querySelector: function () { return null; } };
  const probes = [];
  const docs = { getElementById: function (id) { return id === 'w' ? wrap : (id === 's' ? scroller : null); } };
  const sandbox = {
    JSON: JSON, Date: Date, Promise: Promise, console: console,
    document: docs,
    innerWidth: 400, innerHeight: 800,
    getComputedStyle: function () { return { textAlign: 'center' }; },
    TenonRailCrashLog: { accept: function (p, e) { probes.push([p, e]); } },
    /* 刀11 起 paint 的结算读数延后一帧；本套件用同步 rAF 桩保持原断言口径 */
    requestAnimationFrame: function (fn) { fn(); return 1; },
    SdyHomeRecStripVis: { extra: function (w, e) { return e; } },
  };
  sandbox.globalThis = sandbox;
  sandbox.global = sandbox;
  const parts = [
    sliceDecl(src, 'function $(id) {'),
    sliceDecl(src, 'function accept(probe, extra) {'),
    sliceDecl(src, 'function afterFrame(fn) {'),
    sliceDecl(src, 'function itemHtml(ctx, spec, pl) {'),
    sliceDecl(src, 'function onRecClick(e) {'),
    sliceDecl(src, 'function bindDelegate(scroller, spec, items) {'),
    sliceDecl(src, 'function paint(ctx, spec, items, poolN, reason) {'),
  ];
  if (parts.some(function (p) { return !p; })) return { api: null, scroller: scroller, wrap: wrap, probes: probes };
  const code = '(function (global) {\n' + parts.join('\n') + '\nreturn { itemHtml: itemHtml, onRecClick: onRecClick, bindDelegate: bindDelegate, paint: paint };\n})';
  const api = vm.runInNewContext(code, sandbox, { filename: 'homeHejiTypeRec.vm.js' })(sandbox);
  return { api: api, scroller: scroller, wrap: wrap, probes: probes, sandbox: sandbox };
}

async function run() {
  const src = read(REL);
  const paintBody = sliceDecl(src, 'function paint(ctx, spec, items, poolN, reason) {');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* L1 源码形状 */
  pass('L1 不再逐条 appendChild/逐条 innerHTML', /appendChild/.test(src.replace(/scroller\.appendChild\(renderItem/g, '')) === false
    && !/function renderItem\(/.test(src));
  pass('L1 批量的三件在（itemHtml/bindDelegate/onRecClick）',
    /function itemHtml\(ctx, spec, pl\)/.test(src) && /function bindDelegate\(scroller, spec, items\)/.test(src)
    && /function onRecClick\(e\)/.test(src));
  pass('L1 一次 innerHTML + 委托监听', /scroller\.innerHTML = html/.test(src)
    && /scroller\.addEventListener\('click', onRecClick\)/.test(src));
  pass('L1 点击语义逐字保留（catalogKind + accept 六字段）', /spec\.catalogKind/.test(src)
    && /accept\(spec\.probe/.test(src) && /reason: 'open'/.test(src) && /key: 'open-' \+ id/.test(src));
  pass('L1 结算与 paintKind 未动', /wrap\.hidden = !scroller\.children\.length;/.test(src)
    && /SdyHomeRecStripVis\.extra\(wrap/.test(src) && /function paintKind\(ctx, spec, items, poolN, reason\)/.test(src));
  pass('L1 委托有 closest 守卫', /e\.target\.closest \? e\.target\.closest\('\.home-work-item'\) : null/.test(src));
  pass('L1 名称转义走 escapeHtml', /ctx\.escapeHtml\(pl\.name \|\| spec\.fallback\)/.test(src));

  pass('L2 旧的逐条 innerHTML 形不许回来', src.length > 200 && !/btn\.innerHTML/.test(src));
  pass('L2 旧的每条挂监听形不许回来', src.length > 200 && !/btn\.addEventListener/.test(src));

  const env = makeEnv(src);
  if (!env.api) {
    ['L2 99 条一次落盘', 'L3 空数组/无 DOM 早退', 'L4 点击语义', 'L5 只挂一次监听', 'L6 转义']
      .forEach(function (n) { pass(n, false); });
  } else {
    const ctx = { escapeHtml: function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); } };
    const spec = { wrapId: 'w', scrollerId: 's', catalogKind: 'book', probe: 'home.rec.strip', fallback: '未命名', coverCh: '古', _openCatalog: null };
    const opened = [];
    spec._openCatalog = function (kind, id) { opened.push([kind, id]); };
    const items = [];
    for (let i = 0; i < 99; i++) items.push({ id: 500 + i, name: 'n' + i, cover_url: '' });

    let sets = 0;
    const desc = Object.getOwnPropertyDescriptor(env.scroller, 'innerHTML');
    Object.defineProperty(env.scroller, 'innerHTML', {
      get: desc.get,
      set: function (v) { sets += 1; desc.set.call(this, v); },
    });
    env.api.paint(ctx, spec, items, 0, 'ok');
    const html = env.scroller.__html || '';
    const n = (html.match(/data-rec-id="/g) || []).length;
    pass('L2 99 条一次落盘', n === 99 && sets <= 2 && env.wrap.hidden === false);

    const env3 = makeEnv(src);
    env3.api.paint(ctx, spec, [], 0, 'empty');
    const okEmpty = env3.wrap.hidden === true;
    const env3b = makeEnv(src);
    env3b.api.paint(ctx, { wrapId: 'nope', scrollerId: 's', probe: 'p', catalogKind: 'book' }, items, 0, 'ok');
    const noDom = env3b.probes.some(function (p) { return p[1] && p[1].reason === 'no-dom'; });
    pass('L3 空数组/无 DOM 早退', okEmpty && noDom);

    const handler = env.scroller.handlers['click'];
    let stopped = 0;
    env.probes.length = 0;
    handler.call(env.scroller, {
      target: { closest: function () { return { getAttribute: function () { return '507'; } }; } },
      stopPropagation: function () { stopped += 1; },
    });
    const last = env.probes[env.probes.length - 1];
    pass('L4 点击语义', opened.length === 1 && opened[0][0] === 'book' && String(opened[0][1]) === '507'
      && last && last[1].reason === 'open' && last[1].n === 1 && last[1].hid === 0 && last[1].poolN === 0
      && last[1].recId === '507' && last[1].key === 'open-507' && stopped === 1);

    const before = Object.keys(env.scroller.handlers).length;
    env.api.bindDelegate(env.scroller, { catalogKind: 'author', probe: 'p2' }, []);
    env.api.bindDelegate(env.scroller, { catalogKind: 'author', probe: 'p2' }, []);
    pass('L5 只挂一次监听', before === 1 && Object.keys(env.scroller.handlers).length === 1 && env.scroller.__tenonrailRecSpec.catalogKind === 'author');

    const env6 = makeEnv(src);
    env6.api.paint(ctx, { wrapId: 'w', scrollerId: 's', catalogKind: 'book', probe: 'p', fallback: 'f' }, [{ id: 1, name: '<img onerror=x>', cover_url: '' }], 0, 'ok');
    pass('L6 名称转义', /&lt;img onerror=x&gt;/.test(env6.scroller.__html || ''));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-rec-strip-batch', run: run };
