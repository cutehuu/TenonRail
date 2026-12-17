'use strict';
/* 方案模板自动填充（只读）：影响面（全局名依赖边）＋契约涉及面＋套件锚 */
const fs = require('fs');
const path = require('path');

const WRITE_RE = /(?:global|window)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
const READ_RE = /(?:global|window)\.([A-Za-z_$][\w$]*)/g;
/* 写者口径与 scripts/tenonrail-dep-graph.cjs 必须逐字同源（B-09 补②③）。两处实现是刻意的：
   regression/local/plan-impact.cjs 的 R1 拿两者对账，一处改口径另一处没改就当场红。
   ——②经典脚本：版本清单 js-*.php 里的文件由 <script src> 直载，顶层 `var X =` 落成 window.X；
   ——③按需加载清单：host 的 scripts:[{name,src}]，src 自己真定义 global.name 才算写者。 */
const MANIFEST_RE = /\bname\s*:\s*['"]([A-Za-z_$][\w$]*)['"]\s*,\s*src\s*:\s*(?:['"]([^'"]+\.js)['"]|([A-Za-z_$][\w$]*))/g;
const SRC_CONST_RE = /^\s*(?:var|const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*['"]([^'"]+\.js)['"]/gm;
const TOPDEF_RE = /^(?:var|const|let)\s+([A-Za-z_$][\w$]*)\s*=(?!=)/gm;

/** 版本清单直载的经典脚本（相对 root、正斜杠）。 */
function loadClassicScripts(root) {
  const out = {};
  const dir = path.join(root, 'content', 'version-lists');
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return out; }
  names.filter(function (n) { return /^js-.*\.php$/.test(n); }).forEach(function (n) {
    const txt = fs.readFileSync(path.join(dir, n), 'utf8');
    const re = /['"](js\/[^'"]+\.js)['"]/g;
    let m;
    while ((m = re.exec(txt))) {
      if (!out['content/' + m[1]]) out['content/' + m[1]] = n;
    }
  });
  return out;
}

/** 首个代码 token 是不是 IIFE 包裹（体内不缩进的件会把行首声明伪装成顶层，见 message-utils.js:111）。 */
function startsWithIife(src) {
  const pre = src.slice(0, 4000)
    .replace(/^\uFEFF/, '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|\n)\s*\/\/[^\n]*/g, '$1')
    .trim();
  let t = pre;
  for (let i = 0; i < 3; i += 1) {
    const m = /^(['"])use strict\1\s*;?\s*/.exec(t);
    if (!m) break;
    t = t.slice(m[0].length);
  }
  return /^(?:\(\s*(?:async\s+)?function\b|!\s*function\b|\(\s*(?:async\s*)?\(\)\s*=>|\(\s*\(\s*\)\s*=>)/.test(t);
}

/** 整行注释里的 global.X 不算读点（与工具同口径）。 */
function inCommentLine(src, starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return /^\s*(?:\/\/|\*|\/\*)/.test(src.slice(starts[lo], index));
}

function lineStarts(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i += 1) {
    if (src.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function declaresGlobal(src, symbol) {
  const esc = symbol.replace(/\$/g, '\\$');
  if (new RegExp('^(?:var|const|let)\\s+' + esc + '\\s*=(?!=)', 'm').test(src)) return true;
  return new RegExp('(?:global|window)\\.' + esc + '\\s*=(?!=)').test(src);
}

function rel(root, abs) {
  return path.relative(root, abs).replace(/\\/g, '/');
}

function parseProductFiles(md) {
  const m = /^本刀产品文件清单：(.+)$/m.exec(String(md || '').replace(/\r/g, ''));
  if (!m) return [];
  const out = [];
  m[1].split(/[、,，;；\s]+/).forEach(function (p) {
    const v = p.trim();
    if (!v || v.indexOf('/') < 0) return;
    if (/[`（()）《》]/.test(v)) return;
    if (out.indexOf(v) < 0) out.push(v);
  });
  return out;
}

function loadDomains(root) {
  let map = null;
  try {
    map = JSON.parse(fs.readFileSync(path.join(root, 'regression', 'domains', 'path-map.json'), 'utf8'));
  } catch (e) {
    return function () { return null; };
  }
  const of = {};
  const pre = {};
  (map.domains || []).forEach(function (d) {
    (d.paths || []).forEach(function (p) {
      if (p.slice(-1) === '/') pre[p] = d.id;
      else of[p] = d.id;
    });
  });
  const prefixes = Object.keys(pre).sort(function (a, b) {
    return b.length - a.length || (a < b ? 1 : -1);
  });
  return function domainOf(file) {
    if (of[file]) return of[file];
    for (let i = 0; i < prefixes.length; i += 1) {
      if (file.indexOf(prefixes[i]) === 0) return pre[prefixes[i]];
    }
    return null;
  };
}

function walkJs(dir, out) {
  fs.readdirSync(dir).forEach(function (name) {
    const abs = path.join(dir, name);
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      if (name === 'vendor' || name === 'three' || name === 'node_modules') return;
      walkJs(abs, out);
      return;
    }
    if (!/\.js$/i.test(name) || /\.min\.js$/i.test(name)) return;
    out.push(abs);
  });
  return out;
}

function scanGlobals(root) {
  root = require('../../regression/lib/product-root.cjs').productRoot(root);
  const files = walkJs(path.join(root, 'content'), []).map(function (a) { return rel(root, a); });
  const classic = loadClassicScripts(root);
  const absOf = {};
  files.forEach(function (r) { absOf[r] = path.join(root, r); });
  const writes = {};
  const readers = {};
  const topWrites = {};
  const manifests = {};
  files.forEach(function (r) {
    const src = fs.readFileSync(path.join(root, r), 'utf8');
    const wrote = {};
    const starts = lineStarts(src);
    let m;
    WRITE_RE.lastIndex = 0;
    while ((m = WRITE_RE.exec(src))) {
      (writes[m[1]] = writes[m[1]] || []).push(r);
      wrote[m[1]] = 1;
    }
    if (classic[r] && !startsWithIife(src)) {
      TOPDEF_RE.lastIndex = 0;
      while ((m = TOPDEF_RE.exec(src))) {
        (topWrites[m[1]] = topWrites[m[1]] || []).push(r);
      }
    }
    const consts = {};
    /* 2026-11-25：岛脚本基址改成运行时拼接后，清单 src 可能是
       `String((global.TENONRAIL_CONTENT_CONFIG || {}).contentJsBase || 'js/') + 'vue-islands/x.js'`。
       这里与 tenonrail-dep-graph.cjs 用**同一条归一回真实件**的规则，两套算法才不漂（R1 守的就是这条）。 */
    const srcNorm = String(src).replace(
      /String\(\(global\.TENONRAIL_CONTENT_CONFIG \|\| \{\}\)\.contentJsBase \|\| 'js\/'\)\s*\+\s*'(vue-islands\/[A-Za-z0-9._-]+\.js)'/g,
      "'content/js/$1'"
    );
    SRC_CONST_RE.lastIndex = 0;
    while ((m = SRC_CONST_RE.exec(srcNorm))) consts[m[1]] = m[2];
    MANIFEST_RE.lastIndex = 0;
    while ((m = MANIFEST_RE.exec(srcNorm))) {
      const t = m[2] || consts[m[3]] || '';
      (manifests[r] = manifests[r] || []).push({ name: m[1], src: String(t).replace(/^\/+/, '') });
    }
    READ_RE.lastIndex = 0;
    while ((m = READ_RE.exec(src))) {
      if (wrote[m[1]]) continue;
      if (inCommentLine(src, starts, m.index)) continue;
      (readers[m[1]] = readers[m[1]] || []).push(r);
    }
  });
  // ② 顶层声明只有真被 global.X 读到才升成写者；③ 清单声明的名字要 src 自己真定义它
  Object.keys(topWrites).forEach(function (s) {
    if (!readers[s] || !readers[s].length) return;
    topWrites[s].forEach(function (f) { (writes[s] = writes[s] || []).push(f); });
  });
  Object.keys(manifests).forEach(function (host) {
    manifests[host].forEach(function (it) {
      const abs = it.src ? absOf[it.src] : null;
      if (!abs) return;
      let tsrc = '';
      try { tsrc = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
      if (!declaresGlobal(tsrc, it.name)) return;
      if (!readers[it.name] || !readers[it.name].length) return;
      (writes[it.name] = writes[it.name] || []).push(it.src);
    });
  });
  Object.keys(writes).forEach(function (s) { writes[s] = Array.from(new Set(writes[s])); });
  Object.keys(readers).forEach(function (s) { readers[s] = Array.from(new Set(readers[s])); });
  const outEdges = {};
  const inEdges = {};
  let edges = 0;
  Object.keys(writes).forEach(function (s) {
    const ws = writes[s];
    const rs = readers[s] || [];
    ws.forEach(function (w) {
      rs.forEach(function (rd) {
        if (w === rd) return;
        (outEdges[w] = outEdges[w] || []).push({ to: rd, symbol: s });
        (inEdges[rd] = inEdges[rd] || []).push({ from: w, symbol: s });
        edges += 1;
      });
    });
  });
  const symbolsOf = {};
  Object.keys(writes).forEach(function (s) { writes[s].forEach(function (w) { (symbolsOf[w] = symbolsOf[w] || []).push(s); }); });
  return { files: files, edges: edges, writes: writes, readers: readers, outEdges: outEdges, inEdges: inEdges, symbolsOf: symbolsOf };
}

function impact(files, graph, domainOf) {
  const rows = files.map(function (f) {
    const d = domainOf(f);
    const downstream = [];
    const upstream = [];
    (graph.outEdges[f] || []).forEach(function (e) {
      const toD = domainOf(e.to);
      downstream.push({ file: e.to, symbol: e.symbol, domain: toD, cross: toD !== d });
    });
    (graph.inEdges[f] || []).forEach(function (e) {
      const fromD = domainOf(e.from);
      upstream.push({ file: e.from, symbol: e.symbol, domain: fromD, cross: fromD !== d });
    });
    return {
      file: f,
      domain: d,
      inGraph: graph.files.indexOf(f) >= 0,
      symbolsWritten: graph.symbolsOf[f] || [],
      downstream: downstream,
      upstream: upstream
    };
  });
  const uniq = function (arr) {
    const seen = {};
    return arr.filter(function (x) {
      const k = x.file + '\u0000' + x.symbol;
      if (seen[k]) return false;
      seen[k] = 1;
      return true;
    });
  };
  rows.forEach(function (r) {
    r.downstream = uniq(r.downstream);
    r.upstream = uniq(r.upstream);
  });
  return rows;
}

const SHELL_RULES = [
  { re: /^mobile\/android\/.*(?:AndroidManifest\.xml|build\.gradle|strings\.xml|\.java)$/, why: 'App 壳（版本号/权限/文案）' },
  { re: /^includes\/.*version.*\.php$/, why: 'api 版本常量' },
  { re: /^regression\/domains\/.*contracts\.json$/, why: '域契约数据' }
];

function contractTouch(files, domainOf, root) {
  return files.map(function (f) {
    const domain = domainOf(f);
    const abs = domain ? path.join(root, 'regression', 'domains', domain, 'contracts.json') : '';
    let contracts = { exists: false, entries: 0, hits: [] };
    if (abs && fs.existsSync(abs)) {
      let raw = '';
      try { raw = fs.readFileSync(abs, 'utf8'); } catch (e) { raw = ''; }
      let json = null;
      try { json = JSON.parse(raw); } catch (e) { json = null; }
      contracts.exists = true;
      contracts.entries = json ? Object.keys(json).length : 0;
      const base = path.basename(f);
      Object.keys(json || {}).forEach(function (k) {
        if (String(k) === f || String(k) === base) contracts.hits.push(k);
      });
    }
    const shells = SHELL_RULES.filter(function (r) { return r.re.test(f); }).map(function (r) { return r.why; });
    return { file: f, domain: domain, contracts: contracts, shells: shells };
  });
}

function suiteAnchors(files, root) {
  const suites = [];
  const skiplist = /node_modules/;
  function walk(dir) {
    fs.readdirSync(dir).forEach(function (name) {
      const abs = path.join(dir, name);
      if (skiplist.test(abs)) return;
      const st = fs.statSync(abs);
      if (st.isDirectory()) { walk(abs); return; }
      if (!/\.cjs$/.test(name)) return;
      suites.push(abs);
    });
  }
  walk(path.join(root, 'regression'));
  const reg = fs.existsSync(path.join(root, 'regression', 'run.cjs')) ? fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8') : '';
  return files.map(function (f) {
    const refs = [];
    suites.forEach(function (abs) {
      const r = rel(root, abs);
      if (r.indexOf('regression/domains/') === 0) return;
      const src = fs.readFileSync(abs, 'utf8');
      let n = 0;
      let i = src.indexOf(f);
      while (i >= 0) { n += 1; i = src.indexOf(f, i + 1); }
      if (n > 0) {
        const req = './' + r.replace(/^regression\//, '');
        refs.push({ suite: r, hits: n, registered: reg.indexOf(req) >= 0 });
      }
    });
    return { file: f, refs: refs, registered: refs.some(function (x) { return x.registered; }) };
  });
}

function build(root, planMd) {
  const files = parseProductFiles(planMd);
  const domainOf = loadDomains(root);
  const graph = scanGlobals(root);
  return {
    files: files,
    graph: { files: graph.files.length, edges: graph.edges },
    impact: impact(files, graph, domainOf),
    contracts: contractTouch(files, domainOf, root),
    anchors: suiteAnchors(files, root)
  };
}

function render(data) {
  const lines = [];
  lines.push('## 影响面清单（自动填）');
  lines.push('');
  lines.push('产品件 ' + data.files.length + ' 件；全仓全局名依赖 files=' + data.graph.files + ' edges=' + data.graph.edges + '（口径同 tenonrail-dep-graph）。');
  lines.push('');
  data.impact.forEach(function (r) {
    lines.push('### ' + r.file);
    lines.push('');
    if (!r.inGraph) {
      lines.push('- 不在依赖图（非 content/**/*.js）：下游/上游按「人工核调用方」补，或注明不涉全局名。');
    } else {
      lines.push('- 写出全局名：' + (r.symbolsWritten.length ? r.symbolsWritten.join('、') : '无'));
      const down = r.downstream.length;
      const up = r.upstream.length;
      lines.push('- 下游（读本刀写的全局名，改坏会连坐）：' + down + ' 处（跨域 ' + r.downstream.filter(function (x) { return x.cross; }).length + '）');
      r.downstream.slice(0, 12).forEach(function (x) { lines.push('  - ' + x.file + ' ← ' + x.symbol + (x.cross ? '（跨域）' : '')); });
      if (down > 12) lines.push('  - …余 ' + (down - 12) + ' 处');
      lines.push('- 上游（本刀读的符号由谁提供）：' + up + ' 处（跨域 ' + r.upstream.filter(function (x) { return x.cross; }).length + '）');
      r.upstream.slice(0, 12).forEach(function (x) { lines.push('  - ' + x.file + ' → ' + x.symbol + (x.cross ? '（跨域）' : '')); });
      if (up > 12) lines.push('  - …余 ' + (up - 12) + ' 处');
    }
    lines.push('');
  });
  lines.push('## 契约涉及面（自动填）');
  lines.push('');
  lines.push('| 产品件 | 域 | 域契约 | 命中条目 | 契约壳 |');
  lines.push('|---|---|---|---|---|');
  data.contracts.forEach(function (c) {
    lines.push('| ' + c.file + ' | ' + (c.domain || '(未登记)') + ' | '
      + (c.contracts.exists ? ('有，' + c.contracts.entries + ' 键') : '无') + ' | '
      + (c.contracts.hits.length ? c.contracts.hits.join('、') : (c.contracts.exists ? '未命中' : '—')) + ' | '
      + (c.shells.length ? '是：' + c.shells.join('；') : '否') + ' |');
  });
  lines.push('');
  lines.push('## 套件锚（自动填）');
  lines.push('');
  lines.push('| 产品件 | 已有套件引用（命中次数/是否注册） |');
  lines.push('|---|---|');
  data.anchors.forEach(function (a) {
    const refs = a.refs.slice().sort(function (x, y) { return y.hits - x.hits; });
    const shown = refs.slice(0, 8);
    let v = shown.length
      ? shown.map(function (x) { return x.suite + '（' + x.hits + ' 次' + (x.registered ? '，已注册' : '，未注册') + '）'; }).join('；')
      : '无（需新套件）';
    if (refs.length > shown.length) v += '；…余 ' + (refs.length - shown.length) + ' 个套件';
    lines.push('| ' + a.file + ' | ' + v + ' |');
  });
  lines.push('');
  return lines.join('\n');
}

const BEGIN = '<!-- impact:begin 自动填充：node scripts/tenonrail-plan-impact.cjs --plan=<方案> --apply -->';
const END = '<!-- impact:end -->';

function applyToPlan(md, block) {
  const text = String(md || '').replace(/\r/g, '');
  const wrapped = BEGIN + '\n' + block.trim() + '\n' + END;
  const b = text.indexOf(BEGIN);
  const e = text.indexOf(END);
  if (b >= 0 && e > b) {
    return text.slice(0, b) + wrapped + text.slice(e + END.length);
  }
  const sep = /\n$/.test(text) ? '\n' : '\n\n';
  return text + sep + wrapped + '\n';
}

module.exports = {
  parseProductFiles: parseProductFiles,
  loadDomains: loadDomains,
  scanGlobals: scanGlobals,
  impact: impact,
  contractTouch: contractTouch,
  suiteAnchors: suiteAnchors,
  build: build,
  render: render,
  applyToPlan: applyToPlan,
  BEGIN: BEGIN,
  END: END
};
