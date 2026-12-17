'use strict';

/**
 * 穷扫必须打开调用方（扩 §4.2-513，文档≥2026-10-21l）。
 * 不另判对错：只核方案点名的穷扫符号，在产品树和闸脚本里的每一处调用都写进了方案。
 * 对象.方法：同一文件里 `var 别名 = global.对象` 后再 `别名.方法(`，以及 `var 抽出 = 别名.方法` 后再 `抽出(` / `抽出.call(`，都算调用。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer } = require('./tenonrail-impl-audit.cjs');

const ROOT = path.join(__dirname, '..', '..');
const SKIP_DIR = {
  node_modules: 1, www: 1, build: 1, dist: 1, '.gradle': 1,
  coverage: 1, intermediates: 1, '.git': 1
};
const ROOTS = ['content', 'api', 'includes', 'mobile', 'scripts'];
const EXT = { '.js': 1, '.cjs': 1, '.mjs': 1, '.php': 1, '.java': 1 };
const CAP = 40;

function needsCallersOpened(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'l';
}

function symbolsOf(md) {
  const out = [];
  const re = /穷扫符号：`([A-Za-z_][A-Za-z0-9_.]*)`/g;
  let m;
  while ((m = re.exec(String(md || '')))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function escapeRe(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const readCache = Object.create(null);

function readCached(abs) {
  if (Object.prototype.hasOwnProperty.call(readCache, abs)) return readCache[abs];
  let text = '';
  try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { text = ''; }
  readCache[abs] = text;
  return text;
}

function braceEnd(lines, from) {
  let depth = 0;
  let started = false;
  let quote = '';
  for (let j = from; j < lines.length; j++) {
    const line = lines[j];
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quote) {
        if (c === '\\') { i += 1; continue; }
        if (c === quote) quote = '';
        continue;
      }
      if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
      if (c === '{') { depth += 1; started = true; }
      else if (c === '}') {
        depth -= 1;
        if (started && depth <= 0) return j;
      }
    }
  }
  return started ? lines.length - 1 : from;
}

function argsOfCall(line, fnName) {
  const re = new RegExp('(?:^|[^\\w.])' + escapeRe(fnName) + '\\s*\\(');
  const m = re.exec(line);
  if (!m) return null;
  let depth = 1;
  let cur = '';
  const args = [];
  for (let i = m.index + m[0].length; i < line.length; i++) {
    const c = line[i];
    if (c === '(') { depth += 1; cur += c; continue; }
    if (c === ')') {
      depth -= 1;
      if (depth === 0) { args.push(cur.trim()); return args; }
      cur += c;
      continue;
    }
    if (c === ',' && depth === 1) { args.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  return args;
}

function paramCallLines(lines, objectName, methodName, aliases, found) {
  const objRe = new RegExp('^(?:global\\.)?' + escapeRe(objectName) + '$');
  const fns = [];
  for (let i = 0; i < lines.length; i++) {
    const head = /function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/.exec(lines[i]);
    if (!head) continue;
    fns.push({
      name: head[1],
      params: head[2].split(',').map(function (s) { return s.trim(); }).filter(Boolean),
      at: i,
      end: braceEnd(lines, i),
      carry: {}
    });
  }
  function argCarries(arg, caller) {
    if (objRe.test(arg)) return true;
    if (aliases.some(function (al) { return al.name === arg; })) return true;
    return !!(caller && caller.carry[arg]);
  }
  let changed = true;
  let guard = 0;
  while (changed && guard < 6) {
    changed = false;
    guard += 1;
    fns.forEach(function (fn) {
      lines.forEach(function (line, j) {
        if (j === fn.at) return;
        const args = argsOfCall(line, fn.name);
        if (!args) return;
        const caller = fns.filter(function (other) {
          return other !== fn && j > other.at && j <= other.end;
        })[0];
        args.forEach(function (arg, idx) {
          const param = fn.params[idx];
          if (!param || fn.carry[param]) return;
          if (!argCarries(arg, caller)) return;
          fn.carry[param] = 1;
          changed = true;
        });
      });
    });
  }
  fns.forEach(function (fn) {
    Object.keys(fn.carry).forEach(function (param) {
      const useRe = new RegExp(
        '(?:^|[^\\w.])' + escapeRe(param) + '(?:\\?\\.|\\.)' + escapeRe(methodName) + '\\s*\\('
      );
      const boxRe = new RegExp(
        '(?:^|[^\\w.])' + escapeRe(param) + '\\s*\\[\\s*[\'"]' + escapeRe(methodName) + '[\'"]\\s*\\]\\s*\\('
      );
      for (let j = fn.at + 1; j <= fn.end; j++) {
        if (useRe.test(lines[j]) || boxRe.test(lines[j])) found[j] = 1;
      }
    });
  });
}

function extraCallLines(lines, objectName, methodName, aliases, found) {
  const names = [objectName];
  aliases.forEach(function (al) { names.push(al.name); });
  const keys = [];
  lines.forEach(function (line) {
    const held = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*['"]([^'"]+)['"]/.exec(line);
    if (held && held[2] === methodName) keys.push(held[1]);
  });
  names.forEach(function (name) {
    const res = [
      '(?:^|[^\\w])' + escapeRe(name) + '\\s*\\[\\s*[\'"]' + escapeRe(methodName) + '[\'"]\\s*\\]\\s*\\(',
      '(?:^|[^\\w])' + escapeRe(name) + '\\s*\\?\\.\\s*' + escapeRe(methodName) + '\\s*\\('
    ];
    keys.forEach(function (key) {
      res.push('(?:^|[^\\w])' + escapeRe(name) + '\\s*\\[\\s*' + escapeRe(key) + '\\s*\\]\\s*\\(');
    });
    res.forEach(function (src) {
      const re = new RegExp(src);
      lines.forEach(function (line, i) {
        if (re.test(line)) found[i] = 1;
      });
    });
  });
  const owns = new RegExp(
    escapeRe(objectName) + '\\.' + escapeRe(methodName) + '\\s*='
  );
  if (!lines.some(function (line) { return owns.test(line); })) return;
  const thisRe = new RegExp('(?:^|[^\\w])this\\.' + escapeRe(methodName) + '\\s*\\(');
  lines.forEach(function (line, i) {
    if (thisRe.test(line)) found[i] = 1;
  });
}

function moduleExportsMethod(text, objectName, methodName, dir, depth) {
  if (!text || depth > 3) return false;
  if (text.indexOf(objectName) >= 0) return true;
  if (text.indexOf('function ' + methodName) >= 0) return true;
  if (text.indexOf('exports.' + methodName) >= 0) return true;
  if (text.indexOf(methodName + ':') >= 0) return true;
  const forwarded = /(?:module\.exports|exports(?:\.[A-Za-z_$][\w$]*)?)\s*=\s*require\(\s*['"](\.[^'"]+)['"]\s*\)/.exec(text);
  if (!forwarded || !dir) return false;
  const next = path.resolve(dir, forwarded[1]);
  return moduleExportsMethod(readCached(next), objectName, methodName, path.dirname(next), depth + 1);
}

function markMethod(lines, from, local, methodName, found) {
  const callRe = new RegExp(
    '(?:^|[^\\w.])' + escapeRe(local) + '(?:\\?\\.|\\.)' + escapeRe(methodName) + '\\s*\\('
  );
  for (let i = from; i < lines.length; i++) {
    if (callRe.test(lines[i])) found[i] = 1;
  }
}

function requireCallLines(lines, absFile, objectName, methodName, found) {
  if (!absFile) return;
  const dir = path.dirname(absFile);
  function accept(spec) {
    if (!spec || spec.charAt(0) !== '.') return false;
    const target = path.resolve(dir, spec);
    return moduleExportsMethod(readCached(target), objectName, methodName, path.dirname(target), 0);
  }
  lines.forEach(function (line, at) {
    const named = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/.exec(line);
    const bare = /(?:^|[^\w$])([A-Za-z_$][\w$]*)\s*=(?!=)\s*require\(\s*['"]([^'"]+)['"]\s*\)/.exec(line);
    const brace = /(?:var|let|const)\s*\{([^}]+)\}\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/.exec(line);
    const imported = /import\s+([A-Za-z_$][\w$]*)\s+from\s*['"]([^'"]+)['"]/.exec(line);
    const star = /import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s*['"]([^'"]+)['"]/.exec(line);
    const picked = /import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/.exec(line);
    const holder = named || imported || star;
    const spec = holder ? holder[2] : (brace ? brace[2] : (picked ? picked[2] : (bare ? bare[2] : '')));
    if (!accept(spec)) return;
    if (holder) markMethod(lines, at, holder[1], methodName, found);
    else if (bare && !named) markMethod(lines, at, bare[1], methodName, found);
    const bag = brace || picked;
    if (!bag) return;
    bag[1].split(',').forEach(function (part) {
      const bits = part.split(':').map(function (s) { return s.trim(); });
      if (bits[0] !== methodName) return;
      const local = bits[1] || bits[0];
      const useRe = new RegExp('(?:^|[^\\w.])' + escapeRe(local) + '(?:\\.call)?\\s*\\(');
      for (let i = at + 1; i < lines.length; i++) {
        if (useRe.test(lines[i])) found[i] = 1;
      }
    });
  });
}

let aliasMapCache = null;

function globalAliasMap() {
  if (aliasMapCache) return aliasMapCache;
  const map = Object.create(null);
  function take(text) {
    const re = /global\.([A-Za-z_$][\w$]*)\s*=\s*global\.([A-Za-z_$][\w$]*)/g;
    let m;
    while ((m = re.exec(text))) {
      if (m[1] !== m[2]) map[m[1]] = m[2];
    }
  }
  function walkDir(dir) {
    let names;
    try { names = fs.readdirSync(dir); } catch (e) { return; }
    names.forEach(function (name) {
      if (SKIP_DIR[name]) return;
      const abs = path.join(dir, name);
      if (abs.replace(/\\/g, '/').indexOf('/assets/public/') >= 0) return;
      let st;
      try { st = fs.statSync(abs); } catch (e2) { return; }
      if (st.isDirectory()) { walkDir(abs); return; }
      if (!EXT[path.extname(name).toLowerCase()]) return;
      take(readCached(abs));
    });
  }
  ROOTS.forEach(function (r) { walkDir(path.join(ROOT, r)); });
  for (let n = 0; n < 5; n++) {
    Object.keys(map).forEach(function (alias) {
      if (map[map[alias]]) map[alias] = map[map[alias]];
    });
  }
  aliasMapCache = map;
  return map;
}

function globalAliasCallLines(lines, objectName, methodName, found) {
  const map = globalAliasMap();
  Object.keys(map).forEach(function (alias) {
    if (map[alias] !== objectName) return;
    const re = new RegExp(
      '(?:^|[^\\w.])' + escapeRe(alias) + '(?:\\?\\.|\\.)' + escapeRe(methodName) + '\\s*\\('
    );
    lines.forEach(function (line, i) {
      if (re.test(line)) found[i] = 1;
    });
  });
}

function aliasCallLines(lines, objectName, methodName, absFile) {
  const found = {};
  const rhs = escapeRe(objectName) + '(?![\\w.])';
  const declared = new RegExp(
    '(?:var|let|const)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*(?:global\\.)?' + rhs
  );
  const bare = new RegExp(
    '(?:^|[^\\w$])([A-Za-z_$][\\w$]*)\\s*=(?!=)\\s*(?:global\\.)?' + rhs
  );
  const destruct = new RegExp(
    '(?:var|let|const)\\s*\\{([^}]+)\\}\\s*=\\s*(?:global\\.)?' + rhs
  );
  const aliases = [];
  const bound = [];
  lines.forEach(function (line, i) {
    const d = declared.exec(line);
    if (d) aliases.push({ name: d[1], at: i });
    const b = bare.exec(line);
    if (b && !d) aliases.push({ name: b[1], at: i });
    const brace = destruct.exec(line);
    if (!brace) return;
    brace[1].split(',').forEach(function (part) {
      const bits = part.split(':').map(function (s) { return s.trim(); });
      if (bits[0] !== methodName) return;
      bound.push({ name: bits[1] || bits[0], at: i });
    });
  });
  aliases.forEach(function (al) {
    const callRe = new RegExp(
      '(?:^|[^\\w.])' + escapeRe(al.name) + '\\.' + escapeRe(methodName) + '\\s*\\('
    );
    const bindRe = new RegExp(
      '(?:var|let|const)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*'
        + escapeRe(al.name) + '\\.' + escapeRe(methodName) + '(?![\\w.])'
    );
    for (let i = al.at; i < lines.length; i++) {
      if (callRe.test(lines[i])) found[i] = 1;
      const hit = bindRe.exec(lines[i]);
      if (hit) bound.push({ name: hit[1], at: i });
    }
  });
  bound.forEach(function (b) {
    const useRe = new RegExp(
      '(?:^|[^\\w.])' + escapeRe(b.name) + '(?:\\.call)?\\s*\\('
    );
    for (let i = b.at + 1; i < lines.length; i++) {
      if (useRe.test(lines[i])) found[i] = 1;
    }
  });
  paramCallLines(lines, objectName, methodName, aliases, found);
  extraCallLines(lines, objectName, methodName, aliases, found);
  requireCallLines(lines, absFile, objectName, methodName, found);
  globalAliasCallLines(lines, objectName, methodName, found);
  return Object.keys(found).map(function (n) { return Number(n); });
}

function walk(dir, root, hits, symbol) {
  let names;
  try { names = fs.readdirSync(dir); } catch (e) { return; }
  names.forEach(function (name) {
    if (SKIP_DIR[name]) return;
    const abs = path.join(dir, name);
    if (abs.replace(/\\/g, '/').indexOf('/assets/public/') >= 0) return;
    let st;
    try { st = fs.statSync(abs); } catch (e2) { return; }
    if (st.isDirectory()) {
      walk(abs, root, hits, symbol);
      return;
    }
    if (!EXT[path.extname(name).toLowerCase()]) return;
    let text = '';
    try { text = fs.readFileSync(abs, 'utf8'); } catch (e3) { return; }
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    const lines = text.split(/\r?\n/);
    const boundary = symbol.indexOf('.') >= 0 ? '(?:^|[^\\w])' : '(?:^|[^\\w.])';
    const callRe = new RegExp(boundary + escapeRe(symbol) + '\\s*\\(');
    const tail = symbol.split('.').pop();
    const defRe = new RegExp('function\\s+' + escapeRe(tail) + '\\s*\\(');
    lines.forEach(function (line, i) {
      if (defRe.test(line)) return;
      if (callRe.test(line)) hits.push(rel + ':' + (i + 1));
    });
    if (symbol.indexOf('.') < 0) return;
    const parts = symbol.split('.');
    const methodName = parts.pop();
    const objectName = parts.join('.');
    aliasCallLines(lines, objectName, methodName, abs).forEach(function (i) {
      const site = rel + ':' + (i + 1);
      if (hits.indexOf(site) < 0) hits.push(site);
    });
  });
}

function callerSites(root, symbol) {
  const hits = [];
  const base = root || ROOT;
  ROOTS.forEach(function (r) {
    walk(path.join(base, r), base, hits, symbol);
  });
  return hits;
}

function checkCallersOpened(md, fails, root) {
  if (!needsCallersOpened(planDocVer(md))) return;
  const src = String(md || '');
  if (!/穷扫：/.test(src)) return;
  const symbols = symbolsOf(src);
  if (!symbols.length) {
    fails.push('穷扫须写穷扫符号：`函数名`，自查要打开这个函数的每一个调用方（规范 §4.2-513）');
    return;
  }
  symbols.forEach(function (symbol) {
    const sites = callerSites(root || ROOT, symbol);
    if (sites.length > CAP) {
      fails.push('穷扫符号过宽：' + symbol + ' 有 ' + sites.length + ' 处调用。写更长的被调名再打开（规范 §4.2-513）');
      return;
    }
    const missing = sites.filter(function (site) { return src.indexOf(site) < 0; });
    if (!missing.length) return;
    fails.push('调用方未打开：' + symbol + ' 还有 ' + missing.slice(0, 8).join('、') + '（规范 §4.2-513）');
  });
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const sites = callerSites(ROOT, 'isPrefetch');
  pass('isPrefetch 有调用且未过宽', sites.length >= 1 && sites.length <= CAP);
  const cited = '文档版本：2026-10-21l\n穷扫：\n穷扫符号：`isPrefetch`\n' + sites.join('\n');
  const full = [];
  checkCallersOpened(cited, full, ROOT);
  pass('列全调用方不红', full.length === 0);
  const bare = [];
  checkCallersOpened('文档版本：2026-10-21l\n穷扫：\n穷扫符号：`isPrefetch`\n', bare, ROOT);
  pass('没列调用方会红', bare.some(function (f) {
    return f.indexOf('调用方未打开') >= 0 && f.indexOf(sites[0]) >= 0;
  }));
  const old = [];
  checkCallersOpened('文档版本：2026-10-21k\n穷扫：\n', old, ROOT);
  pass('21k 不追', old.length === 0);
  const nosym = [];
  checkCallersOpened('文档版本：2026-10-21l\n穷扫：已写\n', nosym, ROOT);
  pass('21l 穷扫无符号会红', nosym.some(function (f) { return f.indexOf('穷扫符号') >= 0; }));
  const named = callerSites(ROOT, 'SdyPrefetchReady.start');
  pass('写全名的切曲调用能被看见', named.some(function (s) { return s.indexOf('content/js/tenonrailLoadCut.js:') === 0; }));
  pass('本地变量接过去的调用能被看见', named.some(function (s) { return s.indexOf('content/js/tenonrailHomeIdleAhead.js:') === 0; }));
  pass('抽出方法再调用能被看见', named.some(function (s) { return s.indexOf('content/js/tenonrailMissWait.js:') === 0; }));
  const hopped = aliasCallLines([
    'function go(ready) {',
    '  ready.start(item);',
    '}',
    'go(global.SdyPrefetchReady);',
    'Ready = global.SdyPrefetchReady;',
    'Ready.start(item);',
    'const { start: run } = global.SdyPrefetchReady;',
    'run(item);'
  ], 'SdyPrefetchReady', 'start');
  pass('不带 var、解构、参数这三跳能被看见', hopped.indexOf(1) >= 0 && hopped.indexOf(5) >= 0 && hopped.indexOf(7) >= 0);
  const placed = aliasCallLines([
    'ready.start(no);',
    'function go2(ctx, ready) {',
    '  ready.start(item);',
    '}',
    'go2(null, SdyPrefetchReady);',
    'SdyPrefetchReady.start = function () {};',
    'this.start(item);',
    "SdyPrefetchReady['start'](item);"
  ], 'SdyPrefetchReady', 'start');
  pass('参数按位置只看函数体', placed.indexOf(0) < 0 && placed.indexOf(2) >= 0);
  pass('this 和方括号调用能被看见', placed.indexOf(6) >= 0 && placed.indexOf(7) >= 0);
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-call-'));
  fs.writeFileSync(path.join(tmp, 'mod.cjs'), 'const SdyPrefetchReady = {};\nexports.start = function () {};\n');
  const useAbs = path.join(tmp, 'use.cjs');
  fs.writeFileSync(useAbs, "var Ready = require('./mod.cjs');\nReady.start(item);\nvar { start: run } = require('./mod.cjs');\nrun(item);\n");
  const required = aliasCallLines(fs.readFileSync(useAbs, 'utf8').split(/\n/), 'SdyPrefetchReady', 'start', useAbs);
  pass('别的文件 require 后再调用能被看见', required.indexOf(1) >= 0 && required.indexOf(3) >= 0);
  const forwarded = aliasCallLines([
    'function other(x) {',
    '  x.start(item);',
    '}',
    'function go(ready) {',
    '  other(ready);',
    '}',
    'go(global.SdyPrefetchReady);',
    'ready.start(no);',
    "var key = 'start';",
    'SdyPrefetchReady[key](item);',
    'SdyPrefetchReady?.start(item);'
  ], 'SdyPrefetchReady', 'start');
  pass('参数再传给下一个函数也能看见', forwarded.indexOf(1) >= 0 && forwarded.indexOf(7) < 0);
  pass('变量方括号和可选调用能被看见', forwarded.indexOf(9) >= 0 && forwarded.indexOf(10) >= 0);
  fs.writeFileSync(path.join(tmp, 'barrel.cjs'), "module.exports = require('./mod.cjs');\n");
  const bareAbs = path.join(tmp, 'bare.cjs');
  fs.writeFileSync(bareAbs, "Ready = require('./barrel.cjs');\nReady.start(item);\nimport Kit from './mod.cjs';\nKit.start(item);\n");
  const bareLines = fs.readFileSync(bareAbs, 'utf8').split(/\n/);
  const bareHits = aliasCallLines(bareLines, 'SdyPrefetchReady', 'start', bareAbs);
  pass('不写 var、转出和 import 后再调用能被看见', bareHits.indexOf(1) >= 0 && bareHits.indexOf(3) >= 0);
  aliasMapCache = { Ready: 'SdyPrefetchReady' };
  const crossed = aliasCallLines(['Ready.start(item);'], 'SdyPrefetchReady', 'start');
  pass('global 别名跨文件后再调用能被看见', crossed.indexOf(0) >= 0);
  aliasMapCache = null;
  return { ok: ok, lines: lines };
}

module.exports = {
  needsCallersOpened: needsCallersOpened,
  symbolsOf: symbolsOf,
  callerSites: callerSites,
  aliasCallLines: aliasCallLines,
  braceEnd: braceEnd,
  checkCallersOpened: checkCallersOpened,
  selfCheck: selfCheck
};

if (require.main === module) {
  const r = selfCheck();
  r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
  process.exit(r.ok ? 0 : 1);
}
