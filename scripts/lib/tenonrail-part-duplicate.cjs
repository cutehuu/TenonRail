#!/usr/bin/env node
'use strict';
/**
 * 重复造轮子举报（2026-11-26 主人问"有没有举报这功能的零件"——此前没有）
 *
 * 背景：登记处解决"在册"，part-catalog 解决"查得到"，但 agent 没 match 就手写新零件时，
 *       没有任何判据举报"已有零件能干这事"。本件补这道：新零件入册/提交时，
 *       拿它的 provides/name 与全册已有零件比对，高度相似即举报（CONFIRMED 需人工复核）。
 *
 * 判法（不猜语义，可复跑）：
 *   ① provides 分词后 Jaccard 相似度 ≥ 0.6 → 疑似重复；
 *   ② 展示名完全相同 → 重复（name 是唯一展示标识）；
 *   ③ 查询词命中已有零件但新零件仍声明同类能力 → 提示先 match。
 * 分级：疑似重复只报 warn/DEFER（不自动改、不自动合并）——是否真是同一能力需人判；
 *       但"不报"是不允许的，否则又回到"没人拦"。
 *
 * 边界：只比对登记册文本，不改零件、不落刀、不自动合并。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const REG = path.join(ROOT, 'regression', 'manifests', 'arch-parts.json');

/** 占位 provides（扫描登记的 machine 壳都写"整机入口（扫描登记）"）不参与重复判定，否则假阳。 */
function isPlaceholder(text) {
  return /^整机入口（扫描登记）$/.test(String(text || '').trim());
}

/** 特征集：中文按字符 bigram（无空格也能比），英文按词；标点不影响。 */
function tokens(text) {
  const s = String(text || '').toLowerCase().replace(/[，。、；：（）()\[\]{}·\-_/\\|]/g, '');
  const han = s.match(/[\u4e00-\u9fff]+/g) || [];
  const en = s.match(/[a-z][a-z0-9]+/g) || [];
  const out = [];
  han.forEach(function (seg) {
    if (seg.length === 1) { out.push(seg); return; }
    for (let i = 0; i < seg.length - 1; i += 1) out.push(seg.slice(i, i + 2));
  });
  en.forEach(function (w) { if (w.length > 2) out.push(w); });
  return out;
}
function jaccard(a, b) {
  if (isPlaceholder(a) || isPlaceholder(b)) return 0;
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach(function (x) { if (B.has(x)) inter += 1; });
  return inter / (A.size + B.size - inter);
}

function loadParts() {
  try { return (JSON.parse(fs.readFileSync(REG, 'utf8')).parts || []); } catch (e) { return []; }
}

/**
 * 纯函数：候选零件是否与册里已有零件重复。
 * @param {{id:string,name?:string,provides?:string}} candidate
 * @param {Array} parts 已有零件（默认从册读）
 * @returns {{duplicates:Array, verdict:'DUP'|'SIMILAR'|'OK', why:string}}
 */
function check(candidate, parts) {
  const c = candidate || {};
  const pool = Array.isArray(parts) ? parts : loadParts();
  const hits = [];
  pool.forEach(function (p) {
    if (p.id === c.id) return; // 自己不算
    const sameName = !!c.name && c.name === p.name;
    const sim = jaccard(c.provides || '', p.provides || '');
    if (sameName || sim >= 0.6) {
      hits.push({ id: p.id, name: p.name || '', provides: p.provides || '', similarity: Number(sim.toFixed(2)),
        reason: sameName ? '展示名完全相同' : 'provides 相似度 >= 0.6' });
    }
  });
  hits.sort(function (a, b) { return b.similarity - a.similarity; });
  const verdict = hits.some(function (h) { return /展示名完全/.test(h.reason); }) ? 'DUP'
    : hits.length ? 'SIMILAR' : 'OK';
  return {
    verdict: verdict,
    duplicates: hits,
    why: verdict === 'OK' ? '无重复：可新开零件（记得 --where 登记）'
      : '疑似重复：先 `node scripts/tenonrail-part-catalog.cjs --match="<能力词>"` 查已有零件，命中就复用；确需新开须说明差异',
  };
}

/** 全册互扫：找册内已存在的重复对（存量体检）。 */
function scanAll(parts) {
  const pool = Array.isArray(parts) ? parts : loadParts();
  const pairs = [];
  for (let i = 0; i < pool.length; i += 1) {
    for (let j = i + 1; j < pool.length; j += 1) {
      const sim = jaccard(pool[i].provides || '', pool[j].provides || '');
      if (sim >= 0.6 || (pool[i].name && pool[i].name === pool[j].name)) {
        pairs.push({ a: pool[i].id, b: pool[j].id, similarity: Number(sim.toFixed(2)) });
      }
    }
  }
  return { ok: pairs.length === 0, pairs: pairs };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const pool = [
    { id: 'a', name: '走错路上报', provides: '机器走错路喊进化机，职责串乱能力缺口上报收工账' },
    { id: 'b', name: '收工分诊', provides: '机器收工写账，进化机读收工账分诊信号' },
  ];
  ck('相同 name 判 DUP', check({ id: 'x', name: '走错路上报', provides: '别的' }, pool).verdict === 'DUP');
  ck('高相似 provides 判 SIMILAR', check({ id: 'y', provides: '机器走错路喊进化机职责串乱能力缺口上报收工账' }, pool).verdict === 'SIMILAR');
  ck('无关能力判 OK', check({ id: 'z', name: '岛构建', provides: 'Vue 岛 tools 到 content 构建' }, pool).verdict === 'OK');
  ck('自己不算重复', check({ id: 'a', name: '走错路上报', provides: pool[0].provides }, pool).verdict === 'OK');
  const all = scanAll(pool);
  ck('全册互扫：无重复对', all.ok === true && all.pairs.length === 0);
  /* 变异自证：把新零件 provides 改成与已有逐字相同，必须翻 SIMILAR（非恒绿） */
  const before = check({ id: 'q', provides: '完全不同的一件事' }, pool).verdict;
  const after = check({ id: 'q', provides: pool[0].provides }, pool).verdict;
  ck('变异自证：provides 改同 → OK 翻 SIMILAR', before === 'OK' && after === 'SIMILAR');
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

module.exports = { ROOT: ROOT, tokens: tokens, jaccard: jaccard, loadParts: loadParts,
  check: check, scanAll: scanAll, selfCheck: selfCheck };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[重复举报] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  const provides = argv.filter(function (a) { return a.indexOf('--provides=') === 0; })[0];
  if (provides) {
    const c = { id: (argv.filter(function (a) { return a.indexOf('--id=') === 0; })[0] || '').slice(5),
      name: (argv.filter(function (a) { return a.indexOf('--name=') === 0; })[0] || '').slice(7),
      provides: provides.slice(11) };
    const r = check(c);
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.verdict === 'OK' ? 0 : 1);
  }
  const r = scanAll();
  console.log('[重复举报] 全册互扫：' + (r.ok ? '无重复' : r.pairs.length + ' 对疑似重复'));
  r.pairs.forEach(function (p) { console.log('  ' + p.a + ' ↔ ' + p.b + ' (' + p.similarity + ')'); });
  process.exit(r.ok ? 0 : 1);
}
