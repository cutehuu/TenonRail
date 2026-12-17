#!/usr/bin/env node
'use strict';
/* 写入前扫：shell 残片、反引号奇偶、内联执行形。红就不签锁、不让开刀。 */
const fs = require('fs');
const cp = require('child_process');

const BT = String.fromCharCode(96);
const SHELL_BITS = [
  'ls: cannot access',
  'No such file or directory',
  'command not found',
  'bash: ',
  'syntax error',
  'Permission denied'
];
const INLINE_HEADS = ['node -e "', 'node --print "', 'git commit -m "'];
const FIX = '正解：正文走 Edit/Write，提交说明走 git commit -F <file>';

function fold(text) {
  return String(text || '').split('\uFF02').join('"').split('\uFF40').join(BT);
}
function backtickCount(text) {
  const s = fold(text);
  let n = 0;
  let i;
  for (i = 0; i < s.length; i += 1) if (s.charCodeAt(i) === 96) n += 1;
  return n;
}
function oddBacktick(text) { return backtickCount(text) % 2 === 1; }
/* 完整「」引文（内部没有省略号）是订正笔在引用回声，不当残片。
   带 ...／… 的「」仍是被吃掉之后的残片，94211f58 就是这一形。 */
function shellQuotedWhole(text, at, bit) {
  const open = text.lastIndexOf('「', at);
  const close = text.indexOf('」', at + bit.length - 1);
  if (open < 0 || close < 0 || open > at) return false;
  const inner = text.slice(open + 1, close);
  if (inner.indexOf('...') >= 0 || inner.indexOf('\u2026') >= 0) return false;
  return true;
}
function shellHit(text) {
  const s = fold(text);
  let i;
  for (i = 0; i < SHELL_BITS.length; i += 1) {
    const bit = SHELL_BITS[i];
    let from = 0;
    for (;;) {
      const at = s.indexOf(bit, from);
      if (at < 0) break;
      if (!shellQuotedWhole(s, at, bit)) return bit;
      from = at + bit.length;
    }
  }
  return '';
}
function inlineHit(text) {
  const s = fold(text);
  let i;
  for (i = 0; i < INLINE_HEADS.length; i += 1) {
    const h = INLINE_HEADS[i];
    let from = 0;
    for (;;) {
      const at = s.indexOf(h, from);
      if (at < 0) break;
      const q = s.indexOf('"', at + h.length);
      const inner = q < 0 ? s.slice(at + h.length) : s.slice(at + h.length, q);
      if (inner.indexOf(BT) >= 0) return h.replace(/"$/, '').trim();
      from = at + h.length;
    }
  }
  return '';
}
function ellipsisWarn(text) {
  const s = String(text || '');
  const open = '逐字「';
  let from = 0;
  for (;;) {
    const at = s.indexOf(open, from);
    if (at < 0) return false;
    const end = s.indexOf('」', at + open.length);
    const inner = end < 0 ? s.slice(at + open.length) : s.slice(at + open.length, end);
    if (inner.indexOf('...') >= 0 || inner.indexOf('\u2026') >= 0) return true;
    if (end < 0) return false;
    from = end + 1;
  }
}
function judge(text) {
  const reds = [];
  const warns = [];
  const sh = shellHit(text);
  if (sh) reds.push('判据1 shell 残片「' + sh + '」。' + FIX);
  if (oddBacktick(text)) reds.push('判据2 反引号个数为奇数。' + FIX);
  const inn = inlineHit(text);
  if (inn) reds.push('判据3 内联执行形「' + inn + '」的引号串里有反引号。' + FIX);
  if (ellipsisWarn(text)) warns.push('判据4 逐字引文里有省略号（只警，不升红）');
  return { reds: reds, warns: warns };
}
function stripFences(md) {
  const fence = String.fromCharCode(96, 96, 96);
  return String(md || '').split(fence).map(function (part, i) { return i % 2 === 1 ? '' : part; }).join('');
}
function inlineFails(md) {
  return judge(stripFences(md)).reds.filter(function (line) { return line.indexOf('判据3') === 0; });
}
function inlineWarns(md) {
  return judge(stripFences(md)).warns;
}
function gitRun(deps, args) {
  if (deps && typeof deps.run === 'function') return deps.run('git', args);
  const r = cp.spawnSync('git', args, { encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}
function blockSign(md, deps) {
  const parent = /开刀父提交 = HEAD：([0-9a-f]{7,40})/.exec(String(md || ''));
  if (!parent) return '写入守卫：稿里没有开刀父提交，签锁前扫不到提交正文。' + FIX;
  const spec = parent[1] + '..HEAD';
  const r = gitRun(deps, ['log', '--format=%B%x1e', spec]);
  if (!r || r.status !== 0) return '写入守卫：git log ' + spec + ' 失败，不签锁。' + FIX;
  const parts = String(r.stdout || '').split('\x1e');
  let i;
  for (i = 0; i < parts.length; i += 1) {
    const body = parts[i];
    if (!String(body).trim()) continue;
    const sh = shellHit(body);
    if (sh) return '判据1 shell 残片「' + sh + '」。' + FIX;
    if (oddBacktick(body)) return '判据2 反引号个数为奇数。' + FIX;
  }
  return '';
}
function readArg(name) {
  const args = process.argv.slice(2);
  let i;
  for (i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === name) return args[i + 1] || '';
    if (a.indexOf(name + '=') === 0) return a.slice(name.length + 1);
  }
  return null;
}
function bodiesFromArgs() {
  const text = readArg('--text');
  const file = readArg('--file');
  const commit = readArg('--commit');
  const out = [];
  if (text != null) out.push(text);
  if (file != null) out.push(fs.readFileSync(file, 'utf8'));
  if (commit != null) {
    const range = commit.indexOf('..') >= 0 ? commit : commit;
    const args = commit.indexOf('..') >= 0
      ? ['log', '--format=%B%x1e', range]
      : ['show', '-s', '--format=%B', commit];
    const r = gitRun(null, args);
    if (!r || r.status !== 0) {
      process.stderr.write('[FAIL] git ' + args.join(' ') + ' 失败\n');
      process.exit(2);
    }
    String(r.stdout || '').split('\x1e').forEach(function (b) { if (String(b).trim()) out.push(b); });
  }
  return out;
}
function main() {
  const list = bodiesFromArgs();
  if (!list.length) {
    process.stderr.write('用法：node scripts/tenonrail-write-guard.cjs --text= | --file= | --commit=<rev|A..B>\n');
    process.exit(2);
  }
  let reds = 0;
  list.forEach(function (body) {
    const j = judge(body);
    j.reds.forEach(function (line) { reds += 1; process.stdout.write('[FAIL] ' + line + '\n'); });
    j.warns.forEach(function (line) { process.stdout.write('[WARN] ' + line + '\n'); });
  });
  if (!reds) process.stdout.write('[OK] 写入守卫：' + list.length + ' 段正文无红\n');
  process.exit(reds ? 2 : 0);
}
module.exports = {
  SHELL_BITS: SHELL_BITS,
  INLINE_HEADS: INLINE_HEADS,
  fold: fold,
  backtickCount: backtickCount,
  oddBacktick: oddBacktick,
  shellHit: shellHit,
  inlineHit: inlineHit,
  ellipsisWarn: ellipsisWarn,
  judge: judge,
  stripFences: stripFences,
  inlineFails: inlineFails,
  inlineWarns: inlineWarns,
  blockSign: blockSign
};
if (require.main === module) main();
