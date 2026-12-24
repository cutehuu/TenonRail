#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 套件运行账（2026-11-26，主人令：每把套件每次跑都要有精确记录）
 *
 * 记什么：每次跑的 时间(at ISO) / 套件(file) / 耗时(ms) / 结果(ok|red|err) / 场景(scene)
 * 能答什么：
 *   - 某套件：最近一次、历史平均、最快、最慢、创建(首次记录)、最近绿、最近红、维修记录
 *   - 这次要跑的套件集：最近耗时累加 / 最快累加 → 预测几分钟几秒
 *   - 哪些区域已绿可跳过、哪些刚红要跑
 *
 * 唯一账本：docs/_机器账本/册/suite-runlog.jsonl（append-only，不覆盖历史）。
 * 写口唯一：只由 suite-stats / deploy 的跑套件处调用 record()；其它一律只读。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const BOOK = 'docs/_机器账本/册/suite-runlog.jsonl';

function abs(root) { return path.join(root || ROOT, BOOK); }
function readAll(root) {
  try {
    return fs.readFileSync(abs(root), 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) {
      return JSON.parse(l);
    }).filter(Boolean);
  } catch (e) { return []; }
}

/** 记一次运行（写口唯一）。opts.root 可注入测试目录。 */
function record(file, ms, result, opts) {
  const o = opts || {};
  const row = {
    id: 'suite-runlog:' + require('node:crypto').randomUUID(),
    at: o.at || new Date().toISOString(),
    file: String(file || ''),
    ms: Math.max(0, Math.round(Number(ms) || 0)),
    result: String(result || 'ok'),
    scene: String(o.scene || 'manual'),
    head: o.head || '',
    project: o.project || null,
    taskId: o.taskId || null,
    runId: o.runId || null,
    parentRunId: o.parentRunId || null,
    machineVersion: o.machineVersion || null,
    productVersion: o.productVersion || null,
    candidateDigest: o.candidateDigest || null,
    environment: o.environment || null,
    firstOrRepeat: o.firstOrRepeat || null,
  };
  if (!row.file) return { ok: false, why: '套件名非空' };
  try {
    const p = abs(o.root);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.appendFileSync(p, JSON.stringify(row) + '\n');
  } catch (e) { return { ok: false, why: '写账失败：' + (e && e.message) }; }
  return { ok: true, row: row };
}

/** 某套件的运行史聚合。 */
function history(file, root) {
  const rows = readAll(root).filter(function (r) { return r.file === file; });
  if (!rows.length) return { file: file, runs: 0 };
  const times = rows.map(function (r) { return r.ms; });
  const byResult = {};
  rows.forEach(function (r) { byResult[r.result] = (byResult[r.result] || 0) + 1; });
  const greens = rows.filter(function (r) { return r.result === 'ok'; });
  const reds = rows.filter(function (r) { return r.result === 'red' || r.result === 'err'; });
  const sorted = rows.slice().sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); });
  return {
    file: file,
    runs: rows.length,
    createdAt: sorted[0].at,
    lastAt: sorted[sorted.length - 1].at,
    lastMs: rows[rows.length - 1].ms,
    avgMs: Math.round(times.reduce(function (a, b) { return a + b; }, 0) / times.length),
    minMs: Math.min.apply(null, times),
    maxMs: Math.max.apply(null, times),
    lastGreenAt: greens.length ? greens[greens.length - 1].at : '',
    lastRedAt: reds.length ? reds[reds.length - 1].at : '',
    current: rows[rows.length - 1].result === 'ok' ? 'green' : 'red',
    results: byResult,
    repairs: reds.map(function (r) { return { at: r.at, result: r.result, head: r.head }; }),
  };
}

/** 预测这次要跑的套件集耗时：最近累加 / 最快累加 / 平均累加。 */
function estimate(files, root) {
  const missing = [];
  const last = { files: 0, min: 0, avg: 0 };
  (files || []).forEach(function (f) {
    const h = history(f, root);
    if (!h.runs) { missing.push(f); return; }
    last.files += h.lastMs;
    last.min += h.minMs;
    last.avg += h.avgMs;
  });
  return {
    count: (files || []).length,
    known: (files || []).length - missing.length,
    missing: missing,
    lastMs: last.files,
    minMs: last.min,
    avgMs: last.avg,
    human: {
      last: fmt(last.files),
      fastest: fmt(last.min),
      average: fmt(last.avg),
    },
  };
}

function fmt(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return s + ' 秒';
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒';
}

/** 哪些区域已绿可跳过、哪些刚红要跑（基于运行史 current）。 */
function freshness(files, root, opts) {
  const o = opts || {};
  const windowMs = o.windowMs || 3600 * 1000;   /* 默认 1 小时内没重跑才算 fresh */
  const now = o.now || Date.now();
  const canSkip = [], mustRun = [];
  (files || []).forEach(function (f) {
    const h = history(f, root);
    if (h.current === 'red' || !h.runs || (now - Date.parse(h.lastAt)) > windowMs) mustRun.push(f);
    else canSkip.push(f);
  });
  return { canSkip: canSkip, mustRun: mustRun, windowMs: windowMs };
}

/**
 * 套件集耗时预估（2026-11-26 主人令"跑全量启动即汇报本次多少把/预计多久"）。
 * 与 estimate() 的区别：本函数给"整轮要跑的套件名清单"，逐把取账；
 * 没账的套件用**全局单把均值**兜底（不把缺失当 0，否则低估成裸奔）。
 * @returns {count, measured, fallback, lastMs, minMs, avgMs, coverage, human}
 */
function estimatePlan(names, root) {
  const rows = readAll(root);
  const byFile = {};
  rows.forEach(function (r) {
    if (!r || !r.file) return;
    const base = String(r.file).replace(/\.cjs$/, '').replace(/^local\//, '');
    (byFile[base] = byFile[base] || []).push(r);
  });
  const allTimes = rows.filter(function (r) { return r && Number(r.ms) > 0; }).map(function (r) { return Number(r.ms); });
  const globalAvg = allTimes.length
    ? Math.round(allTimes.reduce(function (a, b) { return a + b; }, 0) / allTimes.length) : 0;
  let measured = 0, last = 0, min = 0;
  (names || []).forEach(function (n) {
    const base = String(n).replace(/\.cjs$/, '').replace(/^local\//, '');
    const recs = byFile[base] || byFile[base + '.cjs'] || [];
    if (recs.length) {
      measured += 1;
      last += Number(recs[recs.length - 1].ms) || 0;
      min += Math.min.apply(null, recs.map(function (r) { return Number(r.ms) || 0; }));
    } else {
      last += globalAvg;
      min += globalAvg;
    }
  });
  const count = (names || []).length;
  return { count: count, measured: measured, fallback: count - measured,
    lastMs: last, minMs: min, coverage: count ? measured / count : 0,
    human: { last: fmt(last), fastest: fmt(min) },
    note: '有账用最近耗时，无账用全局单把均值 ' + fmt(globalAvg) + ' 兜底（不把缺失当0）' };
}

function selfCheck() {
  const os = require('os');
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-runlog-'));
  const t0 = '2026-11-26T10:00:00.000Z';
  record('a-heart', 3000, 'ok', { root: tmp, at: t0, scene: 'test' });
  record('a-heart', 1000, 'red', { root: tmp, at: '2026-11-26T10:01:00.000Z', scene: 'test' });
  record('a-heart', 5000, 'ok', { root: tmp, at: '2026-11-26T10:02:00.000Z', scene: 'test' });
  record('b-heart', 2000, 'ok', { root: tmp, at: '2026-11-26T10:03:00.000Z', scene: 'test' });
  const h = history('a-heart', tmp);
  add('历史聚合：最近/平均/最快/最慢/创建/最近绿红',
    h.runs === 3 && h.lastMs === 5000 && h.avgMs === 3000 && h.minMs === 1000 && h.maxMs === 5000
    && h.createdAt === t0 && !!h.lastGreenAt && !!h.lastRedAt && h.current === 'green');
  const est = estimate(['a-heart', 'b-heart'], tmp);
  add('耗时预测：最近/最快累加正确', est.lastMs === 7000 && est.minMs === 3000 && est.known === 2
    && /7 秒/.test(est.human.last));
  const miss = estimate(['a-heart', 'nope'], tmp);
  add('缺历史的套件如实点名（不拿0当绿）', miss.missing.length === 1 && miss.missing[0] === 'nope');
  const ep = estimatePlan(['a-heart', 'never-run'], tmp);
  add('整轮预估：有账用实测/无账用均值兜底（不把缺失当0）',
    ep.count === 2 && ep.measured === 1 && ep.fallback === 1 && ep.lastMs > 0 && /秒/.test(ep.human.last));
  const fr = freshness(['a-heart', 'b-heart', 'nope'], tmp, { now: Date.parse('2026-11-26T10:03:30.000Z') });
  add('新鲜度：刚跑的绿可跳、缺史的必跑', fr.canSkip.indexOf('a-heart') >= 0 && fr.mustRun.indexOf('nope') >= 0);
  const same = () => record('same-tick', 0, 'red', { root: tmp, at: t0, scene: 'test' });
  const a = same(), b = same();
  add('同毫秒的两个反例各有运行号，两个失败均入史', a.ok && b.ok && a.row.id && b.row.id &&
    a.row.id !== b.row.id && history('same-tick',tmp).results.red === 2);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { ROOT: ROOT, BOOK: BOOK, record: record, readAll: readAll, history: history,
  estimate: estimate, estimatePlan: estimatePlan, freshness: freshness, fmt: fmt, selfCheck: selfCheck };

if (require.main === module) {
  const a = process.argv.slice(2);
  if (a[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  console.log('套件运行账：record(写) / history(查) / estimate(预测) / freshness(新鲜度) / --self-check');
}

