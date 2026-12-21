'use strict';

/**
 * 写方案时把查漏十条译成套件能 read 的字面（规范 §4.2-370 · 文档≥2026-10-03f）。
 * 闸仍不理解语义（§4.3）：只认节名、触发/未触发、反引号、套件路径。
 * 发版前仍须打开真代码勾齐（§4.2-259）。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const ITEMS = [
  { name: '已拍板', force: true },
  { name: '逻辑链', force: false },
  { name: '调用方', force: false },
  { name: '邻居分发', force: false },
  { name: '空 / 失败', force: false },
  { name: '㉘', force: true },
  { name: '发版包', force: false },
  { name: '棘轮', force: false },
  { name: '行为表', force: false },
  { name: '套件', force: true }
];

function needsLeakTranslate(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-03') return true;
  return day === '2026-10-03' && letter >= 'f';
}

function needsLeakShared544(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-10') return true;
  return day === '2026-10-10' && letter >= 's';
}

function tableRows(section) {
  const out = [];
  String(section || '').split(/\r?\n/).forEach(function (line) {
    if (!/^\|\s*\d+\s*\|/.test(line)) return;
    const cells = line.split('|').map(function (c) { return c.trim(); });
    out.push({ n: cells[1], target: cells[2] || '', forbid: cells[3] || '', suite: cells[4] || '' });
  });
  return out;
}

function suiteRel(rows, n, line) {
  const own = String(line || '').match(/regression\/local\/[\w.-]+\.cjs/);
  if (own) return own[0];
  const row = rows.filter(function (r) { return String(r.n) === String(n); })[0];
  if (row) {
    const hit = String(row.suite || '').match(/regression\/local\/[\w.-]+\.cjs/);
    if (hit) return hit[0];
  }
  let prev = '';
  rows.forEach(function (r) {
    const hit = String(r.suite || '').match(/regression\/local\/[\w.-]+\.cjs/);
    if (hit) prev = hit[0];
  });
  return prev;
}

function lockTokens(line) {
  const out = [];
  const re = /`([^`]{2,80})`/g;
  let m;
  while ((m = re.exec(String(line || '')))) {
    const t = m[1];
    if (/\.md$/.test(t) || /^docs\//.test(t) || /^regression\//.test(t)) continue;
    if (out.indexOf(t) < 0) out.push(t);
  }
  return out;
}

function itemLine(sec, name) {
  return String(sec).split(/\r?\n/).filter(function (ln) {
    return ln.indexOf(name) >= 0 && /(触发|未触发)/.test(ln);
  })[0] || '';
}

function checkLeakTranslate(md) {
  const fails = [];
  if (!needsLeakTranslate(planDocVer(md))) return fails;
  const sec = extractSection(md, /查漏补缺译闸/);
  if (!sec || sec.length < 40) {
    fails.push('写方案时必须有独立节「查漏补缺译闸」：十条译成反引号+套件（规范 §4.2-370）');
    return fails;
  }
  const rows = tableRows(extractSection(md, /自测回归/));
  const nums = {};
  rows.forEach(function (row) { nums[String(row.n)] = 1; });
  ITEMS.forEach(function (item) {
    const line = itemLine(sec, item.name);
    if (!line) {
      fails.push('查漏补缺译闸缺条：' + item.name + '（规范 §4.2-370）');
      return;
    }
    if (/未触发/.test(line)) {
      if (item.force) {
        fails.push('查漏补缺译闸「' + item.name + '」必须触发，不准写成未触发（规范 §4.2-370）');
      }
      return;
    }
    if (!/触发/.test(line)) {
      fails.push('查漏补缺译闸「' + item.name + '」必须写触发或未触发（规范 §4.2-370）');
      return;
    }
    const tokens = lockTokens(line);
    if (!tokens.length) {
      fails.push('查漏补缺译闸「' + item.name + '」触发了，必须把闸不懂的话译成反引号字面（规范 §4.2-370）');
      return;
    }
    const nth = line.match(/第\s*(\d+)\s*条/);
    if (nth && !nums[nth[1]]) {
      fails.push('查漏补缺译闸「' + item.name + '」指向的自测回归第 ' + nth[1] + ' 条不存在（规范 §4.2-370）');
      return;
    }
    const rel = suiteRel(rows, nth ? nth[1] : '', line);
    const abs = rel ? path.join(__dirname, '..', '..', rel.replace(/\//g, path.sep)) : '';
    const suiteBody = abs && fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    if (!suiteBody) {
      fails.push('查漏补缺译闸「' + item.name + '」必须指向已有 regression/local 套件（规范 §4.2-370）');
      return;
    }
    tokens.forEach(function (w) {
      if (suiteBody.indexOf(w) < 0) {
        fails.push('质检套件未收入查漏译词「' + w + '」（规范 §4.2-370）');
      }
    });
  });
  if (needsLeakShared544(planDocVer(md))) {
    if (/共享函数/.test(md) && !/本刀无共享函数/.test(md)) {
      if (!/--probe=/.test(sec)) {
        fails.push('写了共享函数须把 `--probe=` 译进查漏补缺译闸（规范 §4.2-544）');
      }
    }
  }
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
    '缺译闸节红',
    checkLeakTranslate('文档版本：2026-10-03f\n## 分刀\n').some(function (f) {
      return /查漏补缺译闸/.test(f);
    })
  );
  const off = [
    '文档版本：2026-10-03f',
    '## 查漏补缺译闸',
    '已拍板 未触发',
    '逻辑链 未触发',
    '调用方 未触发',
    '邻居分发 未触发',
    '空 / 失败 未触发',
    '㉘ 未触发',
    '发版包 未触发',
    '棘轮 未触发',
    '行为表 未触发',
    '套件 未触发'
  ].join('\n');
  pass(
    '已拍板未触发红',
    checkLeakTranslate(off).some(function (f) { return /已拍板/.test(f); })
  );
  const gold = [
    '文档版本：2026-10-03f',
    '## 自测回归',
    '| 1 | 下一首补拉 | `prefetchIncludeLyrics` | `regression/local/lyric-cut-regress.cjs` |',
    '## 查漏补缺译闸',
    '1 已拍板 触发 `prefetchNextLyrics` 自测回归第 1 条',
    '2 逻辑链 未触发',
    '3 调用方 未触发',
    '4 邻居分发 未触发',
    '5 空 / 失败 未触发',
    '6 ㉘ 触发 `prefetchNextLyrics` 自测回归第 1 条',
    '7 发版包 未触发',
    '8 棘轮 未触发',
    '9 行为表 未触发',
    '10 套件 触发 `prefetchNextLyrics` 自测回归第 1 条'
  ].join('\n');
  pass('译闸绿', checkLeakTranslate(gold).length === 0);
  pass('旧文档不追溯', checkLeakTranslate('文档版本：2026-10-03e\n## 分刀\n').length === 0);
  const shareGold = gold.replace('2026-10-03f', '2026-10-10s') + '\n共享函数\n';
  pass(
    '10s 共享函数译闸无 probe 红',
    checkLeakTranslate(shareGold).some(function (f) { return /§4\.2-544/.test(f); })
  );
  pass(
    '10s 共享函数译闸有 probe 绿',
    checkLeakTranslate(shareGold + '\n套件 触发 `--probe=mini-bar.loading` 自测回归第 1 条').every(function (f) {
      return !/§4\.2-544/.test(f);
    })
  );
  pass(
    '10r 共享函数译闸不追溯',
    !checkLeakTranslate(gold.replace('2026-10-03f', '2026-10-10r') + '\n共享函数\n').some(function (f) {
      return /§4\.2-544/.test(f);
    })
  );
  return { ok: ok, lines: lines };
}

module.exports = {
  ITEMS: ITEMS,
  needsLeakTranslate: needsLeakTranslate,
  checkLeakTranslate: checkLeakTranslate,
  selfCheck: selfCheck
};
