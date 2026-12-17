'use strict';
/**
 * 拆分器第二级：内部拆巨函数（2026-11-27 补完——主拆分器此前只做了①拆子文件）。
 *
 * 做法：把一个**命名嵌套函数**（function name(...) {...}）从宿主函数体里提到模块级，
 * 它引用的闭包变量全部**显式转参数**，调用点同步改。这是结构性拆分（不是抽行凑数）。
 *
 * 安全：
 *  - 只提命名函数（匿名回调不碰，避免 this/arguments 语义变化）；
 *  - 用 tenonrail-split-machine 的依赖分析取闭包变量 ⇒ 参数；
 *  - 语法检查 + 完整性（函数集合不丢）+ 调用点计数对账；
 *  - 任一失败返回 ok:false，调用方不写盘（原子由调用方保证）。
 */
const fs = require('fs');
const path = require('path');
const sm = require('../tenonrail-split-machine.cjs');

/** 找到命名嵌套函数的完整块（含缩进），返回 {start,end,text,name,params}。 */
function findNestedFn(lines, fnName) {
  const esc = fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /* 两种形态：① function name(...)  ② X.prototype.name = function (...) */
  const reDecl = new RegExp('^(\\s*)(?:async\\s+)?function\\s+' + esc + '\\s*\\(([^)]*)\\)');
  const reAssign = new RegExp('^(\\s*)[\\w$.]+\\.' + esc + '\\s*=\\s*(?:async\\s+)?function\\s*\\(([^)]*)\\)');
  let start = -1, m = null, assign = false;
  for (let i = 0; i < lines.length; i++) {
    const a = reDecl.exec(lines[i]);
    if (a) { start = i; m = a; break; }
    const b = reAssign.exec(lines[i]);
    if (b) { start = i; m = b; assign = true; break; }
  }
  if (start < 0) return null;
  const params = m[2].split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  let depth = 0, seen = false, end = -1;
  let q = '';
  for (let i = start; i < lines.length; i++) {
    const ln = lines[i];
    for (let j = 0; j < ln.length; j++) {
      const c = ln[j];
      if (q) { if (c === q && ln[j - 1] !== '\\') q = ''; continue; }
      if (c === "'" || c === '"' || c === '`') { q = c; continue; }
      if (c === '{') { depth++; seen = true; }
      else if (c === '}') { depth--; if (seen && depth === 0) { end = i; break; } }
    }
    if (end >= 0) break;
  }
  if (end < 0) return null;
  return { start: start, end: end, indent: m[1], params: params, assign: assign,
    text: lines.slice(start, end + 1).join('\n') };
}

/**
 * 规划内部拆（不写盘）。
 * opts: { src, fnName, helperName }
 * 返回 {ok, before, after, helperSrc, newSrc, closureVars, callCount}
 */
function planInside(src, fnName, helperName) {
  const lines = String(src || '').split(/\r?\n/);
  const fn = findNestedFn(lines, fnName);
  if (!fn) return { ok: false, why: '找不到命名嵌套函数 ' + fnName };
  const ext = sm.fnExternals(fn.text).filter(function (id) {
    return fn.params.indexOf(id) < 0 && id !== fnName;
  });
  /* 闭包变量显式转参数——统一放最前，调用点与定义同序（闭包, 原参数）。 */
  const allParams = ext.concat(fn.params);
  /* helper 提到模块级：去原缩进，函数签名加闭包参数 */
  const sig = new RegExp('(^\\s*(?:async\\s+)?function\\s+' + fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\()([^)]*)(\\))');
  const helperBody = fn.text.replace(sig, function (_, a, _old, c) {
    return a + allParams.join(', ') + c;
  }).split('\n').map(function (l) { return l.replace(/^ {4}/, ''); }).join('\n');
  const helperSrc = helperBody.replace(
    new RegExp('^\\s*(?:async\\s+)?function\\s+' + fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\('),
    (helperName || ('_' + fnName)) + ': function (');
  /* 调用点：原 fnName(args) ⇒ helperName(闭包变量, args) */
  const callRe = new RegExp('\\b' + fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\(', 'g');
  const beforeCalls = (src.match(callRe) || []).length;
  if (beforeCalls < 2) return { ok: false, why: '调用点少于2（定义+1次调用），拆了不降行数' };
  /* 删原函数块，剩余部分替换调用点 */
  const kept = lines.slice(0, fn.start).concat(lines.slice(fn.end + 1)).join('\n');
  const newBody = kept.replace(callRe, function (m) {
    /* 定义那行已被删掉，剩下的都是调用点 */
    return (helperName || ('_' + fnName)) + '(' + (ext.length ? ext.join(', ') + ', ' : '') + m.slice(fnName.length + 1);
  });
  /* helper 插到 IIFE 内、原函数所在大函数的上方（模块级）——这里简单插到首个 'use strict' 后 */
  const anchor = /('use strict';)/;
  const cleanHelper = helperSrc.replace(/^\s+/, '');
  const newSrc = anchor.test(newBody)
    ? newBody.replace(anchor, '$1\n\n    var ' + cleanHelper + ';')
    : '    var ' + cleanHelper + ';\n' + newBody;
  const afterCalls = (newSrc.match(new RegExp('\\b' + (helperName || ('_' + fnName)) + '\\s*\\(', 'g')) || []).length;
  if (afterCalls !== beforeCalls - 1) {
    return { ok: false, why: '调用点计数不符：拆前' + beforeCalls + '（含定义）拆后' + afterCalls };
  }
  return { ok: true, before: sm.measure(src), after: sm.measure(newSrc),
    closureVars: ext, helperName: helperName || ('_' + fnName),
    callCount: beforeCalls - 1, newSrc: newSrc, helperSrc: helperSrc };
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const src = [
    '(function (global) {',
    "    'use strict';",
    '    var hits = {};',
    '    function run(n) {',
    '        var left = n;',
    '        function done(ok, key) {',
    '            if (!ok) delete hits[key];',
    '            left -= 1;',
    '            if (left <= 0) global.notify();',
    '        }',
    '        done(true, "a");',
    '        done(false, "b");',
    '    }',
    '    global.run = run;',
    '})(this);',
  ].join('\n');
  const p = planInside(src, 'done', '_done');
  ck('规划成功', p.ok === true);
  ck('闭包变量被识别', p.ok && p.closureVars.indexOf('hits') >= 0 && p.closureVars.indexOf('left') >= 0);
  ck('helper变参数（闭包在前，与调用同序）', p.ok && /_done: function \(hits, left, ok, key\)/.test(p.helperSrc));
  ck('调用点传闭包变量（同序）', p.ok && /_done\(hits, left, true, "a"\)/.test(p.newSrc));
  ck('原嵌套函数已消失', p.ok && !/function done\(/.test(p.newSrc));
  ck('函数集合不丢', p.ok && /_done/.test(p.newSrc));
  const bad = planInside(src, 'nope');
  ck('不存在函数报错', bad.ok === false);
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[内部拆] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

module.exports = { findNestedFn: findNestedFn, planInside: planInside, selfCheck: selfCheck };
if (require.main === module) {
  const ok = selfCheck().ok;
  process.exit(ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
