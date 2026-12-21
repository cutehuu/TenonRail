#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 五个状态字段的赋值/读取基线（只读）
 *
 * 不改主人表，不注册回归。
 * 用法：node scripts/tenonrail-write-baseline.cjs
 * 产出：docs/wip/write-baseline-2026-10-27.json
 *
 * 出现行与 scripts/tenonrail-global-map.cjs 的主人榜同一口径：content/js 与 content/player-shell 里 indexOf。
 * 赋值只算词边界上的写入，注释和普通字符串另计。
 */
const fs = require('fs');
const path = require('path');

const MACHINE=path.resolve(__dirname,'..');
// 只在显式写报告时定位产品。无参探针不加载项目也不写文件。
const ROOT=process.argv.length===3&&process.argv[2]==='--write'
  ? require('./lib/tenonrail-paths.cjs').projectHome() : MACHINE;
const OUT = path.join(MACHINE, 'docs', 'wip', 'write-baseline-2026-10-27.json');
const EXPECT = {
  playback_url: 50,
  scrollTop: 66,
  _loadWantId: 31,
  _cutPending: 28,
  _audioExpiresAt: 11
};
const ASSIGN_LOCK = {
  playback_url: 1,
  scrollTop: 1,
  _loadWantId: 1,
  _cutPending: 1,
  _audioExpiresAt: 1
};

function walk(dir, out) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  for (const name of fs.readdirSync(abs)) {
    const full = path.join(abs, name);
    if (fs.statSync(full).isDirectory()) walk(path.relative(ROOT, full).replace(/\\/g, '/'), out);
    else if (/\.(js|cjs|php)$/.test(name)) out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
  }
  return out;
}

function isIdent(c) {
  return /[A-Za-z0-9_$]/.test(c || '');
}

function lineNo(src, idx) {
  let n = 1;
  for (let i = 0; i < idx && i < src.length; i++) if (src[i] === '\n') n++;
  return n;
}

function lineText(src, idx) {
  const a = src.lastIndexOf('\n', idx - 1) + 1;
  const b = src.indexOf('\n', idx);
  return src.slice(a, b < 0 ? src.length : b).trim().slice(0, 140);
}

function skipLineComment(src, i) {
  while (i < src.length && src[i] !== '\n') i++;
  return i;
}

function skipBlockComment(src, i) {
  i += 2;
  while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
  return i + 2;
}

function afterBracketAssign(src, end) {
  let j = end;
  while (j < src.length && /[ \t]/.test(src[j])) j++;
  if (src[j] !== ']') return '';
  j++;
  while (j < src.length && /[ \t]/.test(src[j])) j++;
  if (src[j] === '=' && src[j + 1] !== '=') return '赋值';
  return '读取';
}

function precededByDecl(src, idx) {
  let k = idx - 1;
  while (k >= 0 && /[ \t]/.test(src[k])) k--;
  return /(?:var|let|const)$/.test(src.slice(Math.max(0, k - 4), k + 1));
}

function classifyCode(src, idx, token) {
  if (precededByDecl(src, idx)) return '局部变量';
  const end = idx + token.length;
  let j = end;
  while (j < src.length && /[ \t]/.test(src[j])) j++;
  if (src[j] === '=' && src[j + 1] !== '=') return '赋值';
  if (src[j] === ':') {
    let k = idx - 1;
    while (k >= 0 && /[ \t]/.test(src[k])) k--;
    if (src[k] === '{' || src[k] === ',') return '赋值';
  }
  return '读取';
}

function scanToken(src, token) {
  const counts = { 赋值: 0, 读取: 0, 字符串: 0, 注释: 0, 局部变量: 0 };
  const assigns = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      const end = skipLineComment(src, i + 2);
      const chunk = src.slice(i, end);
      const re = new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      const nHit = (chunk.match(re) || []).length;
      counts.注释 += nHit;
      i = end;
      continue;
    }
    if (c === '/' && n === '*') {
      const end = skipBlockComment(src, i);
      const chunk = src.slice(i, end);
      const re = new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      counts.注释 += (chunk.match(re) || []).length;
      i = end;
      continue;
    }
    if (c === "'" || c === '"') {
      const q = c;
      let v = '';
      let k = i + 1;
      while (k < src.length && src[k] !== q) {
        if (src[k] === '\\') { v += src[k + 1] || ''; k += 2; continue; }
        if (src[k] === '\n') break;
        v += src[k];
        k++;
      }
      const end = src[k] === q ? k + 1 : k;
      if (v === token) {
        const kind = afterBracketAssign(src, end);
        if (kind === '赋值') {
          counts.赋值++;
          assigns.push({ line: lineNo(src, i), kind: '方括号', text: lineText(src, i) });
        } else if (kind === '读取') counts.读取++;
        else counts.字符串++;
      } else if (v.indexOf(token) >= 0) {
        const re = new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
        counts.字符串 += (v.match(re) || []).length;
      }
      i = end;
      continue;
    }
    if (c === '`') {
      let k = i + 1;
      let buf = '';
      while (k < src.length && src[k] !== '`') {
        if (src[k] === '\\') { buf += src[k + 1] || ''; k += 2; continue; }
        if (src[k] === '$' && src[k + 1] === '{') {
          if (buf.indexOf(token) >= 0) counts.字符串++;
          buf = '';
          k += 2;
          let d = 1;
          while (k < src.length && d > 0) {
            if (src.startsWith(token, k) && !isIdent(src[k - 1]) && !isIdent(src[k + token.length])) {
              const kind = classifyCode(src, k, token);
              counts[kind]++;
              if (kind === '赋值') assigns.push({ line: lineNo(src, k), kind: '模板内', text: lineText(src, k) });
              k += token.length;
              continue;
            }
            if (src[k] === '{') d++;
            else if (src[k] === '}') d--;
            k++;
          }
          continue;
        }
        buf += src[k];
        k++;
      }
      if (buf.indexOf(token) >= 0) counts.字符串++;
      i = k < src.length ? k + 1 : k;
      continue;
    }
    if (src.startsWith(token, i) && !isIdent(src[i - 1]) && !isIdent(src[i + token.length])) {
      const kind = classifyCode(src, i, token);
      counts[kind]++;
      if (kind === '赋值') assigns.push({ line: lineNo(src, i), kind: '直接', text: lineText(src, i) });
      i += token.length;
      continue;
    }
    i++;
  }
  return { counts: counts, assigns: assigns };
}

function appearanceLines(src, token) {
  let n = 0;
  src.split('\n').forEach(function (line) {
    if (line.indexOf(token) >= 0) n++;
  });
  return n;
}

function selfTest() {
  const src = [
    'obj.playback_url = 1; // playback_url',
    'var x = obj.playback_url;',
    'var y = { playback_url: 2 };',
    "var z = obj['playback_url'] = 3;",
    'var s = "playback_url";'
  ].join('\n');
  const got = scanToken(src, 'playback_url');
  const decl = scanToken('const scrollTop = el.scrollTop;\n', 'scrollTop');
  const ok = got.counts.赋值 === 3 && got.counts.读取 === 1 && got.counts.字符串 === 1 && got.counts.注释 === 1
    && decl.counts.局部变量 === 1 && decl.counts.读取 === 1 && decl.counts.赋值 === 0;
  if (!ok) {
    console.error('[write-baseline] 自测未过 ' + JSON.stringify(got.counts) + ' ' + JSON.stringify(decl.counts));
    process.exit(1);
  }
}

function main() {
  if(process.argv.length!==3||process.argv[2]!=='--write'){
    console.log('用法：node scripts/tenonrail-write-baseline.cjs --write 生成报告');
    if(process.argv.length>2)process.exitCode=2;
    return;
  }
  if(!ROOT || !fs.existsSync(path.join(ROOT,'content','js')))throw Error('项目资料不完整，未写报告');
  selfTest();
  const files = walk('content/js', []).concat(walk('content/player-shell', []));
  const fields = {};
  Object.keys(EXPECT).forEach(function (token) {
    const counts = { 赋值: 0, 读取: 0, 字符串: 0, 注释: 0, 局部变量: 0 };
    const assigns = [];
    const vendorAssigns = [];
    let lines = 0;
    files.forEach(function (rel) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      lines += appearanceLines(src, token);
      const got = scanToken(src, token);
      Object.keys(counts).forEach(function (k) { counts[k] += got.counts[k]; });
      const vendor = rel.indexOf('/vendor/') >= 0 || rel.endsWith('.min.js');
      got.assigns.forEach(function (a) {
        const row = { file: rel, line: a.line, kind: a.kind, text: a.text };
        if (vendor) vendorAssigns.push(row);
        else assigns.push(row);
      });
    });
    fields[token] = {
      ownerTableLines: EXPECT[token],
      appearanceLines: lines,
      delta: lines - EXPECT[token],
      counts: counts,
      productAssigns: assigns.length,
      vendorAssigns: vendorAssigns.length,
      assigns: assigns
    };
  });
  const report = {
    scope: ['content/js', 'content/player-shell'],
    fileCount: files.length,
    fields: fields
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2), 'utf8');
  console.log('[write-baseline] 文件 ' + files.length);
  Object.keys(fields).forEach(function (token) {
    const f = fields[token];
    console.log('[write-baseline] ' + token + ' 出现行 ' + f.appearanceLines + ' 主人表 ' + f.ownerTableLines + ' 差 ' + f.delta + ' 产品赋值 ' + f.productAssigns + ' 压缩包赋值 ' + f.vendorAssigns + ' 读取 ' + f.counts.读取 + ' 局部变量 ' + f.counts.局部变量 + ' 字符串 ' + f.counts.字符串 + ' 注释 ' + f.counts.注释);
  });
  console.log('[write-baseline] 写出 ' + OUT);
  Object.keys(ASSIGN_LOCK).forEach(function (token) {
    const got = fields[token].productAssigns;
    if (got !== ASSIGN_LOCK[token]) {
      console.error('[write-baseline] ' + token + ' 产品赋值 ' + got + ' 锁 ' + ASSIGN_LOCK[token]);
      process.exitCode = 1;
    }
  });
  if (process.exitCode) process.exit(process.exitCode);
}

main();
