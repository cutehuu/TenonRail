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
 *   node tenonrail-text.cjs read <file> --lines=12-20,44 [--known=上次view]
 *   node tenonrail-text.cjs read <file> --find=关键词 [--around=2] [--known=上次view]
 *   node tenonrail-text.cjs read <file> --lines=2-5 --find=词一 --find=词二 --with-hash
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
    const piece=path.join(tmp,'c.txt');
    const config=['--find=欠账','--around=0'],v=viewText(piece,config),known='--known='+v.view;
    const repeat=viewText(piece,[...config,known]);
    ck('原视图复读不返正文，换位置、文件或范围必须重读',
      v.blocks[0].start===2 && repeat.unchanged && !repeat.blocks &&
      !viewText(piece,['--lines=2',known]).unchanged && !viewText(path.join(tmp,'a.txt'),[known]).unchanged);
    const joined=viewText(piece,['--lines=2-3,1-2,2']).blocks;
    ck('重叠区间不重复，首尾和中文完整',joined.length===1 && joined[0].text===readText(piece).trimEnd());
    const combined=viewText(piece,['--lines=1','--find=欠账','--find=第三','--around=0','--with-hash']);
    ck('行号和多个关键词合并，重叠只出一次，原件摘要与所读字节一致',combined.blocks.length===1 &&
      combined.blocks[0].text===joined[0].text && combined.sha256===
        require('node:crypto').createHash('sha256').update(fs.readFileSync(piece)).digest('hex') &&
      viewText(piece,['--find=欠账','--find=第三','--around=0','--known='+combined.view]).unchanged===false);
    writeText(piece,'第一行\n第二行含新账\n第三行\n');
    const rejects=opts=>{try{viewText(piece,opts);return false;}catch{return true;}};
    ck('同长度改字、未命中、越界和错摘要都不能静默复用',rejects([...config,known]) &&
      rejects(['--lines=0']) && rejects(['--lines=1-99']) && rejects(['--known=a']) &&
      viewText(piece,['--lines=2',known]).blocks[0].text==='第二行含新账');
    ck('多词有一项未命中也不交付残片，重复参数和混合越界同样拒绝',
      rejects(['--find=新账','--find=欠账','--known='+combined.view]) && rejects(['--lines=1','--lines=2']) &&
      rejects(['--lines=1-99','--find=新账']) && rejects(['--with-hash','--with-hash']));
    writeText(piece,'第一行\n第二行含欠账\n第三行\n');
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
// 仅读取者明确带回上次的视图摘要时省略正文。仍从磁盘读字节，不能用时间或大小猜测。
function viewText(file,args) {
  const options=new Map(),terms=new Set();
  for(const arg of args) {
    if(arg==='--with-hash' && !options.has('hash')){options.set('hash',true);continue;}
    const m=/^--(known|lines|find|around)=(.+)$/.exec(arg);
    if(!m || options.has(m[1]))throw Error('参数缺失或重复，仅 --find 可按不同关键词重复');
    if(m[1]==='find'){
      if(terms.has(m[2]))throw Error('关键词重复');
      terms.add(m[2]);
    } else options.set(m[1],m[2]);
  }
  const known=options.get('known'),range=options.get('lines'),radius=options.get('around')??'2';
  if(known && !/^[0-9a-f]{64}$/.test(known))throw Error('视图摘要不完整');
  if((options.has('around') && !terms.size) || !/^\d{1,5}$/.test(radius))throw Error('扩展行数仅用于关键词');
  const bytes=fs.readFileSync(file);
  const sum=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
  const sha256=sum(bytes),find=terms.size>1?[...terms]:[...terms][0];
  const view=sum(JSON.stringify([1,path.resolve(file),sha256,range,find,Number(radius)]));
  const result=options.has('hash')?{view,sha256}:{view};
  const source=bytes.toString('utf8').replace(/^\uFEFF/,'');
  const lines=source.split(/\r?\n/);
  const spans=[];
  if(range){
    for(const part of range.split(',')){
      const match=/^([1-9]\d*)(?:-([1-9]\d*))?$/.exec(part);
      const a=Number(match?.[1]),b=Number(match?.[2]??a);
      if(!match || b<a || b>lines.length)throw Error('行号不存在或顺序错误');
      spans.push([a,b]);
    }
  }
  for(const term of terms){
    const before=spans.length;
    for(let i=0;i<lines.length;i++)if(lines[i].includes(term))
      spans.push([Math.max(1,i+1-Number(radius)),Math.min(lines.length,i+1+Number(radius))]);
    if(spans.length===before)throw Error('关键词未命中：'+term);
  }
  if(view===known)return {...result,unchanged:true};
  if(!spans.length)return {...result,unchanged:false,text:source};
  spans.sort((a,b)=>a[0]-b[0]);
  const merged=[];
  for(const [a,b] of spans){
    const prev=merged.at(-1);
    if(prev && a<=prev[1]+1)prev[1]=Math.max(prev[1],b);
    else merged.push([a,b]);
  }
  return {...result,unchanged:false,blocks:merged.map(([start,end])=>({start,end,text:lines.slice(start-1,end).join('\n')}))};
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
    if(argv.length>2 && argv.slice(2).some(x=>/^--(?:lines|find|around|known|with-hash)(?:=|$)/.test(x))) {
      try { console.log(JSON.stringify(viewText(argv[1],argv.slice(2))));return 0; }
      catch(error) {console.error('[文本工具] '+error.message);return 2;}
    }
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
