#!/usr/bin/env node
'use strict';
/* 2026-12-01 主人令：建立「目标任务」——不是闸，是一份带身份的任务指令。
   每次改动开工前认领一份目标（目标/反例/实施步骤/验收），完工按反例逐条验，结案留凭据。
   与 tenonrail-continue 的检查点不同：检查点记"做到哪"，目标任务记"这次要达成什么、怎么算完成"。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..', '..');
function BOOK() { return process.env.TENONRAIL_TARGET_TASK_BOOK
  || path.join(ROOT, 'docs/_机器账本/册/target-tasks.jsonl'); }

function rows() {
  try {
    return fs.readFileSync(BOOK(), 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) {
      try { return JSON.parse(l); } catch (e) { return null; }
    }).filter(Boolean);
  } catch (e) { return []; }
}

function append(row) {
  fs.mkdirSync(path.dirname(BOOK()), { recursive: true });
  fs.appendFileSync(BOOK(), JSON.stringify(row) + '\n', 'utf8');
}

/** 从改动任务模具取反例+步骤，生成一份目标任务（带身份）。 */
function create(input) {
  const o = input || {};
  const kind = String(o.kind || '通用改动').trim();
  const target = String(o.path || o.target || '').trim();
  const goal = String(o.goal || '').trim();
  if (!target) return { ok: false, why: '缺 --path（这次改哪个件）' };
  if (goal.length < 8) return { ok: false, why: '缺 --goal 或太短（说清"正确的产出长什么样"，≥8字）' };
  let mold;
  try { mold = require('./tenonrail-change-mold.cjs'); }
  catch (e) { return { ok: false, why: '改动任务模具读不到：' + e.message }; }
  const task = {
    id: 'target-' + crypto.createHash('sha256').update(kind + '|' + target + '|' + goal + '|' + Date.now()).digest('hex').slice(0, 12),
    at: new Date().toISOString(),
    kind: kind,
    path: target,
    goal: goal,
    instruction: mold.taskFor(kind),
    traps: mold.TRAPS[kind] || mold.TRAPS['通用改动'],
    state: 'open',
  };
  append(task);
  return { ok: true, task: task };
}

/** 当前未结案任务——开工前看到的就是它。 */
function current() {
  /* 账只追加：同一 id 可能有 open + done 两行，按 id 取最新状态，已结案的不算当前。 */
  const all = rows();
  const latestById = {};
  all.forEach(function (r) { if (r && r.id) latestById[r.id] = r; });
  const open = Object.keys(latestById).map(function (k) { return latestById[k]; })
    .filter(function (r) { return r.state === 'open'; });
  return open.length ? open[open.length - 1] : null;
}

/** 验收结案：必须给出凭据，且逐条反例都要声明已挡（不靠闸，靠任务指令要求自己核）。 */
function accept(input) {
  const o = input || {};
  const id = String(o.id || '').trim();
  const evidence = String(o.evidence || '').trim();
  const trapsChecked = String(o.trapsChecked || '').trim();
  if (!id) return { ok: false, why: '缺 --id（目标任务身份）' };
  if (evidence.length < 8) return { ok: false, why: '缺 --evidence（正向跑通的凭据，≥8字）' };
  if (trapsChecked !== 'yes') return { ok: false, why: '缺 --trapsChecked=yes（逐条反例已核才结案）' };
  const all = rows();
  let found = null;
  for (let i = 0; i < all.length; i++) { if (all[i].id === id) found = all[i]; }
  if (!found) return { ok: false, why: '任务身份不存在：' + id };
  if (found.state !== 'open') return { ok: false, why: '任务已结案：' + id };
  /* 2026-12-01 主人令：所有修改都更新到账——结案时把「实际改了哪些件+hash」回填目标账，
     与目标指令（怎么改的）和 state=done（改完没有）合成一条完整凭据。 */
  let applied = [];
  try {
    const ml = require('./tenonrail-machine-ledger.cjs');
    const wrows = ml.readLedger(ROOT) || [];
    applied = wrows.filter(function (r) { return r && r.targetId === id; }).map(function (r) {
      return { path: r.path || r.rel || '', hash: r.hash || '', at: r.at || '', machine: r.machine || '' };
    });
  } catch (eLedger) { /* 写账读不到不挡结案，只是 applied 为空 */ }
  const done = Object.assign({}, found, {
    state: 'done', evidence: evidence, acceptedAt: new Date().toISOString(),
    applied: applied,
  });
  /* 结案不改旧行（账只追加），追加一条 done 记录，查询取最新同 id */
  append(done);
  return { ok: true, task: done };
}

function selfCheck() {
  const tmp = path.join(require('os').tmpdir(), 'target-task-selfcheck-' + process.pid + '.jsonl');
  const prev = process.env.TENONRAIL_TARGET_TASK_BOOK;
  process.env.TENONRAIL_TARGET_TASK_BOOK = tmp;
  const cases = [];
  try {
    const c = create({ kind: '外部凭据采集', path: 'scripts/x.cjs', goal: '让凭据采集从源头就对' });
    cases.push(['创建带身份', c.ok && /^target-/.test(c.task.id)]);
    cases.push(['反例来自模具', c.task.traps.length >= 3 && c.task.instruction.indexOf('反例') >= 0]);
    const cur = current();
    cases.push(['开工认领当前任务', !!cur && cur.id === c.task.id]);
    const a1 = accept({ id: c.task.id, evidence: 'x' });
    cases.push(['缺凭据不结案', a1.ok === false]);
    const a2 = accept({ id: c.task.id, evidence: '夹具正向全部跑通', trapsChecked: 'yes' });
    cases.push(['逐条核反例才结案', a2.ok === true && a2.task.state === 'done']);
    cases.push(['结案后无当前任务', current() === null]);
  } catch (e) { cases.push(['自检执行', false]); }
  finally {
    if (prev === undefined) delete process.env.TENONRAIL_TARGET_TASK_BOOK;
    else process.env.TENONRAIL_TARGET_TASK_BOOK = prev;
    try { fs.unlinkSync(tmp); } catch (e) { /* 尽力 */ }
  }
  const ok = cases.every(function (c) { return c[1]; });
  console.log(ok ? '目标任务自检全绿'
    : '目标任务自检红：' + cases.filter(function (c) { return !c[1]; }).map(function (c) { return c[0]; }).join('、'));
  return ok;
}

function main() {
  const argv = process.argv.slice(2);
  const val = function (n) {
    const eq = n + '=';
    const hit = argv.filter(function (a) { return a.indexOf(eq) === 0; })[0];
    if (hit) return hit.slice(eq.length);
    const p = argv.indexOf(n);
    return p >= 0 ? (argv[p + 1] || '') : '';
  };
  if (argv.indexOf('--self-check') >= 0) process.exit(selfCheck() ? 0 : 1);
  if (argv.indexOf('--current') >= 0) {
    const c = current();
    console.log(c ? JSON.stringify(c, null, 2) : '(无未结案目标任务)');
    return 0;
  }
  if (argv.indexOf('--create') >= 0) {
    const r = create({ kind: val('--kind'), path: val('--path'), goal: val('--goal') });
    console.log(r.ok ? JSON.stringify(r.task, null, 2) : '[目标任务] ' + r.why);
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--accept') >= 0) {
    const r = accept({ id: val('--id'), evidence: val('--evidence'), trapsChecked: val('--trapsChecked') });
    console.log(r.ok ? '[目标任务] 已结案 ' + r.task.id : '[目标任务] ' + r.why);
    process.exit(r.ok ? 0 : 1);
  }
  console.log('用法：--create --kind=<类型> --path=<件> --goal=<目标> | --current | --accept --id=<身份> --evidence=<凭据> --trapsChecked=yes | --self-check');
  return 0;
}
if (require.main === module) process.exit(main());
module.exports = { create, current, accept, rows, selfCheck };
