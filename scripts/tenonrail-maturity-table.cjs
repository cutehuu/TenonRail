'use strict';
/**
 * 成熟度三表自动生成（台账 → 文档）。
 *   node scripts/tenonrail-maturity-table.cjs --check    # 台账与文档不一致退 1
 *   node scripts/tenonrail-maturity-table.cjs --write    # 只改完成度格/平均行/翻转的 ✓✗，正文不动
 *   node scripts/tenonrail-maturity-table.cjs --report   # 打印台账汇总
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LEDGER_REL = 'regression/manifests/maturity-ledger.json';
const HEADS = ['### 及格层现状', '### 优秀层现状（工程能力）', '### 完美层现状（成熟架构七件）'];
const IDS = ['ruler', 'excellent', 'perfect'];

function readLedger(root) {
  return JSON.parse(fs.readFileSync(path.join(root || ROOT, LEDGER_REL), 'utf8'));
}
function readDoc(root, ledger) {
  return fs.readFileSync(path.join(root || ROOT, ledger.doc), 'utf8');
}
function pctOf(items) {
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  const done = list.filter(function (i) { return !!(i && i.done); }).length;
  return { done: done, total: total, percent: total ? Math.round(done * 100 / total) : 0 };
}
function sectionOf(md, head) {
  const ls = String(md).split(/\r?\n/);
  const start = ls.findIndex(function (l) { return l.trim() === head; });
  if (start < 0) return null;
  let end = ls.length;
  for (let i = start + 1; i < ls.length; i += 1) {
    if (/^#{2,3} /.test(ls[i])) { end = i; break; }
  }
  return { start: start, end: end, lines: ls.slice(start, end) };
}
function parseRows(sec) {
  const out = [];
  sec.lines.forEach(function (l, i) {
    if (l.charAt(0) !== '|') return;
    const cells = l.split('|').map(function (s) { return s.trim(); });
    const m = /\*\*(\d+)%\*\*（(\d+)\/(\d+)）/.exec(cells[3] || '');
    if (!m) return;
    out.push({ idx: sec.start + i, label: cells[1], percent: Number(m[1]), done: Number(m[2]), total: Number(m[3]) });
  });
  return out;
}
function splitItems(text) {
  const norm = String(text).replace(/）\/\s+/g, '）\u0001').replace(/\s\/\s/g, '\u0001');
  return norm.split('\u0001');
}
function parseItemLines(sec) {
  const out = [];
  sec.lines.forEach(function (l, i) {
    const m = /^- ([^（]+)（(\d+)）：(.*)$/.exec(l);
    if (m) out.push({ idx: sec.start + i, prefix: m[1].trim(), declared: Number(m[2]), items: splitItems(m[3]) });
  });
  return out;
}
function parseAvg(sec) {
  for (const l of sec.lines) {
    const m = /([一二三四五六七八九十]+)条简单平均 \*\*(\d+)%\*\*/.exec(l);
    if (m) return { line: l, declared: Number(m[2]) };
  }
  return null;
}
function itemState(text, title) {
  const clean = String(text).replace(/\*/g, '');
  if (clean.indexOf(title) !== 0) return null;
  const rest = clean.slice(title.length).replace(/^\s+/, '');
  if (rest.charAt(0) === '✓') return true;
  if (rest.charAt(0) === '✗') return false;
  return 'none';
}
function check(md, ledger) {
  const problems = [];
  if (!ledger || ledger.schema !== 1) problems.push('ledger-schema：schema 须为 1');
  if (!ledger || typeof ledger.doc !== 'string' || !ledger.doc) problems.push('ledger-doc：缺 doc 路径');
  const tables = ledger && Array.isArray(ledger.tables) ? ledger.tables : [];
  if (tables.length !== 3) problems.push('ledger-tables：须恰好三张表，现 ' + tables.length);
  tables.forEach(function (t, ti) {
    const head = HEADS[ti];
    if (!t || t.id !== IDS[ti]) problems.push('ledger-id：第 ' + (ti + 1) + ' 张表 id 须为 ' + IDS[ti]);
    if (!t || t.heading !== head) problems.push('ledger-heading：第 ' + (ti + 1) + ' 张表 heading 须为 ' + head);
    const sec = sectionOf(md, head);
    if (!sec) { problems.push('doc-section：缺节 ' + head); return; }
    const rows = parseRows(sec);
    const itemLines = parseItemLines(sec);
    const ledgerRows = t && Array.isArray(t.rows) ? t.rows : [];
    if (rows.length !== ledgerRows.length) problems.push('row-count：' + head + ' 文档 ' + rows.length + ' 行 / 台账 ' + ledgerRows.length + ' 行');
    const avg = parseAvg(sec);
    if (!avg) problems.push('avg-missing：' + head + ' 缺「N 条简单平均」行');
    rows.forEach(function (r, i) {
      const lr = ledgerRows[i];
      if (!lr) return;
      if (lr.label !== r.label) problems.push('row-label：' + head + ' 第 ' + (i + 1) + ' 行应为 ' + lr.label + '，文档写 ' + r.label);
      const p = pctOf(lr.items);
      if (p.done !== r.done || p.total !== r.total) problems.push('row-counts：' + head + '／' + r.label + ' 文档 ' + r.done + '/' + r.total + '，台账 ' + p.done + '/' + p.total);
      if (p.percent !== r.percent) problems.push('row-percent：' + head + '／' + r.label + ' 文档 ' + r.percent + '%，台账 ' + p.percent + '%');
      const line = itemLines.filter(function (x) { return x.prefix === lr.linePrefix; })[0];
      if (!line) { problems.push('row-items：' + head + '／' + r.label + ' 缺子项行「' + lr.linePrefix + '」'); return; }
      const items = Array.isArray(lr.items) ? lr.items : [];
      if (line.declared !== items.length) problems.push('row-items-count：' + head + '／' + lr.linePrefix + ' 子项行写 ' + line.declared + ' 条，台账 ' + items.length + ' 条');
      if (line.items.length !== items.length) problems.push('row-items-len：' + head + '／' + lr.linePrefix + ' 实际 ' + line.items.length + ' 项，台账 ' + items.length + ' 项');
      items.forEach(function (it, j) {
        const st = itemState(line.items[j] || '', it.title);
        if (st === null) problems.push('item-order：' + head + '／' + lr.linePrefix + ' 第 ' + (j + 1) + ' 项应为「' + it.title + '」，文档写「' + String(line.items[j] || '').replace(/\*/g, '').slice(0, 16) + '」');
        else if ((st === true) !== !!it.done) problems.push('item-mark：' + head + '／' + it.title + ' 文档 ' + (st === 'none' ? '无标记' : st ? '✓' : '✗') + '，台账 ' + (it.done ? '✓' : '✗'));
      });
    });
    if (avg && rows.length) {
      const mean = Math.round(rows.reduce(function (s, r) { return s + r.percent; }, 0) / rows.length);
      if (avg.declared !== mean) problems.push('avg-value：' + head + ' 平均写 ' + avg.declared + '%，按行算 ' + mean + '%');
      const cn = { 6: '六', 8: '八', 10: '十', 11: '十一' }[rows.length];
      if (cn && avg.line.indexOf(cn + '条简单平均') < 0) problems.push('avg-count：' + head + ' 平均行条数与行数 ' + rows.length + ' 不符');
    }
  });
  return { ok: problems.length === 0, problems: problems };
}
function setMark(line, title, done) {
  const at = line.indexOf(title);
  if (at < 0) return line;
  let p = at + title.length;
  while (p < line.length && line.charAt(p) === '*') p += 1;
  const ch = line.charAt(p);
  if (ch !== '✓' && ch !== '✗') return line;
  const want = done ? '✓' : '✗';
  if (ch === want) return line;
  return line.slice(0, p) + want + line.slice(p + 1);
}
function writeDoc(md, ledger) {
  const eol = String(md).indexOf('\r\n') >= 0 ? '\r\n' : '\n';
  const ls = String(md).split(/\r?\n/);
  (ledger.tables || []).forEach(function (t, ti) {
    const sec = sectionOf(md, HEADS[ti]);
    if (!sec) return;
    const rows = parseRows(sec);
    const itemLines = parseItemLines(sec);
    const avg = parseAvg(sec);
    (t.rows || []).forEach(function (lr, i) {
      const r = rows[i];
      if (!r) return;
      const p = pctOf(lr.items);
      ls[r.idx] = ls[r.idx].replace(/\*\*\d+%\*\*（\d+\/\d+）/, '**' + p.percent + '%**（' + p.done + '/' + p.total + '）');
      const line = itemLines.filter(function (x) { return x.prefix === lr.linePrefix; })[0];
      if (line) {
        let next = ls[line.idx];
        (lr.items || []).forEach(function (it) { next = setMark(next, it.title, !!it.done); });
        ls[line.idx] = next;
      }
    });
    if (avg && rows.length) {
      const percents = (t.rows || []).map(function (lr) { return pctOf(lr.items).percent; });
      const mean = Math.round(percents.reduce(function (s, x) { return s + x; }, 0) / percents.length);
      const sum = percents.reduce(function (s, x) { return s + x; }, 0);
      ls[sec.start + sec.lines.indexOf(avg.line)] = avg.line.replace(/\*\*\d+%\*\*（\(([^)]*)\)\/(\d+) ([≈=]) ([\d.]+)(%?)）/, function (m, formula, n, op, val, pct) {
        return '**' + mean + '%**（(' + percents.join('+') + ')/' + percents.length + ' ' + op + ' ' + (sum / percents.length).toFixed(1) + pct + '）';
      });
    }
  });
  return ls.join(eol);
}
function report(ledger) {
  const out = [];
  (ledger.tables || []).forEach(function (t) {
    out.push('[' + t.id + '] ' + t.heading);
    (t.rows || []).forEach(function (r) {
      const p = pctOf(r.items);
      out.push('  ' + r.label + ' ' + p.percent + '%（' + p.done + '/' + p.total + '）');
    });
  });
  return out;
}
function main(argv) {
  const args = argv || [];
  const root = ROOT;
  const ledger = readLedger(root);
  const md = readDoc(root, ledger);
  if (args.indexOf('--report') >= 0) {
    report(ledger).forEach(function (l) { console.log(l); });
    return 0;
  }
  if (args.indexOf('--write') >= 0) {
    const next = writeDoc(md, ledger);
    if (next !== md) {
      console.log('[成熟度三表] 下线，不再回写：' + ledger.doc);
    } else {
      console.log('[成熟度三表] 无变化');
    }
    const v = check(next, ledger);
    v.problems.forEach(function (p) { console.log('[FAIL] ' + p); });
    return v.ok ? 0 : 1;
  }
  const v = check(md, ledger);
  if (v.ok) console.log('[成熟度三表] 台账与三表一致');
  else v.problems.forEach(function (p) { console.log('[FAIL] ' + p); });
  return v.ok ? 0 : 1;
}

module.exports = { name: 'tenonrail-maturity-table', readLedger: readLedger, readDoc: readDoc, pctOf: pctOf, check: check, writeDoc: writeDoc, report: report, main: main, checkOk: function (md, ledger) { return check(md, ledger).ok; } };

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
