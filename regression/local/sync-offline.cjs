'use strict';
/**
 * sync-offline · 域内独立套件（Q2 第 5 个新写的，纯逻辑域）
 *
 * 被测件：`content/sync/playProgressRepo.js`（199 行、DOM 操作 0 处）
 * 它管的是「离线播放进度的本地仓库」——所有同步冲突都在这里定胜负，
 * 一旦错了，用户会看到「进度倒退」「刚听的被冲掉」「关了保留还偷偷记」。
 *
 * 五条业务契约，全部写成**行为断言**（真调函数、看它返回什么、看它写了什么）：
 *   ① 保留策略只认白名单值，脏值必须回落 `forever`，不许回落 `0`（0 = 全部不保留）。
 *   ② 保留策略为 `0` 时，**四条写/读路径必须同时闭嘴**（mergeItem / mergeMany /
 *      saveLocal / loadOne）——只堵一条等于没堵，用户关掉保留还会被记。
 *   ③ 合并时**旧不许覆盖新**：云端拉回的旧水位不能把本地更新的进度冲掉。
 *   ④ IDB 不可用或报错时，**必须退回 localStorage 落地**（离线优先不能因为 IDB 挂了就丢）。
 *   ⑤ 批量合并与单条合并**同结论**：同值不计数、单行失败不拖垮整批。
 *
 * 为什么这个域能测深：入口极浅——`localStorage` 一个假对象、`TenonRailOfflineStore`
 * 一个假 store 就够，无需任何 DOM mock（这是「三段法则」的第一段：能跑通）。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REPO = 'content/sync/playProgressRepo.js';
const PROGRESS_KEY = 'tenonrail_play_progress_v1';
const KEEP_KEY = 'tenonrail_progress_keep_v1';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* ── 假环境 ─────────────────────────────────────────────── */
const ls = { m: Object.create(null) };
function resetLs() { ls.m = Object.create(null); }
globalThis.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(ls.m, k) ? ls.m[k] : null; },
  setItem: function (k, v) { ls.m[k] = String(v); },
  removeItem: function (k) { delete ls.m[k]; },
};

function readMapLs() {
  const raw = ls.m[PROGRESS_KEY];
  return raw ? JSON.parse(raw) : {};
}

function makeStore(opts) {
  const o = opts || {};
  const st = { rows: new Map(), setCalls: 0 };
  st.setProgress = function (id, t) {
    if (o.setFail) return Promise.reject(new Error('idb set boom'));
    st.setCalls += 1;
    st.rows.set(String(id), { t: t, at: T });
    return Promise.resolve(1);
  };
  st.getProgressMeta = function (id) {
    if (o.metaFail) return Promise.reject(new Error('idb meta boom'));
    const r = st.rows.get(String(id));
    return Promise.resolve(r ? { t: r.t, at: r.at } : null);
  };
  st.getAllProgressMap = function () {
    if (o.allFail) return Promise.reject(new Error('idb all boom'));
    const out = {};
    st.rows.forEach(function (v, k) { out[k] = v; });
    return Promise.resolve(out);
  };
  return st;
}

/* 时间必须可钉：这些契约全都是「谁比谁新」，用真实时钟会飘 */
let T = 1794000000000;
const realNow = Date.now;
function pinTime(t) { T = t; Date.now = function () { return T; }; }
function unpinTime() { Date.now = realNow; }

function loadRepo() {
  const abs = path.join(repoRoot(), REPO);
  delete require.cache[require.resolve(abs)];
  require(abs);
  return globalThis.SdyPlayProgressRepo;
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

  const src = read(REPO);

  try {
    /* ── ⓪ 域在册：本域 paths 必须真的覆盖到这两个件 ───────── */
    const map = JSON.parse(read('regression/domains/path-map.json') || '{}');
    const d = (map.domains || []).filter(function (x) { return x.id === 'sync-offline'; })[0];
    const paths = (d && d.paths) || [];
    pass('域 sync-offline 在册', !!d);
    pass('paths 覆盖 playProgressRepo.js（经 content/sync/ 目录）',
      paths.indexOf(REPO) >= 0 || paths.some(function (p) { return p.slice(-1) === '/' && REPO.indexOf(p) === 0; }));
    pass('paths 覆盖 offlineStore（IDB 底座）',
      paths.indexOf('content/js/tenonrailOfflineStore.js') >= 0);

    pinTime(T);

    /* ── ① 保留策略：脏值回落 forever，不回落 0 ───────────── */
    resetLs();
    const repo = loadRepo();
    ls.m[KEEP_KEY] = 'banana';
    pass('保留策略脏值回落 forever（不是回落到 0＝全不保留）', repo.keepMode() === 'forever');
    ls.m[KEEP_KEY] = '7';
    pass('保留策略白名单值 7 原样返回', repo.keepMode() === '7');

    /* ── ② 保留策略为 0：四条路径必须同时闭嘴 ─────────────── */
    resetLs();
    ls.m[KEEP_KEY] = '0';
    globalThis.TenonRailOfflineStore = makeStore({});
    await repo.mergeItem(101, 88, new Date(T).toISOString());
    pass('keep=0 时 mergeItem 不写本地', readMapLs()['101'] === undefined);
    repo.saveLocal(102, 55);
    pass('keep=0 时 saveLocal 不写本地（最容易漏的一条）', readMapLs()['102'] === undefined);
    const many0 = await repo.mergeMany([{ work_id: 103, progress: 33, updated_at: new Date(T).toISOString() }]);
    pass('keep=0 时 mergeMany 返回 0 且不写本地',
      many0 === 0 && readMapLs()['103'] === undefined);
    const loaded0 = await repo.loadOne(101);
    pass('keep=0 时 loadOne 返回 0（不把旧进度读出来）', loaded0 === 0);

    /* ── ③ 旧不许覆盖新 ───────────────────────────────────── */
    resetLs();
    T = 1794000000000;
    ls.m[PROGRESS_KEY] = JSON.stringify({ '201': { t: 300, at: T - 1000 } });  // 本地较新
    globalThis.TenonRailOfflineStore = makeStore({});
    await repo.mergeItem(201, 120, new Date(T - 5000).toISOString());          // 云端更旧
    pass('旧水位不许覆盖新进度（进度倒退就是这条失守）', readMapLs()['201'].t === 300);

    /* 同一条，反过来：更新的必须能写进去，否则「听了不算」 */
    await repo.mergeItem(201, 420, new Date(T + 5000).toISOString());
    pass('新水位能覆盖旧进度', readMapLs()['201'].t === 420);

    /* ── ④ IDB 报错必须退回 localStorage ──────────────────── */
    resetLs();
    globalThis.TenonRailOfflineStore = makeStore({ metaFail: true });
    await repo.mergeItem(301, 77, new Date(T + 9000).toISOString());
    pass('IDB 取元数据抛错时仍落 localStorage（离线优先不能因 IDB 挂掉而丢）',
      !!readMapLs()['301'] && readMapLs()['301'].t === 77);

    /* 没有 IDB（首次进入 / 隐私模式）也一样要落 */
    resetLs();
    delete globalThis.TenonRailOfflineStore;
    await repo.mergeItem(302, 66, new Date(T + 9000).toISOString());
    pass('无 IDB 时降级写 localStorage', !!readMapLs()['302'] && readMapLs()['302'].t === 66);

    /* ── ⑤ 批量与单条同结论 ───────────────────────────────── */
    resetLs();
    T = 1794000000000;
    ls.m[PROGRESS_KEY] = JSON.stringify({ '401': { t: 500, at: T - 100 } });
    const store5 = makeStore({});
    store5.rows.set('402', { t: 30, at: T - 100 });     // 与行内 progress 同值
    globalThis.TenonRailOfflineStore = store5;
    const changed = await repo.mergeMany([
      { work_id: 401, progress: 10, updated_at: new Date(T - 9000).toISOString() },  // 旧，跳过
      { work_id: 402, progress: 30, updated_at: new Date(T + 100).toISOString() },   // 同值，不计数
    ]);
    pass('mergeMany：旧行被跳过、同值行不计数（changed=0）',
      changed === 0 && readMapLs()['401'].t === 500);

    /* 单行写 IDB 失败，不许把整批 reject 掉 */
    resetLs();
    globalThis.TenonRailOfflineStore = makeStore({ setFail: true });
    let rejected = false;
    let ch2 = null;
    try {
      ch2 = await repo.mergeMany([{ work_id: 403, progress: 44, updated_at: new Date(T + 2000).toISOString() }]);
    } catch (e) { rejected = true; }
    pass('mergeMany：单行 IDB 失败不拖垮整批（不 reject、计数照记、本地镜像照写）',
      !rejected && ch2 === 1 && !!readMapLs()['403']);

    /* ── ⑥ purge：keep=0 全清、keep=7 只清过期 ───────────── */
    resetLs();
    ls.m[KEEP_KEY] = '0';
    ls.m[PROGRESS_KEY] = JSON.stringify({ '501': { t: 10, at: T } });
    globalThis.TenonRailOfflineStore = makeStore({});
    await repo.purge();
    pass('purge：保留策略 0 时清空全部进度', Object.keys(readMapLs()).length === 0);

    resetLs();
    T = 1794000000000;
    ls.m[KEEP_KEY] = '7';
    ls.m[PROGRESS_KEY] = JSON.stringify({
      '601': { t: 10, at: T - 8 * 86400000 },   // 8 天前，超期
      '602': { t: 20, at: T - 1 * 86400000 },   // 1 天前，仍在保留期
    });
    globalThis.TenonRailOfflineStore = makeStore({});
    await repo.purge();
    const after = readMapLs();
    pass('purge：保留 7 天时只清超期、留下未超期',
      after['601'] === undefined && !!after['602']);

    /* ── ⑦ 禁形（纯 ASCII，必须以 !/…/.test() 起手）───────── */
    pass('禁形：本仓库不得自行改写保留策略配置（只许读）',
      !/localStorage\s*\.\s*setItem\s*\(\s*KEEP_KEY/.test(src));
    pass('禁形：本仓库不得直接联网（同步归 syncEngine，否则离线优先破功）',
      !/\bfetch\s*\(|XMLHttpRequest/.test(src));
  } finally {
    unpinTime();
    delete globalThis.TenonRailOfflineStore;
    delete globalThis.localStorage;
  }

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/sync-offline', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
