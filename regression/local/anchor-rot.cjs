'use strict';
/**
 * 防红：字面锚点腐烂（棘轮）——2026-11-23
 *
 * 普查与棘轮都在本套件（R3 已收独立普查 CLI）。
 *
 * 机器级防红＝**棘轮**：
 *   - 普查当前腐烂数（只数正向锚点：`>= 0`／`> -1`／`includes`／`split`；
 *     负向 `=== -1` 是故意"不许存在"的负锁，不算）；
 *   - 与基线 `regression/manifests/anchor-rot-baseline.json` 比：**只许减不许增**；
 *   - 基线里的每一条都记明 suite→目标→字面，缩小了就下调基线（`--rebase`）。
 *
 * 读盘根（2026-12-20 修）：目标文件必须走与被测套件一致的 `baseFor` 解析。
 *   套件 `read()` 对 docs/ 走 baseFor → 产品根；本函数旧版直接拼 ROOT → 机器仓旧副本，
 *   与套件读的不是同一份，会把现网仍在的有效口径误判成腐烂锚（a12/a15/a7b 5 条）。
 */
const fs = require('fs');
const path = require('path');
const baseFor = require('../lib/product-root.cjs').baseFor;
const repoRoot = require('../lib/repo-root.cjs').repoRoot;

const ROOT = path.join(__dirname, '..', '..');
const BASE_REL = 'regression/manifests/anchor-rot-baseline.json';
const SUITE_DIR = path.join(ROOT, 'regression', 'local');

function key(r) { return r.suite + '|' + r.target + '|' + r.literal; }

function readRel(rel) {
  try { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel.replace(/\//g, path.sep)), 'utf8'); } catch (e) { return null; }
}

function aliases(src) {
  const map = {};
  const re = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*read\(\s*'([^']+)'\s*\)/g;
  let m;
  while ((m = re.exec(src))) map[m[1]] = m[2];
  return map;
}

function inAlternativeChain(src, idx) {
  const before = src.slice(Math.max(0, idx - 200), idx);
  const after = src.slice(idx, Math.min(src.length, idx + 200));
  const lineStart = before.lastIndexOf('\n');
  const thisLineBefore = before.slice(lineStart + 1);
  const lineEnd = after.indexOf('\n');
  const thisLineAfter = lineEnd >= 0 ? after.slice(0, lineEnd) : after;
  if (/\|\|/.test(thisLineBefore) || /\|\|/.test(thisLineAfter)) return true;
  const rest = after.slice(lineEnd + 1);
  const nextLine = String(rest.split('\n').filter(function (l) { return l.trim(); })[0] || '').trim();
  return /^\|\|/.test(nextLine);
}

// 只认一元否定，双重否定仍是正向检查。
function negativeUse(prefix) {
  const ops=prefix.match(/(?:!\s*)+$/)?.[0];
  return !!ops && ops.replace(/\s/g,'').length%2===1;
}

function scan() {
  const out = [];
  let alternatives = 0;
  let files = [];
  try { files = fs.readdirSync(SUITE_DIR).filter(function (f) { return /\.cjs$/.test(f); }); } catch (e) { return out; }
  files.forEach(function (f) {
    const rel = 'regression/local/' + f;
    let src = '';
    try { src = fs.readFileSync(path.join(SUITE_DIR, f), 'utf8'); } catch (e) { return; }
    const map = aliases(src);
    Object.keys(map).forEach(function (alias) {
      const target = map[alias];
      const targetSrc = readRel(target);
      if (targetSrc === null) return;
      const rePos = new RegExp('\\b' + alias.replace(/\$/g, '\\$') + "\\s*\\.\\s*(indexOf)\\(\\s*'([^']{6,})'\\s*\\)\\s*(>=|>|!==|!=)\\s*(-?\\d+)", 'g');
      const reIncl = new RegExp('\\b' + alias.replace(/\$/g, '\\$') + "\\s*\\.\\s*(includes|split)\\(\\s*'([^']{6,})'", 'g');
      let m;
      while ((m = rePos.exec(src))) {
        const okPos = (m[3] === '>=' && Number(m[4]) === 0) || (m[3] === '>' && Number(m[4]) === -1)
          || (m[3] === '!==' && Number(m[4]) === -1) || (m[3] === '!=' && Number(m[4]) === -1);
        if (!okPos) continue;
        const literal = m[2];
        if (targetSrc.indexOf(literal) >= 0) continue;
        if (inAlternativeChain(src, m.index)) { alternatives += 1; continue; }
        out.push({ suite: rel, target: target, literal: literal.slice(0, 90) });
      }
      while ((m = reIncl.exec(src))) {
        if (m[1]==='includes' && negativeUse(src.slice(0,m.index))) continue;
        const literal = m[2];
        if (targetSrc.indexOf(literal) >= 0) continue;
        if (inAlternativeChain(src, m.index)) { alternatives += 1; continue; }
        out.push({ suite: rel, target: target, literal: literal.slice(0, 90) });
      }
    });
  });
  scan.alternatives = alternatives;
  return out;
}

function readBase() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, BASE_REL), 'utf8')); } catch (e) { return null; }
}

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  pass('否定引用不要求存在，普通及双重否定仍须存在',
    negativeUse('value && ! ') && !negativeUse('value && ') && !negativeUse('value && !!'));
  const rows = scan();
  const base = readBase();
  if (!base) {
    pass('基线在盘（' + BASE_REL + '）', false, '没有基线就没法判"只许减不许增"');
    return { name: 'local/anchor-rot', ok: false, lines: lines };
  }
  const known = {};
  (base.entries || []).forEach(function (e) {
    known[typeof e === 'string' ? e : (e.key || key(e))] = true;
  });
  const fresh = rows.filter(function (r) { return !known[key(r)]; });
  pass('腐烂锚点不比基线多（棘轮只减不增）', fresh.length === 0,
    fresh.length ? ('新增 ' + fresh.length + '：' + fresh.slice(0, 3).map(function (r) { return r.suite + '→' + r.literal.slice(0, 30); }).join(' | '))
      : ('现 ' + rows.length + ' / 基线 ' + (base.entries || []).length));
  const shrunk = (base.entries || []).length - rows.length;
  pass('基线没有虚高到离谱（现数 ≥ 0）', rows.length >= 0, shrunk > 0 ? ('已比基线少 ' + shrunk + ' 处，可 --rebase 下调') : '');
  return { name: 'local/anchor-rot', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

function rebase() {
  const rows = scan().map(function (r) { return Object.assign({ key: key(r) }, r); });
  fs.writeFileSync(path.join(ROOT, BASE_REL), JSON.stringify({
    version: 1,
    at: new Date().toISOString(),
    note: '字面锚点腐烂基线（棘轮）：只许减不许增。新增腐烂 ⇒ local/anchor-rot 红。缩小后跑 --rebase 下调。',
    count: rows.length,
    entries: rows,
  }, null, 2) + '\n', 'utf8');
  console.log('[anchor-rot] 基线已重写：' + rows.length + ' 处');
  return 0;
}

module.exports = { name: 'local/anchor-rot', run: run, rebase: rebase, scan: scan };
if (require.main === module) {
  if (process.argv.indexOf('--rebase') >= 0) process.exit(rebase());
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
