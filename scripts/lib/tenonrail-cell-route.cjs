'use strict';
/**
 * 编排格位的路线单源 + 状态机（2026-11-24 主人令：编排格位做了）
 *
 * 病：`tenonrail-knife-line --next/--once --cell=<格>` 以前只判「格在不在、pointer 是不是 left」，
 * 然后**直接开跑五拍**。至于这一格的稿到底「写完没写完、交付没交付、开没开过刀」，
 * 要跑到深处才炸——那就是"编排层猜着做"。
 *
 * 本件把「格」的状态与唯一路线收成一份表（与写稿机/落刀机同构）：
 *   cell-missing      格不在表里            → 拒绝（先登记格位）
 *   cell-left         pointer=left          → 拒绝（已离开，不重跑）
 *   draft-missing     格的稿不在盘          → 拒绝（先起稿）
 *   draft-not-green   稿没交付绿            → 拒绝（回写稿机 renew）
 *   ready             稿交付绿、未开刀      → 允许 cut（跑五拍/落刀）
 *   opened            已真开刀              → 允许 test/close
 *   closed            已结案                → 拒绝（另起一格）
 *
 * 用法：
 *   node scripts/lib/tenonrail-cell-route.cjs <格id>                 打印状态 + 唯一下一步
 *   node scripts/lib/tenonrail-cell-route.cjs <格id> --intent=cut    是否允许（0／7）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

const ROUTE = {
  register: 'node scripts/tenonrail-queue.cjs --mark（先把格位登记进 _队列.json 的 cells）',
  seed: 'node scripts/tenonrail-draft-machine.cjs "<稿路径>"（不存在就先 --analyze→--triage→--seed）',
  renew: 'node scripts/tenonrail-draft-machine.cjs --renew <稿> 或 --deliver <稿>（稿要交付绿）',
  cut: 'node scripts/tenonrail-knife-line.cjs --once --cell=<格id>（五拍：写→切→验→收→记）',
  test: 'node scripts/tenonrail-knife-tester.cjs / kickoff 末步 knife-test→emu-gate',
  close: 'node scripts/tenonrail-queue.cjs --mark <格id> --status=done（pointer=left 表示离开）',
};

function queue() {
  const line = require('./tenonrail-knife-line.cjs');
  return line.loadQueue(ROOT, line.queueRel());
}
function cellOf(id) {
  const q = queue();
  return (q.cells || []).filter(function (c) { return c.id === String(id); })[0] || null;
}

function draftStateOf(rel) {
  try { return require('./tenonrail-knife-route.cjs').inferState(rel); } catch (e) { return 'unknown'; }
}

function inferState(id) {
  const c = cellOf(id);
  if (!c) return 'cell-missing';
  if (String(c.pointer || '') === 'left') return 'cell-left';
  const rel = String(c.draft || '');
  if (!rel) return 'draft-missing';
  const ds = draftStateOf(rel);
  if (ds === 'missing-draft') return 'draft-missing';
  if (ds === 'draft-not-green') return 'draft-not-green';
  if (ds === 'tested-green' || ds === 'closed') return 'closed';
  if (ds === 'opened' || ds === 'tested-red') return 'opened';
  return 'ready';
}

const ALLOWED = {
  'cell-missing': [],
  'cell-left': [],
  'draft-missing': ['seed'],
  'draft-not-green': ['renew'],
  ready: ['cut'],
  opened: ['test', 'close'],
  closed: [],
};

function readState(id) {
  const st = inferState(id);
  const c = cellOf(id);
  return {
    cell: String(id), kind: c ? c.kind : '', draft: c ? String(c.draft || '') : '',
    pointer: c ? String(c.pointer || '') : '', state: st, allowed: ALLOWED[st] || [],
  };
}

function checkMove(id, intent) {
  const st = readState(id);
  const want = String(intent || '');
  return { cell: st.cell, state: st.state, intent: want, allowed: st.allowed, ok: st.allowed.indexOf(want) >= 0 };
}

function roadFor(id) {
  const st = readState(id);
  const steps = st.allowed.map(function (k) { return ROUTE[k]; }).filter(Boolean);
  return ['编排格位唯一正路（' + id + ' · 状态：' + st.state + ' · 稿：' + (st.draft || '（无）') + '）：']
    .concat(steps.map(function (s, i) { return (i + 1) + '. ' + s; }),
      ['—— 允许的迁移：' + (st.allowed.join(' / ') || '无（另起一格或补登记）')]);
}

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0] || '';
  return hit ? hit.slice(name.length + 3) : '';
}

function main() {
  const argv = process.argv.slice(2);
  const id = argv.filter(function (a) { return a && a.indexOf('--') !== 0; })[0] || argVal(argv, 'cell');
  if (!id) {
    console.log([
      '用法：',
      '  node scripts/lib/tenonrail-cell-route.cjs <格id>                打印格状态 + 唯一下一步',
      '  node scripts/lib/tenonrail-cell-route.cjs <格id> --intent=cut   是否允许（0／7）',
    ].join('\n'));
    return 2;
  }
  const intent = argVal(argv, 'intent');
  if (intent) {
    const m = checkMove(id, intent);
    if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(m, null, 2)); return m.ok ? 0 : 7; }
    if (!m.ok) {
      console.error('[cell-route] 拒绝：格 ' + id + ' 状态 ' + m.state + '，不允许「' + m.intent + '」');
      roadFor(id).forEach(function (l) { console.error('  ' + l); });
      return 7;
    }
    console.log('[cell-route] 允许：' + m.intent + '（' + m.state + '）');
    return 0;
  }
  if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(readState(id), null, 2)); return 0; }
  roadFor(id).forEach(function (l) { console.log('  ' + l); });
  return 0;
}

module.exports = {
  ROUTE: ROUTE, ALLOWED: ALLOWED, inferState: inferState, readState: readState,
  checkMove: checkMove, roadFor: roadFor, cellOf: cellOf,
};

if (require.main === module) process.exit(main());
