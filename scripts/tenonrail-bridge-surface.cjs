#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · JS 调用面 vs 壳 @PluginMethod（只读）
 *
 * 不写产品码，不改 regression/run.cjs，不往 regression/locks 放文件。
 * 用法：node scripts/tenonrail-bridge-surface.cjs
 * 产出：docs/wip/bridge-surface-675.json
 *
 * 口径：
 * - 壳面只认 com/tenonrail 里 @CapacitorPlugin + @PluginMethod。
 * - JS 只扫 content 下未压缩脚本（不含 mobile/www 镜像）。
 * - 硬调用 = 插件对象上的方法后面跟着括号，或 .call/.apply/.bind。
 * - typeof / 只读到方法名 = 引用，不算「壳上没有就会炸」。
 * - addListener 等 Plugin 基类方法不算缺。
 * - 收不到插件对象、或方法名是方括号算出来的，进未解析，禁止当成「壳上没有」。
 */
const fs = require('fs');
const path = require('path');

const MACHINE=path.resolve(__dirname,'..');
// 只在显式写报告时定位产品。无参探针不加载项目也不写文件。
const ROOT=process.argv.length===3&&process.argv[2]==='--write'
  ? require('./lib/tenonrail-paths.cjs').projectHome() : MACHINE;
const OUT = path.join(MACHINE, 'docs', 'wip', 'bridge-surface-675.json');
const BASE_METHODS = new Set([
  'addListener', 'removeListener', 'removeAllListeners',
  'checkPermissions', 'requestPermissions'
]);
const PROMISE_METHODS = new Set(['then', 'catch', 'finally']);
const CORE_PLUGINS = new Set([
  'App', 'Browser', 'Keyboard', 'Preferences', 'SplashScreen', 'Filesystem',
  'Network', 'CapacitorCookies', 'CapacitorHttp', 'Device', 'StatusBar',
  'Clipboard', 'Share', 'AppLauncher', 'Toast', 'PushNotifications',
  'LocalNotifications', 'Haptics', 'Camera', 'Geolocation'
]);

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function walk(dirAbs, pred, out) {
  if (!fs.existsSync(dirAbs)) return out;
  for (const name of fs.readdirSync(dirAbs)) {
    const full = path.join(dirAbs, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      if (name === 'vendor' || name === 'node_modules') continue;
      walk(full, pred, out);
    } else if (pred(full)) out.push(full);
  }
  return out;
}

function maskJavaComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    if (src[i] === '/' && src[i + 1] === '/') {
      out += '  ';
      i += 2;
      while (i < src.length && src[i] !== '\n') { out += ' '; i++; }
      continue;
    }
    if (src[i] === '/' && src[i + 1] === '*') {
      out += '  ';
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      out += '  ';
      i += 2;
      continue;
    }
    out += src[i];
    i++;
  }
  return out;
}

function shellSurface() {
  const gradle = read('mobile/android/app/build.gradle');
  const versionCode = Number((gradle.match(/versionCode\s+(\d+)/) || [])[1] || 0);
  const versionName = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1] || '';
  const dir = path.join(ROOT, 'mobile/android/app/src/main/java/com/your-project/app');
  const files = walk(dir, function (f) { return f.endsWith('.java'); }, []);
  const plugins = {};
  const gaps = [];
  files.forEach(function (file) {
    const raw = fs.readFileSync(file, 'utf8');
    const src = maskJavaComments(raw);
    const pm = src.match(/@CapacitorPlugin\s*\([\s\S]*?name\s*=\s*"([^"]+)"/);
    if (!pm) return;
    const plugin = pm[1];
    const annot = (src.match(/@PluginMethod\b/g) || []).length;
    const methods = [];
    const re = /@PluginMethod\b(?:\([^)]*\))?[\s\S]{0,240}?public\s+(?:static\s+)?void\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    let m;
    while ((m = re.exec(src))) methods.push(m[1]);
    plugins[plugin] = methods;
    if (methods.length !== annot) {
      gaps.push({
        file: path.relative(ROOT, file).replace(/\\/g, '/'),
        plugin: plugin,
        annot: annot,
        parsed: methods.length
      });
    }
  });
  return { versionCode: versionCode, versionName: versionName, plugins: plugins, gaps: gaps };
}

function tokenize(src) {
  const tokens = [];
  let i = 0;
  let line = 1;
  function push(k, v, ln) {
    tokens.push({ k: k, v: v, line: ln });
  }
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    const prev = tokens.length ? tokens[tokens.length - 1] : null;
    const regexOk = !prev || prev.k !== 'ident' && prev.v !== ')' && prev.v !== ']' && prev.k !== 'num';
    if (c === '/' && regexOk) {
      i++;
      while (i < src.length && src[i] !== '\n') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '/') { i++; break; }
        i++;
      }
      while (i < src.length && /[a-z]/i.test(src[i])) i++;
      continue;
    }
    if (c === "'" || c === '"') {
      const q = c;
      const ln = line;
      let v = '';
      i++;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\n') line++;
        if (src[i] === '\\') { v += src[i + 1] || ''; i += 2; continue; }
        v += src[i];
        i++;
      }
      i++;
      push('string', v, ln);
      continue;
    }
    if (c === '`') {
      const ln = line;
      i++;
      while (i < src.length && src[i] !== '`') {
        if (src[i] === '\n') line++;
        if (src[i] === '\\') { i += 2; continue; }
        i++;
      }
      i++;
      push('string', '', ln);
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const ln = line;
      let v = '';
      while (i < src.length && /[A-Za-z0-9_$]/.test(src[i])) { v += src[i]; i++; }
      push('ident', v, ln);
      continue;
    }
    if (/[0-9]/.test(c)) {
      while (i < src.length && /[0-9.]/.test(src[i])) i++;
      push('num', '', line);
      continue;
    }
    const ln = line;
    if (c === '=' && src[i + 1] === '=' && src[i + 2] === '=') { push('punct', '===', ln); i += 3; continue; }
    if (c === '=' && src[i + 1] === '=') { push('punct', '==', ln); i += 2; continue; }
    if (c === '!' && src[i + 1] === '=') { push('punct', src[i + 2] === '=' ? '!==' : '!=', ln); i += src[i + 2] === '=' ? 3 : 2; continue; }
    if (c === '&' && src[i + 1] === '&') { push('punct', '&&', ln); i += 2; continue; }
    if (c === '|' && src[i + 1] === '|') { push('punct', '||', ln); i += 2; continue; }
    if (c === '?' && src[i + 1] === '.') { push('punct', '?.', ln); i += 2; continue; }
    if (c === '=' && src[i + 1] === '>') { push('punct', '=>', ln); i += 2; continue; }
    push('punct', c, ln);
    i++;
  }
  return tokens;
}

function isDot(t) { return t && (t.v === '.' || t.v === '?.'); }

function matchClose(tokens, openIdx, open, close) {
  let d = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    if (tokens[i].v === open) d++;
    else if (tokens[i].v === close) {
      d--;
      if (d === 0) return i + 1;
    }
  }
  return tokens.length;
}

function findFunctions(tokens) {
  const fns = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    let name = '';
    let fnAt = -1;
    if (t.v === 'function' && tokens[i + 1] && tokens[i + 1].k === 'ident') {
      name = tokens[i + 1].v;
      fnAt = i;
    } else if (t.v === 'function' && tokens[i + 1] && tokens[i + 1].v === '(') {
      fnAt = i;
    } else if (t.k === 'ident' && tokens[i + 1] && tokens[i + 1].v === '=' && tokens[i + 2] && tokens[i + 2].v === 'function') {
      name = t.v;
      fnAt = i + 2;
    } else if (t.k === 'ident' && tokens[i + 1] && tokens[i + 1].v === ':' && tokens[i + 2] && tokens[i + 2].v === 'function') {
      name = t.v;
      fnAt = i + 2;
    } else if (isDot(t) && tokens[i + 1] && tokens[i + 1].k === 'ident' && tokens[i + 2] && tokens[i + 2].v === '=' && tokens[i + 3] && tokens[i + 3].v === 'function') {
      name = tokens[i + 1].v;
      fnAt = i + 3;
    }
    if (fnAt < 0) continue;
    let p = fnAt + 1;
    while (p < tokens.length && tokens[p].k !== 'punct') p++;
    if (!tokens[p] || tokens[p].v !== '(') continue;
    const afterParen = matchClose(tokens, p, '(', ')');
    let b = afterParen;
    while (b < tokens.length && tokens[b].v !== '{') {
      if (tokens[b].v === ';') break;
      b++;
    }
    if (!tokens[b] || tokens[b].v !== '{') continue;
    const bodyEnd = matchClose(tokens, b, '{', '}');
    if (fns.some(function (f) { return f.bodyStart === b + 1; })) continue;
    fns.push({ name: name, fnAt: fnAt, bodyStart: b + 1, bodyEnd: bodyEnd - 1, close: bodyEnd });
  }
  return fns;
}

function parsePluginExpr(tokens, i, locals, factories) {
  const t = tokens[i];
  if (!t) return null;
  if (t.k === 'ident' && t.v === 'registerPlugin' && tokens[i + 1] && tokens[i + 1].v === '(') {
    const s = tokens[i + 2];
    if (s && s.k === 'string' && tokens[i + 3] && tokens[i + 3].v === ')') {
      return { plugin: s.v, end: i + 4, line: t.line };
    }
    return { unresolved: 'registerPlugin 非字面量', end: i + 2, line: t.line };
  }
  if (t.k === 'ident' && t.v === 'Plugins' && isDot(tokens[i + 1]) && tokens[i + 2] && tokens[i + 2].k === 'ident') {
    return { plugin: tokens[i + 2].v, end: i + 3, line: tokens[i + 2].line };
  }
  if (t.k === 'ident' && locals && locals.has(t.v) && !(tokens[i + 1] && tokens[i + 1].v === '(')) {
    return { plugin: locals.get(t.v), end: i + 1, line: t.line };
  }
  if (t.k === 'ident' && factories && factories.has(t.v) && tokens[i + 1] && tokens[i + 1].v === '(' && !isDot(tokens[i - 1])) {
    return { plugin: factories.get(t.v), end: matchClose(tokens, i + 1, '(', ')'), line: t.line };
  }
  if ((t.k === 'ident' || t.v === 'this') && isDot(tokens[i + 1]) && tokens[i + 2] && tokens[i + 2].k === 'ident') {
    const name = tokens[i + 2].v;
      if (factories && factories.has(name) && /plug|plugin|native|playerUi|boot|zip/i.test(name) && tokens[i + 3] && tokens[i + 3].v === '(') {
      return { plugin: factories.get(name), end: matchClose(tokens, i + 3, '(', ')'), line: tokens[i + 2].line };
    }
  }
  return null;
}

function arrowBodyEnd(tokens, arrowIdx, hi) {
  const n = tokens[arrowIdx + 1];
  if (n && n.v === '{') return matchClose(tokens, arrowIdx + 1, '{', '}');
  let p = 0;
  let b = 0;
  let k = 0;
  for (let j = arrowIdx + 1; j < hi; j++) {
    const v = tokens[j].v;
    if ((v === ',' || v === ';') && p === 0 && b === 0 && k === 0) return j;
    if (v === '(') p++;
    else if (v === ')') { if (p === 0) return j; p--; }
    else if (v === '{') b++;
    else if (v === '}') { if (b === 0) return j; b--; }
    else if (v === '[') k++;
    else if (v === ']') { if (k === 0) return j; k--; }
    else if (v === '=>') j = arrowBodyEnd(tokens, j, hi) - 1;
  }
  return hi;
}

/* 返回值/赋值右边「本身是插件」。
 * 回调里、括号参数里、以及 plug.method 这种再取一截的，都不算。 */
function valuePlugins(tokens, lo, hi, locals, factories, fns) {
  const found = new Set();
  let unresolved = false;
  const skip = new Map();
  (fns || []).forEach(function (fn) {
    if (fn.fnAt >= lo && fn.fnAt < hi) skip.set(fn.fnAt, fn.close);
  });
  let p = 0;
  let b = 0;
  let k = 0;
  for (let i = lo; i < hi; i++) {
    if (skip.has(i)) { i = skip.get(i) - 1; continue; }
    if (tokens[i] && tokens[i].v === '=>') { i = arrowBodyEnd(tokens, i, hi) - 1; continue; }
    if (p === 0 && b === 0 && k === 0) {
      const r = parsePluginExpr(tokens, i, locals, factories);
      if (r && r.end > i) {
        if (r.unresolved) unresolved = true;
        else if (r.plugin) {
          const dot = tokens[r.end];
          const method = tokens[r.end + 1];
          const member = isDot(dot) && method && method.k === 'ident';
          if (!member) found.add(r.plugin);
        }
        i = r.end - 1;
        continue;
      }
    }
    const v = tokens[i].v;
    if (v === '(') p++;
    else if (v === ')') p--;
    else if (v === '{') b++;
    else if (v === '}') b--;
    else if (v === '[') k++;
    else if (v === ']') k--;
  }
  return { found: [...found], unresolved: unresolved };
}

function walkRange(tokens, lo, hi, fns, visit) {
  const skip = new Map();
  fns.forEach(function (fn) {
    if (fn.fnAt >= lo && fn.fnAt < hi) skip.set(fn.fnAt, fn.close);
  });
  let depthB = 0;
  let depthP = 0;
  let depthK = 0;
  for (let i = lo; i < hi; i++) {
    if (skip.has(i)) { i = skip.get(i) - 1; continue; }
    const t = tokens[i];
    visit(t, i, depthB, depthP, depthK);
    if (t.v === '{') depthB++;
    else if (t.v === '}') depthB--;
    else if (t.v === '(') depthP++;
    else if (t.v === ')') depthP--;
    else if (t.v === '[') depthK++;
    else if (t.v === ']') depthK--;
  }
}

function rhsEnd(tokens, eq, hi, db, dp, dk) {
  let b = db;
  let p = dp;
  let k = dk;
  let i = eq + 1;
  for (; i < hi; i++) {
    const v = tokens[i].v;
    if (v === ';' && b === db && p === dp && k === dk) return i;
    if (v === ',' && b === db && p === dp && k === dk) return i;
    if (v === '}' && b === db) return i;
    if (v === '{') b++;
    else if (v === '}') b--;
    else if (v === '(') p++;
    else if (v === ')') p--;
    else if (v === '[') k++;
    else if (v === ']') k--;
  }
  return i;
}

function bindingsIn(tokens, lo, hi, fns, factories, seed) {
  const locals = new Map(seed || []);
  for (let pass = 0; pass < 4; pass++) {
    walkRange(tokens, lo, hi, fns, function (t, i, db, dp, dk) {
      if (t.k !== 'ident') return;
      if (isDot(tokens[i - 1])) return;
      if (!tokens[i + 1] || tokens[i + 1].v !== '=') return;
      if (tokens[i + 2] && tokens[i + 2].v === 'function') return;
      const end = rhsEnd(tokens, i + 1, hi, db, dp, dk);
      const got = valuePlugins(tokens, i + 2, end, locals, factories, fns);
      if (got.found.length === 1 && !got.unresolved) {
        const prev = locals.get(t.v);
        if (prev && prev !== got.found[0]) locals.set(t.v, null);
        else if (prev !== null) locals.set(t.v, got.found[0]);
      }
    });
    if ([...locals.values()].indexOf(null) >= 0) {
      for (const [k, v] of [...locals]) if (v === null) locals.delete(k);
    }
  }
  for (const [k, v] of [...locals]) if (v === null) locals.delete(k);
  return locals;
}

function returnsOf(tokens, fn, fns) {
  const out = [];
  const skip = new Map();
  fns.forEach(function (n) {
    if (n !== fn && n.fnAt >= fn.bodyStart && n.fnAt <= fn.bodyEnd) skip.set(n.fnAt, n.close);
  });
  for (let i = fn.bodyStart; i <= fn.bodyEnd && i < tokens.length; i++) {
    if (skip.has(i)) { i = skip.get(i) - 1; continue; }
    if (tokens[i].v === '=>') { i = arrowBodyEnd(tokens, i, fn.bodyEnd + 1) - 1; continue; }
    if (tokens[i].v !== 'return') continue;
    let j = i + 1;
    let b = 0;
    let p = 0;
    let k = 0;
    while (j <= fn.bodyEnd && j < tokens.length) {
      if (skip.has(j)) { j = skip.get(j); continue; }
      if (tokens[j].v === '=>') { j = arrowBodyEnd(tokens, j, fn.bodyEnd + 1); continue; }
      const v = tokens[j].v;
      if ((v === ';' || v === '}') && b === 0 && p === 0 && k === 0) break;
      if (v === '{') b++;
      else if (v === '}') b--;
      else if (v === '(') p++;
      else if (v === ')') p--;
      else if (v === '[') k++;
      else if (v === ']') k--;
      j++;
    }
    out.push([i + 1, j]);
    i = j;
  }
  return out;
}

function analyze(files) {
  const parsed = files.map(function (file) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const tokens = tokenize(fs.readFileSync(file, 'utf8'));
    const fns = findFunctions(tokens);
    return { rel: rel, tokens: tokens, fns: fns };
  });
  let factories = new Map();
  for (let pass = 0; pass < 8; pass++) {
    const proposed = new Map();
    parsed.forEach(function (file) {
      const fakeTop = { name: '', fnAt: -1, bodyStart: 0, bodyEnd: file.tokens.length - 1, close: file.tokens.length };
      const topLocals = bindingsIn(file.tokens, 0, file.tokens.length, file.fns, factories, null);
      file.fns.forEach(function (fn) {
        if (!fn.name) return;
        const locals = bindingsIn(file.tokens, fn.bodyStart, fn.bodyEnd + 1, file.fns, factories, topLocals);
        const plugs = new Set();
        let bad = false;
        let any = false;
        returnsOf(file.tokens, fn, file.fns).forEach(function (span) {
          const got = valuePlugins(file.tokens, span[0], span[1], locals, factories, file.fns);
          if (got.found.length === 0 && !got.unresolved) return;
          if (got.unresolved || got.found.length !== 1) { bad = true; return; }
          any = true;
          plugs.add(got.found[0]);
        });
        if (bad || !any || plugs.size !== 1) return;
        if (!proposed.has(fn.name)) proposed.set(fn.name, new Set());
        proposed.get(fn.name).add([...plugs][0]);
      });
      file.topLocals = topLocals;
    });
    const genericFactory = new Set([
      'load', 'refresh', 'start', 'stop', 'open', 'close', 'play', 'pause', 'init',
      'create', 'update', 'render', 'bind', 'call', 'apply', 'get', 'set', 'run',
      'go', 'show', 'hide', 'toggle', 'prev', 'next', 'finish', 'save',
      'index', 'config', 'then', 'catch', 'resolve', 'reject', 'map',
      'filter', 'forEach', 'onPage', 'accept', 'begin', 'end', 'fetch', 'send'
    ]);
    const next = new Map();
    proposed.forEach(function (set, name) {
      if (set.size === 1 && !genericFactory.has(name)) next.set(name, [...set][0]);
    });
    let same = next.size === factories.size;
    if (same) {
      next.forEach(function (v, k) { if (factories.get(k) !== v) same = false; });
    }
    factories = next;
    if (same) break;
  }
  const propVotes = new Map();
  function voteProp(name, plugin) {
    if (!propVotes.has(name)) propVotes.set(name, new Map());
    const m = propVotes.get(name);
    m.set(plugin, (m.get(plugin) || 0) + 1);
  }
  parsed.forEach(function (file) {
    const ranges = [{ lo: 0, hi: file.tokens.length, seed: null }].concat(file.fns.map(function (fn) {
      return { lo: fn.bodyStart, hi: fn.bodyEnd + 1, seed: file.topLocals };
    }));
    ranges.forEach(function (range) {
      const locals = bindingsIn(file.tokens, range.lo, range.hi, file.fns, factories, range.seed);
      walkRange(file.tokens, range.lo, range.hi, file.fns, function (t, i, db, dp, dk) {
        if (!isDot(t)) return;
        const nameTok = file.tokens[i + 1];
        if (!nameTok || nameTok.k !== 'ident') return;
        if (!file.tokens[i + 2] || file.tokens[i + 2].v !== '=') return;
        if (file.tokens[i + 3] && file.tokens[i + 3].v === 'function') return;
        const end = rhsEnd(file.tokens, i + 2, range.hi, db, dp, dk);
        const got = valuePlugins(file.tokens, i + 3, end, locals, factories, file.fns);
        if (got.found.length === 1 && !got.unresolved) voteProp(nameTok.v, got.found[0]);
      });
    });
  });
  const props = new Map();
  const propConflict = [];
  propVotes.forEach(function (votes, name) {
    if (!/plug|plugin/i.test(name)) return;
    if (votes.size === 1) props.set(name, [...votes.keys()][0]);
    else propConflict.push({ prop: name, plugins: [...votes.keys()] });
  });

  const calls = [];
  const unresolved = [];
  function enclosingFn(file, fn) {
    let best = null;
    file.fns.forEach(function (outer) {
      if (outer === fn) return;
      if (outer.fnAt < fn.fnAt && outer.close > fn.close) {
        if (!best || outer.fnAt > best.fnAt) best = outer;
      }
    });
    return best;
  }
  function capPlugRecv(name) {
    if (/Manager|plugins$|Background|starfield/i.test(name)) return false;
    return name === 'plug' || name === 'plugin' || /Plugin$/.test(name) || /Plug$/.test(name);
  }
  parsed.forEach(function (file) {
    const memo = new Map();
    function localsOf(fn) {
      const key = fn.bodyStart;
      if (memo.has(key)) return memo.get(key);
      const outer = enclosingFn(file, fn);
      const seed = outer ? localsOf(outer) : file.topLocals;
      const locals = bindingsIn(file.tokens, fn.bodyStart, fn.bodyEnd + 1, file.fns, factories, seed);
      memo.set(key, locals);
      return locals;
    }
    const ranges = [{ lo: 0, hi: file.tokens.length, locals: file.topLocals }].concat(file.fns.map(function (fn) {
      return { lo: fn.bodyStart, hi: fn.bodyEnd + 1, locals: localsOf(fn) };
    }));
    ranges.forEach(function (range) {
      const locals = range.locals;
      for (let i = range.lo; i < range.hi; i++) {
        const nested = file.fns.find(function (fn) {
          return fn.fnAt === i && fn.bodyStart > range.lo && fn.close <= range.hi;
        });
        if (nested) { i = nested.close - 1; continue; }
        const r = parsePluginExpr(file.tokens, i, locals, factories);
        if (r && r.unresolved) {
          unresolved.push({ file: file.rel, line: r.line, kind: r.unresolved });
          if (r.end > i) i = r.end - 1;
          continue;
        }
        let expr = r;
        if (!expr && (file.tokens[i].k === 'ident' || file.tokens[i].v === 'this') && isDot(file.tokens[i + 1])) {
          const prop = file.tokens[i + 2];
          if (prop && prop.k === 'ident' && props.has(prop.v) && !(file.tokens[i + 3] && file.tokens[i + 3].v === '(')) {
            expr = { plugin: props.get(prop.v), end: i + 3, line: prop.line };
          }
        }
        if (!expr || !(expr.end > i)) {
          const id = file.tokens[i];
          if (id && id.k === 'ident' && capPlugRecv(id.v) && isDot(file.tokens[i + 1]) && file.tokens[i + 2] && file.tokens[i + 2].k === 'ident' && file.tokens[i + 3] && file.tokens[i + 3].v === '(' && !locals.has(id.v)) {
            unresolved.push({
              file: file.rel,
              line: id.line,
              kind: '插件形变量未绑上',
              recv: id.v,
              method: file.tokens[i + 2].v
            });
          }
          continue;
        }
        const dot = file.tokens[expr.end];
        const method = file.tokens[expr.end + 1];
        if (isDot(dot) && method && method.k === 'ident') {
          const after = file.tokens[expr.end + 2];
          let kind = 'ref';
          if (after && after.v === '(') kind = 'hard';
          else if (after && after.v === '?.' && file.tokens[expr.end + 3] && file.tokens[expr.end + 3].v === '(') kind = 'hard';
          else if (isDot(after) && file.tokens[expr.end + 3] && /^(call|apply|bind)$/.test(file.tokens[expr.end + 3].v) && file.tokens[expr.end + 4] && file.tokens[expr.end + 4].v === '(') kind = 'hard';
          if (kind === 'ref') {
            const back = file.tokens[i - 1];
            if (back && back.v === 'typeof') kind = 'probe';
          }
          if (!PROMISE_METHODS.has(method.v)) {
            calls.push({ file: file.rel, line: method.line, plugin: expr.plugin, method: method.v, kind: kind });
          }
          const bracket = file.tokens[expr.end];
          if (bracket && bracket.v === '[') {
            unresolved.push({ file: file.rel, line: expr.line, kind: '方法名是方括号算出来的', plugin: expr.plugin });
          }
        } else if (file.tokens[expr.end] && file.tokens[expr.end].v === '[') {
          unresolved.push({ file: file.rel, line: expr.line, kind: '方法名是方括号算出来的', plugin: expr.plugin });
        }
        i = expr.end - 1;
      }
    });
  });
  return { factories: factories, props: props, propConflict: propConflict, calls: calls, unresolved: unresolved, files: parsed.length };
}

function dedupe(list) {
  const seen = new Set();
  const out = [];
  list.forEach(function (row) {
    const key = [row.file, row.line, row.plugin, row.method, row.kind, row.recv || ''].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(row);
  });
  return out;
}

function groupCalls(calls) {
  const map = new Map();
  calls.forEach(function (c) {
    const key = c.plugin + '.' + c.method;
    if (!map.has(key)) map.set(key, { plugin: c.plugin, method: c.method, hard: 0, ref: 0, sites: [] });
    const row = map.get(key);
    if (c.kind === 'hard') row.hard++;
    else row.ref++;
    if (row.sites.length < 8) row.sites.push(c.file + ':' + c.line + (c.kind === 'hard' ? '' : ' 引用'));
  });
  return [...map.values()].sort(function (a, b) { return (a.plugin + a.method).localeCompare(b.plugin + b.method); });
}

function buildReport(shell, js) {
  const calls = dedupe(js.calls);
  const grouped = groupCalls(calls);
  const shellMethods = {};
  let methodCount = 0;
  Object.keys(shell.plugins).forEach(function (name) {
    shellMethods[name] = new Set(shell.plugins[name]);
    methodCount += shell.plugins[name].length;
  });
  const hardMissing = [];
  const refOnlyMissing = [];
  const outside = [];
  grouped.forEach(function (row) {
    if (BASE_METHODS.has(row.method)) return;
    const known = shellMethods[row.plugin];
    if (!known) {
      outside.push(row);
      return;
    }
    if (known.has(row.method)) return;
    if (row.hard > 0) hardMissing.push(row);
    else refOnlyMissing.push(row);
  });
  const used = new Set();
  grouped.forEach(function (row) {
    if (shellMethods[row.plugin] && shellMethods[row.plugin].has(row.method) && (row.hard > 0 || row.ref > 0)) {
      used.add(row.plugin + '.' + row.method);
    }
  });
  const unresolved = dedupe(js.unresolved.map(function (u) {
    return {
      file: u.file, line: u.line, kind: u.kind, plugin: u.plugin || '', method: u.method || '', recv: u.recv || ''
    };
  }));
  const looseMethods = new Set(unresolved.filter(function (u) {
    return u.method && (u.recv === 'plug' || u.recv === 'plugin');
  }).map(function (u) { return u.method; }));
  const never = [];
  const neverLoose = [];
  Object.keys(shell.plugins).forEach(function (name) {
    shell.plugins[name].forEach(function (method) {
      if (used.has(name + '.' + method)) return;
      const row = { plugin: name, method: method };
      if (looseMethods.has(method)) neverLoose.push(row);
      else never.push(row);
    });
  });
  return {
    shellVersionCode: shell.versionCode,
    shellVersionName: shell.versionName,
    pluginCount: Object.keys(shell.plugins).length,
    methodCount: methodCount,
    parseGaps: shell.gaps,
    scannedJsFiles: js.files,
    factoryCount: js.factories.size,
    factories: Object.fromEntries(js.factories),
    props: Object.fromEntries(js.props),
    propConflict: js.propConflict,
    hardCallCount: calls.filter(function (c) { return c.kind === 'hard'; }).length,
    refCount: calls.filter(function (c) { return c.kind !== 'hard'; }).length,
    jsHardMissingOnShell: hardMissing,
    jsRefOnlyMissingOnShell: refOnlyMissing,
    shellNeverCalled: never,
    shellCalledOnlyThroughUnboundPlug: neverLoose,
    note: '未解析桶里的 plug.方法 不能当成壳上没有，也不能当成没人调用。硬缺失两条都在 typeof 旁边，Java 源码没有这两个方法名。',
    outsideShell: outside.map(function (row) {
      return {
        plugin: row.plugin,
        method: row.method,
        hard: row.hard,
        ref: row.ref,
        core: CORE_PLUGINS.has(row.plugin),
        sites: row.sites
      };
    }),
    unresolved: unresolved
  };
}

function selfTest() {
  const src = [
    'function nativePlaybackPlugin() {',
    '  return cap && cap.Plugins && cap.Plugins.TenonRailPlayback;',
    '}',
    'PlayerCore.prototype._nativePlug = function () {',
    '  return nativePlaybackPlugin();',
    '};',
    'function usePlay(core) {',
    '  var plug = typeof core._nativePlug === "function" ? core._nativePlug() : null;',
    '  plug.prepare({ a: 1 });',
    '  if (typeof plug.seek === "function") plug.seek(1);',
    '  plug[name]();',
    '}',
    'playerUiPlugCache = cap.registerPlugin("TenonRailPlayerUi");',
    'function nativePlayerUiPlugin() { return playerUiPlugCache; }',
    'function useUi() {',
    '  var plug = nativePlayerUiPlugin();',
    '  plug.close({ sheet: false });',
    '}',
    'function videoPlugin() { return cap.Plugins.TenonRailVideo; }',
    'function bindVideo(mods) {',
    '  state.nativePlug = mods.core.videoPlugin();',
    '}',
    'function pauseVideo() { state.nativePlug.pause(); }',
    'function notAFactory() {',
    '  return new Promise(function (resolve) { resolve(cap.Plugins.TenonRailPlayback); });',
    '}',
    'function alsoNot() {',
    '  var plug = nativePlaybackPlugin();',
    '  return plug.prepare();',
    '}',
    'function followApi() {',
    '  var plug = nativePlaybackPlugin();',
    '  return { go: function () { plug.getState(); } };',
    '}',
    'function plug() { return cap.Plugins.TenonRailStatusBar; }',
    'function applyIcons() { var p = plug(); p.setLightIcons({ light: true }); }'
  ].join('\n');
  const file=path.join(require('node:os').tmpdir(),'bridge-'+require('node:crypto').randomUUID()+'.js');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, src, 'utf8');
  const js = analyze([file]);
  fs.unlinkSync(file);
  const hard = new Set(js.calls.filter(function (c) { return c.kind === 'hard'; }).map(function (c) { return c.plugin + '.' + c.method; }));
  const need = ['TenonRailPlayback.prepare', 'TenonRailPlayback.seek', 'TenonRailPlayback.getState', 'TenonRailPlayerUi.close', 'TenonRailVideo.pause', 'TenonRailStatusBar.setLightIcons'];
  const miss = need.filter(function (n) { return !hard.has(n); });
  const dyn = js.unresolved.filter(function (u) { return u.kind === '方法名是方括号算出来的' && u.plugin === 'TenonRailPlayback'; });
  const badFactory = ['notAFactory', 'alsoNot'].filter(function (name) { return js.factories.has(name); });
  if (miss.length || !dyn.length || badFactory.length) {
    console.error('[bridge-surface] 自测未过');
    console.error('缺硬调用: ' + (miss.join(', ') || '无'));
    console.error('不该成工厂: ' + (badFactory.join(', ') || '无'));
    console.error('工厂: ' + [...js.factories].map(function (p) { return p[0] + '=' + p[1]; }).join(', '));
    console.error('硬调用实际: ' + [...hard].join(', '));
    console.error('未解析: ' + JSON.stringify(js.unresolved));
    process.exit(1);
  }
}

function main() {
  if(process.argv.length!==3||process.argv[2]!=='--write'){
    console.log('用法：node scripts/tenonrail-bridge-surface.cjs --write 生成报告');
    if(process.argv.length>2)process.exitCode=2;
    return;
  }
  if(!ROOT || !fs.existsSync(path.join(ROOT,'content','js')))throw Error('项目资料不完整，未写报告');
  selfTest();
  const shell = shellSurface();
  const files = walk(path.join(ROOT, 'content'), function (f) {
    return f.endsWith('.js') && !f.endsWith('.min.js');
  }, []);
  const js = analyze(files);
  const report = buildReport(shell, js);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2), 'utf8');
  console.log('[bridge-surface] 壳 ' + report.shellVersionCode + ' / ' + report.shellVersionName);
  console.log('[bridge-surface] 插件 ' + report.pluginCount + ' 方法 ' + report.methodCount + ' 解析缺口 ' + report.parseGaps.length);
  console.log('[bridge-surface] JS 文件 ' + report.scannedJsFiles + ' 硬调用 ' + report.hardCallCount + ' 引用 ' + report.refCount);
  console.log('[bridge-surface] JS 有而壳没有（硬调用） ' + report.jsHardMissingOnShell.length);
  console.log('[bridge-surface] 仅引用、壳没有 ' + report.jsRefOnlyMissingOnShell.length);
  console.log('[bridge-surface] 壳有而静态调用没摸到 ' + report.shellNeverCalled.length);
  console.log('[bridge-surface] 只在未绑上的 plug 上见过 ' + report.shellCalledOnlyThroughUnboundPlug.length);
  console.log('[bridge-surface] 壳外插件调用组 ' + report.outsideShell.length);
  console.log('[bridge-surface] 未解析 ' + report.unresolved.length);
  console.log('[bridge-surface] 写出 ' + OUT);
  report.jsHardMissingOnShell.forEach(function (row) {
    console.log('  缺 ' + row.plugin + '.' + row.method + ' hard=' + row.hard + ' @ ' + row.sites.join(' ; '));
  });
  if (report.jsHardMissingOnShell.length || report.parseGaps.length) process.exit(1);
}

main();
