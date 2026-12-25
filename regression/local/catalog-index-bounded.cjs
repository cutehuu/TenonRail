'use strict';

/**
 * 目录索引有界化：1500 条上限 + 去签名 + 合并落盘。
 *
 * 防：!/miniPlaylistLoad\.js/（本刀不改消费方）
 * 防：账号键不碰（本刀不动收藏/历史两个账号键）
 * 防：!/b\.items\[id\] = it;/（不许把整行（含签名 URL）原样存盘）
 * 防：!/writeBag\(\);\s*\n\s*\}\s*\n\s*function contentBase/（mergeItems 之后不许直接整包写）
 */
// 防：!/tenonrail_acct_*/（本刀不动收藏/历史两个账号键；放行注释里，避免块注释被提前闭合）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/tenonrailCatalogIndex.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function sliceBlock(src, startMarker) {
  const at = String(src || '').indexOf(startMarker);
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

/* 只装这些函数：模块尾部有启动代码（tick/pump），整份加载会打到无关全局 */
const FNS = ['function readBag() {', 'function trimBag() {', 'function slimRow(it) {', 'function flush() {',
  'function schedule() {', 'function matchKind(item, kind, info) {', 'function listFor(kind, info) {',
  'function aroundFromLocal(kind, info, curId) {', 'function mergeItems(rows) {'];

function factorySrc(src) {
  const parts = FNS.map(function (m) { return sliceBlock(src, m); });
  if (parts.some(function (p) { return !p; })) return '';
  return '(function (global, bagRef) {\n'
    + 'var KEY = "tenonrail_catalog_index_v1";\n'
    + 'var MAX_ITEMS = 1500;\n'
    + 'var bag = null;\n'
    + 'var dirty = false;\n'
    + 'var timer = 0;\n'
    + parts.join('\n')
    + '\nreturn { readBag: readBag, trimBag: trimBag, slimRow: slimRow, flush: flush, schedule: schedule,'
    + ' listFor: listFor, aroundFromLocal: aroundFromLocal, mergeItems: mergeItems,'
    + ' state: function () { return { dirty: dirty, timer: timer, n: bag && bag.order ? bag.order.length : 0 }; } };\n'
    + '})';
}

function makeEnv(src, opts) {
  const store = (opts && opts.store) || {};
  const timers = [];
  const handlers = {};
  const c = { sets: 0, gets: 0, keys: [] };
  const sandbox = {
    JSON: JSON, Date: Date, Promise: Promise, console: console,
    localStorage: {
      getItem: function (k) { c.gets += 1; return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem: function (k, v) { c.sets += 1; c.keys.push([k, String(v).length]); store[k] = String(v); },
    },
    setTimeout: function (fn) { timers.push(fn); return timers.length; },
    addEventListener: function (n, fn) { handlers[n] = fn; },
    document: { visibilityState: 'visible', addEventListener: function (n, fn) { handlers['doc:' + n] = fn; } },
  };
  sandbox.globalThis = sandbox;
  sandbox.global = sandbox;
  const code = factorySrc(src);
  if (!code) return { api: null, c: c, store: store, timers: timers, handlers: handlers };
  const api = vm.runInNewContext(code, sandbox, { filename: 'tenonrailCatalogIndex.vm.js' })(sandbox, null);
  return { api: api, c: c, store: store, timers: timers, handlers: handlers };
}

function runTimers(env) {
  const list = env.timers.splice(0, env.timers.length);
  list.forEach(function (fn) { fn(); });
}

function rows(n, opts) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ id: 10000 + i, cid: 1, zongmc: 'w' + i, updated_at: '2026-10-29 00:00:' + String(i % 60).padStart(2, '0'),
      playback_url: 'https://x/' + i, _audioExpiresAt: 1, pad: (opts && opts.pad) || '' });
  }
  return out;
}

async function run() {
  const src = read(REL);
  const mergeBody = sliceBlock(src, 'function mergeItems(rows) {');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* L0/L1 源码形状 */
  const shape = ['MAX_ITEMS', 'trimBag()', 'slimRow(it)', 'order.length > MAX_ITEMS', 'delete bag.items[oldId]', "visibilityState === 'hidden'", 'setTimeout(flush, 0)',
    'setItem(KEY, JSON.stringify(bag))', 'pagehide', 'visibilitychange', 'schedule()'];
  const missing = shape.filter(function (t) { return src.indexOf(t) < 0; });
  pass('L0 六环字面在源码里（缺：' + (missing.join(',') || '无') + '）', missing.length === 0);
  pass('L1 mergeItems 内不再直接整包写', !!mergeBody && !/writeBag\(\)/.test(mergeBody) && /trimBag\(\)/.test(mergeBody) && /schedule\(\)/.test(mergeBody));
  pass('L1 aroundFromLocal 签名未变', /function aroundFromLocal\(kind, info, curId\)/.test(src));
  pass('L1 索引不存签名 URL', !!mergeBody && /var it = slimRow\(rows\[i\]\);/.test(mergeBody) && !/b\.items\[id\] = rows\[i\]/.test(mergeBody));

  const env = makeEnv(src, {});
  if (!env.api) {
    ['L2 2000 行收敛到 1500', 'L3 落盘 ≤500KB', 'L4 淘汰 id 返回 null', 'L5 无签名字段', 'L6 同拍合并落盘', 'L7 旧包读后收敛']
      .forEach(function (n) { pass(n, false); });
  } else {
    env.api.mergeItems(rows(2000));
    const st = env.api.state();
    pass('L2 2000 行收敛到 1500', st.n === 1500);
    runTimers(env);
    const bag = JSON.parse(env.store['tenonrail_catalog_index_v1'] || '{}');
    const bytes = String(env.store['tenonrail_catalog_index_v1'] || '').length;
    pass('L3 落盘 ≤500KB', bytes > 0 && bytes <= 500 * 1024);
    const firstKept = bag.order[0];
    const idNum = Number(firstKept);
    pass('L4 淘汰 id 返回 null', idNum >= 10500 && env.api.aroundFromLocal('genre', { cid: 1 }, '1') === null);
    pass('L5 无签名字段', !bag.items[firstKept].playback_url && !bag.items[firstKept]._audioExpiresAt);

    const env6 = makeEnv(src, {});
    env6.api.mergeItems(rows(10));
    env6.api.mergeItems(rows(10));
    env6.api.mergeItems(rows(10));
    runTimers(env6);
    pass('L6 同拍合并落盘', env6.c.sets === 1);

    const legacy = { since: '', order: [], items: {} };
    for (let i = 0; i < 3000; i++) { legacy.order.push(String(i)); legacy.items[String(i)] = { id: i, cid: 1 }; }
    const env7 = makeEnv(src, { store: { tenonrail_catalog_index_v1: JSON.stringify(legacy) } });
    env7.api.readBag();
    runTimers(env7);
    const bag7 = JSON.parse(env7.store['tenonrail_catalog_index_v1'] || '{}');
    pass('L7 旧包读后收敛', (bag7.order || []).length === 1500);
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/catalog-index-bounded', run: run };
