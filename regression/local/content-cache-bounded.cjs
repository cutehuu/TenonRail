'use strict';

/**
 * 4-3 内容取数有界缓存：work.php / works.php / pool.php 结果按 URL 有界缓存（内存，不落盘）。
 *
 * 防：!/tenonrailPlayerSource.js/（本刀不碰 A 刀取址文件，缓存层不许伸进播放取址）
 * 防：!/localStorage\.|IndexedDB|indexedDB/（缓存不落盘，不跨会话）
 * 防：!/map\[k\] = \{ v: v, t: Date.now\(\), n: n \};/（set 必须同笔记 exp，否则过期签名判不出来）
 * 防：!/while \(order\.length > LIMIT\)/（条数上限不许只写一半：字节上限仍须在同一条 while 里）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const CACHE = 'content/js/tenonrailContentCache.js';
const CUES = 'content/js/nativePlayerCues.js';
const QUEUE = 'content/js/tenonrailQueueActivate.js';
const FIRST = 'content/player-shell/tenonrailPlayerSource.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 每次用例都新起一个 vm 上下文：模块状态不许跨用例串味 */
function makeCache(source, opts) {
  const clock = { t: 1700000000000 };
  const sandbox = {
    Promise: Promise,
    JSON: JSON,
    Date: { now: function () { return clock.t; } },
    TENONRAIL_CONTENT_CACHE_LIMIT: (opts && opts.limit) || undefined,
    __TENONRAIL_OTA_REVISION__: (opts && opts.revision) || '',
    console: console,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'tenonrailContentCache.vm.js' });
  return { api: sandbox.SdyContentCache, clock: clock, sandbox: sandbox };
}

function later(ms) {
  return new Promise(function (r) { setTimeout(r, ms || 0); });
}

async function run() {
  const source = read(CACHE);
  const cues = read(CUES);
  const queue = read(QUEUE);
  const first = read(FIRST);
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function live() {
    const got = makeCache(source, {});
    return got && got.api ? got.api : null;
  }

  /* L1 源码：两个取数口都真的接上了缓存层 */
  pass('L1 正文口经过 SdyContentCache', /SdyContentCache\.fetchJson/.test(cues));
  pass('L1 列表口经过 cacheFetch', /cacheFetch/.test(queue) && /SdyContentCache\.fetchJson/.test(queue));
  pass('L1 缓存模块存在且导出 fetchJson', !!live() && typeof live().fetchJson === 'function');
  pass('L1 缓存模块不落盘（源码）', source.length > 200 && !/localStorage\.|IndexedDB|indexedDB/.test(source));
  pass('L1 set 同笔记过期锚（源码）', source.length > 200 && !/map\[k\] = \{ v: v, t: Date.now\(\), n: n \};/.test(source));
  pass('L1 禁改邻居 tenonrailPlayerSource.js', !/SdyContentCache/.test(first));

  /* L2 vm：同 URL 第二次不调 start（跨次命中） */
  let api = live();
  if (!api) {
    pass('L2 同 URL 第二次不调 start', false);
    pass('L3 超条数淘汰最旧', false);
    pass('L4 超 TTL 回源', false);
    pass('L5 revision 变化回源', false);
    pass('L6 bust() 清空', false);
    pass('L7 缓存值不含 playback_url', false);
  } else {
    let calls = 0;
    const start = function () { calls += 1; return Promise.resolve({ work: { id: 7, srt: 'x' } }); };
    const one = await api.fetchJson('u1', start);
    const two = await api.fetchJson('u1', start);
    pass('L2 同 URL 第二次不调 start', calls === 1 && one === two);

    const lim = makeCache(source, { limit: 2 }).api;
    lim.set('a', { items: [1] });
    lim.set('b', { items: [2] });
    lim.set('c', { items: [3] });
    pass('L3 超条数淘汰最旧', lim.stats().n === 2 && lim.get('a') === null && lim.get('c') !== null);

    const ttl = makeCache(source, {});
    let ttlCalls = 0;
    const tstart = function () { ttlCalls += 1; return Promise.resolve({ items: [ttlCalls] }); };
    await ttl.api.fetchJson('t1', tstart);
    await ttl.api.fetchJson('t1', tstart);
    const beforeExpiry = ttlCalls;
    ttl.clock.t += 10 * 60 * 1000 + 1;
    await ttl.api.fetchJson('t1', tstart);
    pass('L4 超 TTL 回源', beforeExpiry === 1 && ttlCalls === 2);

    const rev = makeCache(source, { revision: '100' });
    let revCalls = 0;
    const rstart = function () { revCalls += 1; return Promise.resolve({ items: [revCalls] }); };
    await rev.api.fetchJson('r1', rstart);
    await rev.api.fetchJson('r1', rstart);
    rev.sandbox.__TENONRAIL_OTA_REVISION__ = '101';
    await rev.api.fetchJson('r1', rstart);
    pass('L5 revision 变化回源', revCalls === 2);

    api = live();
    api.set('b1', { items: [1] });
    api.bust();
    pass('L6 bust() 清空', api.get('b1') === null && api.stats().n === 0);

    const freshBox = makeCache(source, {});
    const fresh = await freshBox.api.fetchJson('w0', function () {
      return Promise.resolve({ items: [{ id: 1, playback_url: 'https://x/fresh', _audioExpiresAt: freshBox.clock.t + 600000 }] });
    });
    pass('L7 未过期签名原样可读', fresh.items[0].playback_url === 'https://x/fresh');

    const nearBox = makeCache(source, {});
    const stale = await nearBox.api.fetchJson('w1', function () {
      return Promise.resolve({ work: { id: 9, srt: 'y', playback_url: 'https://x/sig', _audioExpiresAt: nearBox.clock.t - 1 } });
    });
    const staleHit = nearBox.api.get('w1');
    pass('L7 到期/快过期命中即剥',
      !('playback_url' in stale.work) && !('_audioExpiresAt' in stale.work)
      && staleHit && !('playback_url' in staleHit.work));

    const soonBox = makeCache(source, {});
    await soonBox.api.fetchJson('w2', function () {
      return Promise.resolve({ items: [{ id: 2, playback_url: 'https://x/soon', _audioExpiresAt: soonBox.clock.t + 30 * 1000 }] });
    });
    const soonHit = soonBox.api.get('w2');
    pass('L7 60s 内到期也剥', soonHit && !('playback_url' in soonHit.items[0]));
  }

  /* L8 反向：缓存层不许把失败吞成成功 */
  const fail = live();
  if (!fail) {
    pass('L8 回源 reject 原样抛', false);
  } else {
    let rejected = false;
    try {
      await fail.fetchJson('e1', function () { return Promise.reject(new Error('boom')); });
    } catch (e) {
      rejected = e && e.message === 'boom';
    }
    pass('L8 回源 reject 原样抛', rejected && fail.get('e1') === null);
  }

  await later(0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/content-cache-bounded', run: run };
