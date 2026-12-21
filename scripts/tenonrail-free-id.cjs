/**
 * 改过的函数：没声明的名字、实参多于形参。不扫全仓。
 * node scripts/tenonrail-free-id.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const BUILTIN = {
  window: 1, global: 1, globalThis: 1, self: 1, document: 1, console: 1,
  Promise: 1, JSON: 1, Math: 1, Date: 1, Object: 1, Array: 1, String: 1,
  Number: 1, Boolean: 1, RegExp: 1, Error: 1, TypeError: 1, Map: 1, Set: 1,
  WeakMap: 1, Symbol: 1, Intl: 1, URL: 1, Blob: 1, FormData: 1, Headers: 1,
  AbortController: 1, TextDecoder: 1, TextEncoder: 1, fetch: 1, localStorage: 1,
  sessionStorage: 1, navigator: 1, location: 1, history: 1, performance: 1,
  parseInt: 1, parseFloat: 1, isNaN: 1, isFinite: 1, encodeURIComponent: 1,
  decodeURIComponent: 1, setTimeout: 1, clearTimeout: 1, setInterval: 1,
  clearInterval: 1, requestAnimationFrame: 1, cancelAnimationFrame: 1,
  queueMicrotask: 1, btoa: 1, atob: 1, crypto: 1, CustomEvent: 1,
  MutationObserver: 1, Image: 1, Audio: 1, Event: 1, alert: 1, confirm: 1,
  undefined: 1, NaN: 1, Infinity: 1, arguments: 1,
};

const KEYWORD = {
  function: 1, return: 1, if: 1, else: 1, for: 1, while: 1, do: 1, switch: 1,
  case: 1, break: 1, continue: 1, var: 1, let: 1, const: 1, new: 1, typeof: 1,
  instanceof: 1, void: 1, delete: 1, in: 1, of: 1, this: 1, true: 1, false: 1,
  null: 1, try: 1, catch: 1, finally: 1, throw: 1, with: 1, default: 1,
  class: 1, extends: 1, super: 1, import: 1, export: 1, from: 1, yield: 1,
  await: 1, async: 1, static: 1, get: 1, set: 1, debugger: 1,
};

function allowed(name) {
  if (BUILTIN[name]) return true;
  if (/^(Sdy|TenonRail)/.test(name)) return true;
  return false;
}

function mask(src) {
  let out = '';
  let i = 0;
  const s = String(src);
  while (i < s.length) {
    const c = s[i];
    const n = s[i + 1];
    if (c === '/' && n === '/') {
      while (i < s.length && s[i] !== '\n') { out += ' '; i++; }
      continue;
    }
    if (c === '/' && n === '*') {
      out += '  ';
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) {
        out += s[i] === '\n' ? '\n' : ' ';
        i++;
      }
      out += '  ';
      i += 2;
      continue;
    }
    if (c === '\'' || c === '"' || c === '`') {
      const q = c;
      out += ' ';
      i++;
      while (i < s.length) {
        if (s[i] === '\\') { out += '  '; i += 2; continue; }
        if (q === '`' && s[i] === '$' && s[i + 1] === '{') break;
        if (s[i] === q) { out += ' '; i++; break; }
        out += s[i] === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }
    if (c === '/') {
      const prev = out.trimEnd().slice(-8);
      const last = prev[prev.length - 1] || '';
      if ('=,([!;|&?:{'.indexOf(last) >= 0 || /(?:return|typeof|case|in|of)$/.test(prev)) {
        out += ' ';
        i++;
        while (i < s.length) {
          if (s[i] === '\\') { out += '  '; i += 2; continue; }
          if (s[i] === '[') {
            out += ' ';
            i++;
            while (i < s.length && s[i] !== ']') {
              if (s[i] === '\\') { out += '  '; i += 2; continue; }
              out += s[i] === '\n' ? '\n' : ' ';
              i++;
            }
            out += ' ';
            i++;
            continue;
          }
          if (s[i] === '/') { out += ' '; i++; break; }
          out += s[i] === '\n' ? '\n' : ' ';
          i++;
        }
        while (i < s.length && /[a-z]/i.test(s[i])) { out += ' '; i++; }
        continue;
      }
    }
    if (c >= '0' && c <= '9' && !/[A-Za-z0-9_$]/.test(s[i - 1] || '')) {
      /* 数字字面量不是标识符：0x811c9dc5 曾被切成 x811c9dc5 误报未声明。
         前一字符是标识符字符时说明这是 fnv1a 这类名字里的数字，不能切。 */
      let j = i;
      if (c === '0' && (s[i + 1] === 'x' || s[i + 1] === 'X')) {
        j = i + 2;
        while (j < s.length && /[0-9a-fA-F_]/.test(s[j])) j++;
      } else {
        while (j < s.length && /[0-9._]/.test(s[j])) j++;
        if (s[j] === 'e' || s[j] === 'E') {
          j++;
          if (s[j] === '+' || s[j] === '-') j++;
          while (j < s.length && /[0-9_]/.test(s[j])) j++;
        }
      }
      while (i < j) { out += ' '; i++; }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function lineStarts(src) {
  const a = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') a.push(i + 1);
  return a;
}

function lineAt(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function matchingParen(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function matchingBrace(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function functionsIn(src) {
  const list = [];
  const re = /function\s*([A-Za-z_$][\w$]*)?\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    const openParen = m.index + m[0].length - 1;
    const closeParen = matchingParen(src, openParen);
    if (closeParen < 0) continue;
    let brace = closeParen + 1;
    while (brace < src.length && src[brace] !== '{') brace++;
    if (src[brace] !== '{') continue;
    const end = matchingBrace(src, brace);
    if (end < 0) continue;
    const params = src.slice(openParen + 1, closeParen).split(',').map(function (p) {
      return p.replace(/\/\*.*?\*\//g, '').trim().replace(/^\.\.\./, '').split('=')[0].trim();
    }).filter(function (p) { return /^[A-Za-z_$][\w$]*$/.test(p); });
    list.push({ name: m[1] || '', start: m.index, end: end, params: params, bodyStart: brace });
  }
  const arrow = /(?:async\s+)?(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s*=>\s*\{/g;
  while ((m = arrow.exec(src))) {
    const brace = src.indexOf('{', m.index + m[0].length - 1);
    if (brace < 0 || src[brace] !== '{') continue;
    const end = matchingBrace(src, brace);
    if (end < 0) continue;
    const paramStr = m[1] != null ? m[1] : (m[2] || '');
    const params = paramStr.split(',').map(function (p) {
      return p.replace(/\/\*.*?\*\//g, '').trim().replace(/^\.\.\./, '').split('=')[0].trim();
    }).filter(function (p) { return /^[A-Za-z_$][\w$]*$/.test(p); });
    list.push({ name: '', start: m.index, end: end, params: params, bodyStart: brace });
  }
  return list;
}

function binds(src, fn) {
  const set = {};
  fn.params.forEach(function (p) { set[p] = 1; });
  const body = src.slice(fn.bodyStart, fn.end);
  const decl = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)/g;
  let m;
  while ((m = decl.exec(body))) set[m[1]] = 1;
  const sub = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  while ((m = sub.exec(body))) set[m[1]] = 1;
  const cat = /\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g;
  while ((m = cat.exec(body))) set[m[1]] = 1;
  return set;
}

function scanSource(raw, lineSet) {
  const src = mask(raw);
  const starts = lineStarts(raw);
  const fns = functionsIn(src);
  const hoist = {};
  fns.forEach(function (f) { if (f.name) hoist[f.name] = 1; });
  const frees = [];
  const arity = [];
  const idRe = /[A-Za-z_$][\w$]*/g;
  let m;
  while ((m = idRe.exec(src))) {
    const line = lineAt(starts, m.index);
    if (lineSet && !lineSet[line]) continue;
    const name = m[0];
    if (KEYWORD[name]) continue;
    if (name === '$') continue;
    const prev = src[m.index - 1];
    if (prev === '.') continue;
    const next = src.slice(m.index + name.length).match(/^\s*([:(])/);
    if (next && next[1] === ':') continue;
    let fn = null;
    for (let i = 0; i < fns.length; i++) {
      if (m.index >= fns[i].start && m.index <= fns[i].end) {
        if (!fn || fns[i].start >= fn.start) fn = fns[i];
      }
    }
    if (!fn && !(next && next[1] === '(')) continue;
    if (next && next[1] === '(' && prev !== '.') {
      const decl = fns.filter(function (f) { return f.name === name; })[0];
      if (decl) {
        const open = src.indexOf('(', m.index + name.length);
        const close = matchingParen(src, open);
        if (close >= 0 && open > decl.end) {
          const args = src.slice(open + 1, close).trim();
          let count = 0;
          if (args) {
            let depth = 0;
            count = 1;
            for (let i = 0; i < args.length; i++) {
              const ch = args[i];
              if (ch === '(' || ch === '{' || ch === '[') depth++;
              else if (ch === ')' || ch === '}' || ch === ']') depth--;
              else if (ch === ',' && depth === 0) count++;
            }
          }
          const rest = raw.slice(decl.start, decl.bodyStart).indexOf('...') >= 0;
          if (!rest && count > decl.params.length) {
            arity.push({ name: name, line: line, args: count, params: decl.params.length });
          }
        }
      }
    }
    if (!fn) continue;
    const bound = {};
    for (let i = 0; i < fns.length; i++) {
      if (m.index >= fns[i].start && m.index <= fns[i].end) {
        const b = binds(src, fns[i]);
        Object.keys(b).forEach(function (k) { bound[k] = 1; });
        if (fns[i].name) bound[fns[i].name] = 1;
      }
    }
    if (!bound[name] && !hoist[name] && !allowed(name)) frees.push({ name: name, line: line });
  }
  return { frees: frees, arity: arity };
}

function addedLines(diffText) {
  const set = {};
  let line = 0;
  String(diffText || '').split(/\n/).forEach(function (row) {
    if (row.indexOf('@@') === 0) {
      const m = / \+(\d+)/.exec(row);
      line = m ? Number(m[1]) : 0;
      return;
    }
    if (row.indexOf('\\') === 0) return;
    if (row.indexOf('+++') === 0 || row.indexOf('---') === 0) return;
    if (row.indexOf('+') === 0) {
      set[line] = 1;
      line++;
      return;
    }
    if (row.indexOf('-') === 0) return;
    line++;
  });
  return set;
}

function git(root, args) {
  const r = spawnSync('git', args, { encoding: 'utf8', cwd: root });
  return r.stdout || '';
}

function productJs(rel) {
  return /^((content|api|includes)\/).+\.(js|cjs)$/.test(rel)
    && rel.indexOf('node_modules/') < 0
    && !/vue-islands\/(?:about|settings)-island\.js$/.test(rel);
}

function walkJs(dir, out) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === 'vendor') return;
      walkJs(p, out);
      return;
    }
    if (ent.name === 'about-island.js' || ent.name === 'settings-island.js') return;
    if (/\.(js|cjs)$/.test(ent.name)) out.push(p);
  });
}

let declCache = null;
function declMap(root) {
  if (declCache) return declCache;
  const files = [];
  ['content', 'api', 'includes'].forEach(function (d) { walkJs(path.join(root, d), files); });
  const map = {};
  files.forEach(function (abs) {
    let src = '';
    try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
    functionsIn(mask(src)).forEach(function (fn) {
      if (!fn.name) return;
      const rest = src.slice(fn.start, fn.bodyStart).indexOf('...') >= 0;
      if (!map[fn.name]) map[fn.name] = [];
      map[fn.name].push({ params: fn.params.length, rest: rest });
    });
  });
  declCache = map;
  return map;
}

function crossArity(root, rel, raw, lineSet) {
  const src = mask(raw);
  const starts = lineStarts(raw);
  const local = {};
  functionsIn(src).forEach(function (fn) { if (fn.name) local[fn.name] = 1; });
  const map = declMap(root);
  const out = [];
  const idRe = /[A-Za-z_$][\w$]*/g;
  let m;
  while ((m = idRe.exec(src))) {
    const line = lineAt(starts, m.index);
    if (lineSet && !lineSet[line]) continue;
    const name = m[0];
    if (KEYWORD[name] || BUILTIN[name] || local[name]) continue;
    if (src[m.index - 1] === '.') continue;
    const next = src.slice(m.index + name.length).match(/^\s*\(/);
    if (!next) continue;
    const decls = map[name];
    if (!decls || decls.length !== 1 || decls[0].rest) continue;
    const open = src.indexOf('(', m.index + name.length);
    const close = matchingParen(src, open);
    if (close < 0) continue;
    const args = src.slice(open + 1, close).trim();
    let count = 0;
    if (args) {
      let depth = 0;
      count = 1;
      for (let i = 0; i < args.length; i++) {
        const ch = args[i];
        if (ch === '(' || ch === '{' || ch === '[') depth++;
        else if (ch === ')' || ch === '}' || ch === ']') depth--;
        else if (ch === ',' && depth === 0) count++;
      }
    }
    if (count > decls[0].params) out.push({ name: name, line: line, args: count, params: decls[0].params });
  }
  return out;
}

function scanRepo(root) {
  const names = {};
  git(root, ['diff', '--name-only', 'HEAD']).split(/\n/).forEach(function (n) { if (n) names[n.replace(/\\/g, '/')] = 1; });
  git(root, ['diff', '--name-only', 'HEAD~1', 'HEAD']).split(/\n/).forEach(function (n) { if (n) names[n.replace(/\\/g, '/')] = 1; });
  const hits = [];
  Object.keys(names).forEach(function (rel) {
    if (!productJs(rel)) return;
    /* Vue 岛产物＝Vite 压缩后的 IIFE，形参名已被压成单字母、且整份在一行，
       「未声明标识符」这种给手写源码用的检查对它只会假红（2026-11-10 contact-island 实测）。
       只排 *-island.js 产物；同目录 bridge/host 是手写件，照扫。与 api-success-keys 排 vue-islands 同理。 */
    if (/^content\/js\/vue-islands\/.*-island\.js$/.test(rel)) return;
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) return;
    const diff = git(root, ['diff', '-U0', 'HEAD', '--', rel]) + '\n' + git(root, ['diff', '-U0', 'HEAD~1', 'HEAD', '--', rel]);
    const lines = addedLines(diff);
    if (!Object.keys(lines).length) return;
    const found = scanSource(fs.readFileSync(abs, 'utf8'), lines);
    found.frees.forEach(function (f) { hits.push(rel + ':' + f.line + ' 未声明 ' + f.name); });
    found.arity.forEach(function (a) {
      hits.push(rel + ':' + a.line + ' ' + a.name + ' 实参' + a.args + ' 形参' + a.params);
    });
    crossArity(root, rel, fs.readFileSync(abs, 'utf8'), lines).forEach(function (a) {
      hits.push(rel + ':' + a.line + ' ' + a.name + ' 实参' + a.args + ' 形参' + a.params);
    });
  });
  return hits;
}

module.exports = { scanSource: scanSource, scanRepo: scanRepo, addedLines: addedLines, crossArity: crossArity };

if (require.main === module) {
  const hits = scanRepo(path.join(__dirname, '..'));
  if (!hits.length) console.log('ok');
  else {
    hits.forEach(function (h) { console.log(h); });
    process.exit(1);
  }
}
