'use strict';

/**
 * 落刀复盘的坑类对照与升格门槛（docs/鲁班锁-落刀自迭代进化实施方案.md 刀 B）。
 *
 * 本文件只做一件事：把红字样对上"现网有没有锁、锁在哪"。名单一律转调现网那几把
 * （`tenonrail-plan-harden.pitNames` / `tenonrail-lock-registry` / `tenonrail-shell-version.lagErrors`），
 * 这里不许出现第二份坑名单、第二份清单解析（§4.2-634/638）。
 *
 * 升格门槛（不可违背 4）：一条坑第一次出现只记 `新坑候选`；同类在两份件里都出现
 * 且现网仍无锁 ⇒ 才写 `建议起规范条`。禁止每轮长一条规范（§4.2-424 要新增拦截）。
 */

const fs = require('fs');
const path = require('path');
const harden = require('./tenonrail-plan-harden.cjs');
const lockRegistry = require('./tenonrail-lock-registry.cjs');
const shellVersion = require('./tenonrail-shell-version.cjs');

const PIT_VER = '2026-10-17a';
const GRADE_NEW = '新坑候选';
const GRADE_LOCKED = '已有锁但未跑';
const GRADE_ESCALATE = '建议起规范条';
const GRADE_NONE = '本轮无可吸纳';
const LOCK_GREEN_RED = '锁绿仍红';
const LOCK_NOT_RUN = '锁未跑';
const LOCK_NONE = '无锁位';
const LOCK_UNKNOWN = '锁位不明';
const LOCK_NO_ANCHOR = '无锚候选';
const SPEC_RE = /§4\.2-[0-9]+/;
const SPEC_HEAD = '| # | 漏因 | 上次实例（须打开才写） | 规则 |';

/**
 * 对照面：坑类 → §4.2 号 + 现有锁位；再附撞锁三态与壳号落后的现网读数。
 * `planRel` 只用于转调 `tenonrail-lock-registry`，本函数不解析清单正文。
 */
function ruleTable(root, ver, planRel) {
  const pitVer = String(ver || PIT_VER);
  const rows = [];
  const pits = harden.pitNames(pitVer) || [];
  pits.forEach(function (p) {
    rows.push({ 类: p, spec: '§4.2-127', 锁: 'tenonrail-plan-harden.pitNames', 锁在: true });
  });
  const health = { 清单可解析: null, 回读: null, 未登记: null, 壳号落后: null, 取数失败: '' };
  return {
    坑类: rows,
    条文号: pitVer,
    // 撞锁三态与壳号落后只读不判：取数失败 ⇒ 记进 取数失败，escalate 侧不许当成"没有锁"
    现网读数: function (md) {
      try {
        health.清单可解析 = planRel ? lockRegistry.listParseHealth(md || '') : null;
        health.回读 = planRel ? lockRegistry.readbackHealth(md || '') : null;
        health.未登记 = planRel ? lockRegistry.registrationGaps(root, []) : null;
        health.壳号落后 = shellVersion.lagErrors(root);
        return health;
      } catch (e) {
        health.取数失败 = String((e && e.message) || e).slice(0, 90);
        return health;
      }
    },
  };
}

/** 一条红有没有对上现网锁位：命中 pitNames 或自带 §4.2 号 ⇒ 有锁。 */
function lockOf(text, table) {
  const s = String(text || '');
  const hitSpec = s.match(SPEC_RE);
  if (hitSpec) return { 锁在: true, spec: hitSpec[0], 锁: '规范条文（红样自带号）' };
  const pits = (table && table.坑类) || [];
  for (let i = 0; i < pits.length; i++) {
    if (s.indexOf(pits[i].类) >= 0) return { 锁在: true, spec: pits[i].spec, 锁: pits[i].锁 };
  }
  return { 锁在: false, spec: '', 锁: '' };
}

function specLockIndex(root) {
  const abs = path.join(root, 'docs', '鲁班锁-实施方案标准规范.md');
  let text = '';
  try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { return { idx: {}, ok: false }; }
  if (text.indexOf(SPEC_HEAD) < 0) return { idx: {}, ok: false };
  const idx = {};
  text.split(/\r?\n/).forEach(function (ln) {
    const num = ln.match(/^\|\s*(\d+)\s*\|/);
    if (!num) return;
    const names = [];
    const re = /`([^`]+)`/g;
    let m;
    while ((m = re.exec(ln))) names.push(m[1]);
    const spec = (ln.match(SPEC_RE) || [])[0] || ('§4.2-' + num[1]);
    idx[spec] = names;
    idx['§4.2-' + num[1]] = names;
  });
  const out = { idx: idx, ok: true };
  Object.keys(idx).forEach(function (k) { out[k] = idx[k]; });
  return out;
}
function lockColumn(lk, lock, runs) {
  if (!lock || lock.ok === false) return LOCK_UNKNOWN;
  const names = (lock.idx && lk && lock.idx[lk.spec]) || [];
  if (!names.length) return LOCK_NONE;
  const green = (runs || []).some(function (r) {
    if (!r || typeof r !== 'object' || !r.套件) return false;
    const hit = names.some(function (n) { return r.套件 === n || String(r.套件).indexOf(n) >= 0; });
    return hit && r.结果 === 'all passed';
  });
  return green ? LOCK_GREEN_RED : LOCK_NOT_RUN;
}
/**
 * 三档判定。`cur`/`prev`＝本轮件与上一件里抽出的行（`{ 类, 字样, 笔次 }`）。
 * - 有锁且绿证据对上 §号 ⇒ `已有锁但未跑`。
 * - 无锁且同类在上一行出现，或 knifeHit 返回 `锁未覆盖` ⇒ `建议起规范条`。
 * - 其余 ⇒ `新坑候选`。`锁位` 另列，不与 `第二次` 混名。
 */
function escalate(cur, prev, table, greenEvidence, lockIdx, prevWin, curWin) {
  const trace = require('./tenonrail-session-trace.cjs');
  const rows = [];
  const greens = greenEvidence || [];
  const prevKeys = {};
  const prevFps = [];
  (prev || []).forEach(function (r) {
    prevKeys[String(r.类 || r.字样 || '')] = r.笔次 || '';
    if (r.字样) prevFps.push(trace.redFp(r.字样));
  });
  const lock = lockIdx && typeof lockIdx.ok === 'boolean' ? lockIdx : { idx: {}, ok: true };
  (cur || []).forEach(function (r) {
    const key = String(r.类 || r.字样 || '');
    const text = String(r.字样 || '');
    const lk = lockOf(text || key, table);
    const 证据 = greens.filter(function (g) {
      if (g && typeof g === 'object') return false;
      return lk.spec && String(g).indexOf(lk.spec) >= 0;
    });
    const 第二次 = typeof trace.knifeHit === 'function'
      ? trace.knifeHit(prevFps, text, prevWin || null, curWin || null)
      : '判据缺席（归写方案自进化那把）';
    const 锁位 = lockColumn(lk, lock, greens);
    const base = { 类: key, 字样: text, spec: lk.spec || '', 锁: lk.锁 || '', 第二次: 第二次, 锁位: 锁位, 笔次: r.笔次 || '', 重复: r.重复 || 1 };
    if (lk.锁在 && 证据.length) {
      rows.push(Object.assign({ 档: GRADE_LOCKED, 绿证据: 证据.slice(0, 2), 升格: false }, base));
      return;
    }
    if (第二次 === '锁未覆盖' || (!lk.锁在 && prevKeys[key])) {
      rows.push(Object.assign({ 档: GRADE_ESCALATE, 两次: [prevKeys[key] || '', r.笔次 || ''], 升格: true }, base));
      return;
    }
    rows.push(Object.assign({ 档: GRADE_NEW, 升格: false }, base));
  });
  return rows;
}

/** 结论行：有候选写条数，一条都没有写 `本轮无可吸纳`；空白＝冒充"无需复盘"。 */
function conclusion(rows) {
  const need = (rows || []).filter(function (r) { return r.档 !== GRADE_LOCKED; });
  if (!need.length) return GRADE_NONE;
  return '有候选 ' + need.length + ' 条';
}

module.exports = {};
module.exports.PIT_VER = PIT_VER;
module.exports.GRADE_NEW = GRADE_NEW;
module.exports.GRADE_LOCKED = GRADE_LOCKED;
module.exports.GRADE_ESCALATE = GRADE_ESCALATE;
module.exports.GRADE_NONE = GRADE_NONE;
module.exports.ruleTable = ruleTable;
module.exports.lockOf = lockOf;
module.exports.escalate = escalate;
module.exports.conclusion = conclusion;
module.exports.specLockIndex = specLockIndex;
module.exports.lockColumn = lockColumn;
module.exports.LOCK_GREEN_RED = LOCK_GREEN_RED;
module.exports.LOCK_NOT_RUN = LOCK_NOT_RUN;
module.exports.LOCK_NONE = LOCK_NONE;
module.exports.LOCK_UNKNOWN = LOCK_UNKNOWN;
module.exports.LOCK_NO_ANCHOR = LOCK_NO_ANCHOR;
