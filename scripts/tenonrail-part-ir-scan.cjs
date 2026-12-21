#!/usr/bin/env node
'use strict';
/**
 * 零件交换物（ir）批量扫描器 · 2026-12-07
 *
 * 为什么存在：零件册要登记「这台机器产出什么、谁消费」，153 个零件手写不现实，
 * 而 AI 凭印象填等于编。本件只做一件事：**从源码的真实写盘调用挖证据**。
 *
 * 判据（三档，不猜）：
 *   ① 0 处写盘调用               ⇒ ir = 「无（查询型：0 处写盘…）」
 *   ② 有写盘且有可解析产物路径    ⇒ ir = 「产物：…；消费方：…」
 *   ③ 有写盘但路径不可静态解析    ⇒ 不写（留待人工），并在报告里点名
 *
 * 用法：
 *   node scripts/tenonrail-part-ir-scan.cjs --check            只读：报告三档统计与③的清单
 *   node scripts/tenonrail-part-ir-scan.cjs --out=<路径>        把补好 ir 的零件册写到该路径（不覆盖原册）
 *   node scripts/tenonrail-part-ir-scan.cjs --self-check
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PARTS = path.join(ROOT, 'regression/manifests/arch-parts.json');

function entryScript(entry) {
  const m = /scripts\/([A-Za-z0-9_\-./]+\.cjs)/.exec(String(entry || ''));
  return m ? m[1] : '';
}

/** 从写盘调用里挖产物路径（含 const 间接引用） */
function artifactsOf(src) {
  const lines = String(src || '').split(/\r?\n/);
  const consts = {};
  lines.forEach(function (l) {
    const c = /^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(.+)$/.exec(l);
    if (!c) return;
    const lit = /['"`]([^'"`]*?(?:regression|docs)\/[^'"`]*?)['"`]/.exec(c[2]);
    if (lit) { consts[c[1]] = lit[1]; return; }
    /* 分段 join：把 RHS 的全部字符串字面量拼成一路径（path.join(ROOT,"docs","wip","x.jsonl")）。 */
    const segs = c[2].match(/['"]([^'"]+)['"]/g);
    if (segs && /\.(json|jsonl|md|lock|txt|html)$/i.test(c[2])) {
      consts[c[1]] = segs.map(function (x) { return x.replace(/['"]/g, ""); }).join("/");
    }
  });
  const out = new Set();
  let writes = 0;
  lines.forEach(function (l) {
    /* stdout/stderr.write 不是写盘：它们是查询型机器的输出方式。
       实证：part-registry 只读 arch-parts，却因 process.stdout.write 被判成「产物：arch-parts.json」。 */
    const isFileWrite = /writeFileSync|appendFileSync|\.append\(|\.record\(/.test(l)
      || (/\.write\(/.test(l) && !/(?:stdout|stderr)\.write\(/.test(l));
    if (!isFileWrite) return;
    writes += 1;
    const lits = l.match(/['"`]([^'"`]*?(?:regression|docs)\/[^'"`]*?\.(?:json|jsonl|md|lock))['"`]/g) || [];
    lits.forEach(function (s) { out.add(s.replace(/['"`]/g, '')); });
    /* 册约定：books.append("<kind>") / mm.write("<kind>") / .append("<kind>") ⇒ docs/_机器账本/册/<kind>.jsonl。
       已实证：summon / work-report / bypass-log / console-dispatch 都是这个约定。 */
    const kindM = /\.append\(\s*['"]([\w-]+)['"]/.exec(l) || /\.write\(\s*['"]([\w-]+)['"]/.exec(l);
    if (kindM) out.add("docs/_机器账本/册/" + kindM[1] + ".jsonl");
    Object.keys(consts).forEach(function (k) {
      if (new RegExp('\\b' + k + '\\b').test(l)) out.add(consts[k]);
    });
  });
  /* 只收文件形态：目录不是交换物。 */
  const filesOnly = Array.from(out).filter(function (x) { return /\.(json|jsonl|md|lock|txt|html)$/i.test(String(x)); });
  return { writes: writes, artifacts: Array.from(new Set(filesOnly)) };
}

function consumersOf(rel, selfRel) {
  const base = path.basename(rel);
  const hits = [];
  function walk(dir) {
    let es = [];
    try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    es.forEach(function (e) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); return; }
      if (!/\.(cjs|js|mjs)$/.test(e.name)) return;
      const rel2 = p.replace(ROOT + '/', '').replace(/\\/g, '/');
      if (rel2 === selfRel) return;
      let t = '';
      try { t = fs.readFileSync(p, 'utf8'); } catch (e2) { return; }
      if (t.indexOf(rel) >= 0 || t.indexOf(base) >= 0) {
        const relInRepo = rel2.replace(/^.*?\/tenonrail\//, "").replace(/^[A-Za-z]:\//, "");
        if (hits.indexOf(relInRepo) < 0) hits.push(relInRepo);
      }
    });
  }
  walk(path.join(ROOT, 'scripts'));
  walk(path.join(ROOT, 'regression'));
  return hits.slice(0, 3);
}

function scan() {
  const j = JSON.parse(fs.readFileSync(PARTS, 'utf8'));
  const res = { query: [], filled: [], unresolved: [], skipped: [] };
  j.parts.forEach(function (part) {
    if (part.ir) { res.skipped.push(part.id); return; }
    const rel = entryScript(part.entry);
    if (!rel) { res.skipped.push(part.id); return; }
    let src = '';
    try { src = fs.readFileSync(path.join(ROOT, 'scripts', rel), 'utf8'); } catch (e) { res.skipped.push(part.id); return; }
    const a = artifactsOf(src);
    if (a.writes === 0) {
      part.ir = '无（查询型：' + rel + ' 0 处写盘调用，只输出到 stdout）';
      res.query.push(part.id);
      return;
    }
    if (!a.artifacts.length) { res.unresolved.push(part.id); return; }
    const cons = [];
    a.artifacts.forEach(function (x) { consumersOf(x, 'scripts/' + rel).forEach(function (c) { if (cons.indexOf(c) < 0) cons.push(c); }); });
    part.ir = '产物：' + a.artifacts.slice(0, 3).join('、')
      + (cons.length ? '；消费方：' + cons.slice(0, 3).join('、') : '；消费方：未检出');
    res.filled.push(part.id);
  });
  return { json: j, res: res };
}

const argv = process.argv.slice(2);
if (argv.indexOf('--self-check') >= 0) {
  const c = [];
  const t = function (n, ok) { c.push({ n: n, ok: !!ok }); };
  const a0 = artifactsOf('const X = "docs/a/b.json";\nfs.writeFileSync(X, "1");');
  t('const 间接引用能解出产物路径', a0.artifacts.indexOf('docs/a/b.json') >= 0);
  const a1 = artifactsOf('console.log("hi");');
  t('无写盘时 writes=0（查询型判据）', a1.writes === 0);
  const a2 = artifactsOf('fs.writeFileSync(dyn, "1");');
  t('写盘但路径不可解析时 artifacts 为空（不猜）', a2.writes === 1 && a2.artifacts.length === 0);
  t('entry 解析出脚本相对路径', entryScript('node scripts/lib/x.cjs') === 'lib/x.cjs');
  console.log(c.map(function (x) { return (x.ok ? '[OK] ' : '[FAIL] ') + x.n; }).join('\n'));
  process.exit(c.every(function (x) { return x.ok; }) ? 0 : 1);
}

const outArg = (argv.filter(function (a) { return a.indexOf('--out=') === 0; })[0] || '').slice(6);
const r = scan();
console.log('[ir-scan] 查询型（写「无」）=' + r.res.query.length
  + '  有产物=' + r.res.filled.length
  + '  路径不可解（留空待人工）=' + r.res.unresolved.length
  + '  已有 ir 或无法定位=' + r.res.skipped.length);
if (r.res.unresolved.length) console.log('  待人工：' + JSON.stringify(r.res.unresolved.slice(0, 12)));
if (outArg) {
  fs.writeFileSync(outArg, JSON.stringify(r.json, null, 2) + '\n', 'utf8');
  console.log('[ir-scan] 已写到 ' + outArg);
  process.exit(0);
}
process.exit(0);
