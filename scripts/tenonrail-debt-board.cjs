'use strict';
/**
 * 债榜生成件（只读产品树，只写本榜）。
 *
 * 收的是框架第 2 步剩下的半张：docs 根上已开刀/半截的实施方案，
 * 全文没有「改后读数 / 听感锚 / 成对」字面的，算缺成对读数。
 * 另附三张分类，都不改赋值：失败仍 HTTP 200、多写全局名、空 catch。
 *
 *   node scripts/tenonrail-debt-board.cjs
 *   node scripts/tenonrail-debt-board.cjs --write
 *
 * 表由本件重写。禁止手改 docs/plan-exec/债榜.md 里的数字。
 */
const fs = require('fs');
const path = require('path');
const dialect = require('./tenonrail-api-dialect-baseline.cjs');

const ROOT = path.join(__dirname, '..');
const OUT_REL = 'docs/plan-exec/债榜.md';
const ANCHOR_RE = /改后读数|听感锚|成对/;

function rel(p) {
  return p.replace(/\\/g, '/');
}

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'vendor' || e.name === 'node_modules') return;
      walk(p, out);
      return;
    }
    if (!/\.js$/.test(e.name) || /\.min\.js$/.test(e.name)) return;
    out.push(p);
  });
  return out;
}

/**
 * 债务扫描只扫**手写**源码：Vue 岛产物（*-island.js）与共享运行时（vue-runtime.js）是构建产物，
 * 里面的 catch 是框架内部实现，不是我们欠的债。2026-11-11 抽共享运行时后 +2 空 catch 就是这条踩到的。
 */
function isGenerated(relPath) {
  return /(?:^|[\\/])vue-islands[\\/].*-island\.js$/.test(relPath)
    || /(?:^|[\\/])vue-islands[\\/]vue-runtime\.js$/.test(relPath);
}

function jsFiles(root) {
  const base = root || ROOT;
  return walk(path.join(base, 'content', 'js'), [])
    .concat(walk(path.join(base, 'content', 'player-shell'), []))
    .filter(function (abs) { return !isGenerated(path.relative(base, abs)); });
}

function isHot(fileRel) {
  return /(^content\/player-shell\/)|(^content\/js\/home\/)|tenonrailHome|homeWork|AudioAccess|tenonrailPlay|tenonrailPrefetch|native-config|\/login/.test(fileRel);
}

function lineHits(text, re) {
  const hits = [];
  String(text).split(/\r?\n/).forEach(function (line, i) {
    const t = line.trim();
    if (t.indexOf('//') === 0 || t.indexOf('*') === 0 || t.indexOf('/*') === 0) return;
    if (re.test(line)) hits.push(i + 1);
    re.lastIndex = 0;
  });
  return hits;
}

function plans() {
  const dir = path.join(ROOT, 'docs');
  const rows = [];
  fs.readdirSync(dir).forEach(function (name) {
    if (name.indexOf('实施方案') < 0 || !name.endsWith('.md')) return;
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    const head = text.slice(0, 1800);
    const st = (head.match(/状态：([^\n]+)/) || [])[1] || '（文首无状态行）';
    const open = /已开刀|半截/.test(st);
    const words = [];
    if (/改后读数/.test(text)) words.push('改后读数');
    if (/听感锚/.test(text)) words.push('听感锚');
    if (/成对/.test(text)) words.push('成对');
    rows.push({
      name: name,
      status: st.trim(),
      open: open,
      anchor: ANCHOR_RE.test(text),
      words: words.join('、') || '三词都无',
    });
  });
  rows.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh'); });
  return rows;
}

function globals(files) {
  const map = {};
  const reDot = /(?:window|global)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
  const reBr = /(?:window|global)\s*\[\s*['"]([A-Za-z_$][\w$]*)['"]\s*\]\s*=(?!=)/g;
  files.forEach(function (abs) {
    const fileRel = rel(path.relative(ROOT, abs));
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    lines.forEach(function (line, i) {
      const t = line.trim();
      if (t.indexOf('//') === 0 || t.indexOf('*') === 0) return;
      let m;
      reDot.lastIndex = 0;
      while ((m = reDot.exec(line))) push(map, m[1], fileRel, i + 1);
      reBr.lastIndex = 0;
      while ((m = reBr.exec(line))) push(map, m[1], fileRel, i + 1);
    });
  });
  const multi = Object.keys(map).filter(function (n) { return map[n].length > 1; });
  multi.sort(function (a, b) { return map[b].length - map[a].length || a.localeCompare(b); });
  return { names: Object.keys(map).length, multi: multi, map: map };
}

function push(map, name, fileRel, line) {
  (map[name] = map[name] || []).push(fileRel + ':' + line);
}

function catches(files) {
  const reIgnore = /catch\s*\([^)]*\)\s*\{\s*\/\*\s*ignore\s*\*\/\s*\}/;
  const reEmpty = /\.catch\s*\(\s*function\s*\(\s*\)\s*\{\s*\}\s*\)/;
  const reBare = /catch\s*\([^)]*\)\s*\{\s*\}/;
  const all = { ignore: 0, emptyFn: 0, emptyBare: 0 };
  const hot = { ignore: 0, emptyFn: 0, emptyBare: 0, sites: [] };
  files.forEach(function (abs) {
    const fileRel = rel(path.relative(ROOT, abs));
    const text = fs.readFileSync(abs, 'utf8');
    const ig = lineHits(text, reIgnore);
    const em = lineHits(text, reEmpty);
    const br = lineHits(text, reBare);
    all.ignore += ig.length;
    all.emptyFn += em.length;
    all.emptyBare += br.length;
    if (!isHot(fileRel)) return;
    hot.ignore += ig.length;
    hot.emptyFn += em.length;
    hot.emptyBare += br.length;
    ig.forEach(function (n) { hot.sites.push(fileRel + ':' + n + ' ignore'); });
    em.forEach(function (n) { hot.sites.push(fileRel + ':' + n + ' empty-fn'); });
  });
  return { all: all, hot: hot };
}

function fail200() {
  const snap = dialect.scan(ROOT);
  return Object.keys(snap.files).filter(function (k) { return snap.files[k].fail200; }).sort();
}

/** 非播放热点：首页族、登录与壳配置。第 6 件「就绪闸的非播放热点」用这一面。 */
const HOT_NONPLAY_RE = /(^content\/js\/home\/)|tenonrailHome|homeWork|native-config|\/login/;

function isHotNonPlay(fileRel) {
  return HOT_NONPLAY_RE.test(fileRel);
}

function splitTopLevel(s) {
  let depth = 0, quote = null, lineComment = false, blockComment = false, esc = false;
  let cur = '';
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === quote) quote = null;
      cur += ch;
      continue;
    }
    if (lineComment) { if (ch === '\n') lineComment = false; cur += ch; continue; }
    if (blockComment) { if (ch === '*' && s[i + 1] === '/') { blockComment = false; i++; } cur += ch; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === '/' && s[i + 1] === '/') { lineComment = true; cur += ch; continue; }
    if (ch === '/' && s[i + 1] === '*') { blockComment = true; i++; cur += ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** setTimeout 的第二实参是字面数字时收一条；返回延时值列表。 */
function numericDelays(text) {
  const hits = [];
  let i = 0;
  while ((i = text.indexOf('setTimeout(', i)) >= 0) {
    let j = i + 'setTimeout('.length;
    let depth = 1, quote = null, lineComment = false, blockComment = false, esc = false;
    const start = j;
    while (j < text.length && depth > 0) {
      const ch = text[j];
      if (quote) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === quote) quote = null;
      } else if (lineComment) { if (ch === '\n') lineComment = false; }
      else if (blockComment) { if (ch === '*' && text[j + 1] === '/') { blockComment = false; j++; } }
      else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
      else if (ch === '/' && text[j + 1] === '/') lineComment = true;
      else if (ch === '/' && text[j + 1] === '*') { blockComment = true; j++; }
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
      j++;
    }
    const parts = splitTopLevel(text.slice(start, j - 1));
    if (parts.length === 2 && /^\s*\d{1,6}\s*$/.test(parts[1])) hits.push(Number(parts[1]));
    i = j;
  }
  return hits;
}

/** 非播放热点里第二实参为非零字面数字的 setTimeout 计数（按文件）。 */
function hotNumericTimeouts(root) {
  const base = root || ROOT;
  const per = {};
  let total = 0;
  jsFiles(base).forEach(function (abs) {
    const fileRel = rel(path.relative(base, abs));
    if (!isHotNonPlay(fileRel)) return;
    let text = '';
    try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
    const n = numericDelays(text).filter(function (d) { return d > 0; }).length;
    if (!n) return;
    per[fileRel] = n;
    total += n;
  });
  return { total: total, per: per };
}

function esc(s) {
  return String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function render(data) {
  const open = data.plans.filter(function (p) { return p.open; });
  const missing = open.filter(function (p) { return !p.anchor; });
  const held = open.filter(function (p) { return p.anchor; });
  const closed = data.plans.filter(function (p) { return !p.open; });
  const L = [];
  L.push('# 鲁班锁 · 债榜');
  L.push('');
  L.push('生成：`node scripts/tenonrail-debt-board.cjs --write`。数字禁止手改。');
  L.push('生成时刻：' + data.at);
  L.push('');
  L.push('这张榜只登记。不改产品赋值，不代替实施方案。');
  L.push('');
  L.push('## 1. 在途刀缺成对读数字面');
  L.push('');
  L.push('范围：`docs/` 根上文件名含「实施方案」的稿。不扫 `docs/历史方案/`。');
  L.push('已开刀或半截，且全文没有 `改后读数` / `听感锚` / `成对` 任一，记入本表。');
  L.push('');
  L.push('| 稿 | 文首状态 | 三词 |');
  L.push('|---|---|---|');
  missing.forEach(function (p) {
    L.push('| `' + p.name + '` | ' + esc(p.status) + ' | ' + p.words + ' |');
  });
  L.push('');
  L.push('缺字面 ' + missing.length + ' 份；已开刀或半截里三词有命中 ' + held.length + ' 份；根上未开刀 ' + closed.length + ' 份。');
  if (held.length) {
    L.push('');
    L.push('已开刀且三词有命中（不进缺锚张）：');
    held.forEach(function (p) { L.push('- `' + p.name + '`（' + p.words + '）'); });
  }
  L.push('');
  L.push('## 2. 失败仍 HTTP 200');
  L.push('');
  L.push('谓词与 `scripts/tenonrail-api-dialect-baseline.cjs` 相同：`success => false`，且没有 `http_response_code(4xx/5xx)`，也没有 `sdy_api_json/error/ok`。');
  L.push('本轮 ' + data.fail.length + ' 个文件。');
  L.push('');
  data.fail.forEach(function (f) { L.push('- `' + f + '`'); });
  L.push('');
  L.push('## 3. 多写全局名');
  L.push('');
  L.push('范围：`content/js`、`content/player-shell`，跳过 `vendor` 与 `.min.js`。');
  L.push('只认 `window.名字 =` / `global.名字 =` 以及括号写法，不认 `==`。注释行跳过。');
  L.push('扫到文件 ' + data.files + '，赋值过的名字 ' + data.globals.names + '，赋值多于 1 处的名字 ' + data.globals.multi.length + '。');
  L.push('');
  L.push('| 名字 | 赋值处数 | 前 4 处 |');
  L.push('|---|---|---|');
  data.globals.multi.forEach(function (n) {
    const sites = data.globals.map[n];
    L.push('| `' + n + '` | ' + sites.length + ' | ' + sites.slice(0, 4).map(function (s) { return '`' + s + '`'; }).join('、') + ' |');
  });
  L.push('');
  L.push('## 4. 空 catch');
  L.push('');
  L.push('两形：`catch (…) { /* ignore */ }`，以及 `.catch(function () {})`。同一文件范围。');
  L.push('合计 ignore ' + data.catches.all.ignore + '，空 function ' + data.catches.all.emptyFn + '。');
  L.push('热路径（`player-shell`、`content/js/home/`、路径含 tenonrailHome / homeWork / AudioAccess / tenonrailPlay / tenonrailPrefetch / native-config / login）里 ignore ' + data.catches.hot.ignore + '，空 function ' + data.catches.hot.emptyFn + '。');
  L.push('');
  data.catches.hot.sites.forEach(function (s) { L.push('- `' + s + '`'); });
  L.push('');
  return L.join('\n');
}

function main() {
  const files = jsFiles();
  const data = {
    at: new Date().toISOString().slice(0, 19).replace('T', ' ') + 'Z',
    plans: plans(),
    fail: fail200(),
    files: files.length,
    globals: globals(files),
    catches: catches(files),
  };
  const md = render(data);
  if (process.argv.indexOf('--write') >= 0) {
    fs.writeFileSync(path.join(ROOT, OUT_REL), md, 'utf8');
    const missing = data.plans.filter(function (p) { return p.open && !p.anchor; }).length;
    process.stdout.write('[debt-board] 写入 ' + OUT_REL
      + ' 缺锚=' + missing
      + ' fail200=' + data.fail.length
      + ' 多写=' + data.globals.multi.length
      + ' ignore=' + data.catches.all.ignore
      + ' 热路径ignore=' + data.catches.hot.ignore
      + '\n');
    return;
  }
  process.stdout.write(md);
}

module.exports = {
  walk: walk,
  jsFiles: jsFiles,
  isHot: isHot,
  isHotNonPlay: isHotNonPlay,
  catches: catches,
  fail200: fail200,
  numericDelays: numericDelays,
  hotNumericTimeouts: hotNumericTimeouts,
  main: main,
};

if (require.main === module) main();
