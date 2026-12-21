#!/usr/bin/env node
'use strict';
/* 只读：扫 api 下全部 php 的 catch 吞掉（空体或只 error_log），对照基线裁定。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = 'regression/domains/api-catch-log-audit.json';

function walk(dir, out) {
  fs.readdirSync(dir).forEach(function (name) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.php')) out.push(full);
  });
  return out;
}
function lineOf(src, idx) {
  let n = 1;
  for (let i = 0; i < idx && i < src.length; i++) if (src[i] === '\n') n++;
  return n;
}
function extractCatches(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    if (src.slice(i, i + 5) === 'catch' && !/[A-Za-z0-9_]/.test(src[i + 5] || '') && (i === 0 || !/[A-Za-z0-9_]/.test(src[i - 1]))) {
      const line = lineOf(src, i);
      let j = i + 5;
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] !== '(') { i++; continue; }
      let p = 0;
      for (; j < src.length; j++) {
        if (src[j] === '(') p++;
        else if (src[j] === ')') { p--; if (p === 0) { j++; break; } }
      }
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] !== '{') { i++; continue; }
      let b = 0;
      const start = j + 1;
      for (; j < src.length; j++) {
        if (src[j] === '{') b++;
        else if (src[j] === '}') { b--; if (b === 0) { j++; break; } }
      }
      out.push({ line: line, body: src.slice(start, j - 1) });
      i = j;
      continue;
    }
    i++;
  }
  return out;
}
function stripped(body) {
  return body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim();
}
function isLogOnly(body) {
  const s = stripped(body);
  if (!s) return true;
  if (/\b(?:throw|return|exit|die|echo|http_response_code)\b/.test(s)) return false;
  if (/sdy_api_|json_encode/.test(s)) return false;
  if (!/error_log\s*\(/.test(s)) return false;
  const calls = s.match(/([A-Za-z_][A-Za-z0-9_]*)\s*\(/g) || [];
  return calls.every(function (x) {
    const n = x.replace(/\s*\($/, '');
    return n === 'error_log' || !/fail|echo|json/i.test(n);
  });
}
function scan() {
  const rows = [];
  const source = require('../regression/lib/product-root.cjs').baseFor(ROOT,'api');
  walk(path.join(source, 'api'), []).sort().forEach(function (file) {
    const rel = path.relative(source, file).replace(/\\/g, '/');
    extractCatches(fs.readFileSync(file, 'utf8')).forEach(function (c) {
      if (isLogOnly(c.body)) rows.push({ file: rel, line: c.line });
    });
  });
  return rows;
}
function keyOf(r) { return r.file + ':' + r.line; }
const KINDS = ['debt', 'design'];
const DUE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_UNDO = 8;
const WAIVER_MIN_REASON = 12;

/* 一次性发版豁免：唯一能绕过「到期即红」的通道，缺理由／没写谁批／日期已过期＝当场红；
   它只放行那一班发版，不解除读数，也不解除阶梯判据。 */
function judgeWaiver(w, nowMs) {
  const now = nowMs || Date.now();
  if (w === null || w === undefined) return { active: false, fails: [] };
  if (typeof w !== 'object') return { active: false, fails: ['release_waiver 形状不对（须为 null 或 {reason,granted_by,until}）'] };
  const fails = [];
  if (!w.reason || String(w.reason).length < WAIVER_MIN_REASON) fails.push('豁免理由缺或少于 12 字（' + String(w.reason || '') + '）');
  if (!w.granted_by) fails.push('豁免没写谁批的（granted_by 缺）');
  if (!DUE_RE.test(String(w.until || ''))) fails.push('豁免 until 须写成 YYYY-MM-DD');
  else if (Date.parse(String(w.until) + 'T23:59:59') < now) fails.push('豁免已过期（until=' + w.until + '，不许当永久放行）');
  return { active: fails.length === 0, fails: fails };
}

function shellCodeNow(root) {
  try {
    const g = require('./lib/tenonrail-shell-version.cjs').gradleVersion(root || ROOT);
    return g ? Number(g.code) : 0;
  } catch (e) { return 0; }
}
/* 生效档＝已到达的那个发版事件里 tier 最大的一条；appliesFromShellCode 为空（债清零）不参与生效 */
function appliedTier(sched, code) {
  let best = null;
  (Array.isArray(sched) ? sched : []).forEach(function (t) {
    if (!t || t.appliesFromShellCode === null || t.appliesFromShellCode === undefined) return;
    if (Number(t.appliesFromShellCode) <= code && (!best || Number(t.tier) > Number(best.tier))) best = t;
  });
  return best;
}
function ladderFails(sched) {
  const f = [];
  const list = (Array.isArray(sched) ? sched : []).slice().sort(function (a, b) { return Number(a.tier) - Number(b.tier); });
  if (!list.length) { f.push('阶梯缺失（ceilingSchedule 为空＝没有上限可查）'); return f; }
  for (let i = 1; i < list.length; i++) {
    if (Number(list[i].ceiling) > Number(list[i - 1].ceiling)) {
      f.push('阶梯抬高：第 ' + list[i].tier + ' 档 ' + list[i].ceiling + ' ＞ 第 ' + list[i - 1].tier + ' 档 ' + list[i - 1].ceiling);
    }
  }
  return f;
}
function markerOnDisk(root, rel, via) {
  const seg = String(via).split('.').pop().replace(/\[.*/, '').trim();
  if (!seg) return false;
  try {
    return fs.readFileSync(path.join(require('../regression/lib/product-root.cjs').baseFor(root || ROOT, rel), String(rel).replace(/\//g, path.sep)), 'utf8').indexOf(seg) >= 0;
  } catch (e) { return false; }
}
function judge(base, live, opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const nowMs = o.nowMs || Date.now();
  const code = o.shellCode === undefined ? shellCodeNow(root) : Number(o.shellCode);
  const fails = [];
  if (!base || base.version !== 2) fails.push('基线缺/版本不对（须为 2）');
  const rows = (base && base.rows) || [];
  const liveSet = new Set(live.map(keyOf));
  const baseSet = new Set(rows.map(keyOf));
  if (rows.length !== live.length) fails.push('漂移：基线 ' + rows.length + ' 现扫 ' + live.length);
  live.forEach(function (r) { if (!baseSet.has(keyOf(r))) fails.push('新吞掉未裁定 ' + keyOf(r)); });
  rows.forEach(function (r) {
    const k = keyOf(r);
    if (!liveSet.has(k)) {
      fails.push(r.kind === 'design'
        ? '基线行已不在 ' + k + '（这条是设计降级不是债：把出口改成真状态码来清数＝拿设计当债还）'
        : '基线行已不在 ' + k);
    }
    if (r.decision !== 'fail' && r.decision !== 'ignore') fails.push('未裁定 ' + k);
    if (r.decision === 'fail') fails.push('仍是 fail 裁定 ' + k + '（要么改成真状态码出口并退出行，要么补裁定）');
    if (!r.why || String(r.why).length < 8) fails.push('缺理由 ' + k);
    if (KINDS.indexOf(r.kind) < 0) fails.push('未分型（debt/design）' + k);
    if (!r.owner || !DUE_RE.test(String(r.due || ''))) fails.push('缺负责人或到期日不合形 ' + k);
    if (!r.undo_when || String(r.undo_when).length < MIN_UNDO) fails.push('缺撤销条件 ' + k);
    if (r.kind === 'design' && r.q2 === '是') {
      if (!r.discloses_via) fails.push('设计降级会少内容却不披露 ' + k);
      else if (!markerOnDisk(root, r.file, r.discloses_via)) fails.push('披露标记在响应里不存在 ' + k + '（登记写 ' + r.discloses_via + '）');
    }
    if (DUE_RE.test(String(r.due || '')) && Date.parse(String(r.due) + 'T23:59:59') < nowMs) {
      fails.push('到期未了 ' + k + '（due=' + r.due + '／kind=' + r.kind + '／owner=' + r.owner + '）');
    }
  });
  const logged = (base && Array.isArray(base.dueLog)) ? base.dueLog : [];
  logged.forEach(function (d) {
    if (!d || !d.reason || String(d.reason).length < 12 || !d.granted_by || !DUE_RE.test(String(d.to || ''))) {
      fails.push('到期推后登记不合形（reason≥12 字＋granted_by＋to 合形）：' + JSON.stringify(d));
    }
    const hit = rows.filter(function (r) { return keyOf(r) === String(d && d.key); })[0];
    if (hit && String(hit.due) > String(d.to)) fails.push('到期日晚于登记推后那一笔 ' + keyOf(hit) + '（due=' + hit.due + ' ＞ dueLog.to=' + d.to + '）');
  });
  const floor = base && base.dueFloor;
  rows.forEach(function (r) {
    if (!DUE_RE.test(String(r.due || ''))) return;
    if (!floor || String(r.due) <= String(floor)) return;
    const match = logged.filter(function (d) { return d && String(d.key) === keyOf(r) && String(d.to) === String(r.due); });
    if (!match.length) fails.push('到期日改过却没登记这一笔 ' + keyOf(r) + '（due=' + r.due + ' ＞ dueFloor=' + floor + '）');
  });
  const debtN = rows.filter(function (r) { return r.kind === 'debt'; }).length;
  const designN = rows.filter(function (r) { return r.kind === 'design'; }).length;
  const kc = (base && base.kindCounts) || {};
  if (Number(kc.debt) !== debtN || Number(kc.design) !== designN) {
    fails.push('分型读数与行不符：登记 债' + kc.debt + '／设计' + kc.design + '，实算 债' + debtN + '／设计' + designN);
  }
  if (debtN + designN !== rows.length) fails.push('债＋设计 ' + (debtN + designN) + ' ≠ 在册 ' + rows.length + '（有行没分型＝漏判）');
  const failN = rows.filter(function (r) { return r.decision === 'fail'; }).length;
  const ignoreN = rows.filter(function (r) { return r.decision === 'ignore'; }).length;
  const cnt = (base && base.counts) || {};
  if (Number(cnt.fail) !== failN || Number(cnt.ignore) !== ignoreN) {
    fails.push('counts 与行不符：登记 ' + cnt.fail + '/' + cnt.ignore + '，实算 ' + failN + '/' + ignoreN);
  }
  if (failN !== 0) fails.push('仍有 fail 裁定 ' + failN + ' 条（须清零）');
  ladderFails(base && base.ceilingSchedule).forEach(function (x) { fails.push(x); });
  /* 两本账：ignoreCeiling 是在册总数（设计降级＋债）的只降不升上限。
     阶梯压的是债条数。设计降级不许拿来充还债（上面「基线行已不在」那条），
     所以壳号走进下一档时，不能要求在册总数跟着档位掉。 */
  if (ignoreN > Number(base && base.ignoreCeiling)) {
    fails.push('在册超档：只降不升上限 ' + base.ignoreCeiling + '，现读 ' + ignoreN + '（抬上限须改阶梯并留 raiseLog）');
  }
  const tier = appliedTier(base && base.ceilingSchedule, code);
  if (!tier) fails.push('阶梯无生效档（现读壳号 ' + code + '）');
  else if (debtN > Number(tier.ceiling)) {
    const gap = debtN - Number(tier.ceiling);
    const pool = rows.filter(function (r) { return r.kind === 'debt'; });
    const names = pool.slice(0, gap).map(keyOf).join('、');
    const tail = pool.length >= gap ? '' : '——债行只 ' + pool.length + ' 条，不足 ' + gap + ' 条：不许用手抬上限把设计降级算进可还项';
    fails.push('超档：「' + tier.anchor + '」债上限 ' + tier.ceiling + '，现读债 ' + debtN + ' ⇒ 还差 ' + gap + ' 条（可还项：' + (names || '无债行可还') + tail + '）');
  }
  ((base && base.raiseLog) || []).forEach(function (h) {
    if (!h || !h.knife || !h.keys || !h.why) fails.push('降档历史行不合形：' + JSON.stringify(h));
  });
  return fails;
}
function readings(base, root) {
  const rows = (base && base.rows) || [];
  const debt = rows.filter(function (r) { return r.kind === 'debt'; });
  const dues = rows.map(function (r) { return String(r.due || ''); }).filter(Boolean).sort();
  const tier = appliedTier(base && base.ceilingSchedule, shellCodeNow(root || ROOT));
  return {
    debtRemaining: debt.length,
    designRemaining: rows.filter(function (r) { return r.kind === 'design'; }).length,
    earliestDue: dues.length ? dues[0] : '',
    /* 当前档的债上限。在册总数的上限仍是 base.ignoreCeiling，两数不必相等。 */
    ceilingNow: tier ? Number(tier.ceiling) : 0,
    appliesFromShellCode: tier ? Number(tier.appliesFromShellCode) : 0
  };
}
function main() {
  const live = scan();
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, OUT), 'utf8'));
  const fails = judge(base, live);
  if (fails.length) {
    fails.forEach(function (f) { console.error('[FAIL] ' + f); });
    process.exit(1);
  }
  const rd = readings(base);
  const tier = appliedTier(base.ceilingSchedule, shellCodeNow(ROOT));
  console.log('[OK] catch 只记日志 ' + live.length + ' 处：fail 0／债 ' + rd.debtRemaining + ' 条／设计降级 ' + rd.designRemaining + ' 条／上限 ' + (tier ? tier.anchor + '≤' + tier.ceiling : '无') + '／最早到期 ' + rd.earliestDue);
}
if (require.main === module) main();
module.exports = {
  scan: scan, judge: judge, readings: readings, isLogOnly: isLogOnly, extractCatches: extractCatches,
  appliedTier: appliedTier, ladderFails: ladderFails, shellCodeNow: shellCodeNow, judgeWaiver: judgeWaiver,
  KINDS: KINDS, DUE_RE: DUE_RE, WAIVER_MIN_REASON: WAIVER_MIN_REASON
};
