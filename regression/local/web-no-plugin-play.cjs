'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 网页端没有原生插件：切曲 miss 必须落到 loadMiss/网页播放器，不许对 null 取 seekToTrack。
   真跑 tenonrailCutMissHit.afterMiss（vm 里引真源码），并配「去掉守卫就该红」的反向夹。 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function load(source, wire) {
  const ctx = { console, Promise, Date, Number, String, Object, Math, JSON, setTimeout, clearTimeout };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.TenonRailCrashLog = { accept: () => {} };
  ctx.SdyMiniPaintNow = {
    loadMiss: () => { wire.loadMiss += 1; return Promise.resolve(true); }
  };
  ctx.SdyMissWait = { has: () => false };
  vm.runInNewContext(source, ctx, { filename: 'tenonrailCutMissHit.js' });
  return ctx.SdyCutMissHit;
}

function coreFor(wire) {
  return {
    _lastSeekHit: 1,
    _nativePlug: () => null,
    load: () => { wire.load += 1; return Promise.resolve(true); },
    pause: () => Promise.resolve()
  };
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const src = read('content/js/tenonrailCutMissHit.js');
  pass('源码在', /function onceSeek\(plug, id\)/.test(src));
  pass('onceSeek 有 null 守卫', /if \(!plug \|\| typeof plug\.seekToTrack !== 'function'\)/.test(src));

  const wire = { loadMiss: 0, load: 0 };
  const api = load(src, wire);
  let threw = '';
  let resolved = false;
  try {
    resolved = await api.afterMiss(coreFor(wire), { id: '1' }, {}, {}, null);
  } catch (e) {
    threw = String(e && e.message || e);
  }
  pass('网页无插件：afterMiss 不抛错', threw === '');
  pass('网页无插件：落到 loadMiss', wire.loadMiss >= 1 && wire.load === 0);
  pass('网页无插件：返回非假值', resolved !== false);

  const bad = src.replace(/if \(!plug \|\| typeof plug\.seekToTrack !== 'function'\) \{[\s\S]*?return Promise\.resolve\(false\);\s*\}/, '');
  pass('反向夹：能去掉守卫（证明夹子有效）', bad !== src);
  const wire2 = { loadMiss: 0, load: 0 };
  const api2 = load(bad, wire2);
  let badThrew = '';
  try {
    await api2.afterMiss(coreFor(wire2), { id: '1' }, {}, {}, null);
  } catch (e) {
    badThrew = String(e && e.message || e);
  }
  pass('反向：去掉守卫必须当场红', /seekToTrack/.test(badThrew) || wire2.loadMiss === 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/web-no-plugin-play', run: run };
if (require.main === module) {
  run().then(function (r) {
    (r.lines || []).forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  });
}
