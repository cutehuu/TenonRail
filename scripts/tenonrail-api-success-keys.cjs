#!/usr/bin/env node
'use strict';
/* 只读：抽裸成功体（裸success/裸ok/裸json）的顶层键与客户端读方，对照基线。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = require('../regression/lib/product-root.cjs').productRoot(ROOT);
const OUT = 'regression/domains/api-success-keys.json';

/* 10b 十件：五件在 25/32/58 金路径，换 helper 后仍按原静态成功体核；五件动态行保持原族。 */
const KEEP_FAMILY = {
  'api/asset-manifest.php': '裸success',
  'api/logout.php': '裸success',
  'api/native-ota-manifest.php': '裸success',
  'api/release-promote.php': '裸success',
  'api/release-promote-progress.php': '裸success',
  'api/report_listen.php': '裸success',
  'api/vip-shelf.php': '裸success',
  'api/cover-proxy.php': '裸ok',
  'api/skin-pack.php': '裸ok',
  'api/check-username.php': '裸json'
};
const HELPER_ENDPOINTS = {
  'api/logout.php': 'ok',
  'api/report_listen.php': 'ok',
  'api/vip-shelf.php': 'ok',
  'api/cover-proxy.php': 'json-ok-true',
  'api/check-username.php': 'json-available'
};

function walk(dir, out, filter) {
  fs.readdirSync(dir).forEach(function (name) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out, filter);
    else if (filter(name)) out.push(full);
  });
  return out;
}
function lineOf(src, idx) {
  let n = 1;
  for (let i = 0; i < idx && i < src.length; i++) if (src[i] === '\n') n++;
  return n;
}
function familyOf(src, rel) {
  const base = rel.split('/').pop();
  if (base.charAt(0) === '_' || base === 'helpers.php' || base === 'bootstrap.php') return null;
  const usesHelper = /sdy_api_(?:ok|error|json)\s*\(/.test(src);
  const usesBare = /json_encode\s*\(/.test(src);
  /* moments.php 是路由：成功体在动作文件里，本件始终按动态行保留。 */
  if (rel === 'api/moments.php') return '裸success';
  /* moments 动作是派发器片段：helper 成功体仍按静态成功体核，避免 25/32/58 被 helper 口径甩掉。 */
  if (/^api\/moments\/actions\/[^/]+\.php$/.test(rel) && /sdy_api_ok\s*\(/.test(src) && !usesBare) return '裸success';
  /* 10b 十件原族：五件金路径换 helper 后仍按原族核，动态五件也不改动态行。 */
  if (KEEP_FAMILY[rel]) return KEEP_FAMILY[rel];
  if (usesHelper || !usesBare) return null;
  if (/['"]success['"]/.test(src)) return '裸success';
  if (/['"]ok['"]/.test(src)) return '裸ok';
  return '裸json';
}
function findJsonEcho(src, from) {
  const at = src.indexOf('echo json_encode(', from);
  if (at < 0) return null;
  let i = at + 'echo json_encode('.length;
  const start = i;
  let depth = 0;
  let quote = '';
  for (; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"') { quote = c; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') {
      depth--;
      if (depth === 0) return { at: at, line: lineOf(src, at), arg: src.slice(start, i), end: i + 1 };
    }
  }
  return null;
}
function keysOfArray(text) {
  const s = text.trim();
  let inner = '';
  if (s.charAt(0) === '[') inner = s.slice(1, s.lastIndexOf(']'));
  else if (/^array\s*\(/.test(s)) inner = s.slice(s.indexOf('(') + 1, s.lastIndexOf(')'));
  else return null;
  /* 2026-12-05：数组里的块注释不能粘在键上（如 config_ready 前的通道分流注释），先剥注释再切键。 */
  inner = inner.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const keys = [];
  let depth = 0;
  let quote = '';
  let buf = '';
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      buf += c;
      if (c === '\\') { buf += inner[++i]; continue; }
      if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"') { quote = c; buf += c; continue; }
    if (c === '[' || c === '(' || c === '{') { depth++; buf += c; continue; }
    if (c === ']' || c === ')' || c === '}') { depth--; buf += c; continue; }
    if (c === ',' && depth === 0) { collectKey(buf, keys); buf = ''; continue; }
    buf += c;
  }
  collectKey(buf, keys);
  return keys;
}
function collectKey(pair, out) {
  const m = /^\s*(['"])([A-Za-z0-9_]+)\1\s*=>/.exec(pair);
  if (m && out.indexOf(m[2]) < 0) out.push(m[2]);
}
function varKeys(src, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('\\$' + esc + '\\s*=\\s*\\[', 'g');
  const keys = [];
  let m;
  let arrays = 0;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length - 1;
    let depth = 0;
    let quote = '';
    const start = i + 1;
    for (; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === '\\') { i++; continue; }
        if (c === quote) quote = '';
        continue;
      }
      if (c === "'" || c === '"') { quote = c; continue; }
      if (c === '[') depth++;
      else if (c === ']') { depth--; if (depth === 0) break; }
    }
    const k = keysOfArray(src.slice(start - 1, i + 1)) || [];
    k.forEach(function (x) { if (keys.indexOf(x) < 0) keys.push(x); });
    arrays += 1;
  }
  const are = new RegExp('\\$' + esc + "\\s*\\[\\s*['\"]([A-Za-z0-9_]+)['\"]\\s*\\]\\s*=", 'g');
  while ((m = are.exec(src))) if (keys.indexOf(m[1]) < 0) keys.push(m[1]);
  return arrays === 0 && keys.length === 0 ? null : keys;
}
function successFlag(text) {
  return /['"](?:success|ok)['"]\s*=>\s*true/.test(text) || /['"]status['"]\s*=>\s*['"]success['"]/.test(text);
}
function findHelperOk(src, from) {
  return findHelperCall(src, from, 'sdy_api_ok');
}
function findHelperCall(src, from, name) {
  const re = new RegExp(name + '\\s*\\(', 'g');
  re.lastIndex = from;
  const m = re.exec(src);
  if (!m) return null;
  const at = m.index;
  let i = re.lastIndex;
  const start = i;
  let depth = 1;
  let quote = '';
  for (; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"') { quote = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return { at: at, line: lineOf(src, at), arg: src.slice(start, i), end: i + 1 };
    }
  }
  return null;
}
function scanFile(file) {
  const rel = path.relative(SOURCE, file).replace(/\\/g, '/');
  const src = fs.readFileSync(file, 'utf8');
  const family = familyOf(src, rel);
  if (!family) return null;
  const bodies = [];
  const helperMode = HELPER_ENDPOINTS[rel];
  if (helperMode) {
    let h;
    let hFrom = 0;
    const helperName = helperMode === 'ok' ? 'sdy_api_ok' : 'sdy_api_json';
    while ((h = findHelperCall(src, hFrom, helperName))) {
      hFrom = h.end;
      const keys = keysOfArray(h.arg) || [];
      if (!keys.length) continue;
      if (helperMode === 'json-ok-true' && !/['"]ok['"]\s*=>\s*true/.test(h.arg)) continue;
      if (helperMode === 'json-available' && keys.indexOf('available') < 0) continue;
      if (helperMode === 'ok' && keys.indexOf('success') < 0) keys.unshift('success');
      bodies.push({ line: h.line, keys: keys });
    }
    return { file: rel, family: family, bodies: bodies };
  }
  const momentsAction = /^api\/moments\/actions\/[^/]+\.php$/.test(rel);
  if (momentsAction && /sdy_api_ok\s*\(/.test(src)) {
    let h;
    let hFrom = 0;
    while ((h = findHelperOk(src, hFrom))) {
      hFrom = h.end;
      const keys = keysOfArray(h.arg) || [];
      if (!keys.length) continue;
      if (keys.indexOf('success') < 0) keys.unshift('success');
      bodies.push({ line: h.line, keys: keys });
    }
    return { file: rel, family: family, bodies: bodies };
  }
  let from = 0;
  let c;
  while ((c = findJsonEcho(src, from))) {
    from = c.end;
    let keys = keysOfArray(c.arg);
    let successText = c.arg;
    if (!keys) {
      const vm = /^\s*\$([A-Za-z_][A-Za-z0-9_]*)/.exec(c.arg);
      if (vm) {
        keys = varKeys(src, vm[1]);
        successText += '\n' + src;
      }
    }
    if (!keys) continue;
    const ok = family === '裸json' ? (keys.indexOf('available') >= 0) : successFlag(successText);
    if (!ok) continue;
    bodies.push({ line: c.line, keys: keys });
  }
  return { file: rel, family: family, bodies: bodies };
}
function clientFiles() {
  // vue-islands 是打包产物和岛宿主，.data/.type/.message 不是接口成功体读方。
  return walk(path.join(SOURCE, 'content', 'js'), [], function (n) { return n.endsWith('.js') && !/\.min\.js$/.test(n); })
    .filter(function (f) { return f.replace(/\\/g, '/').indexOf('/vue-islands/') < 0; });
}
/** 2026-11-29 根治：读方判定不许看注释。
    旧版直接对全文正则 —— 注释里写 "与 index.html 同级" 就被当成读了 html 字段，
    新增一个文件写句注释就触发基线漂移，逼人改注释或改基线（治标）。
    正路（产出即对）：判读方前先去掉注释，产生的读方清单本来就是准的。 */
function stripCommentsForReaders(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')   /* 块注释 */
    .replace(/(^|[^:])\/\/[^\r\n]*/g, '$1'); /* 行注释（避开 http:// 的冒号斜杠） */
}
function withoutFontFaceStatus(source) {
  const names = new Set([...source.matchAll(/\b(?:var|let|const)\s+([\w$]+)\s*=\s*(?:[\w$]+\.)?document\.fonts\s*;/g)]
    .map(match => match[1]));
  // FontFaceSet.load() 的完成回调拿到 FontFace[]。只拿掉其中已确认的浏览器状态比较。
  const callback = /(\b([\w$]+)\.load\([^\r\n]*?\)\.then\(function\s*\(([\w$]+)\)\s*\{[^}]*?\b\3\.every\(function\s*\(([\w$]+)\)\s*\{\s*return\s+)\4\.status\s*===\s*(['"])loaded\5/g;
  return source.replace(callback, (full, prefix, receiver) => names.has(receiver) ? prefix + 'true' : full);
}

// 只忽略浏览器直接提供的 MutationRecord.type。回调参数、下标和局部值必须同源，
// 中间不能改写，且仅限首个节点类型判断。同文件其余业务对象的 type 照常计入。
function withoutMutationRecordType(source) {
  if (!source.includes('MutationObserver')) return source;
  const indexed = /(\bnew\s+(?:(?:global|window|globalThis)\.)?MutationObserver\s*\(\s*function\s*\(\s*([\w$]+)\s*\)\s*\{\s*for\s*\(\s*(?:var|let)\s+([\w$]+)\s*=\s*0\s*;\s*\3\s*<\s*\2\.length\s*;\s*\3\+\+\s*\)\s*\{\s*(?:var|let|const)\s+([\w$]+)\s*=\s*\2\[\3\]\s*;\s*if\s*\(\s*\4)\.type(?=\s*===\s*(['"])(?:attributes|childList|characterData)\5)/g;
  return source.replace(indexed, '$1');
}

function readersFor(key, files, sources) {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('\\.' + esc + '\\b|\\[\\s*[\'"]' + esc + '[\'"]\\s*\\]');
  return files.filter(function (f) {
    if (!sources.has(f)) sources.set(f, stripCommentsForReaders(fs.readFileSync(f, 'utf8')));
    const source = sources.get(f);
    if (key === 'type') return re.test(withoutMutationRecordType(source));
    return re.test(key === 'status' ? withoutFontFaceStatus(source) : source);
  }).map(function (f) { return path.relative(SOURCE, f).replace(/\\/g, '/'); }).sort();
}
function scan() {
  const rows = [];
  walk(path.join(SOURCE, 'api'), [], function (n) { return n.endsWith('.php'); }).sort().forEach(function (file) {
    const r = scanFile(file);
    if (r) rows.push(r);
  });
  return rows;
}
function build(rows, files) {
  const endpoints = [];
  const dynamic = [];
  rows.forEach(function (r) {
    if (r.bodies.length) endpoints.push(r);
    else dynamic.push({ file: r.file, family: r.family, reason: '无静态成功体（变量/函数返回/路由）' });
  });
  const keyMap = {};
  endpoints.forEach(function (r) {
    r.bodies.forEach(function (b) {
      b.keys.forEach(function (k) {
        const row = keyMap[k] = keyMap[k] || { endpoints: [], readers: [] };
        if (row.endpoints.indexOf(r.file) < 0) row.endpoints.push(r.file);
      });
    });
  });
  // 各键共享本次构建内去掉注释的文件内容。下一次构建重新读取，status 的例外只影响该键。
  const sources = new Map();
  Object.keys(keyMap).sort().forEach(function (k) {
    keyMap[k].readers = readersFor(k, files, sources);
    keyMap[k].target = k === 'success' || k === 'ok' || k === 'status'
      ? '统一 success（4-3 定案）'
      : (keyMap[k].readers.length ? '保持' : '保持（无读方，待核）');
  });
  return {
    version: 1,
    scope: '裸success/裸ok/裸json 的静态成功体',
    endpoints: endpoints,
    dynamic: dynamic,
    keys: keyMap,
    counts: {
      endpoints: endpoints.length,
      bodies: endpoints.reduce(function (a, r) { return a + r.bodies.length; }, 0),
      keys: Object.keys(keyMap).length,
      unreadKeys: Object.keys(keyMap).filter(function (k) { return keyMap[k].readers.length === 0; }).length,
      dynamic: dynamic.length
    }
  };
}
function main() {
  const rows = scan();
  const files = clientFiles();
  const out = build(rows, files);
  const abs = path.join(ROOT, OUT);
  if (process.argv.includes('--write') && process.argv.includes('--rebase-readers')) {
    console.error('[FAIL] 完整建表与同步读方不能在同一次执行');
    process.exit(1);
  }
  if (process.argv.indexOf('--write') >= 0) {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(out, null, 2) + '\n');
    console.log('[OK] 写出 ' + OUT + ' endpoints=' + out.counts.endpoints + ' bodies=' + out.counts.bodies + ' keys=' + out.counts.keys + ' dynamic=' + out.counts.dynamic);
    return;
  }
  const base = JSON.parse(fs.readFileSync(abs, 'utf8'));
  /* 2026-11-29 根治收口：--rebase-readers 只更新读方，不动契约（端点/键/目标/数量）。
     套件每轮直接取 build 的实时读方。此开关仅用于显式同步落盘快照，冻结核验只读。 */
  if (process.argv.indexOf('--rebase-readers') >= 0) {
    if (!fs.existsSync(abs)) { console.error('[FAIL] 基线不存在，先用 --write 建'); process.exit(1); }
    const rebased = JSON.parse(JSON.stringify(base));
    let n = 0;
    Object.keys(rebased.keys || {}).forEach(function (k) {
      if (out.keys[k] && JSON.stringify(rebased.keys[k].readers) !== JSON.stringify(out.keys[k].readers)) {
        rebased.keys[k].readers = out.keys[k].readers; n++;
      }
    });
    /* 契约先判红——只跟读方，不许拿 rebase 掩盖真契约变化 */
    const contract = judge(base, out, { contractOnly: true });
    if (contract.length) {
      contract.forEach(function (f) { console.error('[FAIL] 契约漂移（rebase 不放行）：' + f); });
      process.exit(1);
    }
    if (n) fs.writeFileSync(abs, JSON.stringify(rebased, null, 2) + '\n');
    console.log('[OK] 读方自动跟账 ' + n + ' 键（契约未动）');
    return;
  }
  const fails = judge(base, out);
  if (fails.length) {
    fails.forEach(function (f) { console.error('[FAIL] ' + f); });
    process.exit(1);
  }
  console.log('[OK] 成功体 ' + out.counts.endpoints + ' 端点/' + out.counts.bodies + ' 体/' + out.counts.keys + ' 键；未抽 ' + out.counts.dynamic);
}
/**
 * 2026-11-29 根治：把"契约漂移"和"读方漂移"分开。
 *   - 契约（端点/键/目标/数量）＝接口契约，改了就是真变化 → 判红，必须走正路。
 *   - 读方（谁读了某字段）＝随文件增删自然变化的参考信息，不是质量契约 → 不判红；
 *     新增文件、注释写法都会让它变，靠它拦路＝逼人改注释/改基线（治标、浪费）。
 * judge 默认仍返回全部（兼容旧调用）；传 { contractOnly: true } 只返契约漂移。
 * 读方变化由 build() 产出的 live 自动跟账，不再要人工登记。
 */
function judge(base, live, opts) {
  const o = opts || {};
  const fails = [];
  if (!base || base.version !== 1) fails.push('基线缺/版本不对');
  const b = JSON.stringify(base.endpoints);
  const l = JSON.stringify(live.endpoints);
  if (b !== l) fails.push('端点/键漂移');
  if (JSON.stringify(base.dynamic) !== JSON.stringify(live.dynamic)) fails.push('未抽名单漂移');
  Object.keys(base.keys || {}).forEach(function (k) {
    if (!live.keys[k]) fails.push('键消失 ' + k);
    else {
      if (!o.contractOnly && JSON.stringify(base.keys[k].readers) !== JSON.stringify(live.keys[k].readers)) {
        fails.push('读方漂移 ' + k);
      }
      if (base.keys[k].target !== live.keys[k].target) fails.push('目标键漂移 ' + k);
      if (!Array.isArray(base.keys[k].readers) || !Array.isArray(live.keys[k].readers)
          || (!base.keys[k].readers.length !== !live.keys[k].readers.length)) fails.push('无人读取的键变化 ' + k);
      if (JSON.stringify(base.keys[k].endpoints) !== JSON.stringify(live.keys[k].endpoints)) fails.push('键来源漂移 ' + k);
    }
  });
  Object.keys(live.keys).forEach(function (k) { if (!base.keys[k]) fails.push('新键未登记 ' + k); });
  if (base.counts.endpoints !== live.counts.endpoints || base.counts.bodies !== live.counts.bodies) fails.push('端点数/体数不符');
  for (const k of ['keys','unreadKeys','dynamic']) {
    if (base.counts[k] !== live.counts[k]) fails.push('数量变化 ' + k);
  }
  return fails;
}
if (require.main === module) main();
module.exports = { withoutMutationRecordType, withoutFontFaceStatus, scan: scan, build: build, judge: judge, familyOf: familyOf, keysOfArray: keysOfArray, clientFiles: clientFiles };
