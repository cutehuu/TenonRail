#!/usr/bin/env node
'use strict';
/**
 * 工具按需检索（2026-11-29 主人节流令 + 外部调研借鉴第4条）
 *
 * 行业做法 Tool Search（工具按需发现）：不把 231 个工具全塞给模型，先搜再取，省大量 token。
 * 本件：按关键词搜工具册（tenonrail-tools.json），只返回命中的 {路径, 用途, 状态}，不返回全文。
 *
 * 用法：
 *   node scripts/tenonrail-tool-search.cjs "<关键词>" [--top=N] [--json]
 *   node scripts/tenonrail-tool-search.cjs --self-check
 * 退出码：0 正常（含 0 命中）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BOOK = path.join(ROOT, 'regression', 'manifests', 'tenonrail-tools.json');

function load() {
  try { return JSON.parse(fs.readFileSync(BOOK, 'utf8')).tools || {}; } catch (e) { return {}; }
}

/** 检索：路径名/用途 匹配，打分排序 */
function search(q, top) {
  const words = String(q || '').toLowerCase().split(/[\s,，。、]+/).filter(function (w) { return w.length >= 2; });
  const tools = load();
  if (!words.length) return { query: q, hits: [], hint: '给关键词（如"发版 日志 封面"）' };
  const hits = Object.keys(tools).map(function (p) {
    const t = tools[p] || {};
    const s = (p + ' ' + (t.when || '') + ' ' + (t.kind || '')).toLowerCase();
    let score = 0;
    words.forEach(function (w) {
      if (p.toLowerCase().indexOf(w) >= 0) score += 3;
      if (String(t.when || '').toLowerCase().indexOf(w) >= 0) score += 2;
      if (s.indexOf(w) >= 0) score += 1;
    });
    return { path: p, when: t.when || '', kind: t.kind || '', status: t.status || '', score: score };
  }).filter(function (x) { return x.score > 0; })
    .sort(function (a, b) { return b.score - a.score; })
    .slice(0, Number(top) || 8);
  return { query: q, total: Object.keys(tools).length, hits: hits,
    hint: hits.length ? '命中 ' + hits.length + ' 件（按需取，别全量注入）' : '无命中' };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('工具册可加载', Object.keys(load()).length > 100);
    ck('按名搜到发版工具', search('release', 5).hits.some(function (h) { return /release/.test(h.path); }));
    ck('空查询不炸', search('').hits.length === 0);
    ck('结果只给精简字段', search('console', 2).hits.every(function (h) { return !h.body && !h.content; }));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  const t = argv.filter(function (a) { return a.indexOf('--top=') === 0; })[0];
  const q = argv.filter(function (a) { return a.indexOf('--') !== 0; }).join(' ');
  if (!q) {
    console.error('用法：node scripts/tenonrail-tool-search.cjs "<关键词>" [--top=N] [--json] | --self-check');
    process.exit(2);
  }
  const r = search(q, t ? Number(t.slice(6)) : 8);
  if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(r, null, 2));
  else {
    console.log('[工具检索] ' + r.hint + '（册内共 ' + r.total + ' 件）');
    r.hits.forEach(function (h) { console.log('  · ' + h.path + '｜' + (h.when || h.kind)); });
  }
  process.exit(0);
}

module.exports = { search: search, load: load };
if (require.main === module) main();
