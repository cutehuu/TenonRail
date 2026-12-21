'use strict';

const fs = require('fs');
const path = require('path');

/**
 * 方案 L2 强度：区分「有某某字样」(L1) 与「禁止错赋值」(!/…)。
 * 已开刀且未标半截：域套件必须有足够 strongForbid，禁止弱 L2 冒充完工。
 */

function extractPassBlocks(src) {
  const out = [];
  const re = /pass\(\s*['`]([^'`]+)['`]\s*,\s*/g;
  let m;
  while ((m = re.exec(String(src || '')))) {
    const name = m[1];
    let i = m.index + m[0].length;
    // 已在 pass( 内：从第二参起 depth=1，找到与 pass( 配对的 )
    // 跳过字符串 / 正则字面量，避免 \) 提前截断
    let depth = 1;
    let end = i;
    let mode = 'code'; // code | squote | dquote | regex
    for (; end < src.length; end++) {
      const ch = src[end];
      const prev = end > 0 ? src[end - 1] : '';
      if (mode === 'squote') {
        if (ch === "'" && prev !== '\\') mode = 'code';
        continue;
      }
      if (mode === 'dquote') {
        if (ch === '"' && prev !== '\\') mode = 'code';
        continue;
      }
      if (mode === 'regex') {
        if (ch === '/' && prev !== '\\') mode = 'code';
        continue;
      }
      if (ch === "'") {
        mode = 'squote';
        continue;
      }
      if (ch === '"') {
        mode = 'dquote';
        continue;
      }
      if (ch === '/' && prev !== '\\') {
        // 区分除法与正则：前一有效字符像操作符/开括号则当正则
        let k = end - 1;
        while (k >= 0 && /[ \t\r\n]/.test(src[k])) k--;
        const before = k >= 0 ? src[k] : '';
        if (/[=!(,?:;&|+\-~*%^<>[{]/.test(before) || before === '') {
          mode = 'regex';
          continue;
        }
      }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          end++;
          break;
        }
      }
    }
    const cond = src.slice(i, end - 1);
    out.push({ name: name, cond: cond });
  }
  return out;
}

function forbidPatterns(cond) {
  const found = [];
  const re = /!\/((?:\\\/|[^/])+)\//g;
  let m;
  while ((m = re.exec(String(cond || '')))) {
    const raw = m[1].replace(/\\-/g, '-').replace(/\\s/g, ' ');
    if (raw.length >= 6) found.push(raw);
  }
  return found;
}

/**
 * 未归一的 `!/…/` 原串。forbidPatterns 把 `\s`→空格、`\-`→- 洗掉了语义负载，
 * 归一形态只留给展示与 strongForbid 计数；real 判据必须能吃回原串（规范 §4.2-686）。
 */
function forbidTokens(cond) {
  const out = [];
  const re = /!\/((?:\\\/|[^/])*)\//g;
  let m;
  while ((m = re.exec(String(cond || '')))) out.push(m[1].replace(/\\\//g, '/'));
  return out;
}

/**
 * 真产品体反锁：可被源码回退真实违反。
 * 假：中文标记、纯标识符（!/cutWantOnlyPush、!/loadedPush缺eng）——恒绿。
 */
function isRealProductForbid(raw) {
  const s = String(raw || '');
  if (!s || s.length < 6) return false;
  if (/[\u4e00-\u9fff]/.test(s)) return false;
  const compact = s.replace(/\s+/g, '');
  if (/^[A-Za-z][A-Za-z0-9_]*$/.test(compact)) return false;
  if (/\\[sSdDwWbtnrvf.*+?^${}()|[\]\\]/.test(s)) return true;
  if (/===|!==|;|\{\s*return|\.track|\.id|forceRepush|cutWant|_cutPending/.test(s)) {
    return true;
  }
  if (s.length >= 16 && /[=()]/.test(s)) return true;
  return false;
}

function isWeakPresence(cond) {
  const c = String(cond || '');
  if (forbidPatterns(c).length) return false;
  // 仅「文件里出现标识符」且无禁止枝
  const onlyTest = /\/[A-Za-z0-9_$.\\-]{3,}\/\.test\(/.test(c) || /\.test\([^)]+\)/.test(c);
  const hasBang = /!\//.test(c);
  return onlyTest && !hasBang;
}

function analyzeSuiteL2(src) {
  const passes = extractPassBlocks(src);
  let strongForbid = 0;
  let realStrongForbid = 0;
  let weakPresence = 0;
  let l2Named = 0;
  const forbids = [];
  const realForbids = [];
  passes.forEach(function (p) {
    const isL2 = /^L2\b/.test(p.name);
    const fps = forbidPatterns(p.cond);
    const fpsRaw = forbidTokens(p.cond).filter(function (t) { return t.length >= 6; });
    if (fps.length) {
      strongForbid += 1;
      fps.forEach(function (f) { forbids.push(f); });
      if (fps.some(isRealProductForbid) || fpsRaw.some(isRealProductForbid)) {
        realStrongForbid += 1;
        fps.forEach(function (f) {
          if (isRealProductForbid(f) && realForbids.indexOf(f) < 0) realForbids.push(f);
        });
        fpsRaw.forEach(function (f) {
          if (isRealProductForbid(f) && realForbids.indexOf(f) < 0) realForbids.push(f);
        });
      }
    } else if (isL2 && isWeakPresence(p.cond)) {
      weakPresence += 1;
    }
    if (isL2) l2Named += 1;
  });
  return {
    passN: passes.length,
    l2Named: l2Named,
    strongForbid: strongForbid,
    realStrongForbid: realStrongForbid,
    weakPresence: weakPresence,
    forbids: forbids,
    realForbids: realForbids,
  };
}

function needsRealForbid(md) {
  const src = String(md || '');
  if (/防回退|0\s*产品\s*diff|零产品\s*diff|extractFn|产品函数体|真\s*L2/.test(src)) {
    return true;
  }
  const m = src.match(/文档版本：(\d{4}-\d{2}-\d{2})([a-z]+)?/);
  if (!m) return false;
  const day = m[1];
  const letter = m[2] || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'm';
}

function statusIsHalf(md) {
  const head = String(md || '').split(/\r?\n/).slice(0, 12).join('\n');
  return /半截|尾巴|后续见|未闭环|债务未清/.test(head);
}

/**
 * §4.2-630：已开刀条款的写作期预演门。
 * 116 / 119D / 127 逐环 / 硬化环名 / 自测回归点名套件存在——这五条的判据只看文档与
 * 已存在的预写闸，落刀前后都能跑；过去挂在 statusIsOpened 上，于是每把刀都要在翻面后
 * 返工一轮（本仓 15v/15y/15w/15x/修复刀/听单刀六次）。625（逐文件回读落刀后的现网）
 * 不在此列——它必须等现网存在，提前核只会造假红。
 */
function needsPreAudit(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-16') return true;
  return day === '2026-10-16' && letter >= 'f';
}

function statusIsOpened(md) {
  const head = String(md || '').split(/\r?\n/).slice(0, 12).join('\n');
  return /状态：[^\n]*已开刀/.test(head);
}

function successorPlanNamed(md) {
  const head = String(md || '').split(/\r?\n/).slice(0, 24).join('\n');
  const after = head.match(/后续见[^\n]*?(docs\/鲁班锁-[^`"'\s.]+\.md)/);
  if (after) return after[1];
  const all = head.match(/docs\/鲁班锁-[^`"'\s]+\.md/g) || [];
  for (let i = 0; i < all.length; i++) {
    if (/实施方案标准规范\.md$/.test(all[i])) continue;
    if (/对照标准/.test(head) && all[i].indexOf('标准规范') >= 0) continue;
    return all[i];
  }
  return '';
}

function suitePathsFromSelfTest(md) {
  const sec = String(md || '');
  const uniq = [];
  function addFrom(slice) {
    const hits = String(slice || '').match(/regression\/local\/[\w.-]+\.cjs/g) || [];
    hits.forEach(function (h) {
      if (uniq.indexOf(h) < 0) uniq.push(h);
    });
    const ticks = String(slice || '').match(/`([^`]+\.cjs)`/g) || [];
    ticks.forEach(function (raw) {
      const inner = raw.slice(1, -1).replace(/\\/g, '/');
      const rel = /regression\/local\//.test(inner)
        ? inner
        : ('regression/local/' + inner.replace(/^.*\//, ''));
      const abs = path.join(__dirname, '..', '..', rel.replace(/\//g, path.sep));
      if (fs.existsSync(abs) && uniq.indexOf(rel) < 0) uniq.push(rel);
    });
  }
  const heading = sec.search(/^#{1,3}\s+.*自测回归/m);
  if (heading >= 0) addFrom(sec.slice(heading, heading + 8000));
  const i = sec.search(/自测回归/);
  if (i >= 0) addFrom(sec.slice(i, i + 4000));
  return uniq;
}

function verdictOpenedSuite(md, suiteBody, opts) {
  opts = opts || {};
  const half = statusIsHalf(md);
  if (half) {
    const succ = successorPlanNamed(md);
    if (!succ) {
      return { ok: false, reason: '半截方案须点名后续实施方案路径' };
    }
    return { ok: true, reason: '半截+后续见', half: true, successor: succ };
  }
  if (!statusIsOpened(md)) {
    return { ok: true, reason: '未开刀', opened: false };
  }
  const r = analyzeSuiteL2(suiteBody);
  const minStrong = opts.minStrong != null ? opts.minStrong : 2;
  if (r.strongForbid < minStrong) {
    return {
      ok: false,
      reason: '已开刀套件 strongForbid<' + minStrong + '（仅接线字样不够，须 !/ 禁止错赋值）',
      report: r,
    };
  }
  const wantReal = opts.requireRealForbid != null
    ? opts.requireRealForbid
    : needsRealForbid(md);
  if (wantReal && (r.realStrongForbid || 0) < minStrong) {
    return {
      ok: false,
      reason: '已开刀套件 realStrongForbid<' + minStrong
        + '（中文/纯标识 !/ 恒绿不算；须对产品体正则）（规范 §4.2-496）',
      report: r,
    };
  }
  if (r.weakPresence > r.strongForbid * 2) {
    return {
      ok: false,
      reason: '弱 L2（只 .test 有字样）过多，相对禁止断言 unbalanced',
      report: r,
    };
  }
  return { ok: true, reason: 'L2 够强', report: r };
}

module.exports = {
  extractPassBlocks,
  forbidPatterns,
  forbidTokens,
  isRealProductForbid,
  isWeakPresence,
  analyzeSuiteL2,
  needsRealForbid,
  statusIsHalf,
  statusIsOpened,
  needsPreAudit,
  successorPlanNamed,
  suitePathsFromSelfTest,
  verdictOpenedSuite,
};
