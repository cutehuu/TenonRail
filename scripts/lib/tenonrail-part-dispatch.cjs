#!/usr/bin/env node
'use strict';
/**
 * 零件调度处（2026-11-26 主人令："登记了就能用上"）
 *
 * 不是被裁决否决的 NLP 调度器。是**结构化事件表 + 钩子调已有 entry**：
 *   · 零件在 arch-parts.json 声明 `events: ['plan-cut:after-apply', ...]` 和可选 `call`（怎么调）；
 *   · 机器在事件点调 `dispatch.fire(event, ctx)`，本件查册、按 call 真跑 entry、留事件账；
 *   · 新零件只要登记时声明事件，就自动进入对应事件点被调用——"登记即用"成立。
 *
 * 与现有硬编码钩子（plan-cut 里写死 post-cut-islands）的关系：本件把那种钩子泛化，
 * 老钩保留兼容、新零件走事件表；不删既有钩子、不改产品。
 *
 * 护栏：
 *   · 只调 arch-parts 在册零件（未登记的不调——与登记处闭环）；
 *   · 只调 call 里写明的 node 命令，入口文件必须在盘，路径不得越仓库根；
 *   · 默认 dry（只报该调谁），--fire 才真跑；失败告警留账、不改变宿主退出码。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const EVENT_LEDGER = path.join(ROOT, 'docs/wip/_零件调事件账.jsonl');

/** 事件注册表：结构化 id → 语义。机器在对应步骤 fire 这个 id。 */
const EVENTS = {
  'plan-cut:after-apply': '落刀 apply 成功、产品已落盘后（建岛/镜像/后处理）',
  'deploy:preflight': '发版 preflight 首步（快照窗/闸面前置）',
  'deploy:success': '发版成功后（通知/归档/记账）',
  'draft:finish': '写稿机 --deliver/--once 收尾（维修稿派生/接盘）',
  'debug:close': '排障机查完根因结案（上报/交接）',
  'audit:all': '审查机 --all 体检（全盘核/双向判据）',
  'evo:intake': '进化机 --intake 读收工账（分诊/处方）',
  'commit:before': '提交前（自动登记/清残）',
};

function loadParts() {
  try { return (JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8')).parts || []); }
  catch (e) { return []; }
}
function norm(t) { return String(t || '').replace(/\\/g, '/'); }

/** 纯函数：某事件该调哪些零件（只列在册且声明该事件的）。 */
function plan(event, opts) {
  const o = opts || {};
  const parts = Array.isArray(o.parts) ? o.parts : loadParts();
  if (!EVENTS[event] && !/^[a-z0-9-]+:[a-z0-9-]+$/.test(event)) {
    return { ok: false, why: '未登记事件 ' + event + '（先往 EVENTS 注册）', calls: [] };
  }
  const calls = parts.filter(function (p) {
    return Array.isArray(p.events) && p.events.indexOf(event) >= 0;
  }).map(function (p) {
    const entry = norm(p.entry || '');
    const cmd = p.call ? String(p.call) : 'node ' + entry;
    return { id: p.id, name: p.name || '', event: event, entry: entry, cmd: cmd,
      exists: entry ? fs.existsSync(path.join(ROOT, entry.replace(/^node\s+/, ''))) : false };
  });
  return { ok: true, event: event, desc: EVENTS[event] || '(自定义事件)', calls: calls,
    why: calls.length ? '命中 ' + calls.length + ' 个在册零件的事件钩子' : '该事件暂无零件订阅（不是错：登记时声明 events 即可订阅）' };
}

/** 路径安全：命令里的入口必须在仓库根内。 */
function safeCmd(cmd) {
  const m = String(cmd || '').match(/(?:^|\s)((?:scripts|regression)\/[\w./-]+\.cjs)/);
  if (!m) return { ok: false, why: '命令里找不到 scripts/ 或 regression/ 下的 .cjs 入口' };
  const abs = path.resolve(ROOT, m[1]);
  if (abs.indexOf(ROOT + path.sep) !== 0) return { ok: false, why: '入口越出仓库根：' + m[1] };
  if (!fs.existsSync(abs)) return { ok: false, why: '入口不在盘：' + m[1] };
  return { ok: true, entry: m[1] };
}

/** 记账：追加一行，失败不挡。 */
function record(row) {
  try { fs.appendFileSync(EVENT_LEDGER, JSON.stringify(row) + '\n', 'utf8'); return true; }
  catch (e) { return false; }
}

/**
 * 真触发事件：对订阅零件逐个跑 cmd（默认不跑，fire=true 才跑）。
 * @returns {{ok:boolean, dry:boolean, event:string, results:Array, lines:string[]}}
 */
function fire(event, opts) {
  const o = opts || {};
  const p = plan(event, o);
  const lines = ['[零件调度] 事件 ' + event + '：' + p.why];
  if (!p.ok) return { ok: false, dry: true, event: event, results: [], lines: lines.concat('  ' + p.why) };
  const results = [];
  p.calls.forEach(function (c) {
    const safe = safeCmd(c.cmd);
    if (!safe.ok) {
      results.push({ id: c.id, code: -1, why: safe.why });
      lines.push('  [跳过] ' + c.id + '：' + safe.why);
      return;
    }
    if (o.fire !== true) {
      results.push({ id: c.id, dry: true, cmd: c.cmd });
      lines.push('  [dry] ' + c.id + ' → ' + c.cmd);
      return;
    }
    const r = cp.spawnSync(process.execPath, [path.join(ROOT, safe.entry)].concat(o.args || []), {
      cwd: ROOT, encoding: 'utf8', timeout: Number(o.timeout) || 120000,
      env: Object.assign({}, process.env, { TENONRAIL_NO_EVOLUTION: '1', TENONRAIL_NO_WORK_REPORT: '1' }),
    });
    results.push({ id: c.id, code: r.status, out: String(r.stdout || '').trim().split(/\r?\n/).slice(-2).join(' | ').slice(0, 200) });
    lines.push('  [' + (r.status === 0 ? 'OK' : 'FAIL') + '] ' + c.id + ' exit=' + r.status
      + (r.status === 0 ? '' : '：' + results[results.length - 1].out));
    record({ at: new Date().toISOString(), event: event, part: c.id, cmd: c.cmd, exit: r.status, by: 'part-dispatch' });
  });
  return { ok: results.every(function (x) { return x.code === 0 || x.dry === true; }),
    dry: o.fire !== true, event: event, results: results, lines: lines };
}

/**
 * 进程内调用订阅零件的方法（替代硬编码钩子，能传 ctx 参数）。
 * 机器在事件点调：dispatch.invoke('plan-cut:after-apply', 'runAfterApply', [rel, md])——
 * 只会调**在册且订阅该事件**的零件，未登记/未订阅的不调（登记即用、不登记不调）。
 * @returns {{ok:boolean, called:Array, skipped:Array, results:Array}}
 */
function invoke(event, method, args, opts) {
  const o = opts || {};
  const p = plan(event, o);
  const called = [];
  const skipped = [];
  const results = [];
  if (!p.ok) return { ok: false, called: called, skipped: skipped, results: results, why: p.why };
  p.calls.forEach(function (c) {
    if (o.fire !== true) { skipped.push({ id: c.id, why: 'dry（未加 fire）' }); return; }
    const rel = c.entry.replace(/^node\s+/, '');
    if (!/\.cjs$/.test(rel) || !/^(scripts|regression)\//.test(rel)) {
      skipped.push({ id: c.id, why: '非可 require 的 .cjs 入口' }); return;
    }
    try {
      const mod = require(path.join(ROOT, rel));
      if (typeof mod[method] !== 'function') {
        skipped.push({ id: c.id, why: '零件无方法 ' + method });
        return;
      }
      const r = mod[method].apply(mod, Array.isArray(args) ? args : []);
      called.push(c.id);
      results.push({ id: c.id, result: r });
      record({ at: new Date().toISOString(), event: event, part: c.id, method: method, exit: r && r.ok === false ? 1 : 0, by: 'part-dispatch-invoke' });
    } catch (eI) {
      called.push(c.id);
      results.push({ id: c.id, error: String(eI && eI.message || eI) });
    }
  });
  return { ok: results.every(function (x) { return !x.error && (!x.result || x.result.ok !== false); }),
    called: called, skipped: skipped, results: results };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const pool = [
    /* 用本件自身当安全入口：require 它不会触发任何 CLI main（有 require.main 守卫） */
    { id: 'p1', name: '一', events: ['plan-cut:after-apply'], entry: 'scripts/lib/tenonrail-part-dispatch.cjs', provides: 'x' },
    { id: 'p2', name: '二', events: ['deploy:preflight'], entry: 'scripts/lib/tenonrail-part-dispatch.cjs', provides: 'x' },
    { id: 'p3', name: '三', provides: 'x' },
  ];
  const pl = plan('plan-cut:after-apply', { parts: pool });
  ck('事件只调订阅零件（dry 列清单）', pl.ok && pl.calls.length === 1 && pl.calls[0].id === 'p1');
  ck('无订阅事件不报错（返回空）', plan('deploy:success', { parts: pool }).calls.length === 0);
  ck('未登记事件被拒', plan('zzz-not-registered', { parts: pool }).ok === false);
  ck('默认 dry 不真跑', fire('plan-cut:after-apply', { parts: pool }).dry === true);
  const bad = safeCmd('node ../../outside.cjs');
  ck('越界入口被拒', bad.ok === false);
  /* 变异自证：把一个零件 events 去掉，命中数从 1 变 0（非恒绿） */
  const mutated = pool.map(function (p) { return p.id === 'p1' ? { id: p.id, entry: p.entry } : p; });
  ck('变异自证：去掉 events 则不再订阅', pl.calls.length === 1
    && plan('plan-cut:after-apply', { parts: mutated }).calls.length === 0);
  const iv = invoke('plan-cut:after-apply', 'runAfterApply', [], { parts: pool, fire: true });
  ck('invoke：订阅零件无该方法则跳过并点名（不乱调）',
    iv.ok === true && iv.called.length === 0 && iv.skipped.some(function (s) { return /无方法/.test(s.why); }));
  /* 真零件验（不真 require——真零件加载链会跑 CLI usage 并 process.exit，实测踩过）：
     只核"在册 + 订阅事件 + 源码确有 runAfterApply 方法"，生产 invoke 才真调。 */
  const realParts = loadParts();
  const realPlan = plan('plan-cut:after-apply', { parts: realParts });
  const island = realPlan.calls.filter(function (c) { return c.id === 'post-cut-islands'; })[0];
  const srcHasMethod = !!(island && fs.existsSync(path.join(ROOT, island.entry))
    && /runAfterApply\s*\(/.test(fs.readFileSync(path.join(ROOT, island.entry), 'utf8')));
  ck('invoke：真订阅零件在册且源码有 Hook 方法（登记即用前提）',
    !!island && srcHasMethod === true);
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

module.exports = { ROOT: ROOT, EVENTS: EVENTS, loadParts: loadParts, plan: plan,
  safeCmd: safeCmd, fire: fire, invoke: invoke,
  selfCheck: selfCheck, EVENT_LEDGER: EVENT_LEDGER };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const ev = (argv.filter(function (a) { return a.indexOf('--event=') === 0; })[0] || '').slice(8);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[零件调度] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  if (!ev) { console.log('用法：--event=<id> [--fire] [--self-check]；事件表见 EVENTS'); process.exit(2); }
  const r = fire(ev, { fire: argv.indexOf('--fire') >= 0 });
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
