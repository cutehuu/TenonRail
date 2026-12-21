'use strict';

const fs = require('fs');
const path = require('path');

const INDEX_REL = 'docs/鲁班锁-查根因链索引.md';
const CROSS_RE = /不出声|秒播|字幕空|久空|切曲字声|全站慢|鉴权假死|开屏闪|热更绿屏|已装/;

function planDocVer(md) {
  const m = String(md || '').match(/文档版本：(\d{4}-\d{2}-\d{2})([a-z]+)?/);
  if (!m) return '';
  return m[1] + (m[2] || '');
}

function needsChainIndexCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-11') return true;
  return day === '2026-10-11' && letter >= 'e';
}

function extractSection(md, titleRe) {
  /* 标准化：节提取收拢到 tenonrail-plan-section.sectionBody（不含标题行），不再自带副本 */
  return require('./tenonrail-plan-section.cjs').sectionBody(md, titleRe);
}

function entryToks(entry) {
  const ticks = [];
  String(entry || '').replace(/`([^`]+)`/g, function (_, t) {
    ticks.push(t);
    return _;
  });
  const toks = [];
  ticks.forEach(function (t) {
    if (/\.(js|cjs|php|java|md|css)$/i.test(t)) return;
    if (/^#/.test(t)) return;
    const raw = t.replace(/\(.*$/, '').trim();
    const last = raw.split('.').pop();
    if (last && /^[A-Za-z_][\w]*$/.test(last) && last.length >= 3) toks.push(last);
  });
  if (!toks.length) {
    const m = String(entry || '').match(/[A-Za-z_][\w.]{2,}/);
    if (m) {
      const last = m[0].split('.').pop();
      if (last && last.length >= 3) toks.push(last);
    }
  }
  return toks;
}

function parseIndex(src) {
  const sections = {};
  let cur = null;
  let inSee = false;
  String(src || '').split(/\r?\n/).forEach(function (line) {
    const hm = line.match(/^##\s+(\d+)\./);
    if (hm) {
      cur = hm[1];
      if (!sections[cur]) sections[cur] = [];
      inSee = false;
      return;
    }
    if (cur == null || cur === '10') return;
    if (/^\|\s*看见\s*\|/.test(line)) {
      inSee = true;
      return;
    }
    if (!inSee) return;
    if (!/^\|/.test(line)) {
      inSee = false;
      return;
    }
    if (/^[\s|:-]+$/.test(line)) return;
    const cells = line.split('|').map(function (s) { return s.trim(); }).filter(function (s, i, a) {
      return !(i === 0 && s === '') && !(i === a.length - 1 && s === '');
    });
    if (cells.length < 2 || cells[0] === '看见') return;
    sections[cur].push({ see: cells[0], entry: cells[1], toks: entryToks(cells[1]) });
  });
  return sections;
}

function loadIndexSrc(opts) {
  if (opts && opts.indexSrc) return String(opts.indexSrc);
  let p = path.join(__dirname, '..', '..', INDEX_REL);
  /* 2026-12-10（拆家后读根）：链索引档随方案归档到**产品仓**，机器根没有它 ⇒ 直读 ENOENT
     （ship-spec-lock 的 run() 因此整件拒绝、断言数为 0）。缺件回落项目仓。 */
  if (!fs.existsSync(p)) {
    try {
      const h = require('./tenonrail-paths.cjs').projectHome();
      if (h) {
        const alt = path.join(h, INDEX_REL);
        if (fs.existsSync(alt)) p = alt;
      }
    } catch (ePh) { /* 读不到项目根就按原路径 */ }
  }
  return fs.readFileSync(p, 'utf8');
}

function citedSecs(md) {
  const out = {};
  String(md || '').replace(/链索引：§\s*([\d§\s、,，]+)/g, function (_, blob) {
    String(blob).replace(/\d+/g, function (n) {
      out[n] = true;
      return n;
    });
    return _;
  });
  return Object.keys(out);
}

function rowCovered(body, row) {
  if (!body.includes(row.see)) return false;
  const lines = body.split(/\r?\n/).filter(function (ln) { return ln.includes(row.see); });
  return lines.some(function (ln) {
    if (/本轮不涉及/.test(ln)) return true;
    return row.toks.some(function (t) { return ln.includes(t); });
  });
}

function checkChainIndexCite(md, fails, opts) {
  const bag = fails || [];
  if (!needsChainIndexCite(planDocVer(md))) return bag;
  if (!/^#{2,3}\s+.*函数推演/m.test(md)) return bag;
  const deduce = extractSection(md, /函数推演/);
  if (!deduce) return bag;
  if (!/链索引：§/.test(md)) {
    bag.push('文档≥2026-10-11e 函数推演须写「链索引：§N」，该节每行看见有刀/探针或本轮不涉及（规范 §4.2-549）');
    return bag;
  }
  const index = parseIndex(loadIndexSrc(opts));
  const need = {};
  citedSecs(md).forEach(function (n) { need[n] = true; });
  if (CROSS_RE.test(md)) need['0'] = true;
  const body = deduce + '\n' + md;
  const miss = [];
  Object.keys(need).forEach(function (n) {
    const rows = index[n] || [];
    if (!rows.length) {
      miss.push('§' + n + '（索引无看见表）');
      return;
    }
    rows.forEach(function (row) {
      if (!rowCovered(body, row)) miss.push('§' + n + '「' + row.see + '」');
    });
  });
  if (miss.length) {
    bag.push('链索引已点名节须写完看见行（刀/探针入口或本轮不涉及）：' + miss.slice(0, 12).join('；') + (miss.length > 12 ? '…' : '') + '（规范 §4.2-549）');
  }
  return bag;
}

function selfCheck() {
  const fakeIdx = [
    '## 0. 横切',
    '| 看见 | 入口 | 赋值 A | 赋值 B |',
    '|---|---|---|---|',
    '| 点作品不出声 / 慢 | `playWork` → `loadCut` | 鲜签 | 过期 |',
    '| 迷你已装不秒播 | `#mini-play` `toggle` | 已备好 | 过期 |',
    '## 1. 首页 · 迷你条',
    '| 看见 | 入口 | 赋值 A | 赋值 B |',
    '|---|---|---|---|',
    '| 条上最近一首、不出声 | `SdyHomeWarm.go` | hist | 种子 |'
  ].join('\n');
  const lines = [];
  function add(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
  }
  const skip = [];
  checkChainIndexCite('文档版本：2026-10-11d\n## 函数推演\n对的走法错的走法占位占位占位占位\n', skip, { indexSrc: fakeIdx });
  add('11d 不追溯', skip.length === 0);

  const missCite = [];
  checkChainIndexCite('文档版本：2026-10-11e\n## 函数推演\n对的走法错的走法占位占位占位占位\n', missCite, { indexSrc: fakeIdx });
  add('11e 无链索引红', missCite.some(function (f) { return /链索引：§/.test(f); }));

  const missRow = [];
  checkChainIndexCite([
    '文档版本：2026-10-11e',
    '## 函数推演',
    '链索引：§0',
    '对的走法错的走法占位占位占位占位',
    '看见：点作品不出声 / 慢 → playWork 刀'
  ].join('\n'), missRow, { indexSrc: fakeIdx });
  add('§0 漏迷你已装红', missRow.some(function (f) { return /迷你已装不秒播/.test(f); }));

  const ok = [];
  checkChainIndexCite([
    '文档版本：2026-10-11e',
    '## 函数推演',
    '链索引：§0',
    '对的走法错的走法占位占位占位占位',
    '看见：点作品不出声 / 慢 → playWork',
    '看见：迷你已装不秒播 → 本轮不涉及 content/js/tenonrailLoadCut.js:1'
  ].join('\n'), ok, { indexSrc: fakeIdx });
  add('§0 写完绿', ok.length === 0);

  const live = parseIndex(loadIndexSrc({indexSrc:fakeIdx}));
  add('无索引表不产生条目',Object.keys(parseIndex('')).length===0);
  add('传入索引 §0 有点作品不出声', !!(live['0'] && live['0'].some(function (r) { return /点作品不出声/.test(r.see); })));

  return { ok: lines.every(function (ln) { return /^\[OK\]/.test(ln); }), lines: lines };
}

module.exports = {
  needsChainIndexCite: needsChainIndexCite,
  checkChainIndexCite: checkChainIndexCite,
  parseIndex: parseIndex,
  selfCheck: selfCheck
};

if (require.main === module) {
  const r = selfCheck();
  r.lines.forEach(function (ln) { console.log(ln); });
  process.exit(r.ok ? 0 : 1);
}
