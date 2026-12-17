#!/usr/bin/env node
'use strict';

/**
 * 批间预写检查（2026-11-01 主人令）：
 *   托管锁当前项若是 `batch_family` 批次，且队列状态为 ready/cutting，
 *   则同一 batch_family 必须有下一批（`next_batch` 指向的条目）已在队列，
 *   或 `_代写窗待发.txt` 非空；否则报红，防止“当前批切完才找下一稿”。
 *
 *   node scripts/tenonrail-batch-pipeline.cjs --check
 *   node scripts/tenonrail-batch-pipeline.cjs --json
 *   可选 --root <dir>（自测/临时树）
 *
 * 只读：不写任何文件。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const QUEUE_REL = path.join('docs', 'wip', '_队列.json');
const LOCK_REL = path.join('docs', 'wip', '_托管.lock');
const PENDING_REL = path.join('docs', 'wip', '_代写窗待发.txt');
const PENDING_DIR = path.join('docs', 'wip', '_代写窗待发');
const LIVE = ['waiting-writer', 'precheck', 'dispatched', 'ready', 'cutting'];

function readIf(root, rel) {
  const p = path.join(root, rel);
  try { return fs.readFileSync(p, 'utf8'); } catch (e) { return ''; }
}

function idInText(text, id) {
  const esc = String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /* 前后必须是边界，避免 N2-B6 误命中 N2-B6B */
  return new RegExp('(^|[^A-Za-z0-9-])' + esc + '($|[^A-Za-z0-9-])').test(String(text || ''));
}

function liveNext(q, id, seen) {
  if (!id || (seen && seen.indexOf(id) >= 0)) return null;
  const next = (q.items || []).filter(function (i) { return i.id === id; })[0];
  if (!next) return null;
  if (LIVE.indexOf(next.status) >= 0) return next;
  /* 下一批已 done 时沿 next_batch 链继续找，避免 6b 在 7a 之后切时误红 */
  if (next.status === 'done' && next.next_batch) return liveNext(q, next.next_batch, (seen || []).concat(id));
  return null;
}

/* 名额与三查判据取 scripts/lib/tenonrail-dispatch-core.cjs（与 tenonrail-queue 同一份，禁止此处再算一遍） */
const core = require('./lib/tenonrail-dispatch-core.cjs');

function pendingEvidence(root) {
  const single = readIf(root, PENDING_REL).trim().length > 0;
  let slots = [];
  try { slots = fs.readdirSync(path.join(root, PENDING_DIR)).filter(function (n) { return n.slice(-4) === '.txt'; }); } catch (e) { slots = []; }
  return { single: single, slots: slots, any: single || slots.length > 0 };
}

function deliverable(root, q, next) {
  const doneSet = {};
  (q.items || []).forEach(function (i) { if (i.status === 'done') doneSet[i.id] = 1; });
  return core.deliverable(root, q, next, function (d) { return !!doneSet[d]; });
}

function check(root) {
  const base = root || ROOT;
  if (fs.existsSync(path.join(base, 'docs', 'wip', '_派单通道.retired'))) {
    return { status: 'skipped', reason: '派单通道下线', lines: ['[SKIP] 批间预写：派单通道下线'] };
  }
  let q = null;
  try { q = JSON.parse(readIf(base, QUEUE_REL)); } catch (e) { return { status: 'fail', reason: '队列读不到或不是 JSON', lines: ['[FAIL] 批间预写：队列读不到或不是 JSON'] }; }
  const lock = readIf(base, LOCK_REL);
  if (!lock.trim()) return { status: 'skipped', reason: '无托管锁', lines: ['[SKIP] 批间预写：无托管锁'] };
  const pend = pendingEvidence(base);

  const batchItems = (q.items || []).filter(function (i) { return i && i.batch_family; });
  const currents = batchItems.filter(function (i) {
    /* 状态 cutting 优先于锁文本（锁里常写“批 10a”而不写 id）；ready 才要求锁点名 */
    if (i.status === 'cutting') return true;
    return i.status === 'ready' && idInText(lock, i.id);
  });
  if (!currents.length) return { status: 'skipped', reason: '锁当前项不是 ready/cutting 的批次', lines: ['[SKIP] 批间预写：锁当前项不是 ready/cutting 的批次'] };

  const lines = [];
  let ok = true;
  currents.forEach(function (cur) {
    if (cur.batch_last) {
      lines.push('[OK] 批间预写：' + cur.id + ' 标 batch_last');
      return;
    }
    const nextId = cur.next_batch;
    if (!nextId) {
      ok = false;
      lines.push('[FAIL] 批间预写：' + cur.id + ' 缺 next_batch（当前批 ready/cutting，未见下一批声明）');
      return;
    }
    const next = liveNext(q, nextId);
    if (next) {
      /* 可投递三查（判据取 core，本件不复制）：名额未满＋下一批 writer=pending＋派单单在盘。
         「文件在盘」从投递证明降级为三查之一，治 10e 那 22 分钟：单在盘、批间报绿、nextWriter 却恒 null。*/
      const proof = deliverable(base, q, next);
      if (proof.ok) {
        lines.push('[OK] 批间可投递：' + cur.id + ' → ' + next.id + '（' + next.status + '，' + proof.why + '）');
        return;
      }
      ok = false;
      lines.push('[FAIL] 批间预写：' + cur.id + ' → ' + next.id + ' 可投递三查不过：' + proof.why);
      return;
    }
    if (!next && pend.any) {
      lines.push('[OK] 批间预写：' + cur.id + ' → 待发槽在盘（' + nextId + ' 未建队列项；这只证明下一批已排队，不证明可投递）');
      return;
    }
    ok = false;
    lines.push('[FAIL] 批间预写：' + cur.id + ' → ' + nextId
      + '（队列项缺失/链上无可发项，待发槽也空）；需 waiting-writer/ready/cutting 的下一批，或非空待发槽');
  });
  return { status: ok ? 'ok' : 'fail', currents: currents.map(function (i) { return i.id; }), pending: pend.any, lines: lines };
}

function main(argv) {
  const args = argv || process.argv.slice(2);
  const rootArg = args.indexOf('--root');
  const root = rootArg >= 0 && args[rootArg + 1] ? path.resolve(args[rootArg + 1]) : ROOT;
  const r = check(root);
  if (args.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(r, null, 2) + '\n');
  } else {
    r.lines.forEach(function (l) { console.log(l); });
  }
  return r.status === 'fail' ? 1 : 0;
}

module.exports = { check: check, LIVE: LIVE, idInText: idInText, deliverable: deliverable, pendingEvidence: pendingEvidence };

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
