'use strict';

/**
 * 进度同步批量合并：一次拉取只读一次本地水位、只写一次镜像。
 *
 * 防：!/mergeItem/（批量体里不许再逐条调单条入口，否则 125 次读不变）
 * 防：!/loadOne/（本刀不许改单曲读路径）
 * 防：!/saveLocal/（本刀不许改写路径）
 * 防：!/tenonrailOfflineStore.js/（本刀不碰离线仓实现，只调它已有的 getAllProgressMap）
 * 防：!/writeMap\(map\);\s*\}\);/（不许把整表写留在逐行回调里）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REPO = 'content/sync/playProgressRepo.js';
const ENGINE = 'content/sync/syncEngine.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 按大括号配对切函数体：不拿副本，锁测的是现网字节 */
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
  const c = { lsReads: 0, lsWrites: 0, mapReads: 0, allReads: 0, metaReads: 0, writes: [], setCalls: 0 };
  const store = (opts && opts.store) || {};
  const sandbox = {
    Promise: Promise,
    JSON: JSON,
    Date: Date,
    localStorage: {
      getItem: function (k) {
        c.lsReads += 1;
        if (k === 'tenonrail_progress_keep_v1') return (opts && opts.keep) || 'forever';
        if (k === 'tenonrail_play_progress_v1') { c.mapReads += 1; return JSON.stringify((opts && opts.lsMap) || {}); }
        return null;
      },
      setItem: function (k, v) {
        c.lsWrites += 1;
        if (k === 'tenonrail_play_progress_v1') c.writes.push(v);
      },
    },
    TenonRailOfflineStore: {
      getAllProgressMap: function () {
        c.allReads += 1;
        if (opts && opts.allReject) return Promise.reject(new Error('boom'));
        return Promise.resolve((opts && opts.idbMap) || {});
      },
      getProgressMeta: function (id) {
        c.metaReads += 1;
        const m = (opts && opts.idbMap) || {};
        return Promise.resolve(m[String(id)] || null);
      },
      setProgress: function (id, t) {
        c.setCalls += 1;
        c.writes.push([String(id), t]);
        if (opts && opts.setFail && opts.setFail.indexOf(String(id)) >= 0) {
          return Promise.reject(new Error('row-fail'));
        }
        return Promise.resolve();
      },
    },
    console: console,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read(REPO), sandbox, { filename: 'playProgressRepo.vm.js' });
  return { api: sandbox.SdyPlayProgressRepo, c: c, store: store };
}

function rows125(base) {
  const out = [];
  for (let i = 0; i < 125; i++) {
    out.push({ work_id: String(1000 + i), progress: (i % 60) + 5, updated_at: new Date(base - i * 1000).toISOString() });
  }
  return out;
}

async function run() {
  const repo = read(REPO);
  const engine = read(ENGINE);
  const mb = sliceBlock(repo, 'function mergeMany(rows) {');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* L1 源码接线 */
  pass('L1 批量入口存在且导出', !!mb && /mergeMany:\s*mergeMany/.test(repo));
  pass("L1 接入优先批量并保留逐行回落（pullPage 里 typeof repo.mergeMany === 'function'）",
    /function pullPage\(/.test(engine) && /repo\.mergeMany === 'function'/.test(engine) && /repo\.mergeItem\(row\.work_id, row\.progress, row\.updated_at\)/.test(engine));
  pass('L2 批量体不自己走 IDB 全表读', !!mb && !/getAll\(/.test(mb));
  pass('L1 批量体不逐行调单条入口', !!mb && !/mergeItem\(/.test(mb));
  pass('L1 批量体只写一次镜像', !!mb && (mb.match(/writeMap\(/g) || []).length === 1);
  pass('L1 短路与水位字面仍在（keepMs()===0 / keepMs() === 0 / ts < localAt / writeMap(localMap) / readMap / localMap）',
    !!mb && /keepMs\(\) === 0/.test(mb) && /ts < localAt/.test(mb) && /writeMap\(localMap\)/.test(mb)
      && /readMap\(\)/.test(mb) && /localMap/.test(mb));

  const env = makeEnv({ idbMap: {}, lsMap: {} });
  if (!env.api || typeof env.api.mergeMany !== 'function') {
    ['L2 125 行只预读一次', 'L3 旧行跳过', 'L4 同值不写', 'L5 镜像各一次', 'L6 keepMs=0 零读写', 'L7 过期行丢弃', 'L8 预读失败不抛']
      .forEach(function (n) { pass(n, false); });
  } else {
    const base = Date.now();
    const out = await env.api.mergeMany(rows125(base));
    pass('L2 125 行只预读一次', env.c.allReads === 1 && env.c.metaReads === 0 && out === 125 && env.c.setCalls === 125);

    /* 旧行跳过：本地 at 更大 */
    const env2 = makeEnv({ idbMap: { '1000': { t: 999, at: base } }, lsMap: {} });
    const older = [{ work_id: '1000', progress: 5, updated_at: new Date(base - 60000).toISOString() }];
    const out2 = await env2.api.mergeMany(older);
    pass('L3 旧行跳过且不覆盖', out2 === 0 && env2.c.setCalls === 0);

    /* 同值不写 */
    const env3 = makeEnv({ idbMap: { '2000': { t: 42, at: base - 5000 } }, lsMap: {} });
    const same = [{ work_id: '2000', progress: 42, updated_at: new Date(base).toISOString() }];
    const out3 = await env3.api.mergeMany(same);
    pass('L4 同值不写', out3 === 0 && env3.c.setCalls === 0);

    /* 镜像各一次 */
    const env4 = makeEnv({ idbMap: {}, lsMap: {} });
    await env4.api.mergeMany(rows125(base).slice(0, 20));
    pass('L5 镜像各一次', env4.c.mapReads === 1 && env4.c.writes.filter(function (w) { return typeof w === 'string'; }).length === 1);

    /* keepMs=0 */
    const env5 = makeEnv({ keep: '0', idbMap: {}, lsMap: {} });
    const out5 = await env5.api.mergeMany(rows125(base).slice(0, 5));
    pass('L6 keepMs=0 零读写', out5 === 0 && env5.c.allReads === 0 && env5.c.setCalls === 0 && env5.c.writes.length === 0);

    /* 过期行丢弃（keep=1 天，updated_at 两年前） */
    const env6 = makeEnv({ keep: '1', idbMap: {}, lsMap: {} });
    const old = [{ work_id: '3000', progress: 9, updated_at: new Date(Date.now() - 2 * 365 * 86400000).toISOString() }];
    const out6 = await env6.api.mergeMany(old);
    pass('L7 过期行丢弃', out6 === 0 && env6.c.setCalls === 0);

    /* 预读失败不抛 */
    const env7 = makeEnv({ allReject: true, idbMap: {}, lsMap: {} });
    let threw = '';
    let out7 = -1;
    try { out7 = await env7.api.mergeMany(rows125(base).slice(0, 3)); } catch (e) { threw = String(e && e.message); }
    pass('L8 预读失败不抛', !threw && out7 === 3 && env7.c.mapReads === 1);
    /* 方案 §实现审计 漏泂：单行 setProgress 失败只吞该行，整批不抛 */
    const env8 = makeEnv({ idbMap: {}, lsMap: {}, setFail: ['1001'] });
    let threw8 = '';
    let out8 = -1;
    try { out8 = await env8.api.mergeMany(rows125(base).slice(0, 3)); } catch (e8) { threw8 = String(e8 && e8.message); }
    pass('L9 单行写失败只吞该行、整批不抛', !threw8 && out8 === 3 && env8.c.setCalls === 3);
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/progress-merge-batch', run: run };
