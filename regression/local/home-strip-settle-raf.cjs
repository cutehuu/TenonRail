'use strict';

/**
 * 首页横条结算读数延后一帧：DOM 写与布局测量分到两帧。
 *
 * 防：!/tenonrailHomeRecStripVis.js/（本刀不改结算函数本体）
 * 防：!/no-dom/（`no-dom` 早退分支不许被延后：错误面要立刻可见）
 * 防：!/empty/（`empty` 分支同理不许被延后）
 */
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
   scroller.innerHTML = html / bindDelegate(scroller, spec, items) / wrap.hidden = !scroller.children.length;
   afterFrame(function () { / accept(spec.probe, global.SdyHomeRecStripVis.extra(wrap,
   spec.probe / no-dom / empty */

function makeEnv(src) {
  const accepted = [];
  const frames = [];
  const wrap = { hidden: false, querySelector: function () { return null; }, getBoundingClientRect: function () { return { top: 1, bottom: 2, height: 1, left: 0, right: 9 }; } };
  const scroller = { __html: '', children: [], handlers: {}, addEventListener: function (n, f) { this.handlers[n] = f; }, set innerHTML(v) { this.__html = String(v); this.children = (this.__html.match(/data-rec-id="/g) || []).map(function () { return 1; }); }, get innerHTML() { return this.__html; } };
  const sandbox = {
    JSON: JSON, Date: Date, Promise: Promise, console: console,
    document: { getElementById: function (id) { return id === 'w' ? wrap : (id === 's' ? scroller : null); } },
    requestAnimationFrame: function (fn) { frames.push(fn); return frames.length; },
    setTimeout: function (fn) { frames.push(fn); return frames.length; },
    TenonRailCrashLog: { accept: function (p, e) { accepted.push([p, e]); } },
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
  if (parts.some(function (p) { return !p; })) return { api: null, accepted: accepted, frames: frames };
  const code = '(function (global) {\n' + parts.join('\n') + '\nreturn { paint: paint };\n})';
  const api = vm.runInNewContext(code, sandbox, { filename: 'homeHejiTypeRec.raf.vm.js' })(sandbox);
  return { api: api, accepted: accepted, frames: frames, wrap: wrap, scroller: scroller };
}

async function run() {
  const src = read(REL);
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const paintBody = sliceDecl(src, 'function paint(ctx, spec, items, poolN, reason) {');
  pass('L1 afterFrame 在且用 rAF 优先', /function afterFrame\(fn\)/.test(src) && /requestAnimationFrame/.test(src));
  pass('L1 成功分支的 accept 包在 afterFrame 里',
    /wrap\.hidden = !scroller\.children\.length;[\s\S]{0,120}afterFrame\(function \(\) \{[\s\S]{0,120}accept\(spec\.probe, global\.SdyHomeRecStripVis\.extra\(wrap,/.test(paintBody));
  pass('L1 DOM 写入与委托仍同步', /scroller\.innerHTML = html;/.test(paintBody) && /bindDelegate\(scroller, spec, items\);/.test(paintBody));
  pass('L1 no-dom / empty 两分支仍同步（不许进 afterFrame）',
    /if \(!wrap\) \{[\s\S]{0,200}accept\(spec\.probe, global\.SdyHomeRecStripVis\.extra\(null,[\s\S]{0,80}reason: 'no-dom'/.test(paintBody)
    && !/afterFrame\(function \(\) \{[\s\S]{0,80}extra\(null/.test(paintBody));
  pass('L1 不碰结算函数本体（本件无 extra 定义）', !/function extra\(wrap, extra\)/.test(src));

  const env = makeEnv(src);
  if (!env.api) {
    ['L2 返回时未上报、冲刷后 1 次', 'L3 字段一致', 'L4 错误面仍同步'].forEach(function (n) { pass(n, false); });
  } else {
    const ctx = { escapeHtml: function (s) { return String(s == null ? '' : s); } };
    const spec = { wrapId: 'w', scrollerId: 's', catalogKind: 'book', probe: 'home.rec.strip', fallback: 'f', coverCh: '古', _openCatalog: function () {} };
    const items = [];
    for (let i = 0; i < 5; i++) items.push({ id: 600 + i, name: 'n' + i, cover_url: '' });
    env.api.paint(ctx, spec, items, 0, 'ok');
    const before = env.accepted.length;
    env.frames.splice(0, env.frames.length).forEach(function (fn) { fn(); });
    const after = env.accepted.length;
    pass('L2 返回时未上报、冲刷后 1 次', before === 0 && after === 1);

    const last = env.accepted[env.accepted.length - 1] || [];
    pass('L3 字段一致', last[0] === 'home.rec.strip' && last[1] && last[1].reason === 'ok' && last[1].n === 5
      && last[1].hid === 0 && last[1].poolN === 0 && last[1].key === 'strip');

    const env4 = makeEnv(src);
    env4.api.paint(ctx, { wrapId: 'nope', scrollerId: 's', probe: 'p2', catalogKind: 'book' }, items, 0, 'ok');
    pass('L4 错误面仍同步', env4.accepted.length === 1 && env4.accepted[0][1].reason === 'no-dom');
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-strip-settle-raf', run: run };
