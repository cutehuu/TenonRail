'use strict';

/**
 * 页面快照写入合并：同一 tick 内多次 write 只落盘一次；读走内存包；关页同步兜底。
 *
 * 防：!/tenonrailFetchLane.js/（本刀不改车道接线）
 * 防：!/tenonrailCatalogIndex.js/（本刀不碰索引那把 3MB 写）
 * 防：!/JSON\.parse\(global\.localStorage\.getItem/（write 体内不许每次重读整包）
 * 防：!/setItem\(KEY, JSON\.stringify\(bag\)\)/（旧的「每次整包写」形不许回来）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/tenonrailPageLast.js';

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
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  return '';
}

function makeEnv(opts) {
  const store = {};
  const c = { gets: 0, sets: 0, setKeys: [], timers: [], handlers: {}, throwOnSet: 0 };
  const timers = [];
  const sandbox = {
    JSON: JSON,
    Date: Date,
    Promise: Promise,
    localStorage: {
      getItem: function (k) {
        c.gets += 1;
        return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
      },
      setItem: function (k, v) {
        c.sets += 1;
        c.setKeys.push(k);
        if (opts && opts.throwOnSet && c.sets <= opts.throwOnSet) throw new Error('quota');
        store[k] = String(v);
      },
    },
    setTimeout: function (fn) { timers.push(fn); return timers.length; },
    clearTimeout: function () { /* noop */ },
    addEventListener: function (name, fn) { c.handlers[name] = fn; },
    document: {
      visibilityState: 'visible',
      addEventListener: function (name, fn) { c.handlers['doc:' + name] = fn; },
    },
    console: console,
  };
  sandbox.globalThis = sandbox;
  sandbox.global = sandbox;
  vm.runInNewContext(read(REL), sandbox, { filename: 'tenonrailPageLast.vm.js' });
  return { api: sandbox.SdyPageLast, c: c, store: store, timers: timers, sandbox: sandbox };
}

function runTimers(env) {
  const list = env.timers.splice(0, env.timers.length);
  list.forEach(function (fn) { fn(); });
}

function bagOf(env) {
  const raw = env.store['tenonrail_page_last_v1'];
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

async function run() {
  const src = read(REL);
  const writeBody = sliceBlock(src, 'function write(url, data) {');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* L0 源码形状（逻辑链六环逐字） */
  const shape = ['bagCache', 'global.localStorage.getItem(KEY)', 'write(url, data)', 'bag[String(url || \'\')] = { data: data };', 'dirty',
    'setTimeout(flush, 0)', 'setItem(KEY, raw)', 'read(url)', 'pagehide', 'visibilitychange', 'flush()', 'deliver'];
  const missing = shape.filter(function (t) { return src.indexOf(t) < 0; });
  pass('L0 六环字面在源码里（缺：' + (missing.join(',') || '无') + '）', missing.length === 0);
  pass('L1 write 体内不再每次重读整包', !!writeBody && !/JSON\.parse\(global\.localStorage\.getItem/.test(writeBody));
  pass('L1 旧的整体写形不回来', !/setItem\(KEY, JSON\.stringify\(bag\)\)/.test(src));
  pass('L1 导出面仍在（read/write/deliver）', /SdyPageLast\s*=\s*\{/.test(src) && /deliver:\s*deliver/.test(src));

  const env = makeEnv({});
  if (!env.api || typeof env.api.deliver !== 'function') {
    ['L2 19 写合一次', 'L3 12 条上限', 'L4 写后即读', 'L5 180KB 拒存', 'L6 pagehide 兜底', 'L7 配额错不抛']
      .forEach(function (n) { pass(n, false); });
  } else {
    /* 走公开入口 deliver(url, scope, net)：pageish(scope,url) 为真才落快照 */
    const UA = 'works.php?cid=1';
    for (let i = 0; i < 19; i++) env.api.deliver('u' + i + '&' + UA, 'home', Promise.resolve({ i: i, pad: 'x'.repeat(64) }));
    await Promise.resolve();
    runTimers(env);
    pass('L2 19 写合一次', env.c.sets === 1 && env.c.gets === 1 && env.c.setKeys[0] === 'tenonrail_page_last_v1');

    const env3 = makeEnv({});
    for (let i = 0; i < 13; i++) env3.api.deliver('k' + i + '&' + UA, 'home', Promise.resolve({ i: i }));
    await Promise.resolve();
    runTimers(env3);
    const bag3 = bagOf(env3) || {};
    pass('L3 12 条上限', Object.keys(bag3).length === 12 && !bag3['k0&' + UA] && !!bag3['k12&' + UA]);

    const env4 = makeEnv({});
    await env4.api.deliver('w1&' + UA, 'home', Promise.resolve({ t: 7 }));
    const vals = [];
    const p2 = env4.api.deliver('w1&' + UA, 'home', Promise.resolve({ t: 99 }));
    p2.then(function (v) { vals.push(v); });
    await Promise.resolve();
    await Promise.resolve();
    pass('L4 写后即读（第二次先出旧值）', vals.length > 0 && vals[0] && vals[0].t === 7 && env4.c.sets === 0);

    const env5 = makeEnv({});
    env5.api.deliver('big&' + UA, 'home', Promise.resolve({ s: 'y'.repeat(180001) }));
    await Promise.resolve();
    runTimers(env5);
    pass('L5 180KB 拒存', env5.c.sets === 0 && !bagOf(env5));

    const env6 = makeEnv({});
    env6.api.deliver('p1&' + UA, 'home', Promise.resolve({ t: 1 }));
    await Promise.resolve();
    const hook = env6.c.handlers['pagehide'];
    if (typeof hook === 'function') hook();
    pass('L6 pagehide 兜底', typeof hook === 'function' && env6.c.sets === 1 && !!bagOf(env6));

    const env7 = makeEnv({ throwOnSet: 1 });
    let threw = '';
    try {
      env7.api.deliver('q1&' + UA, 'home', Promise.resolve({ t: 1 }));
      await Promise.resolve();
      runTimers(env7);
    } catch (e) { threw = String(e && e.message); }
    let threw2 = '';
    try {
      env7.api.deliver('q2&' + UA, 'home', Promise.resolve({ t: 2 }));
      await Promise.resolve();
      runTimers(env7);
    } catch (e2) { threw2 = String(e2 && e2.message); }
    pass('L7 配额错不抛且后续可写', !threw && !threw2 && env7.c.sets === 2);
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/page-last-coalesce', run: run };
