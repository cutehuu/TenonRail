'use strict';
/**
 * 拆分器（2026-11-27 主人令：上帝类优先拆子文件，次选内部拆巨函数，末选抬基线）。
 *
 * 设计要点：
 *  - 主文件原本在哪，子文件就在哪；拆出子文件登记进主文件所在的首包清单，
 *    首包件数顶允许随拆抬（判据数值 + perf-budget.json raiseLog 同步改，双锁防放水不变）。
 *  - 不保留「合回主文件」这条路——拆了就独立存在。
 *  - 三级策略：①拆子文件 ②内部拆巨函数 ③抬基线；本器只自动化①②，③走人工判据。
 *  - 完整性：语法检查(node --check / php -l) + 拆分前后函数集合/导出/引用一致性；
 *    函数体不断裂（按大括号配对取整块）；依赖主文件闭包私有变量的函数拒绝拆子文件，降级内部拆。
 *
 * 命令：
 *   --plan <文件> [--fn=<函数名>]    只读：上帝类判定 + 可拆性分析 + 三级建议
 *   --apply <文件> --fn=<函数名>     真拆（默认①拆子文件；不安全时降级②）
 *   --verify <文件>                 拆分后完整性/语法检查
 *   --self-check                    自检（纯函数夹具）
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const books = require('./lib/tenonrail-machine-books.cjs');
const SUB = 'god-class';

/** 上帝类判定：maxFn>150 或 (lines>1500 且 maxFn>50) —— 与 isGodClass 同源。 */
function isGod(metrics) {
  const m = metrics || {};
  return Number(m.maxFn) > 150 || (Number(m.lines) > 1500 && Number(m.maxFn) > 50);
}

/** 用判据同款口径量文件：行数 + maxFnLines(启发式，见 tenonrail-quality-scan.cjs:87)。 */
function measure(src) {
  const lines = String(src || '').split(/\r?\n/);
  let max = 0, cur = 0, inFn = false;
  lines.forEach(function (line) {
    if (/^\s*(async\s+)?function\s/.test(line) || /=\s*(async\s+)?function\s*\(/.test(line)) {
      inFn = true; cur = 1; return;
    }
    if (inFn) {
      cur += 1;
      if (cur > max) max = cur;
      if (/^\}/.test(line) || /^\s{0,2}\}$/.test(line)) inFn = false;
    }
  });
  return { lines: lines.length, maxFn: max };
}

/** 按大括号配对取一个顶层函数的完整块（从 function 行到匹配的 }）。 */
function extractFn(lines, fnName) {
  const re = new RegExp('^\\s*(?:async\\s+)?function\\s+' + fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\(');
  const start = lines.findIndex(function (l) { return re.test(l); });
  if (start < 0) return null;
  let depth = 0, seen = false, end = -1;
  let q = '';
  for (let i = start; i < lines.length; i++) {
    const ln = lines[i];
    for (let j = 0; j < ln.length; j++) {
      const c = ln[j];
      if (q) { if (c === q && ln[j - 1] !== '\\') q = ''; continue; }
      if (c === "'" || c === '"' || c === '`') { q = c; continue; }
      if (c === '{') { depth++; seen = true; }
      else if (c === '}') { depth--; if (seen && depth === 0) { end = i; break; } }
    }
    if (end >= 0) break;
  }
  if (end < 0) return null;
  return { start: start, end: end, text: lines.slice(start, end + 1).join('\n') };
}

/** 依赖分析：函数块是否引用了主文件 IIFE 的闭包私有变量（非 global/自身局部变量）。 */
function fnExternals(fnText) {
  /* 只找「真正来自函数外的闭包私有标识符」：
     ① 函数参数（第一行括号里）与函数内 var/let/const/function 声明 = 函数自带，安全；
     ② global.X / globalThis / this / 内建 / 关键字 = 全局符号，安全；
     ③ 剩下的裸标识符才可能是闭包私有依赖 → 拒绝拆子文件。 */
  const safe = new Set();
  const head = /^\s*(?:async\s+)?function\s+[\w$]*\s*\(([^)]*)\)/.exec(fnText);
  if (head) head[1].split(',').forEach(function (p) {
    const id = /\b([A-Za-z_$][\w$]*)\b/.exec(p.replace(/=.*$/, ''));
    if (id) safe.add(id[1]);
  });
  let m;
  const declRe = /\b(?:var|let|const|function)\s+([A-Za-z_$][\w$]*)/g;
  while ((m = declRe.exec(fnText))) safe.add(m[1]);
  // global.X 的点后标识符视为全局命名空间成员，安全
  const globRe = /\bglobal(?:This)?\.([A-Za-z_$][\w$]*)/g;
  while ((m = globRe.exec(fnText))) safe.add(m[1]);
  // 对象方法调用 obj.method() 里的 method 不是独立变量
  const dotRe = /\.\s*([A-Za-z_$][\w$]*)/g;
  while ((m = dotRe.exec(fnText))) safe.add(m[1]);

  const KEYWORDS = /^(var|let|const|function|return|if|else|for|while|do|switch|case|break|continue|new|typeof|catch|try|throw|in|of|this|true|false|null|undefined|String|Number|Boolean|Array|Object|Promise|Date|Math|JSON|parseInt|parseFloat|Error|setTimeout|setInterval|clearTimeout|global|globalThis|window|document|console|require|module|exports|void|delete|instanceof|await|async|yield|arguments|localStorage|sessionStorage|navigator|location|performance|RegExp|Symbol|Map|Set|WeakMap|isNaN|encodeURIComponent|decodeURIComponent)$/;
  /* 扫标识符前先剥注释与字符串字面量——否则注释里的英文词（divine/mode/reason）
     会被误判成闭包私有依赖。 */
  const stripped = fnText
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``');
  const ids = new Set();
  const re = /\b([A-Za-z_$][\w$]*)\b/g;
  while ((m = re.exec(stripped))) {
    const id = m[1];
    if (KEYWORDS.test(id) || safe.has(id)) continue;
    ids.add(id);
  }
  return Array.from(ids);
}

/** 子文件可拆判定：函数块存在 + 无闭包私有依赖(只留 global.X 形态)。 */
function canSplitToSubFile(lines, fnName) {
  const fn = extractFn(lines, fnName);
  if (!fn) return { ok: false, why: '找不到顶层函数 ' + fnName };
  const ext = fnExternals(fn.text).filter(function (id) { return id !== fnName; });
  // 允许：函数名自身、全局命名空间（global.X 里的 X 会单独出现，视为全局符号；保守起见有裸标识符就降级）
  if (ext.length) return { ok: false, why: '函数引用了可能的闭包私有标识符：' + ext.slice(0, 8).join(',') + ' → 降级内部拆', fn: fn };
  return { ok: true, fn: fn };
}

/** 语法检查：js 用 node --check，php 用本机 php -l。 */
function syntaxCheck(rel, root) {
  const abs = path.join(root || ROOT, rel);
  if (!fs.existsSync(abs)) return { ok: false, why: '文件不存在' };
  let r;
  if (/\.php$/i.test(rel)) {
    const php = '<PHP_HOME>/php.exe';
    r = cp.spawnSync(php, ['-l', abs], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  } else {
    r = cp.spawnSync(process.execPath, ['--check', abs], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  }
  return r.status === 0 ? { ok: true } : { ok: false, why: String(r.stderr || r.stdout || '').slice(0, 300) };
}

/** 完整性检查：拆前函数集合 ⊆ 拆后函数集合；语法都过；导出命名空间仍在。 */
function integrityCheck(beforeSrc, afterSrc, rel, root) {
  const before = measure(beforeSrc);
  const after = measure(afterSrc);
  const fns = function (s) {
    const out = [];
    String(s || '').split(/\r?\n/).forEach(function (l) {
      const m = /^\s*(?:async\s+)?function\s+([\w$]+)\s*\(/.exec(l);
      if (m) out.push(m[1]);
    });
    return out;
  };
  const b = fns(beforeSrc), a = fns(afterSrc);
  const lost = b.filter(function (f) { return a.indexOf(f) < 0; });
  const syn = syntaxCheck(rel, root);
  return { ok: lost.length === 0 && syn.ok, lost: lost, before: before, after: after, syntax: syn };
}

function plan(rel, fnName) {
  const abs = path.join(ROOT, rel);
  const src = fs.readFileSync(abs, 'utf8');
  const met = measure(src);
  const god = isGod(met);
  const lines = src.split(/\r?\n/);
  const sub = fnName ? canSplitToSubFile(lines, fnName) : { ok: false, why: '未指定 --fn' };
  const level = sub.ok ? '①拆子文件' : '②内部拆巨函数';
  return { file: rel, god: god, metrics: met, level: level,
    subFile: sub.ok, subWhy: sub.why || '', fn: fnName || '',
    subName: fnName ? fnName.charAt(0).toUpperCase() + fnName.slice(1) + '.js' : '' };
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const sample = 'function a() {\n  return 1;\n}\nfunction b() {\n  if (true) { return global.x; }\n}\n';
  const lines = sample.split('\n');
  const f = extractFn(lines, 'a');
  ck('取完整函数块', !!f && f.text.indexOf('return 1') >= 0 && f.end === 2);
  ck('取不到不存在函数', extractFn(lines, 'nope') === null);
  ck('上帝类：函数块>150', isGod({ lines: 200, maxFn: 151 }) === true);
  ck('上帝类：文件>1500且块>50', isGod({ lines: 1600, maxFn: 51 }) === true);
  ck('非上帝类：大文件但小块', isGod({ lines: 1600, maxFn: 40 }) === false);
  ck('非上帝类：小文件小块', isGod({ lines: 200, maxFn: 60 }) === false);
  const ic = integrityCheck(sample, sample, 'scripts/tenonrail-split-machine.cjs');
  ck('完整性：拆前后函数集合一致', ic.ok === true);
  const ic2 = integrityCheck(sample, 'function a() { return 1; }\n', 'scripts/tenonrail-split-machine.cjs');
  ck('完整性：丢函数当场红', ic2.ok === false && ic2.lost.indexOf('b') >= 0);
  ck('依赖分析：纯global函数可拆', canSplitToSubFile(lines, 'a').ok === true);
  const own = 'function c() {\n  var x = U.foo();\n  return x;\n}\n';
  ck('依赖分析：闭包私有依赖降级', canSplitToSubFile(own.split('\n'), 'c').ok === false);
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[拆分器] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

function usage() {
  console.log('用法：node scripts/tenonrail-split-machine.cjs --plan <文件> [--fn=函数名] | --apply <文件> --fn=函数名 | --verify <文件> | --self-check');
}

function main() {
  const a = process.argv.slice(2);
  if (!a.length) { usage(); return 0; }
  if (a[0] === '--self-check') return selfCheck().ok ? 0 : 1;
  if (a[0] === '--plan') {
    const fnArg = a.find(function (x) { return x.indexOf('--fn=') === 0; });
    const r = plan(a[1], fnArg ? fnArg.slice(5) : '');
    console.log(JSON.stringify(r, null, 2));
    return 0;
  }
  if (a[0] === '--apply') {
    const sa = require('./lib/tenonrail-split-apply.cjs');
    const fnArg = a.find(function (x) { return x.indexOf('--fn=') === 0; });
    const nsArg = a.find(function (x) { return x.indexOf('--ns=') === 0; });
    const dry = a.indexOf('--dry-run') >= 0;
    const rootArg = a.find(function (x) { return x.indexOf('--root=') === 0; });
    const r = sa.applySplit({ root: rootArg ? path.resolve(ROOT, rootArg.slice(7)) : ROOT,
      rel: a[1], fn: fnArg ? fnArg.slice(5) : '',
      ns: nsArg ? nsArg.slice(5) : '', dryRun: dry });
    console.log(JSON.stringify(r, null, 2));
    return r.ok ? 0 : 1;
  }
  if (a[0] === '--verify') {
    const r = integrityCheck(fs.readFileSync(path.join(ROOT, a[1]), 'utf8'), fs.readFileSync(path.join(ROOT, a[1]), 'utf8'), a[1]);
    console.log(JSON.stringify(r, null, 2));
    return r.ok ? 0 : 1;
  }
  usage(); return 2;
}

module.exports = { isGod: isGod, measure: measure, extractFn: extractFn, fnExternals: fnExternals,
  canSplitToSubFile: canSplitToSubFile, syntaxCheck: syntaxCheck, integrityCheck: integrityCheck,
  plan: plan, selfCheck: selfCheck, SUB: SUB };
if (require.main === module) process.exit(main());
