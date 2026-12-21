#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 落刀后引文重指（knife-parts/post-cut-cites，2026-11-23）
 *
 * 病（D1 批1 实测两次）：一刀把「现状」那几行删掉之后，稿与审结里
 *   `现状：content/x.js:42 \`global.X = …\`` 这类引文就永远「对不上唯一行」——
 *   因为 `line-drift` 只会拿原文去现网找唯一行，而原文已经被这一刀删了。
 * 于是 `--check` 红 → 机器物证没刷新 → 提交被「手改稿」拦 → 三审三核锁签不出来。
 *
 * 法：拿**落刀正文**当权威，按行把「锚」与「引文」按出现顺序配对（与 line-drift 同口径）。
 *   · 引文还在盘上 → 一点不碰；
 *   · 引文已不在盘上、且这一步有 `换成` 块 → 重指到新行并把引文换成新行原文；
 *   · 引文已不在盘上、而这一步是整段删除 → 写成「<路径>（本刀已删该行）」。
 * 标签：`现状：`/`缺口：` 在同一行被重指后改成 `实现点：`。
 *
 * 用法：
 *   node scripts/lib/knife-parts/post-cut-cites.cjs --plan=<稿> [--write]
 *   库：repin(text, landSteps, root, mdForPool) → {text, changed, notes}
 */

const fs = require('fs');
const path = require('path');

const ANCHOR_RE = /((?:[\w.\-\u4e00-\u9fff]+\/)+[\w.\-\u4e00-\u9fff]+\.[A-Za-z0-9]+):(\d+)/g;
const TICK_RE = /`([^`\n]{4,200})`/g;
const ANCHOR_SELF = /^[\w.\-\u4e00-\u9fff/]+\.[A-Za-z0-9]+:\d+(-\d+)?$/;

function lf(s) { return String(s == null ? '' : s).replace(/\r\n/g, '\n'); }
function readText(root, rel) {
  if (require('../tenonrail-product-surface.cjs').isDraftProductPath(rel)
      && !path.relative(root,path.resolve(__dirname,'../../..'))) {
    root=require('../tenonrail-paths.cjs').projectHome();
    if (!root) return null;
  }
  try { return lf(fs.readFileSync(path.join(root, String(rel).split('/').join(path.sep)), 'utf8')); }
  catch (e) { return null; }
}
function lineNoOf(text, needle) {
  if (!text || !needle) return 0;
  const rows = text.split('\n');
  for (let i = 0; i < rows.length; i += 1) if (rows[i].indexOf(needle) >= 0) return i + 1;
  return 0;
}
function existsIn(text, needle) { return !!text && !!needle && text.indexOf(needle) >= 0; }

/** 落刀步 → {file, oldText, newText}；file 空时按内容反查（newText 优先，oldText 兜底）。 */
function stepsOf(landSteps, md, root) {
  const raw = (landSteps || []).map(function (s) {
    return { file: String(s.file || '').replace(/\\/g, '/'), oldText: String(s.oldText || ''), newText: String(s.newText || '') };
  }).filter(function (s) { return s.oldText || s.newText; });
  if (!raw.length) return [];
  const pool = [];
  function push(rel) { if (rel && pool.indexOf(rel) < 0) pool.push(rel); }
  const m = String(md || '').match(/本刀产品文件清单[：:]\s*([^\n]+)/);
  if (m) m[1].split(/[、,，]/).map(function (x) { return x.trim(); }).forEach(push);
  const g = String(md || '').match(/本刀闸\/规范文件清单[：:]\s*([^\n]+)/);
  if (g) g[1].split(/[、,，]/).map(function (x) { return x.trim(); }).forEach(push);
  ['content/js', 'content/player-shell', 'content/css', 'regression/local', 'scripts', 'scripts/lib'].forEach(function (dir) {
    let ents = [];
    try { ents = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch (e2) { return; }
    ents.forEach(function (e) {
      if (e.isFile() && /\.(cjs|js|mjs|php|css|html)$/.test(e.name)) push(dir + '/' + e.name);
    });
  });
  const cache = {};
  function bodyOf(rel) {
    if (!Object.prototype.hasOwnProperty.call(cache, rel)) cache[rel] = readText(root, rel);
    return cache[rel];
  }
  return raw.map(function (s) {
    if (s.file) return s;
    const byNew = pool.filter(function (rel) { return existsIn(bodyOf(rel), s.newText); });
    if (byNew.length === 1) return Object.assign({}, s, { file: byNew[0] });
    const byOld = pool.filter(function (rel) { return existsIn(bodyOf(rel), s.oldText); });
    if (byOld.length === 1) return Object.assign({}, s, { file: byOld[0] });
    return s;   /* 文件不明的步：仍可按 oldText 对引文认，只是不能反查文件 */
  });
}

/**
 * 重指。只动「引文已不在盘上」的锚。
 * @returns {{text:string, changed:boolean, notes:string[]}}
 */
function repin(text, landSteps, root, mdForPool) {
  const src = lf(text);
  const steps = stepsOf(landSteps, mdForPool == null ? src : mdForPool, root);
  if (!steps.length) return { text: src, changed: false, notes: ['[引文] 没有可用的落刀步，跳过'] };
  const cache = {};
  function bodyOf(rel) {
    if (!Object.prototype.hasOwnProperty.call(cache, rel)) cache[rel] = readText(root, rel);
    return cache[rel];
  }
  const notes = [];
  let changed = false;
  let fence='';
  const out = src.split('\n').map(function (row, index, rows) {
    const technical = rows[index-1]==='## 施工依据（技术判断）' && rows[index+1]==='| # | 施工锚及取舍 |';
    const encode = value => technical ? value.replace(/&/g,'&amp;').replace(/\|/g,'&#124;')
      .replace(/</g,'&lt;').replace(/>/g,'&gt;') : /^\s*\|/.test(row) ? value.replace(/\|/g,'\\|') : value;
    // 标题保留原始交接，代码块保留原文与目标字面，只有论证中的行锚随施工更新。
    const mark=/^\s*(`{3,}|~{3,})/.exec(row);
    if (mark) {
      if (!fence) fence=mark[1];
      else if (mark[1][0]===fence[0] && mark[1].length>=fence.length && row.trim()===mark[1]) fence='';
      return row;
    }
    if (fence || /^#\s/.test(row) || row.indexOf('`') < 0) return row;
    /* ① 先按出现顺序配对：第 k 个锚 ↔ 第 k 条非锚引文。 */
    const anchors = [];
    ANCHOR_RE.lastIndex = 0;
    let am;
    while ((am = ANCHOR_RE.exec(row))) anchors.push({ rel: am[1], line: Number(am[2]), start: am.index, raw: am[0] });
    const ticks = [];
    TICK_RE.lastIndex = 0;
    let tm;
    while ((tm = TICK_RE.exec(row))) {
      if (ANCHOR_SELF.test(tm[1])) continue;
      ticks.push({ text: require('../tenonrail-draft-anchors.cjs').sourceQuote(tm[1],rows,index), size: tm[1].length, start: tm.index });
    }
    if (!anchors.length || !ticks.length) return row;
    // 从后往前替换，前面锚的坐标不受后面变长或变短的引文影响。
    let newRow = row;
    let rowChanged = false;
    for (let k = anchors.length-1; k >= 0; k -= 1) {
      const a = anchors[k];
      const end=a.start+a.raw.length;
      const wrapped=row[a.start-1]==='`' && row[end]==='`';
      const own=ticks.find(t=>t.start>=end+(wrapped?1:0) && !row.slice(end+(wrapped?1:0),t.start).trim());
      if (!own) continue;
      const body = bodyOf(a.rel);
      if (!body) continue;
      const choices = steps.filter(s=>s.oldText && s.file===a.rel && own.text.trim()
        && (s.oldText.includes(own.text.trim()) || (s.oldText.trim() && own.text.includes(s.oldText.trim()))));
      if (choices.length!==1) continue;
      const step=choices[0];
      const from=a.start-(wrapped?1:0);
      const to=own.start+own.size+2;
      if (existsIn(body,own.text)) {
        // 本刀保留的唯一原文也可能随前面的增行移位，不能让仍在窗口内的旧行号蒙混过关。
        if (!step.newText.includes(own.text) || body.indexOf(own.text)!==body.lastIndexOf(own.text)) continue;
        const actual=lineNoOf(body,own.text);
        if (!actual || actual===a.line) continue;
        newRow=newRow.slice(0,a.start)+a.rel+':'+actual+newRow.slice(end);
        changed=rowChanged=true;
        notes.push('[引文] '+a.rel+':'+a.line+' → '+actual+'（原行移位）');
        continue;
      }
      if (!step.newText) {
        rowChanged = true;
        changed = true;
        notes.push('[引文] ' + a.rel + ':' + a.line + ' → 本刀已删');
        const cutTo = a.rel + '（本刀已删该行）';
        newRow = newRow.slice(0, from) + cutTo + newRow.slice(to);
        continue;
      }
      const at = (function () {
        /* 多行块替换：按「旧块第 k 行 → 新块第 k 行」对应，再去盘上找那一行；
           整块当 needle 去 indexOf 永远找不到（2026-11-23 D2 实测：三处首包清单全红在这）。 */
        const oldLines = String(step.oldText || '').split('\n');
        const newLines = String(step.newText || '').split('\n');
        const q = own ? String(own.text).trim() : '';
        let k = 0;
        for (let i = 0; i < oldLines.length; i += 1) {
          if (q && oldLines[i].indexOf(q) >= 0) { k = i; break; }
        }
        const needle = String(newLines[Math.min(k, newLines.length - 1)] || newLines[0] || '').trim();
        return lineNoOf(body, needle) || lineNoOf(body, String(newLines[0] || '').trim());
      })();
      if (!at) continue;
      const newLine = String(body.split('\n')[at - 1] || '').trim().replace(/`/g, '').slice(0, 200);
      rowChanged = true;
      changed = true;
      notes.push('[引文] ' + a.rel + ':' + a.line + ' → ' + at + '（实现点）');
      const loc = a.rel + ':' + at;
      const cutTo2 = (wrapped ? '`'+loc+'`' : loc) + ' `' + encode(newLine) + '`';
      newRow = newRow.slice(0,from)+cutTo2+newRow.slice(to);
    }
    if (rowChanged) newRow = newRow.replace(/现状：|缺口：/, '实现点：');
    return newRow;
  }).join('\n');
  return { text: out, changed: changed || out !== src, notes: notes };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length===1 && argv[0]==='--self-check') {
    const r=selfCheck();
    for (const c of r.checks) console.log((c.ok?'[OK] ':'[FAIL] ')+c.name);
    process.exitCode=r.ok?0:1;
    return;
  }
  const planArg = (argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '').slice('--plan='.length);
  const write = argv.indexOf('--write') >= 0;
  if (!planArg) { console.error('[引文] 用法：--plan=<稿> [--write]'); process.exit(2); }
  const root = path.resolve(__dirname, '..', '..', '..');
  const rel = String(planArg).replace(/\\/g, '/');
  /* 2026-11-25b（第四轮自查）：原实现 --plan=../../evil.md --write 可写仓库外任意文件。
     先过 root 边界，越界一律拒（含绝对路径与盘符）。 */
  const norm = path.posix.normalize(rel);
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || norm === '..' || norm === '.'
    || norm.indexOf('../') === 0) {
    console.error('[引文] 越权路径（不许越出仓库根）：' + rel);
    process.exit(2);
  }
  const abs = path.resolve(root, norm.split('/').join(path.sep));
  const back = path.relative(root, abs);
  if (back === '..' || back.indexOf('..' + path.sep) === 0 || path.isAbsolute(back)) {
    console.error('[引文] 越权路径（不许越出仓库根）：' + rel);
    process.exit(2);
  }
  let md = '';
  try { md = fs.readFileSync(abs, 'utf8'); } catch (e) { console.error('[引文] 读不到稿：' + rel); process.exit(2); }
  const km = require('../tenonrail-knife-machine.cjs');
  const land = km.parseLand(md, []);
  const r = repin(md, land.steps || [], root, md);
  r.notes.forEach(function (n) { console.log(n); });
  if (!r.changed) { console.log('[引文] 无需重指'); process.exit(0); }
  if (write) {
    fs.writeFileSync(abs, r.text, 'utf8');
    try { require('../tenonrail-machine-ledger.cjs').record(root, 'renew', rel, { by: 'post-cut-cites' }); } catch (e) { /* 记账失败不挡 */ }
    console.log('[引文] 已写回 ' + rel + '（' + r.notes.length + ' 处）');
  } else {
    console.log('[引文] 干跑：将重指 ' + r.notes.length + ' 处（加 --write 才落盘）');
  }
  process.exit(0);
}

function selfCheck() {
  const os=require('node:os');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-cites-'));
  const file='sample/x.css';
  const target=path.join(dir,file);
  const checks=[];
  try {
    fs.mkdirSync(path.dirname(target));
    fs.writeFileSync(target,'new first line\nnew2\n');
    const first=file+':6 `old1`', other='`'+file+':9` `old second`';
    const title='# 原始需求 '+first;
    const body=first+'、'+other;
    const stable=[title,'```',body,'```',file+':5 `unrelated`'].join('\n');
    const steps=[{file,oldText:'old1',newText:'new first line'},{file,oldText:'old second',newText:'new2'}];
    const r=repin(stable+'\n'+body,steps,dir);
    const expected=stable+'\n'+file+':1 `new first line`、`'+file+':2` `new2`';
    checks.push({name:'更新两个引文不改原话与代码块，反引号成对且重复执行无改动',ok:r.text===expected
      && r.notes.length===2 && !repin(r.text,steps,dir).changed});
    checks.push({name:'拒绝错件、歧义、无引文，删除时引号不残留',
      ok:!repin(first,[{...steps[0],file:'other.css'}],dir).changed
        && !repin(first,[steps[0],steps[0]],dir).changed && !repin(file+':6 文本 `old1`',steps,dir).changed
        && repin(other,[{...steps[1],newText:''}],dir).text===file+'（本刀已删该行）'});
    const technical = q => ['## 施工依据（技术判断）',q,'| # | 施工锚及取舍 |'].join('\n');
    const before = technical(file+':1 `&lt;i&gt;old&lt;/i&gt;`、'+file+':2 `kept row`');
    const after = technical(file+':1 `&lt;svg&gt;&amp;lt;&lt;/svg&gt;`、'+file+':3 `kept row`');
    const edits=[{file,oldText:'<i>old</i>',newText:'<svg>&lt;</svg>'},{file,oldText:'kept row',newText:'added\nkept row'}];
    fs.writeFileSync(target,'<svg>&lt;</svg>\nadded\nkept row\n');
    const patched=repin(before,edits,dir);
    checks.push({name:'施工说明按原编码重钉，保留相邻引文和已移位的原行',ok:patched.text===after && !repin(after,edits,dir).changed});
  } finally {
    if (fs.existsSync(target)) fs.unlinkSync(target);
    fs.rmdirSync(path.dirname(target));
    fs.rmdirSync(dir);
  }
  return {ok:checks.every(c=>c.ok),checks};
}

module.exports = { repin, stepsOf, selfCheck };

if (require.main === module) main();
