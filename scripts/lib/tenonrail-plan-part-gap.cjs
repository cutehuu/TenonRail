'use strict';

/**
 * 现网零件每一函数必须进「现网缺口清单」并归刀/探针/保持（规范 §4.2-372 · 文档≥2026-10-03g）。
 * 闸仍不理解语义：只认节名、函数名字符串、归刀格字面。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const SKIP_FN = {
  attach: 1,
  content: 1,
  function: 1,
  java: 1,
  php: 1
};

const DEST_RE = /[A-E]|探针|保持|不改|不另开|㉘/;

function needsPartGap(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-03') return true;
  return day === '2026-10-03' && letter >= 'g';
}

function tableLines(section) {
  return String(section || '').split(/\r?\n/).filter(function (line) {
    return /^\|/.test(line) && !/---/.test(line) && !/规格\s*\|\s*路径/.test(line)
      && !/#\s*\|\s*缺口/.test(line);
  });
}

function partFns(md) {
  const sec = extractSection(md, /现网零件/);
  const out = [];
  const seen = {};
  tableLines(sec).forEach(function (line) {
    const cells = line.split('|').map(function (c) { return c.trim(); });
    const fnCell = cells[3] || '';
    const hits = fnCell.match(/[A-Za-z_][A-Za-z0-9_]{3,}/g) || [];
    hits.forEach(function (fn) {
      if (SKIP_FN[fn]) return;
      if (seen[fn]) return;
      seen[fn] = 1;
      out.push(fn);
    });
  });
  return out;
}

function checkPartGap(md) {
  const fails = [];
  if (!needsPartGap(planDocVer(md))) return fails;
  const partSec = extractSection(md, /现网零件/);
  if (!partSec) {
    fails.push('文档≥2026-10-03g 必须有「现网零件」（规范 §4.2-372）');
    return fails;
  }
  const fns = partFns(md);
  if (!fns.length) {
    fails.push('现网零件函数格没有可归的函数名（规范 §4.2-372）');
    return fails;
  }
  const gapSec = extractSection(md, /现网缺口清单/);
  if (!gapSec) {
    fails.push('必须有独立节「现网缺口清单」：现网零件每一函数归刀、加探针或保持（规范 §4.2-372）');
    return fails;
  }
  const gapRows = tableLines(gapSec);
  if (!gapRows.length) {
    fails.push('现网缺口清单必须有表行（规范 §4.2-372）');
    return fails;
  }
  gapRows.forEach(function (line) {
    const cells = line.split('|').map(function (c) { return c.trim(); });
    const dest = cells[4] || '';
    if (!DEST_RE.test(dest)) {
      fails.push('现网缺口清单「' + (cells[1] || '') + '」归刀格必须写刀号/探针/保持/不改（规范 §4.2-372）');
    }
  });
  fns.forEach(function (fn) {
    if (gapSec.indexOf(fn) < 0) {
      fails.push('现网零件 `' + fn + '` 未进现网缺口清单（规范 §4.2-372）');
    }
  });
  return fails;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  pass(
    '缺缺口清单红',
    checkPartGap([
      '文档版本：2026-10-03g',
      '## 现网零件',
      '| 规格 | 路径 | 函数 | 现在 |',
      '|---|---|---|---|',
      '| 等就绪 | a.js | `waitUntilNativeTrack` | url |'
    ].join('\n')).some(function (f) { return /现网缺口清单/.test(f); })
  );
  pass(
    '零件函数未进清单红',
    checkPartGap([
      '文档版本：2026-10-03g',
      '## 现网零件',
      '| 规格 | 路径 | 函数 | 现在 |',
      '|---|---|---|---|',
      '| 等就绪 | a.js | `waitUntilNativeTrack` | url |',
      '## 现网缺口清单',
      '| # | 缺口 | 现网 | 归刀 | 新赋值 |',
      '|---|---|---|---|---|',
      '| G1 | 窗 | `collectIdxs` | A | x |'
    ].join('\n')).some(function (f) { return /waitUntilNativeTrack/.test(f); })
  );
  pass(
    '归刀空红',
    checkPartGap([
      '文档版本：2026-10-03g',
      '## 现网零件',
      '| 规格 | 路径 | 函数 | 现在 |',
      '|---|---|---|---|',
      '| 等就绪 | a.js | `waitUntilNativeTrack` | url |',
      '## 现网缺口清单',
      '| # | 缺口 | 现网 | 归刀 | 新赋值 |',
      '|---|---|---|---|---|',
      '| G1 | 冒充 | `waitUntilNativeTrack` |  | x |'
    ].join('\n')).some(function (f) { return /归刀格/.test(f); })
  );
  const gold = [
    '文档版本：2026-10-03g',
    '## 现网零件',
    '| 规格 | 路径 | 函数 | 现在 |',
    '|---|---|---|---|',
    '| 等就绪 | a.js | `waitUntilNativeTrack` | url |',
    '| 格子 | b.js | `start` | 无字幕 |',
    '## 现网缺口清单',
    '| # | 缺口 | 现网 | 归刀 | 新赋值 |',
    '|---|---|---|---|---|',
    '| G1 | 冒充 | `waitUntilNativeTrack` | C | waitTidMatch |',
    '| G2 | 格子 | `start` | 保持 | noPrefetchLyrics |'
  ].join('\n');
  pass('清单齐绿', checkPartGap(gold).length === 0);
  pass('旧文档不追溯', checkPartGap('文档版本：2026-10-03f\n## 现网零件\n').length === 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  needsPartGap: needsPartGap,
  checkPartGap: checkPartGap,
  partFns: partFns,
  selfCheck: selfCheck
};
