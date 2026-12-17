#!/usr/bin/env node
'use strict';
if (require.main === module && require('./lib/tenonrail-first-thought-guide.cjs').directEntry('redfix')) process.exit(0);
/**
 * 闸门红分流器（中控台四期 · 2026-11-29 主人令）：红不是停点，是闭环触发器。
 *
 * 闸门红 → 验红器定性 → 分流：
 *   ├─ 判据自身病（字面钉死/策略漂移/夹具/棘轮）→ 判据刷自动修 → 复验
 *   ├─ 产品实现错 → 修红器修稿 → 重新落刀 → 复验
 *   ├─ 稿本身错 → 撤稿重写 → 复验
 *   ├─ 机制/能力缺 → 进化机补能力 → 复验
 *   └─ 方向取舍（A/B）→ 只在开头问人一次，执行中不停
 *
 * 防死循环：同一 runId + 同一红指纹连续 N 次 → loop-guard 停手上报（不空转）。
 * 本件只**分派 + 记账**，修复由现成件做（验红器/suite-brush/judgment-pen/red-repair/evolution）。
 *
 * 用法：
 *   node scripts/tenonrail-red-dispatch.cjs <套件名> [--runId=...] [--max-loops=3]
 *   node scripts/tenonrail-console.cjs "修红" --exec --seal-runtime-baseline
 *   node scripts/tenonrail-red-dispatch.cjs --check=<套件名>   # 只读：定性+分类+分流目标，不记账
 *   node scripts/tenonrail-red-dispatch.cjs --self-check
 * 退出码：0 红已消/无需修 / 3 仍有红（分流已记账）/ 7 需人拍板方向 / 1 工具坏。
 */
const fs = require('fs');
const path = require('path');
const VERIFY = require('./tenonrail-red-verify.cjs');
const BRUSH = require('./tenonrail-suite-brush.cjs');
const BUS = require('./lib/tenonrail-console-bus.cjs');

const ROOT = path.join(__dirname, '..');

function redFingerprint(red) {
  const r = red || {};
  const parts = Array.isArray(r.causes) ? r.causes : (Array.isArray(r.fails) ? r.fails : [String(r.causes || '')]);
  return require('crypto').createHash('sha1')
    .update(parts.join('|')).digest('hex').slice(0, 12);
}

/** 分流：纯决策，不执行修复（执行由调用方按 route 调现成件） */
function route(red) {
  if (!red || !red.red) return { to: 'none', why: '无红', action: '' };
  const plan = BRUSH.classify(red);
  if (plan.fix === 'auto') return { to: 'brush', why: plan.type, action: 'tenonrail-suite-brush --apply', plan: plan };
  if (plan.type === 'strategy' || plan.type === 'literal') {
    return { to: 'judgment-pen', why: plan.type, action: 'tenonrail-judgment-pen 预判+回改稿', plan: plan };
  }
  if (plan.type === 'unknown') {
    /* 判据分不出型 ⇒ 可能是产品实现错（不是判据病）→ 修红器；再不行进化机 */
    return { to: 'repair', why: '判据分不出型（产品实现/机制待判）', action: 'tenonrail-red-repair-machine → 进化机补能力', plan: plan };
  }
  return { to: 'repair', why: plan.type, action: 'tenonrail-red-repair-machine', plan: plan };
}

/** 一次分流（含记账 + loop-guard）；调用方按返回的 to 执行修复后复验 */
function dispatchOnce(name, opts) {
  const o = opts || {};
  const red = VERIFY.verify(name);
  if (!red.red) return { red: false, to: 'none', runId: o.runId || '', note: '绿，无需分流' };
  const r = route(red);
  const fp = redFingerprint(red);
  const runId = o.runId || ('red-' + Date.now() + '-' + fp);
  /* 同 runId 同指纹计数：账里查历史，超 max 就停（防空转） */
  const prior = BUS.readRows().filter(function (x) { return x.runId === runId && x.fingerprint === fp; });
  const max = Number(o.maxLoops) || 3;
  if (prior.length >= max) {
    return { red: true, to: 'loop-guard', runId: runId, fingerprint: fp,
      note: '同一红指纹连续 ' + prior.length + ' 次未变，停手按需人上报（不空转）' };
  }
  BUS.record({ runId: runId, input: name, intentId: 'red-dispatch', machine: r.to,
    command: r.action, why: '闸门红分流：' + r.why, expect: '复验绿',
    fingerprint: fp, kind: 'dispatch' });
  return { red: true, to: r.to, why: r.why, action: r.action, runId: runId,
    fingerprint: fp, causes: red.causes.slice(0, 3), note: '已分流并记账，按 action 修复后复验' };
}

function main() {
  const argv = process.argv.slice(2);
  /* 2026-12-07：补只读面。此前只有写动作（分流/销账/挂类），没有「先看看会怎么判」的路。
     复用纯决策 route()：验红器定性 → 判据病分类 → 分流目标，全程不记账不落盘。 */
  const checkArg = argv.filter(function (a) { return a.indexOf('--check=') === 0; })[0];
  if (checkArg) {
    const name = checkArg.slice('--check='.length).trim();
    if (!name) { console.error('用法 --check=<套件名>'); process.exit(2); }
    const red = VERIFY.verify(name);
    const r = route(red);
    console.log('[修红器·只读] ' + name
      + '  red=' + (red.red ? 1 : 0)
      + '  定性=' + (red.red ? (r.why || '-') : '绿')
      + '  分流=' + r.to
      + (red.red ? '  指纹=' + redFingerprint(red) : '')
      + '  动作=' + (r.action || '-'));
    process.exit(0);
  }
  if (argv.includes('--sync-quality-baseline')) {
    if (argv.length !== 1) { console.error('质量基线同步只接受固定动作'); return 2; }
    const grant = require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT,'tenonrail-red-dispatch',argv);
    if (!grant.ok) { console.error('质量基线同步须由中控「修红」派发：'+grant.why); return 7; }
    return require('./tenonrail-quality-scan.cjs').main(ROOT,['--all','--strict','--write-baseline-if-better']);
  }
  if (argv.includes('--seal-runtime-baseline')) {
    if (argv.length !== 1) { console.error('封存历史运行计数只接收该动作'); process.exit(2); }
    const action = require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT, 'tenonrail-red-dispatch', argv);
    if (!action.ok) { console.error('历史运行计数须由中控「修红」点名派发：' + action.why); process.exit(7); }
    try {
      const sealed = require('./lib/tenonrail-red-repair-toolbox.cjs').sealLegacyCounters();
      console.log(sealed.ok ? '[修红器] 历史运行计数基准已核实 ' + JSON.stringify(sealed) : '[修红器] ' + sealed.why);
      process.exit(sealed.ok ? 0 : 7);
    } catch (error) {
      console.error('[修红器] ' + error.message);
      process.exit(7);
    }
  }
  const settleArg = argv.filter(function (a) { return a.indexOf('--settle-verified') === 0; })[0];
  if (settleArg) {
    if (argv.length !== 1) { console.error('销账只接受该固定动作'); process.exit(2); }
    const action = require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT, 'tenonrail-red-dispatch', argv);
    if (!action.ok) { console.error('销账须由中控「修红」点名派发：' + action.why); process.exit(7); }
    const p = require('node:path');
    const m = /^--settle-verified(?:=(.+))?$/.exec(settleArg);
    const wanted = m && m[1] ? String(m[1]).trim() : '';
    let st;
    if (wanted) {
      /* 成功 store 轮的 .deploy-state.json 已被后续轮覆盖，从发版运行账还原该轮终态 */
      const hist = require('./lib/tenonrail-machine-books.cjs').inspectRows(p.join(ROOT, 'docs/plan-exec/发布记录/deploy-runs.jsonl'));
      const row = (hist.rows || []).find(function (r) {
        return r.runId === wanted && r.ok === true && r.consoleRunId && r.shipIdentity && r.shipIdentity.snapshotHead;
      });
      if (!row) { console.error('销账：账里找不到该成功轮的齐全终态 ' + wanted); process.exit(2); }
      st = { state: 'ok', runId: row.runId, consoleRunId: row.consoleRunId, shipReadHead: row.shipIdentity.snapshotHead };
    } else {
      st = JSON.parse(require('node:fs').readFileSync(p.join(ROOT, 'docs/plan-exec/发布记录/.deploy-state.json'), 'utf8'));
    }
    try {
      const closed = require('./tenonrail-evolution-rhythm.cjs').settleVerifiedRounds(st);
      console.log('[修红器] 销账 closed=' + JSON.stringify(closed) + (closed.length ? '' : '（无满足条件的轮）'));
      process.exit(0);
    } catch (e) {
      console.error('[修红器] 销账失败：' + ((e && e.message) || e));
      process.exit(7);
    }
  }
  const classArg = argv.filter(function (a) { return a.indexOf('--set-class=') === 0; })[0];
  if (classArg) {
    if (argv.length !== 1) { console.error('挂类只接受该固定动作'); process.exit(2); }
    const grant = require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT, 'tenonrail-red-dispatch', argv);
    if (!grant.ok) { console.error('挂类须由中控「修红」点名派发：' + grant.why); process.exit(7); }
    const bits = classArg.slice('--set-class='.length).split('=');
    if (bits.length < 2 || !bits[0].trim() || !bits.slice(1).join('=').trim()) {
      console.error('用法 --set-class=<套件>=<防红类>'); process.exit(2);
    }
    try {
      const it = require('./tenonrail-ship-rail.cjs').setDebtClass(bits[0].trim(), bits.slice(1).join('=').trim());
      console.log('[修红器] 已挂类：' + bits[0].trim() + ' → ' + (it && it.class));
      process.exit(0);
    } catch (e) {
      console.error('[修红器] 挂类失败：' + ((e && e.message) || e));
      process.exit(7);
    }
  }
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('验红器/判据刷可复用', typeof VERIFY.verify === 'function' && typeof BRUSH.classify === 'function');
    ck('绿套件不分流', route({ red: false }).to === 'none');
    /* classify 以判据源码特征为主——自检夹具必须用真实在盘套件的名字 */
    const auto = route({ red: true, causes: ['夹具路径错'], name: 'local/draft-repair' });
    ck('夹具型红(源码有 os.tmpdir)分流到判据刷', auto.to === 'brush');
    const lit = route({ red: true, causes: ['原文已换掉（反向锁）'], name: 'local/bug-de0992-heart' });
    ck('字面/策略型红分流到判官笔或判据刷', lit.to === 'judgment-pen' || lit.to === 'brush');
    const unk = route({ red: true, causes: ['未知红'], name: 'local/__no_such__' });
    ck('未知红分流到修红器(不猜)', unk.to === 'repair');
    ck('loop-guard 常量在', /loop-guard/.test(fs.readFileSync(__filename, 'utf8')));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  const name = argv.filter(function (a) { return a.charAt(0) !== '-'; })[0];
  if (!name) { console.error('用法：node scripts/tenonrail-red-dispatch.cjs <套件名> [--runId=...] [--self-check]'); process.exit(2); }
  const ridHit = argv.filter(function (a) { return a.indexOf('--runId=') === 0; })[0];
  const r = dispatchOnce(name, { runId: ridHit ? ridHit.slice(8) : '' });
  console.log('[分流器] ' + (r.red ? r.to : r.note) + (r.why ? '（' + r.why + '）' : ''));
  if (r.action) console.log('  下一步：' + r.action);
  if (r.causes) r.causes.forEach(function (c) { console.log('    - ' + c); });
  process.exit(r.to === 'loop-guard' ? 7 : (r.red ? 3 : 0));
}

module.exports = { route: route, dispatchOnce: dispatchOnce, redFingerprint: redFingerprint };
if (require.main === module) process.exitCode = main();
