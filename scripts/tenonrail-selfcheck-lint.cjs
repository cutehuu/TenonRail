#!/usr/bin/env node
/**
 * 自检体检器（tenonrail-selfcheck-lint）—— 2026-12-08
 *
 * 病：直写者能验"自证绿"，验不了"自证本身是不是坏的"。
 *     今天 11 条红里有 7 条是自证自己的毛病，直写者一路放行：
 *       · draft-machine  6 条（其中 4 条钉死会变的数据）
 *       · fill-heart     3 条（写真实产品件 / 钉死产品原文 / 钉死行号）
 *       · deploy-log     2 条（自检写真实发版账 —— 教训⑨）
 *
 * 治：静态扫一台机器的 selfCheck 段，报三类可疑项（只报，不判绿红）：
 *   ① write-real        自检内写真实账本/稿库（ROOT / projectHome 前缀）
 *   ② machine-reads-product  自检内按 __dirname/../..（机器仓）读产品件
 *   ③ pinned-line       自检内钉死行号（line = <数字>）
 *
 * 用法：
 *   node scripts/tenonrail-selfcheck-lint.cjs --machine=scripts/tenonrail-draft-machine.cjs
 *   node scripts/tenonrail-selfcheck-lint.cjs --all [--limit=N]
 *   node scripts/tenonrail-selfcheck-lint.cjs --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function argOf(argv, n) { const p = '--' + n + '='; for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length); return ''; }

/** 取 selfCheck 函数体的行号区间（1-based, [start,end]）。找不到返回 null。
 *  2026-12-08：大括号计数会被函数体里的字符串/正则里的 { } 带偏（draft-machine 就是如此，
 *  导致整台被报"没有 selfCheck"）。改成：大括号法失败时退回"到下一个顶格声明为止"。 */
function selfCheckSpan(src) {
  const m = /function\s+selfCheck\s*\([^)]*\)\s*\{/.exec(src);
  if (!m) return null;
  const startLine = src.slice(0, m.index).split(/\r?\n/).length;
  const startIdx = m.index + m[0].length - 1;
  let depth = 0;
  for (let i = startIdx; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const end = src.slice(0, i).split(/\r?\n/).length;
        if (end - startLine >= 2) return { start: startLine, end: end };
        break;
      }
    }
  }
  /* 兜底：顶格声明为界（本仓风格：顶层函数/导出都从列 0 开始） */
  const lines = src.split(/\r?\n/);
  let end = lines.length;
  for (let k = startLine; k < lines.length; k++) {
    if (/^(function\s|module\.exports|const\s+\w+\s*=\s*function)/.test(lines[k])) { end = k; break; }
  }
  if (end - startLine < 2) return null;
  return { start: startLine, end: end };
}

const FIXTURE_HINT = /\b(fx|fixture|selftest|tmp|_fx|fixtures?)\w*/i;

/** 剥掉字符串字面量再判"有没有真的调用" —— 否则写在字符串里的示例代码会被当成真调用
 *  （首版就误报了 edit-guard / lesson-gate / fill-heart 的三处夹具文本）。 */
function stripStrings(line) {
  return String(line)
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``');
}

const RULES = [
  {
    id: 'write-real',
    why: '自检内写真实账本/稿库（教训⑨：自检不许写真账本）',
    test: function (line) {
      const code = stripStrings(line);
      if (!/(writeFileSync|appendFileSync|rmSync|unlinkSync|mkdirSync)\s*\(/.test(code)) return false;
      /* 2026-12-08：\bREL\. 会撞 GRADLE_REL. / SUB_REL.，要求 REL 前面不是标识符字符 */
      if (!/(ROOT|projectHome|__dirname|[^A-Za-z0-9_]REL\.)/.test(code)) return false;
      return !FIXTURE_HINT.test(code);
    },
  },
  {
    id: 'machine-reads-product',
    why: '自检内按机器仓根读产品件（产品件在项目仓）',
    test: function (line) {
      /* 2026-12-08 收紧：必须同一行有"读"调用才算。
         否则把 root 当参数传给纯函数（如只拿 planRel 取 slug）会被误报 —— 首版就误报了 5 处。 */
      const code = stripStrings(line);
      if (!/(readFileSync|readdirSync|existsSync|statSync)\s*\(/.test(code)) return false;
      /* 根必须是真代码里的（剥字符串后还在），否则写在字符串里的示例读会被误报 */
      if (!/(__dirname|ROOT|projectHome)/.test(code)) return false;
      if (/path\.join\(\s*__dirname\s*,\s*['"]\.\.['"]/.test(line)) return true;
      return /path\.join\(\s*ROOT\s*,\s*['"](content|includes|download|mobile|dist)\//.test(line);
    },
  },
  {
    id: 'pinned-line',
    why: '自检内钉死行号（数据一变就红/变绿）',
    test: function (line) {
      if (/^\s*(\/\/|\*)/.test(line)) return false;
      return /\bline\s*=\s*\d+\b/.test(line) || /\blineNo\s*=\s*\d+\b/.test(line);
    },
  },
];

function lintText(src) {
  const span = selfCheckSpan(src);
  if (!span) return { hasSelfCheck: false, span: null, hits: [] };
  const lines = src.split(/\r?\n/);
  const hits = [];
  for (let i = span.start - 1; i < span.end && i < lines.length; i++) {
    const ln = lines[i];
    if (!ln || !ln.trim()) continue;
    RULES.forEach(function (r) {
      if (r.test(ln)) hits.push({ rule: r.id, line: i + 1, text: ln.trim().slice(0, 140) });
    });
  }
  return { hasSelfCheck: true, span: span, hits: hits };
}

function lintFile(rel) {
  const abs = path.join(ROOT, rel);
  let src;
  try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { return { rel: rel, error: e.message }; }
  const r = lintText(src);
  return { rel: rel, hasSelfCheck: r.hasSelfCheck, span: r.span, hits: r.hits };
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok, reading) { t.push({ n: n, ok: !!ok, reading: String(reading || '').slice(0, 130) }); };

  /* 夹具：三个必红 + 一个必净（证明规则会响、也不会乱响） */
  const base = path.join('C:/ProgramData/TenonRail-Writer/work-temp', 'lint-fixture');
  fs.mkdirSync(base, { recursive: true });
  const bad1 = 'function selfCheck() {\n  fs.writeFileSync(path.join(ROOT, "docs/a.jsonl"), "x");\n}\n';
  const bad2 = 'function selfCheck() {\n  const s = fs.readFileSync(path.join(__dirname, "..", "..", "includes/x.php"), "utf8");\n}\n';
  const bad3 = 'function selfCheck() {\n  const line = 118;\n  const s = src.split("\\n")[line - 1];\n}\n';
  const good = 'function selfCheck() {\n  const fx = path.join(base, "fixture");\n  fs.mkdirSync(fx, { recursive: true });\n  fs.readFileSync(path.join(fx, "a.php"), "utf8");\n}\n';

  const r1 = lintText(bad1), r2 = lintText(bad2), r3 = lintText(bad3), r4 = lintText(good);
  ck('①写真实账本会被报', r1.hits.some(function (h) { return h.rule === 'write-real'; }), '命中 ' + r1.hits.length);
  ck('②机器仓读产品件会被报', r2.hits.some(function (h) { return h.rule === 'machine-reads-product'; }), '命中 ' + r2.hits.length);
  ck('③钉死行号会被报', r3.hits.some(function (h) { return h.rule === 'pinned-line'; }), '命中 ' + r3.hits.length);
  ck('④夹具式自检不误报', r4.hits.length === 0, '命中 ' + r4.hits.length);
  ck('无 selfCheck 的件不报（返回 hasSelfCheck=false）', lintText('const a = 1;\n').hasSelfCheck === false);

  /* 真仓上跑，报个数（只报不判） */
  const real = lintFile('scripts/lib/tenonrail-draft-machine.cjs');
  ck('真件可扫（不是空转）', !!real && typeof real.hasSelfCheck === 'boolean', 'selfCheck=' + (real && real.hasSelfCheck) + ' 命中 ' + ((real && real.hits || []).length));

  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n + (c.reading ? '  ' + c.reading : '')); });
    process.exit(r.ok ? 0 : 1);
  }
  const one = argOf(argv, 'machine');
  if (one) {
    const r = lintFile(one);
    console.log(r.rel + '  selfCheck=' + r.hasSelfCheck + (r.span ? ('  L' + r.span.start + '-L' + r.span.end) : ''));
    if (!r.hits.length) console.log('  无疑似项');
    r.hits.forEach(function (h) { console.log('  [' + h.rule + '] L' + h.line + '  ' + h.text); });
    process.exit(0);
  }
  if (argv.indexOf('--all') >= 0) {
    const limit = Number(argOf(argv, 'limit') || 0) || 0;
    const dir = 'scripts';
    const files = [];
    (function walk(d) {
      fs.readdirSync(d, { withFileTypes: true }).forEach(function (e) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { walk(p); return; }
        if (/\.c?js$/.test(e.name)) files.push(p);
      });
    })(path.join(ROOT, dir));
    const rows = files.map(function (f) { return lintFile(path.relative(ROOT, f).replace(/\\/g, '/')); })
      .filter(function (r) { return r.hits && r.hits.length; })
      .sort(function (a, b) { return b.hits.length - a.hits.length; });
    console.log('  扫 ' + files.length + ' 件，有疑似项的 ' + rows.length + ' 件');
    const byRule = {};
    rows.forEach(function (r) { r.hits.forEach(function (h) { byRule[h.rule] = (byRule[h.rule] || 0) + 1; }); });
    console.log('  按规则：' + JSON.stringify(byRule));
    (limit ? rows.slice(0, limit) : rows.slice(0, 12)).forEach(function (r) {
      console.log('    ' + String(r.hits.length).padStart(3) + ' 处  ' + r.rel);
    });
    process.exit(0);
  }
  console.log('用法：--machine=<件> | --all [--limit=N] | --self-check');
  process.exit(2);
}

module.exports = { lintFile: lintFile, lintText: lintText, selfCheck: selfCheck, selfCheckSpan: selfCheckSpan };
