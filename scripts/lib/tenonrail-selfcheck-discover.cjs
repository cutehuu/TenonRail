#!/usr/bin/env node
'use strict';
/**
 * 自证零件自动发现（2026-12-03 主人令：PART_SELFCHECK 硬编码白名单根治）
 * 治的病：machine-scope 的 PART_SELFCHECK 只列 12 条，仓内 207 个带 function selfCheck 的脚本
 *         大部分"改它时不自动认出该跑自证"——新增零件还要手改白名单，必漏。
 * 正路：扫仓内带 selfCheck 的 .cjs/.js，按文件名自动建立"改件→自检"映射；
 *       PART_SELFCHECK 保留仅作特殊覆盖（别名/非标准入口），不再是唯一真相源。
 * 只读发现，不改零件、不跑自证、不上报——职责单一。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const SCAN_DIRS = ['scripts', path.join('regression', 'local')];
let CACHE = null;

function walk(dir, out) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  names.forEach(function (n) {
    const abs = path.join(dir, n.name);
    if (n.isDirectory()) { walk(abs, out); return; }
    if (!/\.(cjs|js)$/.test(n.name)) return;
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
    if (!/function\s+selfCheck\s*\(/.test(src)) return;
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    /* 文件名即自检入口；改哪个件跑哪个（CLI 契约：node <件> --self-check） */
    out.push({ self: n.name, test: new RegExp(escapeRe(n.name) + '$'), why: '自动发现(' + rel + ')', rel: rel });
  });
  return out;
}
function escapeRe(s) {
  /* 不用正则做 escape（heredoc/多层转义反复踩坑）——逐字符 split/join，零转义层。 */
  return String(s).split('\\').join('\\\\').split('.').join('\\.')
    .split('+').join('\\+').split('*').join('\\*').split('?').join('\\?')
    .split('(').join('\\(').split(')').join('\\)').split('[').join('\\[')
    .split(']').join('\\]').split('{').join('\\{').split('}').join('\\}')
    .split('^').join('\\^').split('$').join('\\$').split('|').join('\\|');
}

/** 返回自动发现映射（带缓存，同一进程内不重复扫）。 */
function discover(opts) {
  const o = opts || {};
  if (CACHE && !o.force) return CACHE;
  const out = [];
  SCAN_DIRS.forEach(function (d) { walk(path.join(ROOT, d), out); });
  CACHE = out;
  return out;
}
/** 对一批改动文件，返回该跑的自检件名数组（与 machine-scope.selfChecks 同形）。 */
function pick(changed, opts) {
  const files = (changed || []).map(function (f) { return String(f).split('\\').join('/'); });
  const picked = [];
  discover(opts).forEach(function (p) {
    if (files.some(function (f) { return p.test.test(f); }) && picked.indexOf(p.self) < 0) picked.push(p.self);
  });
  return picked;
}
function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  const all = discover();
  ck('发现数量远大于旧白名单12', all.length > 12);
  ck('每项是标准结构', all.every(function (p) { return p.self && p.test instanceof RegExp && p.why; }));
  ck('分析器在册', all.some(function (p) { return p.self === 'tenonrail-draft-analyze.cjs'; }));
  ck('改分析器挑出分析器', pick(['scripts/lib/tenonrail-draft-analyze.cjs']).indexOf('tenonrail-draft-analyze.cjs') >= 0);
  ck('改产品件不挑机器自检', pick(['content/js/a.js']).length === 0);
  ck('不存在的件不挑', pick(['scripts/lib/tenonrail-never-exists.cjs']).length === 0);
  return { ok: t.every(function (x) { return x[1]; }), checks: t, count: all.length };
}
function main() {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[自证自动发现] ' + (r.ok ? '全绿' : '有红') + '（发现 ' + r.count + ' 件）');
    process.exit(r.ok ? 0 : 1);
  }
  const files = process.argv.slice(2).filter(function (a) { return a.indexOf('--') !== 0; });
  console.log(JSON.stringify(files.length ? { picked: pick(files) } : { parts: discover().map(function (p) { return p.self; }) }, null, 2));
}
module.exports = { discover: discover, pick: pick, escapeRe: escapeRe, selfCheck: selfCheck, SCAN_DIRS: SCAN_DIRS };
if (require.main === module) main();