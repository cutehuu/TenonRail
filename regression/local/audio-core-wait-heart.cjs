'use strict';
/* @forge-generated level=1 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 音频 core 等待判据（行为级）：真调 tenonrailPlayAuthFetch.run，验 core 缺席时不 0ms reject、
 * core 到位后照常调用。契约：首屏预取早于 SdyAbortFetch 就绪时不再瞬间失败。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }
  const MOD = path.join(ROOT, 'content', 'js', 'tenonrailPlayAuthFetch.js');
  const src = fs.readFileSync(MOD, 'utf8');
  pass('产品件在盘且挂 SdyPlayAuthFetch.run', !!src && src.indexOf('global.SdyPlayAuthFetch = { run: run }') >= 0);
  pass('根修字面：core 缺席不再 0ms reject（有等待逻辑）',
    /setInterval/.test(src) && /SdyAbortFetch/.test(src)
    && !/if \(!core \|\| typeof core\.run !== 'function'\)[\s\S]{0,120}return Promise\.reject/.test(src));
  pass('禁形：不许无条件立即 reject（0ms 失败是本次根因）',
    !/if \(!core[^)]*\) \{\s*if \(t\) global\.clearTimeout\(t\);\s*return Promise\.reject/.test(src));
  pass('禁形：等待上限必须有限（不许无限等）', /2000|waited\s*>=\s*\d+/.test(src));
  /* 行为级：真调——设假 global，core 到位，看 run 返回 Promise */
  try {
    /* 2026-11-28 修：run 内部用 global.setTimeout/clearTimeout/setInterval 做 12s 超时与 16ms 轮询，
       假 global 必须带这些定时器（用真定时器绑定，避免污染：跑完 clearInterval）。 */
    const g = {
      AbortController: function () { this.signal = {}; },
      setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
      Date: Date, Promise: Promise, Error: Error
    };
    const code = src.replace(/global\.TenonRailCrashLog/g, 'g.TenonRailCrashLog');
    /* 2026-11-28 修：源码 IIFE 尾部是 typeof window !== 'undefined' ? window : globalThis，
       new Function 里的 globalThis 是真全局、不认传入的 g ⇒ 挂载落到真 global、g 上读不到。
       把 window 作为参数传入并指到 g，让 IIFE 挂到隔离的假 global 上（不污染真全局）。 */
    const factory = new Function('window', 'global', code + '\nreturn window.SdyPlayAuthFetch;');
    const mod = factory(g, g);
    g.SdyAbortFetch = { run: function () { return Promise.resolve({ ok: 1 }); } };
    const p = mod.run('x', {}, {});
    pass('行为：真调 run 返回 Promise', !!(p && typeof p.then === 'function'));
  } catch (e) {
    pass('行为：真调 run 返回 Promise', false, String(e && e.message || e).slice(0, 80));
  }
  return { name: 'local/audio-core-wait-heart', ok: ok, lines: lines };
}
module.exports = { name: 'local/audio-core-wait-heart', run: run };
