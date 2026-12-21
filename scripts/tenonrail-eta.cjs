#!/usr/bin/env node
/*
 * tenonrail-eta.cjs · 剩余完工时间估算（只读）
 * 口径件：docs/wip/_整点-剩余完工估算口径-2026-11-04.md
 * 纪律：不改任何文件、不 --mark、不 commit。取不到打 NA(原因)，禁止编数。
 * 本命令不是闸：isGate() 恒为 false，小时数不许拿去挡发版。
 * 锁时刻的解析本体不在这里——只调 scripts/tenonrail-round-clock.cjs 的 stampFromText／parseLockStamp（§4.2-634 只此一家，
 *   两份工具各写一套解析就是 17:0x 那枚 `已跑 NaN 分` 的根）。坏读数显形 NA(…) 且退非零（提速 2.0 ④）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const rc = require('./tenonrail-round-clock.cjs');

const ROOT = path.resolve(__dirname, '..');
const QREL = 'docs/wip/_队列.json';
const LOCKREL = path.join(ROOT, 'docs', 'wip', '_托管.lock');
const CLEANREL = 'regression/manifests/ci-clean-smoke.json';
const LEDGERREL = 'docs/plan-exec/耗时复盘/_台账.jsonl';

function arg(name, dflt) {
  const pre = '--' + name + '=';
  for (const a of process.argv.slice(2)) if (a.indexOf(pre) === 0) return a.slice(pre.length);
  return dflt;
}
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function fmt(d) { return (d.getMonth() + 1) + '-' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function med(arr) {
  if (!arr.length) return null;
  const a = arr.slice().sort(function (x, y) { return x - y; });
  return a[a.length >> 1];
}
function mean(arr) {
  if (!arr.length) return null;
  return arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
}
function isGate() { return false; }

const EXTERNAL_IDS = ['ICP-FILING-PUSH', 'STORE-686-SUBMIT', 'CRED-ROTATION-PANEL'];
const CUT_STATUSES = ['ready', 'waiting-writer', 'pending', 'pending-decision'];

function queueState(text) {
  try {
    const q = JSON.parse(String(text || ''));
    if (!q || !Array.isArray(q.items)) return { ok: false, reason: '缺items' };
    return { ok: true, items: q.items };
  } catch (e) {
    return { ok: false, reason: '读不到' };
  }
}

function finiteElapsed(v) {
  if (v == null || v === '') return null;
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function elapsedFromRows(rows) {
  if (rows == null) return { med: null, why: '台账读不到', n: 0 };
  const nums = [];
  let bad = 0;
  rows.forEach(function (r) {
    if (!r || r.elapsed_min == null) return;
    const n = finiteElapsed(r.elapsed_min);
    if (n == null || n < 0) bad += 1;
    else nums.push(n);
  });
  if (!nums.length) return { med: null, why: bad ? '非数' : '缺键', n: 0 };
  return { med: med(nums), why: '', n: nums.length };
}

/** 只认最近一轮那一条已定稿凭据（票 §六.3）：台账按写入序倒着找第一条有限 `elapsed_min`，更早行不扫。 */
function latestConfirmed(rows) {
  if (!Array.isArray(rows)) return { v: null, why: '台账读不到', key: '' };
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i] || {};
    if (String(r.round || '') !== '落刀') continue;
    const n = finiteElapsed(r.elapsed_min);
    if (n != null && n >= 0) return { v: n, why: '', key: String(r.key || '') };
  }
  return { v: null, why: '最近一轮无已定稿凭据', key: '' };
}

function ratesFromGaps(allGapsIn) {
  const all = (allGapsIn || []).filter(function (d) { return d > 0; });
  const short = all.filter(function (d) { return d < 240; }).sort(function (a, b) { return a - b; });
  const noOut = short.filter(function (x) { return x < 100; });
  const medV = med(short);
  const noV = noOut.length ? Math.round(mean(noOut)) : null;
  const withV = short.length ? Math.round(mean(short)) : null;
  const thr = all.length ? Math.round(mean(all)) : null;
  const show = function (v) { return v == null ? 'NA(无样本)' : String(v); };
  const line = [
    '中位(仅 <240 分的间隔)=' + show(medV),
    '去离群均值(<100分)=' + show(noV),
    '含离群均值=' + show(withV),
    '吞吐(含零起刀小时·不滤)=' + show(thr)
  ].join('　');
  return { med: medV, no: noV, with: withV, through: thr, line: line };
}

/** 锁那一行的判定（纯函数，夹具三形都从这里过）：缺秒按整分取并显形；解析不出来＝NA(…) 且 bad:true。 */
function lockVerdict(txt, nowMs) {
  if (txt == null) return { text: '无锁', bad: false };
  const st = rc.stampFromText(txt, rc.ROUND_KEY);
  const cur = ((/^[ \t]*当前项[ \t]*[:：][ \t]*([^\n]*)/m.exec(String(txt)) || [])[1] || '').trim();
  if (!st.hit) return { text: 'NA(锁开锁行解析失败：现读「无该行」)／当前项 ' + cur, bad: true };
  if (!st.ok) return { text: 'NA(锁开锁行解析失败：现读「' + st.raw + '」)／当前项 ' + cur, bad: true };
  const mins = Math.floor(((nowMs == null ? Date.now() : nowMs) - st.ms) / 60000);
  if (!Number.isFinite(mins)) return { text: 'NA(锁开锁行解析失败：现读「' + st.raw + '」)／当前项 ' + cur, bad: true };
  return {
    text: '开锁 ' + st.raw + '／已跑 ' + mins + ' 分' + (st.secondless ? '（锁行缺秒＝按整分取）' : '') + '／当前项 ' + cur,
    bad: false,
    secondless: st.secondless
  };
}

function unavailable() {
  return '【剩余完工估算】NA(估算器不可用，本拍不估)\n点名 scripts/tenonrail-eta.cjs\n';
}

function build(opts) {
  const o = opts || {};
  const qs = queueState(o.queueText);
  if (!qs.ok) return unavailable();
  const items = qs.items;
  const hist = {};
  items.forEach(function (i) { hist[i.status] = (hist[i.status] || 0) + 1; });
  const B = CUT_STATUSES.reduce(function (a, k) { return a + (hist[k] || 0); }, 0);
  const blocked = items.filter(function (i) { return i.status === 'blocked'; });
  const blockedExt = blocked.filter(function (i) { return EXTERNAL_IDS.indexOf(i.id) >= 0; });
  const blockedLocal = blocked.filter(function (i) { return EXTERNAL_IDS.indexOf(i.id) < 0; });
  const deferred = items.filter(function (i) { return i.status === 'deferred'; });
  const waitingForDraft = (hist['waiting-writer'] || 0) + (hist['pending'] || 0) + (hist['pending-decision'] || 0);
  const qcLine = String(o.qcRaw || '').split('\n').filter(function (l) { return /名额=|队列合法/.test(l); }).pop() || '';
  const slotsM = qcLine.match(/名额=(\d+)\/(\d+)/);
  const flying = slotsM ? Number(slotsM[1]) : null;
  const slots = slotsM ? Number(slotsM[2]) : null;
  const waiting = (qcLine.match(/待派=(\d+)/) || [])[1];
  const idleWriters = slots === null ? null : Math.max(0, slots - (flying || 0));
  const elapsed = elapsedFromRows(o.ledgerRows);
  const latest = latestConfirmed(o.ledgerRows);
  const git = ratesFromGaps(o.gaps || []);
  const scope = o.scope || 'both';
  const draftMin = Number(o.draftMin) || 43;
  const roundsDiv = Number(o.roundsDiv) || 1.3;
  const lo = 0.8;
  const hi = 1.4;
  const scopes = [];
  if (scope === 'both' || scope === 'cut') scopes.push({ label: '可切面', Bv: B });
  if (scope === 'both' || scope === 'all') scopes.push({ label: '含非外部blocked', Bv: B + blockedLocal.length });
  const Hdraft = waitingForDraft * draftMin / 60 / Math.max(1, idleWriters === null ? 1 : idleWriters);
  const now = o.now || new Date();
  const lines = [];
  lines.push('【剩余完工估算】本拍 ' + fmt(now) + '（只读现跑，未引用任何上一轮数）');
  lines.push('[§一.1 直方图] ' + Object.keys(hist).sort().map(function (k) { return k + ' ' + hist[k]; }).join(' / ') + '　总=' + items.length);
  lines.push('[§一.1 计入] ' + scopes.map(function (s) { return s.label + ' B=' + s.Bv; }).join('　')
    + '｜不计入：deferred ' + deferred.length + '（架构与暂缓面）／blocked-外部 ' + blockedExt.length
    + '（' + blockedExt.map(function (i) { return i.id; }).join('、') + '）／skipped ' + (hist.skipped || 0));
  lines.push('[§一.3 把速口径] ' + git.line);
  const gitShow = git.med == null ? 'NA(无样本)' : String(git.med);
  const elShow = elapsed.med == null ? ('NA(' + elapsed.why + ')') : String(elapsed.med);
  const latestShow = latest.v == null ? ('NA(' + latest.why + ')') : String(latest.v);
  let cmp = '对照';
  if (elapsed.med != null && git.med != null) cmp = elapsed.med === git.med ? '一致' : '不一致';
  lines.push('[§一.3 对照] elapsed_min中位=' + elShow + ' 分　最近一轮已定稿=' + latestShow + ' 分　git中位=' + gitShow + ' 分　' + cmp);
  lines.push('[§一.2 锁] ' + String(o.lockInfo || '无锁'));
  lines.push('[§一.4 稿轨产能] 等稿=' + waitingForDraft + ' 条／在飞 ' + (flying === null ? '取不到' : flying + '/' + slots)
    + '／空闲窗 ' + (idleWriters === null ? '取不到' : idleWriters) + '／待派=' + (waiting === undefined ? '取不到' : waiting));
  lines.push('[§一.5 clean] ' + String(o.cleanInfo || '报告缺件'));
  const mainScope = scopes[0];
  const rate = latest.v != null ? latest.v : elapsed.med;
  const rateName = latest.v != null ? '最近一轮 elapsed_min' : 'elapsed_min中位';
  let one;
  if (rate == null || !mainScope) {
    one = '【剩余完工估算】把速无本拍样本，不估（口径件 §二：禁止编数） NA(' + (latest.why || elapsed.why || '缺键') + ')';
  } else {
    const Hcut = mainScope.Bv * rate / 60;
    const H = Math.max(Hcut, Hdraft);
    const which = H > Hcut ? '这段时间刀在等稿' : '刀轨';
    one = '【剩余完工估算】还剩约 ' + H.toFixed(1) + ' 小时（距今 ' + Math.round(H * 60) + ' 分钟，即 '
      + fmt(new Date(now.getTime() + H * 3600000)) + ' 前后，区间 '
      + fmt(new Date(now.getTime() + H * lo * 3600000)) + '~' + fmt(new Date(now.getTime() + H * hi * 3600000))
      + '）＝刀面 B=' + mainScope.Bv + ' 把 × 把速（' + rateName + '）' + rate + ' 分（样本 '
      + (latest.v != null ? 1 : elapsed.n) + ' 个）÷60；稿轨 ' + Hdraft.toFixed(1) + ' 小时并行取大（' + which + '）；还需 '
      + Math.ceil(mainScope.Bv / roundsDiv) + ' 轮。口径=docs/wip/_整点-剩余完工估算口径-2026-11-04.md，本拍现跑。';
    lines.push('[§二.3 可切面 × ' + rateName + '] H_cut=' + Hcut.toFixed(1) + 'h');
  }
  lines.push('');
  lines.push('[§三 一句话句式·可直接粘贴]');
  lines.push(one);
  return lines.join('\n') + '\n';
}

function sh(cmd) {
  try { return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (e) { return String((e && e.stdout) || ''); }
}
function minutesOf(s) {
  const p = String(s || '').split(' ')[1];
  if (!p) return null;
  const hm = p.split(':');
  return Number(hm[0]) * 60 + Number(hm[1]);
}
function gapsFromLog(logRaw) {
  const lines = String(logRaw || '').split('\n').filter(Boolean).reverse();
  const stamps = lines.filter(function (l) {
    return /^(feat|fix|test|perf|refactor)\(/.test((l.split('|')[1] || '').replace(/stamp\|/, ''));
  }).map(function (l) { return l.split('|')[0]; });
  const gaps = [];
  for (let i = 1; i < stamps.length; i++) {
    const a = minutesOf(stamps[i - 1]);
    const b = minutesOf(stamps[i]);
    if (a == null || b == null) continue;
    const d = b - a;
    if (d > 0) gaps.push(d);
  }
  return gaps;
}
function readLedger() {
  try {
    return fs.readFileSync(path.join(ROOT, LEDGERREL), 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) {
      try { return JSON.parse(l); } catch (e) { return null; }
    }).filter(Boolean);
  } catch (e) { return null; }
}
function lockText(abs, nowMs) {
  if (!fs.existsSync(abs)) return lockVerdict(null, nowMs);
  return lockVerdict(String(fs.readFileSync(abs, 'utf8')), nowMs);
}
function cleanInfo(head) {
  if (!fs.existsSync(path.join(ROOT, CLEANREL))) return '报告缺件';
  const c = JSON.parse(fs.readFileSync(path.join(ROOT, CLEANREL), 'utf8'));
  const same = String(c.head || '').slice(0, head.length) === head;
  return 'head=' + String(c.head || '').slice(0, 8) + ' ran=' + c.ran + ' pass=' + c.pass
    + (same ? '（与 HEAD 同刻）' : '（过期，发版前须重跑，一次按 10 分钟计）');
}

function main() {
  let qText = null;
  try { qText = fs.readFileSync(path.join(ROOT, QREL), 'utf8'); } catch (e) { qText = null; }
  if (qText == null) {
    process.stdout.write(unavailable());
    return 0;
  }
  const sinceH = Number(arg('since', '14')) || 14;
  const logRaw = sh('git log --since="' + sinceH + ' hours ago" --format="%ad|%s" --date=format:"%m-%d %H:%M"');
  const head = sh('git log -1 --format=%h').trim();
  const lock = lockText(LOCKREL, Date.now());
  const text = build({
    queueText: qText,
    ledgerRows: readLedger(),
    gaps: gapsFromLog(logRaw),
    qcRaw: sh('node scripts/tenonrail-queue.cjs --check'),
    lockInfo: lock.text,
    cleanInfo: cleanInfo(head),
    head: head,
    now: new Date(),
    scope: arg('scope', 'both'),
    draftMin: Number(arg('draft-min', '43')) || 43,
    roundsDiv: Number(arg('per-round', '1.3')) || 1.3
  });
  process.stdout.write(text);
  if (lock.bad) {
    process.stderr.write('[坏读数] ' + lock.text + '（不许把 NaN 写进正文；取数只此一家＝scripts/tenonrail-round-clock.cjs 的 parseLockStamp）\n');
    return 2;
  }
  return 0;
}

module.exports = {
  isGate: isGate,
  queueState: queueState,
  elapsedFromRows: elapsedFromRows,
  latestConfirmed: latestConfirmed,
  ratesFromGaps: ratesFromGaps,
  lockVerdict: lockVerdict,
  build: build,
  unavailable: unavailable
};

if (require.main === module) process.exit(main());
