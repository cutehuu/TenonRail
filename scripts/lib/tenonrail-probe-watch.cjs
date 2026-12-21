#!/usr/bin/env node
'use strict';
/**
 * 探针账 + 排障分流（2026-11-29 主人令：流程必须落地到机器，不能只"记下来"）。
 *
 * 主人钉死的固定流程（不是一刀切"日志是最后一手"）：
 *   ① 上轮加了探针的 bug → 这轮**一上来先看日志**（探针就是上轮的最后一手）
 *      → 用日志印证上轮推测 → 结合排障机思路寻根 → 能解决就解决
 *      → 仍不能解决再加探针、等下一轮
 *   ② 全新 bug → 穷尽本地排障机工具和零件仍无法确定根因 → 才加探针
 *
 * 机器化：这里记"哪些症状上轮加了什么探针"，排障机 navigate() 一进来就查账分流，
 * 命中①则把"先看日志"摆在第①位（强制固定流程），新 bug 才走本地排障顺序。
 *
 * 用法：
 *   node scripts/tenonrail-console.cjs 账本馆 probe-watch --add --symptom="<症状>" --probe="<探针名>" --commit=<sha> --exec
 *   node scripts/lib/tenonrail-probe-watch.cjs --check --symptom="<症状>"
 *   node scripts/lib/tenonrail-probe-watch.cjs --self-check
 */
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const BOOK = path.join(ROOT, 'docs', '_机器账本', '册', 'probe-watch.jsonl');

function rows() { return require('./tenonrail-machine-books.cjs').probeWatchRows(); }

/** 分流：症状是否上轮加过探针 → 决定排障第一步 */
function route(symptom, observations) {
  const s = String(symptom || '').trim();
  const all = observations || rows();
  /* 症状包含关系：账里的症状词出现在当前描述里，或当前描述出现在账里 */
  const hit = all.filter(function (r) {
    const a = String(r.symptom || '');
    return s && a && (s.indexOf(a) >= 0 || a.indexOf(s) >= 0);
  });
  if (!s) return { mode: 'unknown', probes: [], first: '先说清症状' };
  if (!hit.length) {
    return { mode: 'new', probes: [], first: '新bug：先穷尽本地排障机工具/零件，仍无法确定根因才加探针' };
  }
  const probes = Array.from(new Set(hit.map(function (r) { return r.probe; })));
  return {
    mode: 'probe-first',
    probes: probes,
    last: hit[hit.length - 1],
    first: '上轮已加探针 ' + probes.join('/') + ' ⇒ 这轮一上来先看日志印证上轮推测，再结合排障机寻根；不能解决再加新探针',
  };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--add')) {
    console.error('[BLOCKED] 通过 node scripts/tenonrail-console.cjs 账本馆 probe-watch --add --symptom=<症状> --probe=<探针名> --exec 登记');
    process.exit(7);
  }
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('空症状不误判为probe-first', route('',[]).mode === 'unknown');
    ck('全新症状走new分支', route('__绝不存在的新症状xyz__',[]).mode === 'new');
    const sample=[{symptom:'夹具症状',probe:'fixture.probe'}];
    ck('上轮加过探针→probe-first',route('夹具症状再现',sample).mode==='probe-first');
    ck('返回所登记的探针与原观察',route('夹具症状',sample).last===sample[0]);
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  const val = function (k) {
    const h = argv.filter(function (a) { return a.indexOf('--' + k + '=') === 0; })[0];
    return h ? h.slice(k.length + 3) : '';
  };
  if (argv.indexOf('--check') >= 0) {
    const r = route(val('symptom'));
    console.log('[排障分流] ' + r.mode + '：' + r.first);
    process.exit(0);
  }
  console.error('用法：node scripts/lib/tenonrail-probe-watch.cjs --check|--self-check');
  process.exit(2);
}

module.exports = { route: route, rows: rows, BOOK: BOOK };
if (require.main === module) main();
