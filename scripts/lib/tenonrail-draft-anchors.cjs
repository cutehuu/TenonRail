/**
 * 鲁班锁 · 写稿机器 · 第四层「跨文件锚唯一性体检」（手册 §6）
 *
 * 2026-11-16l 从 tenonrail-draft-machine.cjs 拆出：原文件 1467 行逼近 1500 行质量棘轮线，
 * 而这一层是纯函数（只读文件、不改稿、不判绿），与主流程零耦合——
 * 拆出来既不新增契约、也不改任何判据，主文件只 require 后原样导出，
 * 外部（CLI `--anchors`、writing-machine 套件、`--self-check`）零改动。
 *
 * ★ 红仍归 tenonrail-plan-cut --check 与 tenonrail-plan-live：这里只把「落笔前就会漂的锚」摊开。
 * ★ 同档判定复用 knife-parts/line-drift.cjs 的口径（≠ 另写一套判据）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

const ANCHOR_CITE = '((?:[\\w.\\-\\u4e00-\\u9fff]+\\/)+[\\w.\\-\\u4e00-\\u9fff]+\\.[A-Za-z0-9]+):(\\d+)(?:-(\\d+))?';
const ANCHOR_QUOTE = '`([^`]{8,200})`';

// 原话对照的施工说明由 tenonrail-intent-map.bind 单独编码。按原位置解一层，
// 保留源码本身的实体。坐标和写回仍使用稿面原行，不能对整份 Markdown 做替换。
function sourceQuote(value, lines, index) {
  const technical = lines[index - 1] === '## 施工依据（技术判断）'
    && lines[index + 1] === '| # | 施工锚及取舍 |';
  if (!technical) return /^\s*\|/.test(lines[index]) ? value.replace(/\\\|/g, '|') : value;
  const escaped = { '&amp;':'&', '&lt;':'<', '&gt;':'>', '&#124;':'|', '&#13;':'\r', '&#10;':'\n' };
  return value.replace(/&(?:amp|lt|gt|#124|#13|#10);/g, token => escaped[token]);
}

/** 比对前剥掉 markdown 强调符号：稿里引「六项全绿，才允许 --deliver…」，行里是 **…**，属同一句。 */
function stripMd(s) {
  return String(s || '').replace(/[*`]/g, '');
}

function anchorWindowHas(lines, from, to, quote) {
  if (!from || from < 1 || from > lines.length) return false;
  const lo = Math.max(0, from - 4);
  const hi = Math.min(lines.length, (to || from) + 3);
  return stripMd(lines.slice(lo, hi).join('\n')).indexOf(stripMd(quote)) >= 0;
}

function anchorQuoteLines(lines, quote) {
  const hits = [];
  const q = stripMd(quote);
  lines.forEach(function (row, i) { if (stripMd(row).indexOf(q) >= 0) hits.push(i + 1); });
  return hits;
}

/** 引用行号所指行（含区间端点）是否仍含原文。 */
function citeLinesContainQuote(body, line, to, quote) {
  const q = stripMd(quote);
  const end = to || line;
  for (let L = line; L <= end && L >= 1 && L <= body.length; L++) {
    if (stripMd(body[L - 1] || '').indexOf(q) >= 0) return true;
  }
  return false;
}

/**
 * 锚体检（第四层，手册 §6）：落笔前把每条 `path:line`（含 `:20-29` 区间）过一遍。
 *
 * 六档读数，全部只读、不改稿、不判绿（勘误 A-1 · stale-cite）：
 *   ok          引用行区间内含反引号原文，且窗口命中
 *   stale-cite  窗口仍含原文，但引用行号所指行已变（引文失效，须重新取证）
 *   drift     窗口内没有，但原文在该文件里唯一可定位 → 给 suggestLine
 *   ambiguous 原文命中 0 行或多行 → 不猜（line-drift 同口径：两处就不猜）
 *   bare      裸锚（同行没原文）→ 只能核存在性，唯一性不可验
 *   missing   文件读不到或行号/区间超界
 *   out-of-scope 路径不在本刀产品文件清单（清单缺失时不判）
 *
 * ★ 「原文」指反引号段里**不是** `path:line` 自身的那些：否则引号配对必然错位
 *   （2026-11-16h 实证：`quotesOf` 收进引用串本身会让其后引文整体错位）。
 * ★ 红仍归 tenonrail-plan-cut --check 与 tenonrail-plan-live：这里只把「落笔前就会漂的锚」摊开。
 * ★ 同档判定复用 knife-parts/line-drift.cjs 的口径（≠ 另写一套判据）。
 */
function isCriterionPath(rel) {
  return /^(?:scripts|regression)\//.test(String(rel || '').replace(/\\/g, '/'));
}

// 锚核对和补引文必须从同一个根读。显式夹具与冻结树缺件即缺件，不能借活仓补齐。
function anchorPath(root, rel) {
  if (rel.split('/').includes('..')) return null;
  const frozen = process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT;
  const base = path.relative(ROOT, root) ? root
    : frozen ? path.resolve(frozen)
    : require('../../regression/lib/product-root.cjs').baseFor(root, rel);
  return path.join(base, rel);
}

function auditAnchors(src, rootRel, opts) {
  opts = opts || {};
  const root = rootRel ? path.resolve(rootRel) : ROOT;
  const scopePaths = Object.prototype.hasOwnProperty.call(opts, 'scopePaths')
    ? opts.scopePaths
    : require('./tenonrail-plan-deep-root.cjs').productScopePaths(src);
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const cache = {};
  function bodyOf(rel) {
    if (Object.prototype.hasOwnProperty.call(cache, rel)) return cache[rel];
    const a = anchorPath(root, rel);
    cache[rel] = a && fs.existsSync(a) && fs.statSync(a).isFile()
      ? fs.readFileSync(a, 'utf8').replace(/\r\n/g, '\n').split('\n') : null;
    return cache[rel];
  }
  const citeOnly = new RegExp('^' + ANCHOR_CITE + '$');
  const rows = [];

  /**
   * 只认「锚之后、中间仅空白」的那一个反引号段当原文。
   * 表格行与长句里一行挂着好几个反引号段，谁配谁没有语法保证；
   * 跨过分句符（；、，|）的段不是这条锚的原文——2026-11-16i 实证：放宽到「前后 8 字符」
   * 会把上一段的 `pointer !== 'left'` 绑到 `:20-29` 上，误判成漂移。
   * 绑不上就如实记 bare，宁可说「不可验」，不猜。
   */
  function boundQuotes(line, anchorEnd, index) {
    const out = [];
    const qre = new RegExp(ANCHOR_QUOTE, 'g');
    let qm;
    while ((qm = qre.exec(line))) {
      if (citeOnly.test(qm[1])) continue;
      if (qm.index < anchorEnd) continue;
      if (!/^[\s`'"]*$/.test(line.slice(anchorEnd, qm.index))) continue;
      out.push(sourceQuote(qm[1],lines,index));
      break; // 只认紧跟的那一段，后面再远的不算
    }
    return out;
  }

  lines.forEach(function (ln, i) {
    const cre = new RegExp(ANCHOR_CITE, 'g');
    let cm;
    while ((cm = cre.exec(ln))) {
      const at = { file: cm[1], line: Number(cm[2]), to: cm[3] ? Number(cm[3]) : undefined, mdLine: i + 1 };
      const quotes = boundQuotes(ln, cm.index + cm[0].length, i);
      at.quote = quotes[0] || '';
      const body = bodyOf(cm[1]);
      if (!body) { rows.push(Object.assign(at, { status: 'missing', why: '文件读不到' })); continue; }
      if (at.line < 1 || at.line > body.length) {
        rows.push(Object.assign(at, { status: 'missing', why: '行号超界' }));
        continue;
      }
      if (at.to != null && (at.to < 1 || at.to > body.length || at.to < at.line)) {
        rows.push(Object.assign(at, { status: 'missing', why: '区间超界' }));
        continue;
      }
      if (scopePaths && scopePaths.length && scopePaths.indexOf(at.file) < 0 && !isCriterionPath(at.file)) {
        rows.push(Object.assign(at, { status: 'out-of-scope', why: '路径不在本刀产品文件清单' }));
        continue;
      }
      if (!quotes.length) { rows.push(Object.assign(at, { status: 'bare', why: '无紧邻原文，唯一性不可验' })); continue; }
      const onCite = quotes.some(function (q) {
        return citeLinesContainQuote(body, at.line, at.to, q);
      });
      const inWin = quotes.some(function (q) { return anchorWindowHas(body, at.line, at.to, q); });
      if (onCite && inWin) {
        rows.push(Object.assign(at, { status: 'ok' }));
        continue;
      }
      if (!onCite && inWin) {
        rows.push(Object.assign(at, {
          status: 'stale-cite',
          why: '行号所在行已与稿内引文不一致（邻居行仍含原文，须重新取证）',
        }));
        continue;
      }
      const present = quotes.filter(function (q) { return anchorQuoteLines(body, q).length > 0; });
      if (!present.length) {
        rows.push(Object.assign(at, { status: 'ambiguous', why: '原文在该文件里一行都没有' }));
        continue;
      }
      const hits = present.map(function (q) { return anchorQuoteLines(body, q); });
      if (!hits.every(function (h) { return h.length === 1; })) {
        rows.push(Object.assign(at, { status: 'ambiguous', why: '原文命中多行，不猜' }));
        continue;
      }
      const targets = hits.map(function (h) { return h[0]; }).filter(function (v, k, a) { return a.indexOf(v) === k; });
      if (targets.length === 1) rows.push(Object.assign(at, { status: 'drift', suggestLine: targets[0] }));
      else rows.push(Object.assign(at, { status: 'ambiguous', why: '同一处引文不在同一行' }));
    }
  });
  const cnt = function (s) { return rows.filter(function (r) { return r.status === s; }).length; };
  return {
    anchors: rows,
    total: rows.length,
    okCount: cnt('ok'),
    driftCount: cnt('drift'),
    ambiguousCount: cnt('ambiguous'),
    bareCount: cnt('bare'),
    missingCount: cnt('missing'),
    staleCiteCount: cnt('stale-cite'),
    outOfScopeCount: cnt('out-of-scope'),
    staleCite: rows.filter(function (r) { return r.status === 'stale-cite'; }),
    outOfScope: rows.filter(function (r) { return r.status === 'out-of-scope'; }),
    drift: rows.filter(function (r) { return r.status === 'drift'; }),
    missing: rows.filter(function (r) { return r.status === 'missing'; }),
    boundary: '只读体检：不改稿、不判绿；红仍归 tenonrail-plan-cut --check 与 tenonrail-plan-live',
  };
}

/**
 * 锚体检退出码（手册 §6 第四层）：抽成纯函数，好让套件喂假读数反证，
 * 不让「退几」这件事藏在一次 spawn 里没法测。
 *
 *   3 档：默认 bare 不算红（不可验≠已漂，只有原文明摆着对不上才算漂）；
 *         加 --strict 后 bare 也算红——要「每条锚都可验」的稿就用严格档。
 *   2 ＝ 体检结果本身缺失（没跑出来），不当 0 用。
 */
function anchorsExitCode(a, strict) {
  if (!a) return 2;
  if (a.driftCount > 0 || a.missingCount > 0 || (a.staleCiteCount || 0) > 0) return 1;
  if (strict && a.bareCount > 0) return 1;
  return 0;
}

/**
 * 机械补引文槽：裸锚后紧邻贴现网该行原文。行短于 8 字／读不到／对不上身份不猜。
 * ★ 这是取证，不是重钉。--renew 仍不改 bare。
 */
function fillBareQuotes(src, rootRel) {
  const audit = auditAnchors(src, rootRel);
  const root = rootRel ? path.resolve(rootRel) : ROOT;
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const edits = [];
  const skipped = [];
  // 绑定后的两节逐字来自中控。引文只写到施工锚，原话中的路径仍参与审计。
  const original = new Set();
  if (/^<!-- tenonrail-intent /m.test(src)) {
    let preserve = false;
    lines.forEach((line,i) => {
      if (/^##\s+/.test(line)) preserve = /^##\s+(?:已拍板|原话对照)\s*$/.test(line);
      if (preserve) original.add(i+1);
    });
  }
  (audit.anchors || []).forEach(function (a) {
    if (a.status !== 'bare' || original.has(a.mdLine)) return;
    const bodyPath = anchorPath(root, a.file);
    let body = null;
    try {
      if (bodyPath && fs.existsSync(bodyPath) && fs.statSync(bodyPath).isFile()) {
        body = fs.readFileSync(bodyPath, 'utf8').replace(/\r\n/g, '\n').split('\n');
      }
    } catch (e) { body = null; }
    if (!body) { skipped.push(Object.assign({}, a, { why: '文件读不到' })); return; }
    if (a.line < 1 || a.line > body.length) {
      skipped.push(Object.assign({}, a, { why: '行号超界' }));
      return;
    }
    const live = String(body[a.line - 1] || '').trim().replace(/`/g, '');
    if (live.length < 8) {
      skipped.push(Object.assign({}, a, { why: '现网该行短于 8 字，不猜' }));
      return;
    }
    const q = live.slice(0, 200);
    const row = lines[a.mdLine - 1];
    if (row === undefined) { skipped.push(a); return; }
    const lineRe = new RegExp(ANCHOR_CITE, 'g');
    let cm;
    let hit = null;
    while ((cm = lineRe.exec(row))) {
      if (cm[1] === a.file && Number(cm[2]) === a.line && (cm[3] ? Number(cm[3]) : undefined) === a.to) {
        hit = cm;
        break;
      }
    }
    if (!hit) { skipped.push(a); return; }
    var col = hit.index + hit[0].length;
    if (row.charAt(col) === '`') col += 1;
    edits.push({ mdLine: a.mdLine, col: col, insert: ' `' + q + '`' });
  });
  const byLine = {};
  edits.forEach(function (e) {
    if (!byLine[e.mdLine]) byLine[e.mdLine] = [];
    byLine[e.mdLine].push(e);
  });
  Object.keys(byLine).forEach(function (k) {
    const row = Number(k) - 1;
    byLine[k].slice().sort(function (a, b) { return b.col - a.col; }).forEach(function (e) {
      lines[row] = lines[row].slice(0, e.col) + e.insert + lines[row].slice(e.col);
    });
  });
  return {
    src: lines.join('\n'),
    filled: edits.length,
    skipped: skipped,
    boundary: '只在裸锚后紧邻贴现网该行原文；行短／读不到／对不上身份不猜',
  };
}

function applyBareQuotes(fullPath, rootRel, dryRun) {
  const src = fs.readFileSync(fullPath, 'utf8');
  const r = fillBareQuotes(src, rootRel);
  const wrote = !dryRun && r.filled > 0 && r.src !== src;
  if (wrote) fs.writeFileSync(fullPath, r.src, 'utf8');
  return { filled: r.filled, wrote: wrote, skipped: r.skipped, src: r.src };
}

module.exports = {
  ROOT: ROOT,
  ANCHOR_CITE: ANCHOR_CITE,
  ANCHOR_QUOTE: ANCHOR_QUOTE,
  sourceQuote,
  stripMd: stripMd,
  anchorQuoteLines: anchorQuoteLines,
  citeLinesContainQuote: citeLinesContainQuote,
  auditAnchors: auditAnchors,
  anchorsExitCode: anchorsExitCode,
  fillBareQuotes: fillBareQuotes,
  applyBareQuotes: applyBareQuotes,
};
