'use strict';
/* 队列 next 指针计算器（主窗 11-02 02:2x）：把「下一件开刀」从手改变成按拓扑算出来。
   口径（自上而下取第一条命中）：
     1) 持锁轮锁面「当前项」点名的队列件（最真实：它正在被收口）；
     2) 状态 `cutting` 的件（按执行次序 ORDER 取第一）；
     3) 状态 `ready` 且依赖全 done 的件（可开刀）；
     4) 状态 `waiting-writer` 且依赖全 done 的件（写稿面）；
     5) 其余未完成件按拓扑序取第一。
   用法：--show 只算不写｜--write 写回 next（同一把 _队列.json.lock）｜--check 与现值比对（漂移 exit 2）
   执行次序与拓扑单一来源：`tenonrail-queue-checklist.cjs` 的 ORDER/toposort，不再各写一份。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const Q = path.join(ROOT, 'docs/wip/_队列.json');
const QLOCK = Q + '.lock';
const LOCK = path.join(ROOT, 'docs/wip/_托管.lock');
const cl = require('./tenonrail-queue-checklist.cjs');
const { assertQueueActive, authorizeQueueWrite } = require('./tenonrail-queue.cjs');

function wait(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

function withLock(fn) {
  assertQueueActive();
  for (let i = 0; i < 150; i += 1) {
    try {
      const fd = fs.openSync(QLOCK, 'wx');
      fs.writeSync(fd, String(process.pid));
      try { assertQueueActive(); return fn(); } finally {
        fs.closeSync(fd);
        try { fs.unlinkSync(QLOCK); } catch (e) { /* ignore */ }
      }
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(QLOCK).mtimeMs > 30000) fs.unlinkSync(QLOCK); } catch (e2) { /* ignore */ }
      wait(20);
    }
  }
  throw new Error('队列锁超时');
}

function load() { return JSON.parse(fs.readFileSync(Q, 'utf8')); }

function rank(id) {
  const i = cl.ORDER.indexOf(id);
  return i < 0 ? cl.ORDER.length : i;
}

function byRank(a, b) {
  return (rank(a.id) - rank(b.id)) || (a.__idx - b.__idx);
}

function lockCurrentId(q, root) {
  const abs = root ? path.join(root, 'docs/wip/_托管.lock') : LOCK;
  if (!fs.existsSync(abs)) return null;
  const text = String(fs.readFileSync(abs, 'utf8'));
  const m = text.match(/当前项[：:][^\n]*/);
  if (!m) return null;
  const line = m[0];
  let hit = null;
  q.items.forEach(function (i) {
    if (!i.id || line.indexOf(i.id) < 0) return;
    if (!hit || i.id.length > hit.id.length) hit = i;
  });
  return hit ? hit.id : null;
}

function compute(q) {
  const byId = {};
  q.items.forEach(function (i, n) { i.__idx = n; byId[i.id] = i; });
  const depsDone = function (i) {
    return (i.depends || []).every(function (d) { return byId[d] && byId[d].status === 'done'; });
  };
  const open = q.items.filter(function (i) { return i.status !== 'done' && i.status !== 'skipped'; });
  const sorted = cl.toposort(open.slice().sort(byRank));
  const pick = function (list) { return list.length ? list[0].id : null; };

  const lockId = lockCurrentId(q);
  if (lockId && byId[lockId] && byId[lockId].status !== 'done' && byId[lockId].status !== 'skipped') {
    return { id: lockId, why: '锁面当前项点名（`_托管.lock`）' };
  }
  return {
    id: pick(sorted.filter(function (i) { return i.status === 'cutting'; }))
      || pick(sorted.filter(function (i) { return i.status === 'ready' && depsDone(i); }))
      || pick(sorted.filter(function (i) { return i.status === 'ready'; }))
      || pick(sorted.filter(function (i) { return i.status === 'waiting-writer' && depsDone(i); }))
      || pick(sorted.filter(function (i) { return i.status === 'waiting-writer'; }))
      || (sorted.length ? sorted[0].id : null),
    why: '按状态与拓扑算（cutting → ready(依赖done) → ready → waiting-writer(依赖done) → waiting-writer）'
  };
}

function check() {
  const q = load();
  const c = compute(q);
  if (!c.id) return { ok: true, current: q.next, want: null, lines: [] };
  if (c.id === q.next) return { ok: true, current: q.next, want: c.id, lines: [] };
  return {
    ok: false, current: q.next, want: c.id,
    lines: ['next 指针漂移：队列写 `' + q.next + '`，按拓扑应为 `' + c.id + '`（' + c.why
      + '）⇒ 主窗跑 `node scripts/tenonrail-queue-next.cjs --write`']
  };
}

function main(args=process.argv.slice(2), env=process.env) {
  if (args.indexOf('--write') >= 0) {
    authorizeQueueWrite(['queue-next',...args],env);
    const res = withLock(function () {
      const q = JSON.parse(fs.readFileSync(Q, 'utf8'));
      const c = compute(q);
      const old = q.next;
      if (!c.id) return { old: old, now: old, changed: false };
      q.next = c.id;
      q.updated = new Date().toISOString();
      assertQueueActive();
      const tmp = Q + '.tmp-' + process.pid;
      fs.writeFileSync(tmp, JSON.stringify(q, null, 2) + '\n');
      fs.renameSync(tmp, Q);
      return { old: old, now: c.id, changed: old !== c.id, why: c.why };
    });
    console.log(res.changed ? '[OK] next ' + res.old + ' -> ' + res.now + '（' + res.why + '）' : '[OK] next 无需改动：' + res.now);
    return;
  }
  if (args.indexOf('--check') >= 0) {
    const r = check();
    if (!r.ok) { r.lines.forEach(function (l) { console.error('[FAIL] ' + l); }); process.exit(2); }
    console.log('[OK] next 与拓扑一致：' + r.current);
    return;
  }
  const q = load();
  const c = compute(q);
  console.log('现值 next=' + q.next + '；按拓扑应为=' + c.id + '（' + c.why + '）');
}

if (require.main === module) {
  try { main(); } catch (error) {
    if (!['QUEUE_RETIRED','QUEUE_AUTH_REQUIRED'].includes(error.code)) throw error;
    console.error('[BLOCKED] ' + error.message);
    process.exitCode = 7;
  }
}
module.exports = { name: 'tenonrail-queue-next', runCommand:main, compute: compute, check: check, lockCurrentId: lockCurrentId };
