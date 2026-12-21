#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 接口响应方言与 catch 出口（只读）
 *
 * 不改 PHP。不注册回归。
 * 用法：node scripts/tenonrail-api-dialect.cjs
 * 产出：docs/wip/api-dialect-2026-10-27.json
 *
 * 空态同形：catch 用 200 成功包了一份空列表，或 catch 把空列表赋上之后落到 sdy_api_ok。
 * 200错误体：catch 写出 success/ok = false，且统一出口调用也没带 4xx/5xx 状态参（sdy_api_json($payload, 400) 已在 :37 落 400，不算）。这和空态不是同一种。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'wip', 'api-dialect-2026-10-27.json');

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.php')) out.push(full);
  }
  return out;
}

function lineOf(src, idx) {
  let n = 1;
  for (let i = 0; i < idx && i < src.length; i++) if (src[i] === '\n') n++;
  return n;
}

function extractCatches(src) {
  const out = [];
  let i = 0;
  let line = 1;
  let mode = 'code';
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '\n') line++;
    if (mode === 'line') {
      if (c === '\n') mode = 'code';
      i++;
      continue;
    }
    if (mode === 'block') {
      if (c === '*' && n === '/') { mode = 'code'; i += 2; continue; }
      i++;
      continue;
    }
    if (mode === 'sq' || mode === 'dq') {
      if (c === '\\') { i += 2; continue; }
      if ((mode === 'sq' && c === "'") || (mode === 'dq' && c === '"')) mode = 'code';
      i++;
      continue;
    }
    if (c === '#') { mode = 'line'; i++; continue; }
    if (c === '/' && n === '/') { mode = 'line'; i += 2; continue; }
    if (c === '/' && n === '*') { mode = 'block'; i += 2; continue; }
    if (c === "'") { mode = 'sq'; i++; continue; }
    if (c === '"') { mode = 'dq'; i++; continue; }
    if (src.slice(i, i + 5) === 'catch' && !/[A-Za-z0-9_]/.test(src[i + 5] || '') && (i === 0 || !/[A-Za-z0-9_]/.test(src[i - 1]))) {
      const at = i;
      const atLine = lineOf(src, i);
      let j = i + 5;
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] !== '(') { i++; continue; }
      let p = 0;
      for (; j < src.length; j++) {
        if (src[j] === '(') p++;
        else if (src[j] === ')') { p--; if (p === 0) { j++; break; } }
      }
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] !== '{') { i++; continue; }
      let b = 0;
      const bodyStart = j + 1;
      for (; j < src.length; j++) {
        if (src[j] === '{') b++;
        else if (src[j] === '}') { b--; if (b === 0) { j++; break; } }
      }
      const body = src.slice(bodyStart, j - 1);
      out.push({ line: atLine, body: body, end: j, at: at });
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

function statusIn(body) {
  const m = body.match(/http_response_code\s*\(\s*(\d+)\s*\)/);
  return m ? Number(m[1]) : 0;
}

function assignsEmpty(body) {
  return /=>\s*\[\s*\]/.test(body) || /=\s*\[\s*\]/.test(body) || /=\s*array\(\s*\)/.test(body) || /(?:items|list|data|rows)\s*=>\s*\[\s*\]/.test(body);
}

function hasFalseFlag(body) {
  return /['"]success['"]\s*=>\s*false/.test(body) || /['"]ok['"]\s*=>\s*false/.test(body);
}

function hasEmptyJson(body) {
  return /json_encode\s*\(\s*\[\s*\]\s*\)/.test(body) || /json_encode\s*\(\s*array\(\s*\)\s*\)/.test(body);
}

function terminates(body) {
  return /\b(?:throw|return|exit|die)\b/.test(body) || /sdy_api_(?:error|ok|json)\s*\(/.test(body) || /\becho\b/.test(body);
}

function commentOnly(body) {
  const stripped = body
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .trim();
  return stripped === '';
}

function echoKind(body, status) {
  if (status >= 400) return { klass: '错误出口', code: String(status) };
  if (hasFalseFlag(body) || /['"]status['"]\s*=>\s*'error'/.test(body)) {
    return { klass: '200错误体', code: status ? String(status) : '200' };
  }
  if (/['"]success['"]\s*=>\s*true/.test(body) || /['"]ok['"]\s*=>\s*true/.test(body) || /=>\s*\[\s*\]/.test(body) || hasEmptyJson(body)) {
    return { klass: '空态同形', code: '200' };
  }
  if (/json_encode\s*\(\s*\$response\b/.test(body) && /\$response\s*=\s*\[\s*['"]status['"]\s*=>\s*['"]error['"]/.test(body)) {
    return { klass: '200错误体', code: '200' };
  }
  return null;
}

function classifyCatch(body, after, fnIndex, depth, fileSrc) {
  const status = statusIn(body);
  const helperStatus = helperStatusIn(body);
  if (/sdy_api_error\s*\(/.test(body) || (status >= 400 && /\becho\b/.test(body))) {
    const code = (body.match(/sdy_api_error\s*\(\s*(?:[^,]+),\s*(\d+)/) || [])[1] || (status >= 400 ? String(status) : '');
    return { klass: '错误出口', code: code };
  }
  if (helperStatus >= 400) {
    return { klass: '错误出口', code: String(helperStatus) };
  }
  if (/sdy_api_ok\s*\(/.test(body)) {
    return { klass: '空态同形', code: '200' };
  }
  if (/\bthrow\b/.test(body) && !/\becho\b/.test(body) && !/sdy_api_/.test(body)) {
    return { klass: '再抛', code: '' };
  }
  const echoed = /\becho\b/.test(body) ? echoKind(body, status) : null;
  if (echoed) return echoed;
  if (depth < 1 && fnIndex) {
    const names = body.match(/\b[A-Za-z_][A-Za-z0-9_]*\s*\(/g) || [];
    for (let i = 0; i < names.length; i++) {
      const name = names[i].replace(/\s*\($/, '');
      if (!fnIndex.has(name)) continue;
      if (/^(error_log|isset|empty|count|in_array|function_exists|is_file|substr|intval)$/.test(name)) continue;
      const inner = classifyCatch(fnIndex.get(name), '', fnIndex, depth + 1, fileSrc || '');
      if (inner.klass === '空态同形' || inner.klass === '错误出口' || inner.klass === '200错误体') return inner;
    }
  }
  if (hasFalseFlag(body) && status < 400) {
    return { klass: '200错误体', code: status ? String(status) : '200' };
  }
  if (!terminates(body)) {
    const look = after.slice(0, 4000);
    if (assignsEmpty(body) && /sdy_api_ok\s*\(|['"]success['"]\s*=>\s*true|['"]ok['"]\s*=>\s*true|json_encode\s*\(/.test(look)) {
      return { klass: '空态同形', code: '200' };
    }
    if (/\[\s*['"]error['"]\s*\]\s*=/.test(body) && /echo\s+json_encode|json_encode\s*\(/.test(look)) {
      return { klass: '200错误体', code: '200' };
    }
    if (/error_log\s*\(/.test(body) || commentOnly(body)) {
      return { klass: '只记日志', code: '' };
    }
    return { klass: '不终止', code: '' };
  }
  if (/\becho\b/.test(body) && /json_encode\s*\(\s*\$response\b/.test(body) && fileSrc && /\$response\s*=\s*\[\s*['"]status['"]\s*=>\s*['"]error['"]/.test(fileSrc)) {
    return { klass: '200错误体', code: '200' };
  }
  if (/\becho\b/.test(body)) return { klass: 'echo其它', code: status ? String(status) : '' };
  return { klass: '其它', code: '' };
}

/* 统一出口的第二参才是真状态码：sdy_api_json($payload, 400) ⇒ HTTP 400。
   只看 http_response_code 字面会把「走 helper 且带了 4xx」误判成 200 错误体。 */
function helperStatusIn(text) {
  const m = String(text || '').match(/sdy_api_json(?:_ex)?\s*\([\s\S]*?,\s*([45]\d\d)\s*[,)]/);
  return m ? Number(m[1]) : 0;
}

function indexFunctions(root) {
  const map = new Map();
  ['api', 'includes'].forEach(function (dir) {
    walk(path.join(root || ROOT, dir), []).forEach(function (file) {
      const src = fs.readFileSync(file, 'utf8');
      const re = /function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
      let m;
      while ((m = re.exec(src))) {
        if (map.has(m[1])) continue;
        const brace = src.indexOf('{', m.index);
        if (brace < 0) continue;
        let b = 0;
        let j = brace;
        for (; j < src.length; j++) {
          if (src[j] === '{') b++;
          else if (src[j] === '}') {
            b--;
            if (b === 0) { j++; break; }
          }
        }
        map.set(m[1], src.slice(brace + 1, j - 1));
      }
    });
  });
  return map;
}

function requiredFile(src, base) {
  const re = new RegExp('(?:require|include)(?:_once)?\\s*\\(?[^;\\n]*' + base.replace(/\./g, '\\.') );
  return re.test(src);
}

function dialectOf(src, rel, root) {
  const has = function (re) { return re.test(src); };
  const boots = [];
  if (/require(?:_once)?\s*\(?[^;\n]*\/_boot\.php/.test(src)) boots.push('unified');
  if (requiredFile(src, '_session.php')) boots.push('session');
  if (requiredFile(src, 'sdy_chazuo_api_boot.php')) boots.push('chazuo');
  if (requiredFile(src, 'app_bootstrap.php')) boots.push('app_bootstrap');
  if (rel) {
    const dispatched = dispatchedBoot(rel, root);
    if (dispatched) boots.push(dispatched);
  }
  const exits = [];
  if (has(/sdy_api_ok\s*\(/)) exits.push('sdy_api_ok');
  if (has(/sdy_api_error\s*\(/)) exits.push('sdy_api_error');
  if (has(/sdy_api_json\s*\(/)) exits.push('sdy_api_json');
  if (has(/json_encode\s*\(/)) exits.push('json_encode');
  let family = '无json';
  const usesHelper = exits.some(function (x) { return x.indexOf('sdy_api') === 0; });
  const usesBare = exits.indexOf('json_encode') >= 0;
  if (/function\s+sdy_api_ok\s*\(/.test(src)) family = 'sdy_api定义';
  else if (usesHelper && usesBare) family = '混用';
  else if (usesHelper) family = 'sdy_api';
  else if (usesBare && /['"]success['"]/.test(src)) family = '裸success';
  else if (usesBare && /['"]ok['"]/.test(src)) family = '裸ok';
  else if (usesBare) family = '裸json';
  return {
    boot: boots.length ? boots.join('+') : '无',
    jsonHelper: requiredFile(src, '_json.php'),
    family: family,
    exits: exits,
    failStatus: helperStatusIn(src)
  };
}

function readRel(root, rel) {
  try { return fs.readFileSync(path.join(root, rel.replace(/\//g, path.sep)), 'utf8'); } catch (e) { return ''; }
}

/* 派发器：入口 api/<X>.php 引 api/<X>/bootstrap.php，动作 api/<X>/actions/*.php 自己不带引导
   （身份与出口都由入口那一份 bootstrap 负责）。按目录结构认，不写死域名。 */
function dispatchedBoot(rel, root) {
  const base = root || ROOT;
  const m = String(rel || '').match(/^api\/([^/]+)(?:\/actions\/[^/]+)?\.php$/);
  if (!m) return '';
  const domain = m[1];
  const bootRel = 'api/' + domain + '/bootstrap.php';
  if (rel === bootRel) return '';
  if (!fs.existsSync(path.join(base, bootRel.replace(/\//g, path.sep)))) return '';
  if (readRel(base, 'api/' + domain + '.php').indexOf(domain + '/bootstrap.php') < 0) return '';
  return 'dispatched';
}

function roleOf(rel) {
  const base = rel.split('/').pop();
  if (base.charAt(0) === '_' || base === 'helpers.php' || base === 'db_connect.php' || base === 'bootstrap.php' || base === 'tenonrail_site_auth.php') return '被引用';
  return '接口';
}

function chainAfter(src, catches, idx) {
  let end = catches[idx].end;
  for (let j = idx + 1; j < catches.length; j++) {
    const between = src.slice(end, catches[j].at);
    if (!/^\s*$/.test(between)) break;
    end = catches[j].end;
  }
  return src.slice(end, end + 4000);
}

function scanFile(file, fnIndex, root) {
  const base = root || ROOT;
  const rel = path.relative(base, file).replace(/\\/g, '/');
  const src = fs.readFileSync(file, 'utf8');
  const catches = extractCatches(src);
  const rows = catches.map(function (c, idx) {
    const klass = classifyCatch(c.body, chainAfter(src, catches, idx), fnIndex, 0, src);
    return { line: c.line, klass: klass.klass, code: klass.code };
  });
  return Object.assign({ file: rel, role: roleOf(rel), catches: rows }, dialectOf(src, rel, base));
}

function scanAll(root) {
  const base = root || ROOT;
  const fnIndex = indexFunctions(base);
  return walk(path.join(base, 'api'), []).map(function (file) { return scanFile(file, fnIndex, base); });
}

const SPOT = [
  ['api/square/feed.php', '错误出口'],
  ['api/library/comments.php', '错误出口'],
  ['api/content/catalog.php', '错误出口'],
  ['api/login.php', '错误出口'],
  ['api/moments/actions/like.php', '再抛'],
  ['api/user-behavior-log.php', '错误出口'],
  ['api/native-ota-manifest.php', '无catch'],
  ['api/get_audio.php', '无catch'],
  ['api/register.php', '错误出口'],
  ['api/crash-log.php', '错误出口'],
  ['api/follow/counts.php', '错误出口'],
  ['api/random/pool.php', '错误出口'],
  ['api/work-extras.php', '错误出口'],
  ['api/discover/ranks.php', '错误出口'],
  ['api/get-doc-export.php', '错误出口'],
  ['api/get-conversations.php', '错误出口'],
  ['api/get-messages.php', '错误出口'],
  ['api/get-user-info.php', '错误出口'],
  ['api/redemption-code.php', '错误出口']
];

function main() {
  const files = scanAll(ROOT);
  const spot = SPOT.map(function (pair) {
    const row = files.find(function (f) { return f.file === pair[0]; });
    const got = !row ? '缺文件' : (row.catches.length ? [...new Set(row.catches.map(function (c) { return c.klass; }))].join('+') : '无catch');
    const ok = pair[1] === '无catch' ? got === '无catch' : got.split('+').indexOf(pair[1]) >= 0;
    return { file: pair[0], expect: pair[1], got: got, ok: ok };
  });
  const bad = spot.filter(function (s) { return !s.ok; });
  if (bad.length) {
    console.error('[api-dialect] 抽查未过');
    bad.forEach(function (s) { console.error('  ' + s.file + ' 期望 ' + s.expect + ' 实际 ' + s.got); });
    process.exit(1);
  }
  const tally = {};
  const family = {};
  const boot = {};
  files.forEach(function (f) {
    family[f.family] = (family[f.family] || 0) + 1;
    boot[f.boot] = (boot[f.boot] || 0) + 1;
    f.catches.forEach(function (c) { tally[c.klass] = (tally[c.klass] || 0) + 1; });
  });
  const report = {
    phpFiles: files.length,
    endpoints: files.filter(function (f) { return f.role === '接口'; }).length,
    family: family,
    boot: boot,
    catchTally: tally,
    sameShape: files.filter(function (f) { return f.catches.some(function (c) { return c.klass === '空态同形'; }); }).map(function (f) {
      return { file: f.file, lines: f.catches.filter(function (c) { return c.klass === '空态同形'; }).map(function (c) { return c.line; }) };
    }),
    http200ErrorBody: files.filter(function (f) { return f.catches.some(function (c) { return c.klass === '200错误体'; }); }).map(function (f) { return f.file; }),
    spot: spot,
    files: files
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2), 'utf8');
  console.log('[api-dialect] php ' + report.phpFiles + ' 接口 ' + report.endpoints);
  console.log('[api-dialect] 方言 ' + JSON.stringify(family));
  console.log('[api-dialect] bootstrap ' + JSON.stringify(boot));
  console.log('[api-dialect] catch ' + JSON.stringify(tally));
  console.log('[api-dialect] 空态同形 ' + report.sameShape.length + ' 个文件');
  console.log('[api-dialect] 200错误体 ' + report.http200ErrorBody.length + ' 个文件');
  console.log('[api-dialect] 抽查 ' + spot.length + '/' + spot.length);
  console.log('[api-dialect] 写出 ' + OUT);
  if (report.sameShape.length) {
    console.error('[api-dialect] 空态同形还在 ' + report.sameShape.length);
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = { dialectOf: dialectOf, scanAll: scanAll, dispatchedBoot: dispatchedBoot };
