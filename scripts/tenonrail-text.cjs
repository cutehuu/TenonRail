#!/usr/bin/env node
'use strict';
/**
 * 文本读写与量数工具（UTF-8 原生）—— 专治 PowerShell 中文编码坑
 *
 * 为什么要有它（2026-12-09 主人令）：
 *   Windows PowerShell 的 Get-Content/Set-Content 默认按系统代码页（中文系统=GBK/936），
 *   而仓里文件是 UTF-8 ⇒ 读进来就乱码；乱码后 ConvertFrom-Json 仍能解析成功（结构对、值错），
 *   于是「计数/匹配」全假，而且不报错。`pwsh -Command "...中文..."` 传参也会把非 ASCII 变成 '?'。
 *
 * 用法（全部 UTF-8，不经过 shell 转码）：
 *   node tenonrail-text.cjs read  <file>                        输出全文
 *   node tenonrail-text.cjs count <file> <词> [词2 ...]          各词出现次数（子串，区分大小写）
 *   node tenonrail-text.cjs grep  <file|dir> <正则> [--ext=.md]  逐行匹配，输出 file:line: 内容
 *   node tenonrail-text.cjs json  <file> [点路径]                解析 JSON，可取值 a.b[0].c
 *   node tenonrail-text.cjs gitstatus [--repo=<仓>]                git status 分组，中文路径解码（.gitignore 八进制转义）
 *   node tenonrail-text.cjs --self-check                         自检（含中文往返、计数、grep、json、八进制解码）
 */

const fs = require('node:fs');
const path = require('node:path');

/** 读文本：强制 UTF-8，去掉 BOM。 */
function readText(p) {
  return fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
}

/** 读 JSON：UTF-8 + BOM 容忍。 */
function readJson(p) {
  return JSON.parse(readText(p));
}

/** 写文本：UTF-8 无 BOM。 */
function writeText(p, s) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s, 'utf8');
}

/** 某词出现次数（子串，不重叠）。 */
function countOf(text, word) {
  if (!word) return 0;
  let n = 0;
  let i = 0;
  while ((i = text.indexOf(word, i)) >= 0) { n++; i += word.length; }
  return n;
}

/** 递归收集文件。 */
function walkFiles(p, ext) {
  const out = [];
  const st = fs.statSync(p);
  if (st.isFile()) return [p];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (['.git', 'node_modules', 'releases', '.tenonrail'].indexOf(e.name) >= 0) continue;
      const fp = path.join(d, e.name);
      if (e.isDirectory()) walk(fp);
      else if (!ext || fp.endsWith(ext)) out.push(fp);
    }
  })(p);
  return out;
}

/** 按点路径取值：a.b[0].c */
function pickPath(obj, dotted) {
  if (!dotted) return obj;
  const parts = String(dotted).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cur = obj;
  for (const k of parts) {
    if (cur == null) return undefined;
    cur = cur[k];
  }
  return cur;
}

function selfCheck() {
  const checks = [];
  const ck = function (n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading == null ? '' : reading).slice(0, 60) }); };
  const os = require('node:os');
  const tmp = path.join(os.tmpdir(), 'tenonrail-text-sc-' + process.pid);
  try {
    const zh = '鲁班锁 · 已开机\n域名 example.com 与 OSS 端点\n';
    writeText(path.join(tmp, 'a.txt'), zh);
    const back = readText(path.join(tmp, 'a.txt'));
    ck('中文往返不失真', back === zh, JSON.stringify(back.slice(0, 12)));
    ck('count 数得准（中文）', countOf(back, '鲁班锁') === 1, countOf(back, '鲁班锁'));
    ck('count 数得准（英文子串）', countOf(back, 'example.com') === 1);
    ck('count 数不重叠', countOf('aaaa', 'aa') === 2, countOf('aaaa', 'aa'));
    writeText(path.join(tmp, 'b.json'), JSON.stringify({ 名称: '鲁班锁', 项: [{ 值: 1 }] }));
    const j = readJson(path.join(tmp, 'b.json'));
    ck('JSON 中文键可读', j['名称'] === '鲁班锁', j['名称']);
    ck('点路径取值（含数组）', pickPath(j, '项[0].值') === 1);
    writeText(path.join(tmp, 'c.txt'), '第一行\n第二行含欠账\n第三行\n');
    const lines = readText(path.join(tmp, 'c.txt')).split(/\r?\n/).filter(function (l) { return l.indexOf('欠账') >= 0; });
    ck('八进制转义解码（git 路径）', decodeQuoted('"docs/\\346\\234\\272\\345\\231\\250"') === 'docs/机器', decodeQuoted('"docs/\\346\\234\\272\\345\\231\\250"'));
    ck('grep 语义（中文匹配）', lines.length === 1, lines[0]);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 临时件不构成判据 */ }
  }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

/**
 * 解码 git 对非 ASCII 路径的 C 风格八进制转义：
 *   "docs/\345\217\202\350\200\203" → docs/参考
 * 为什么放在这里：PowerShell 处理这些转义会把中文搞坏，而 node 原生 UTF-8 不会。
 */
function decodeQuoted(s) {
  if (!(s.length >= 2 && s.startsWith('"') && s.endsWith('"'))) return s;
  const body = s.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\' && /[0-7]{3}/.test(body.slice(i + 1, i + 4))) { bytes.push(parseInt(body.slice(i + 1, i + 4), 8)); i += 3; }
    else if (c === '\\' && body[i + 1] === '"') { bytes.push(0x22); i++; }
    else if (c === '\\' && body[i + 1] === '\\') { bytes.push(0x5c); i++; }
    else bytes.push(...Buffer.from(c, 'utf8'));
  }
  return Buffer.from(bytes).toString('utf8');
}

/**
 * git status 分组输出（中文路径已解码）。
 * @returns {{ok:boolean, counts:object, items:Array}}
 */
function gitStatus(repo) {
  const { execFileSync } = require('node:child_process');
  const out = execFileSync('git', ['-c', 'safe.directory=*', 'status', '--porcelain'], {
    cwd: repo, encoding: 'utf8', windowsHide: true,
  });
  const groups = { M: [], A: [], D: [], Q: [], R: [] };
  for (const ln of out.split(/\r?\n/).filter(Boolean)) {
    const code = ln.slice(0, 2).trim();
    const p = decodeQuoted(ln.slice(3).trim());
    if (code === 'M' || code === 'MM') groups.M.push(p);
    else if (code === 'A') groups.A.push(p);
    else if (code === 'D') groups.D.push(p);
    else if (code === '??') groups.Q.push(p);
    else if (code === 'R') groups.R.push(p);
    else groups.A.push(code + ' ' + p);
  }
  return { ok: true, counts: { M: groups.M.length, A: groups.A.length, D: groups.D.length, Q: groups.Q.length, R: groups.R.length }, groups: groups };
}
function main(argv) {
  const cmd = argv[0] || '';
  if (cmd === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
    console.log('[文本工具] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  if (cmd === 'read') {
    if (!argv[1]) { console.error('用法：read <file>'); return 2; }
    process.stdout.write(readText(argv[1]));
    return 0;
  }
  if (cmd === 'count') {
    if (!argv[1] || !argv[2]) { console.error('用法：count <file> <词> [词2 ...]'); return 2; }
    const text = readText(argv[1]);
    const words = argv.slice(2);
    let any = false;
    words.forEach(function (w) {
      const n = countOf(text, w);
      if (n > 0) any = true;
      console.log(n + '\t' + w);
    });
    return any ? 0 : 1;
  }
  if (cmd === 'grep') {
    if (!argv[1] || !argv[2]) { console.error('用法：grep <file|dir> <正则> [--ext=.md]'); return 2; }
    const extArg = argv.filter(function (a) { return a.indexOf('--ext=') === 0; })[0];
    const ext = extArg ? extArg.slice(6) : '';
    const re = new RegExp(argv[2], 'u');
    let hits = 0;
    walkFiles(argv[1], ext).forEach(function (f) {
      const lines = readText(f).split(/\r?\n/);
      lines.forEach(function (l, i) {
        if (re.test(l)) { hits++; console.log(f + ':' + (i + 1) + ': ' + l.trim().slice(0, 200)); }
      });
    });
    return hits ? 0 : 1;
  }
  if (cmd === 'gitstatus') {
    const repoArg = (argv.find(function (a) { return a.indexOf('--repo=') === 0; }) || '').slice(7);
    const repo = repoArg || process.cwd();
    const r = gitStatus(repo);
    console.log('  修改 M=' + r.counts.M + '  删除 D=' + r.counts.D + '  未跟踪 ??=' + r.counts.Q + '  重命名 R=' + r.counts.R);
    ['M', 'D', 'Q', 'R'].forEach(function (k) {
      if (!r.groups[k].length) return;
      console.log('--- ' + k + ' ---');
      r.groups[k].forEach(function (p) { console.log('  ' + p); });
    });
    return 0;
  }
  if (cmd === 'json') {
    if (!argv[1]) { console.error('用法：json <file> [点路径]'); return 2; }
    const v = pickPath(readJson(argv[1]), argv[2] || '');
    process.stdout.write((typeof v === 'string' ? v : JSON.stringify(v, null, 2)) + '\n');
    return 0;
  }
  console.error('用法：read|count|grep|json|gitstatus|--self-check');
  return 2;
}

module.exports = { decodeQuoted: decodeQuoted, gitStatus: gitStatus, readText: readText, readJson: readJson, writeText: writeText, countOf: countOf, pickPath: pickPath, walkFiles: walkFiles, selfCheck: selfCheck };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
