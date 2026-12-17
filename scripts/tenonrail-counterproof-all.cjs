#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 反证脚本总执行器（2026-11-11「写了不跑」的机器化修法）
 *
 * 病灶：`docs/wip/_int/` 下已有 20 个 `*counterproof*.cjs`（发版守卫 23 条、keepset 19 条、
 *   hygiene 8 条……），它们是每一条判据的「反向证明」——可惜**没有任何执行入口**，
 *   只有人记得时手敲一次。闸写在纸上不跑，等于没有闸。
 *
 * 本件只扫 `regression/counterproof/_int/*counterproof*.cjs`，逐个起子进程跑，
 *   逐件超时（默认 240s）、逐件留最后几行输出，汇总出「几条通过／几条红／哪几条红」。
 *
 * 用法：
 *   node scripts/tenonrail-counterproof-all.cjs                 全跑
 *   node scripts/tenonrail-counterproof-all.cjs --json          机器可读
 *   node scripts/tenonrail-counterproof-all.cjs --only=keepset  只跑文件名含 keepset 的
 *   node scripts/tenonrail-counterproof-all.cjs --list          只列不跑
 *
 * 退出码：0＝全过；1＝有红（点名）；2＝一个反证都没找到（不许当绿）。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const isolation = require('./lib/tenonrail-red-isolation.cjs');

const ROOT = path.resolve(__dirname, '..');
// 反证脚本仅从机器仓受版本控制的目录加载。缺件按缺件报告，不执行产品历史脚本。
const DIR = path.join(ROOT,'regression','counterproof','_int');
const TIMEOUT_MS = Number(process.env.TENONRAIL_COUNTERPROOF_TIMEOUT_MS || 240000);

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

const LEDGER = path.join(DIR, '_counterproof-ledger.json');

function readLedger() {
  try { return JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch (e) { return null; }
}

function listCounterproofs() {
  let files = [];
  try {
    files = fs.readdirSync(DIR).filter(function (f) { return /counterproof.*\.cjs$/i.test(f); });
  } catch (e) { files = []; }
  return files.sort().map(function (f) { return path.join(DIR, f); });
}

/**
 * 反证册分档：active（每轮真跑）/ archived（历史轮次快照，断言已过期，故意不跑）。
 * 不在册的一律算 active —— 新写的反证不登记也会被跑，宁可多跑不可漏跑。
 */
function classifyByLedger() {
  const led = readLedger();
  if (!Array.isArray(led?.active) || !Array.isArray(led?.archived) || !led.active.length) {
    throw Error('机器仓反证册缺失、损坏或未登记有效反证：' + LEDGER);
  }
  const active = {};
  (led.active || []).forEach(function (x) { if (x && x.file) active[x.file] = 1; });
  const archived = {};
  (led.archived || []).forEach(function (x) { if (x && x.file) archived[x.file] = x.why || '历史轮次'; });
  const rows = listCounterproofs().map(function (abs) {
    const base = path.basename(abs);
    return { abs: abs, base: base, archived: !!archived[base], why: archived[base] || (active[base] ? '' : '') };
  });
  return { rows: rows, ledger: led };
}

/**
 * 工作区快照（只含已跟踪件）：反证脚本的本职是「篡改夹具 → 证明判据会红 → 逐字还原」。
 * 一旦它在还原前被超时杀掉，夹具就留在被篡改的状态里——2026-11-11 实测踩到：
 * `_s6-counterproof` 超时后把 scripts/tenonrail-dep-graph.cjs 的 /Door$/ 改成 /Door|Helper/，
 * 还删掉了 docs/wip/_运行模式.json，随后两个套件（s6-impact / ship-spec-lock）连带变红。
 * 所以每跑一件都要对快照：多出来的脏件＝污染，当场还原并判这件失败。
 */
function treeSnapshot() {
  /* 收敛到隔离机库（tenonrail-red-isolation.cjs §5）：同一份快照逻辑只维护一处。 */
  return isolation.treeSnapshot({ cwd: ROOT });
}

function pollutions(before, after) {
  return isolation.pollutions(before, after);
}

function restore(paths) {
  isolation.restorePaths(paths, { cwd: ROOT });
}

function tail(text, n) {
  const lines = String(text || '').trim().split(/\r?\n/).filter(Boolean);
  return lines.slice(-(n || 3));
}

function main() {
  const argv = process.argv.slice(2);
  const asJson = argv.indexOf('--json') >= 0;
  const listOnly = argv.indexOf('--list') >= 0;
  const runAll = argv.indexOf('--all') >= 0;
  const checkOnly = argv.indexOf('--check') >= 0;
  /* --live-only：只跑「能与生产并发」的反证。发版链里用这个——
     像守卫那件要连发 5 次 --enter、篡改熔断计数，跟正在发版的守卫天然抢方向盘。 */
  const liveOnly = argv.indexOf('--live-only') >= 0;
  const only = argVal(argv, 'only');
  const cls = classifyByLedger();
  const ledgerFiles = {};
  (cls.ledger.active || []).forEach(function (x) { if (x && x.file) ledgerFiles[x.file] = 'active'; });
  (cls.ledger.archived || []).forEach(function (x) { if (x && x.file) ledgerFiles[x.file] = 'archived'; });
  if (checkOnly || liveOnly) {
    /* 册子自证：盘上每个反证都必须登记；册里每条都必须真在盘上（僵尸条目也红）。 */
    const onDisk = cls.rows.map(function (r) { return r.base; });
    const notRegistered = onDisk.filter(function (b) { return !ledgerFiles[b]; });
    const ghost = Object.keys(ledgerFiles).filter(function (b) { return onDisk.indexOf(b) < 0; });
    const both = onDisk.filter(function (b) {
      const inA = (cls.ledger.active || []).some(function (x) { return x.file === b; });
      const inR = (cls.ledger.archived || []).some(function (x) { return x.file === b; });
      return inA && inR;
    });
    /* 2026-11-11 追加：每件 active 必须显式声明 live。
       live:false 必须带 live_why（为什么不能与生产并发），否则就是「随手关掉一件反证」。
       不声明即红 —— 默认 true 会让「忘了标」变成「悄悄不进发版链」。 */
    const liveBad = (cls.ledger.active || []).filter(function (x) {
      if (!x || typeof x.live !== 'boolean') return true;
      if (x.live === false && String(x.live_why || '').trim().length < 10) return true;
      return false;
    });
    if (notRegistered.length || ghost.length || both.length || liveBad.length) {
      console.log('[FAIL] 反证册与盘上不一致：');
      notRegistered.forEach(function (b) { console.log('  未登记（会按 active 跑）：' + b); });
      ghost.forEach(function (b) { console.log('  册里有、盘上没有（僵尸条目）：' + b); });
      both.forEach(function (b) { console.log('  active/archived 同时登记：' + b); });
      liveBad.forEach(function (x) {
        console.log('  live 未声明或缺理由：' + x.file
          + (typeof x.live !== 'boolean' ? '（必须写 live:true 或 live:false）' : '（live:false 必须写 live_why）'));
      });
      process.exit(1);
    }
    if (checkOnly) {
      console.log('[OK] 反证册自证：active ' + (cls.ledger.active || []).length
      + ' ／ archived ' + (cls.ledger.archived || []).length + ' ／ 盘上 ' + onDisk.length + ' 件，逐件对上');
      process.exit(0);
    }
  }
  const notLive = {};
  (cls.ledger.active || []).forEach(function (x) { if (x && x.file && x.live === false) notLive[x.file] = 1; });
  let files = cls.rows.filter(function (r) {
    if (!runAll && r.archived) return false;
    if (liveOnly && notLive[r.base]) return false;
    return true;
  }).map(function (r) { return r.abs; });
  if (only) files = files.filter(function (f) { return path.basename(f).indexOf(only) >= 0; });
  if (!files.length) {
    console.error('[反证] 一个脚本都没找到（' + DIR + '）——这不是绿，是闸没接上');
    process.exit(2);
  }
  if (listOnly) {
    files.forEach(function (f) { console.log(path.relative(ROOT, f).replace(/\\/g, '/')); });
    process.exit(0);
  }
  const results = [];
  const noRestore = argv.indexOf('--no-restore') >= 0;
  let pollutedAny = false;
  for (let fi = 0; fi < files.length; fi++) {
    const f = files[fi];
    const rel = path.relative(ROOT, f).replace(/\\/g, '/');
    if (pollutedAny) break;
    const snapBefore = treeSnapshot();
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [rel], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: TIMEOUT_MS,
      maxBuffer: 32 * 1024 * 1024,
    });
    const ms = Date.now() - t0;
    const out = String(r.stdout || '');
    const err = String(r.stderr || '');
    const m = /共\s*(\d+)\s*条/.exec(out) || /(\d+)\s*条/.exec(out);
    const timedOut = r.error && String(r.error.code || '') === 'ETIMEDOUT';
    const poll = pollutions(snapBefore, treeSnapshot());
    if (poll.length && !noRestore) restore(poll.map(function (x) { return x.path; }));
    if (poll.length) pollutedAny = true;
    /* 2026-11-20：原先只留 out 3 行 + err 1 行，反证件崩溃时只剩一句
       "Node.js v22.x"（Node 崩溃尾巴），真错误全被裁掉，红因无从下手。
       现在 out 留 12 行、err 留 8 行——崩溃栈与失败断言都进日志。 */
    const lines = tail(out, 12).concat(tail(err, 8));
    if (poll.length) {
      lines.push('污染工作区 ' + poll.length + ' 件（' + (noRestore ? '未还原，需人工处理' : '已按快照还原') + '）：');
      poll.slice(0, 5).forEach(function (x) {
        lines.push('  ' + x.path + '：' + x.before + ' → ' + x.after);
      });
    }
    results.push({
      file: rel,
      status: r.status,
      ok: r.status === 0 && !poll.length,
      ms: ms,
      asserts: m ? Number(m[1]) : null,
      timedOut: !!timedOut,
      polluted: poll,
      tail: lines,
    });
  }
  const bad = results.filter(function (x) { return !x.ok; });
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: bad.length === 0, total: results.length, bad: bad.map(function (x) { return x.file; }), results: results }, null, 2) + '\n');
    process.exit(bad.length ? 1 : 0);
  }
  results.forEach(function (x) {
    console.log((x.ok ? '[OK]   ' : '[FAIL] ') + x.file + '  ' + Math.round(x.ms / 1000) + 's'
      + (x.asserts ? '  共 ' + x.asserts + ' 条' : '')
      + (x.timedOut ? '  超时 ' + TIMEOUT_MS + 'ms' : ''));
    if (!x.ok) x.tail.forEach(function (l) { console.log('        ' + l); });
  });
  console.log('[反证] ' + (bad.length ? '红 ' + bad.length + ' 件' : '全部通过') + '／共 ' + results.length + ' 件');
  if (bad.length) console.log('[反证] 红名单：' + bad.map(function (x) { return path.basename(x.file); }).join(', '));
  process.exit(bad.length ? 1 : 0);
}

module.exports = { listCounterproofs: listCounterproofs };

if (require.main === module) main();
