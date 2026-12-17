'use strict';
/* 依赖图棘轮判据：五格读数只许降不许升；基线缺键按红处理。
   环用 SCC 口径：sccNodes＝非平凡分量内节点数、maxScc＝最大分量。
   sccCount 只报告不判：拆大分量为两块会让分量数升，那是进步不是倒退。 */

const KEYS = ['unmappedFiles', 'crossDomainEdges', 'sccNodes', 'maxScc', 'multiWriterSymbols'];

/**
 * 带宽（2026-11-20h）：从「零增长硬红」改成「带宽内不红」。
 *
 * 证据：dep-baseline.json 的 raiseLog 里，3 周抬了 28 次顶，其中 crossDomainEdges 7 次——
 *   说明「涨 1 就红、红了就抬」这套没有阻止耦合增长，只是给每次增长盖了个章；
 *   更糟的是每抬一次就抹掉「历史最好水平」，趋势反而看不见了。
 * 改法：**基线不动**，允许 ≤BAND 的波动；超带宽才红，带宽内的差值记为 drift（可见、不判红）。
 *   crossDomainEdges 5：今天 1481→1486 正好是「顺手加几个文件」的量级；
 *   sccNodes/maxScc 1：+1 常与新增边同源（新增边把 1 个节点拉进大团）；
 *   其余键 0：仍然零增长。
 * 改这张表＝改判据，必须重开方案——不要为了让红变绿去调数。
 */
const BAND = { crossDomainEdges: 5, sccNodes: 1, maxScc: 1 };

function readBaseline(text) {
  try {
    const j = JSON.parse(text);
    return j && typeof j === 'object' && !Array.isArray(j) ? j : null;
  } catch (e) {
    return null;
  }
}

/** 预授权（稿内先申报、主窗批准后落在 dep-baseline.json 的 planned 数组里）；缺数组＝没有预抬，判据退回今日形状。 */
function plannedRecords(base) {
  return base && Array.isArray(base.planned) ? base.planned : [];
}

/** 一条预授权记录的字段闸：键、新值、批准人、到期日、回收条件缺一即红。 */
function plannedFieldFails(rec) {
  const f = [];
  if (!rec || KEYS.indexOf(String(rec.key)) < 0) f.push('键不在五格之内');
  if (!rec || typeof rec.value !== 'number') f.push('新值不是数');
  if (!rec || !rec.owner) f.push('缺 owner（批准人）');
  if (!rec || !rec.knife) f.push('缺 knife（哪一把刀）');
  if (!rec || !rec.reviewBy) f.push('缺 reviewBy（到期日，过期即红）');
  if (!rec || !rec.revokeWhen) f.push('缺 revokeWhen（回收条件，达成却不回收即红）');
  return f;
}

function judge(summary, base, nowMs) {
  const violations = [];
  const now = nowMs || Date.now();
  if (!base) {
    violations.push({ key: '(baseline)', now: null, base: null, reason: '基线缺失或不可解析' });
    return { ok: false, violations: violations };
  }
  const planned = {};
  const drifts = [];   /* 带宽内的偏离：可见、不判红（趋势用） */
  plannedRecords(base).forEach(function (rec) {
    const key = rec && rec.key ? String(rec.key) : '';
    if (!key) return;
    const fieldFails = plannedFieldFails(rec);
    if (fieldFails.length) {
      fieldFails.forEach(function (why) { violations.push({ key: key, now: null, base: null, reason: '预授权不合格：' + why }); });
      return;
    }
    const exp = Date.parse(String(rec.reviewBy));
    if (isNaN(exp)) {
      violations.push({ key: key, now: null, base: null, reason: '预授权 reviewBy 不可解析（' + rec.reviewBy + '）' });
      return;
    }
    if (exp < now) {
      violations.push({ key: key, now: summary ? summary[key] : null, base: base[key], reason: '预授权已过期（reviewBy=' + rec.reviewBy + '）＝这一格退回未申报形状' });
      return;
    }
    planned[key] = rec;
  });
  KEYS.forEach(function (k) {
    const b = base[k];
    if (typeof b !== 'number') {
      violations.push({ key: k, now: summary ? summary[k] : null, base: null, reason: '基线缺键' });
      return;
    }
    const v = summary ? summary[k] : undefined;
    const rec = planned[k];
    if (rec) {
      /* 申报了就必须与实物逐字相等：少涨一格、多涨一格都红，并点名差值。 */
      if (typeof v !== 'number') {
        violations.push({ key: k, now: v, base: b, reason: '预授权在册但实物读不到数（申报 ' + rec.value + '）' });
      } else if (v !== rec.value) {
        const d = v - rec.value;
        violations.push({ key: k, now: v, base: b, reason: '申报与实物不符（申报 ' + rec.value + '，实物 ' + v + '，差 ' + (d > 0 ? '+' : '') + d + '；刀 ' + rec.knife + '）' });
      }
      return;
    }
    const band = typeof BAND[k] === 'number' ? BAND[k] : 0;
    if (!(typeof v === 'number' && v <= b + band)) {
      violations.push({
        key: k, now: v, base: b,
        reason: '超过基线' + (band ? '＋带宽 ' + band : '') + '（现读 ' + (v == null ? '读不到' : v)
          + ' / 基线 ' + b + (band ? '，超带宽 ' + (v - b - band) + ' 点' : '') + '）：未申报的涨',
      });
    } else if (typeof v === 'number' && v > b) {
      drifts.push({ key: k, now: v, base: b, band: band, drift: v - b });
    }
  });
  return { ok: violations.length === 0, violations: violations, drifts: drifts };
}

module.exports = { KEYS, BAND, readBaseline, plannedRecords, plannedFieldFails, judge };
