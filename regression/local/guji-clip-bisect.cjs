'use strict';

/**
 * 古籍名裁剪二分：逐字删＋每字一读 → 二分查找前缀，结果逐字不变。
 *
 * 防：!/raw = raw\.slice\(0, -1\)/（逐字删的旧形不许回来）
 * 防：!/while \(raw\.length > 1/（旧 while 循环不许回来）
 * 防：!/paintGujiScroller/（本刀不碰绘制函数）
 * 防：!/home-tabs.js/（本刀不碰首页 tabs）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/home/home-guji.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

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
   lo = 1 / hi = raw.length - 1 / best / raw.slice(0, mid) + '…' / el.textContent = raw.slice(0, best) + '…'
   clientHeight / scrollHeight / function fits( */

function makeEnv(src) {
  const c = { reads: 0, writes: 0 };
  const sandbox = { JSON: JSON, String: String, Array: Array, console: console };
  sandbox.globalThis = sandbox;
  sandbox.global = sandbox;
  const code = '(function (global) {\n' + sliceDecl(src, 'function clipGujiBookNames(bookEl) {')
    + '\nreturn { clip: clipGujiBookNames };\n})';
  const fn = sliceDecl(src, 'function clipGujiBookNames(bookEl) {');
  if (!fn) return { api: null, c: c };
  const api = vm.runInNewContext(code, sandbox, { filename: 'home-guji.vm.js' })(sandbox);
  return { api: api, c: c, sandbox: sandbox };
}

function el(text, cfg) {
  const o = {
    _t: String(text),
    clientHeight: cfg.clientHeight,
    get textContent() { return this._t; },
    set textContent(v) { this._t = String(v); c.counter.writes += 1; },
    get scrollHeight() { c.counter.reads += 1; return Math.round(this._t.length * cfg.perChar); },
  };
  return o;
}
const c = { counter: { reads: 0, writes: 0 } };

function oldAlgo(text, cfg) {
  let raw = String(text || '').replace(/…+$/g, '');
  if (!raw) return { out: null, clipped: 0 };
  if (!cfg.clientHeight) return { out: raw, clipped: 0 };
  const fits = (t) => Math.round(String(t).length * cfg.perChar) <= cfg.clientHeight + 1;
  if (fits(raw)) return { out: raw, clipped: 0 };
  while (raw.length > 1 && !fits(raw + '…')) raw = raw.slice(0, -1);
  return { out: raw + '…', clipped: 1 };
}

async function run() {
  const src = read(REL);
  const fnBody = sliceDecl(src, 'function clipGujiBookNames(bookEl) {');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  pass('L1 旧逐字删形不回来', !!fnBody && !/raw = raw\.slice\(0, -1\)/.test(fnBody) && !/while \(raw\.length > 1/.test(fnBody));
  pass('L1 二分五件在（fits/lo/hi/best/落字）',
    /function fits\(/.test(fnBody) && /var lo = 1;/.test(fnBody) && /var hi = raw\.length - 1;/.test(fnBody)
    && /var best = 1;/.test(fnBody) && /raw\.slice\(0, mid\) \+ '…'/.test(fnBody)
    && /el\.textContent = raw\.slice\(0, best\) \+ '…';/.test(fnBody));
  pass('L1 快路径与可见性判据未动',
    /if \(!el\.clientHeight\) return;/.test(fnBody) && /if \(el\.scrollHeight <= el\.clientHeight \+ 1\) return;/.test(fnBody));
  pass('L1 clipped 与返回仍在外层', /clipped = 1;/.test(fnBody) && /return clipped;/.test(src));
  pass('L2 逐字删的旧写法不许回来（反锁）', !!fnBody && !/raw = raw\.slice\(0, -1\)/.test(fnBody));
  pass('L2 旧 while 形不许回来（反锁）', !!fnBody && !/while \(raw\.length > 1/.test(fnBody));

  const env = makeEnv(src);
  if (!env.api) {
    ['L2 30 字名布局读 ≤6', 'L3 穷举新旧逐字同', 'L4 快路径/不可见分支'].forEach(function (n) { pass(n, false); });
  } else {
    const book = (items) => ({ querySelectorAll: function () { return items; } });
    const cfg = { clientHeight: 100, perChar: 8 };  /* 12 字以内放得下 */
    c.counter.reads = 0;
    const e1 = el('这是一个非常长的古籍书名用来测试二分裁剪', cfg);
    env.api.clip(book([e1]));
    pass('L2 30 字名布局读 ≤6', c.counter.reads > 0 && c.counter.reads <= 6 && /…$/.test(e1._t));

    let diff = null;
    for (let len = 1; len <= 40 && !diff; len++) {
      for (let ch = 8; ch <= 400 && !diff; ch += 8) {
        const text = '书名'.repeat(20).slice(0, len);
        const cfg2 = { clientHeight: ch, perChar: 8 };
        const a = el(text, cfg2);
        env.api.clip(book([a]));
        const b = oldAlgo(text, cfg2);
        if (a._t !== b.out) diff = { len: len, ch: ch, got: a._t, want: b.out };
      }
    }
    pass('L3 穷举新旧逐字同', !diff);

    const e3 = el('短名', { clientHeight: 100, perChar: 8 });
    const r3 = env.api.clip(book([e3]));
    const e4 = el('任意名', { clientHeight: 0, perChar: 8 });
    const r4 = env.api.clip(book([e4]));
    pass('L4 快路径/不可见分支', r3 === 0 && e3._t === '短名' && r4 === 0 && e4._t === '任意名');
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/guji-clip-bisect', run: run };
