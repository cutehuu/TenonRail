#!/usr/bin/env node
'use strict';
/**
 * 安全基线周期扫描（完美 7）：XSS 汇点进闸（基线口径），CSRF/权限矩阵只报不拦。
 *
 *   node scripts/tenonrail-security-scan.cjs                  # 报告（等价 --check）
 *   node scripts/tenonrail-security-scan.cjs --check          # 新增汇点即红，退出 1
 *   node scripts/tenonrail-security-scan.cjs --write-baseline # 重写基线（只许人工确认后跑）
 *   node scripts/tenonrail-security-scan.cjs --json           # 机器可读
 *
 * 只读：除 --write-baseline 外不写任何文件；读失败退出 2，不吞。
 * CSRF/权限矩阵：api/*.php 的写方法端点是否带守卫标记，仅统计打印，不进基线——
 * api 面在途改动期间不钉死读数。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');

const BASELINE = 'regression/manifests/security-scan-baseline.json';
const CSRF_BASELINE = 'regression/manifests/csrf-guard-baseline.json';
const JS_ROOTS = ['content/js'];
const API_ROOTS = ['api'];

const RULES = [
  { id: 'innerHTML-concat', re: /\.innerHTML\s*=\s*[^;\n]*\+/, note: 'innerHTML 拼串' },
  { id: 'innerHTML-template', re: /\.innerHTML\s*=\s*`[^`]*\$\{/, note: 'innerHTML 模板插值' },
  { id: 'insertAdjacentHTML', re: /\.insertAdjacentHTML\s*\(/, note: 'insertAdjacentHTML' },
  { id: 'document-write', re: /document\.write\s*\(/, note: 'document.write' },
  { id: 'outerHTML-assign', re: /\.outerHTML\s*=/, note: 'outerHTML 赋值' },
];

function walkJs(root, rel, out) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return out;
  for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
    const childRel = rel + '/' + ent.name;
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === 'vendor') continue;
      walkJs(root, childRel, out);
    } else if (ent.name.endsWith('.js')) {
      out.push(childRel);
    }
  }
  return out;
}

function walkPhp(root, rel, out) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return out;
  for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
    const childRel = rel + '/' + ent.name;
    if (ent.isDirectory()) walkPhp(root, childRel, out);
    else if (ent.name.endsWith('.php')) out.push(childRel);
  }
  return out;
}

function scanSource(rel, src) {
  const hits = [];
  const lines = String(src).split(/\r?\n/);
  for (const rule of RULES) {
    for (let i = 0; i < lines.length; i++) {
      if (rule.re.test(lines[i])) hits.push({ file: rel, line: i + 1, rule: rule.id });
    }
  }
  return hits;
}

function scanXss(root) {
  const files = [];
  for (const r of JS_ROOTS) walkJs(root, r, files);
  const hits = [];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel.replace(/\//g, path.sep)), 'utf8');
    hits.push.apply(hits, scanSource(rel, src));
  }
  return { files: files.length, hits: hits };
}

const GUARD = /csrf|Csrf|CSRF|_session\.php|requireLogin|require_login|session_status|\$_SESSION/;

/* 守卫标记判定：会话读取($_SESSION)、csrf、session_status、require_login 任一命中即算有标记。
   注意写成 \$_SESSION（正则字面量里 \\\$ 会变成「字面反斜杠+$」，全部 $_SESSION 端点都漏判）。 */
function isGuarded(src) {
  return GUARD.test(src);
}

function scanApiGuard(root) {
  const files = [];
  for (const r of API_ROOTS) walkPhp(root, r, files);
  const WRITE = /\$_(POST|PUT|DELETE)|php:\/\/input/;
  const rows = [];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel.replace(/\//g, path.sep)), 'utf8');
    if (!WRITE.test(src)) continue;
    rows.push({ file: rel, guarded: isGuarded(src) });
  }
  return { files: files.length, writeEndpoints: rows.length, unguarded: rows.filter(function (r) { return !r.guarded; }) };
}

function summarize(hits) {
  const map = {};
  for (const h of hits) {
    const k = h.file + '|' + h.rule;
    map[k] = (map[k] || 0) + 1;
  }
  return map;
}

function compareBaseline(currentCounts, baselineCounts) {
  const added = [];
  for (const k of Object.keys(currentCounts)) {
    const before = baselineCounts[k] || 0;
    if (currentCounts[k] > before) added.push({ key: k, before: before, after: currentCounts[k] });
  }
  return added;
}

function readBaseline(abs) {
  if (!fs.existsSync(abs)) return {};
  return JSON.parse(fs.readFileSync(abs, 'utf8')).counts || {};
}

/* CSRF/权限「只报不拦」报告基线：只记读数与新增无守卫件，不参与退出码 */
function readCsrfBaseline(abs) {
  if (!fs.existsSync(abs)) return null;
  const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
  if (!data || typeof data !== 'object' || typeof data.writeEndpoints !== 'number' || !Array.isArray(data.unguarded)) {
    throw new Error('CSRF 基线缺 writeEndpoints/unguarded 字段');
  }
  return data;
}

function writeCsrfBaseline(abs, api) {
  fs.writeFileSync(abs, JSON.stringify({
    note: 'CSRF/权限仅报告基线：不参与退出码，新增无守卫端点只点名',
    generatedAt: new Date().toISOString(),
    files: api.files,
    writeEndpoints: api.writeEndpoints,
    unguarded: api.unguarded.map(function (u) { return u.file; }),
  }, null, 2) + '\n');
}

function compareCsrf(baseline, api) {
  if (!baseline) return { hasBaseline: false, writeEndpointsDelta: 0, filesDelta: 0, newUnguarded: [] };
  const prevUnguarded = Array.isArray(baseline.unguarded) ? baseline.unguarded : [];
  const curUnguarded = (api.unguarded || []).map(function (u) { return u.file; });
  return {
    hasBaseline: true,
    writeEndpointsDelta: (api.writeEndpoints || 0) - (Number(baseline.writeEndpoints) || 0),
    filesDelta: (api.files || 0) - (Number(baseline.files) || 0),
    newUnguarded: curUnguarded.filter(function (f) { return prevUnguarded.indexOf(f) < 0; }),
  };
}

function run(argv) {
  const root = repoRoot();
  const args = argv || process.argv.slice(2);
  const json = args.indexOf('--json') >= 0;
  const writeBaseline = args.indexOf('--write-baseline') >= 0;
  const writeCsrf = args.indexOf('--write-csrf-baseline') >= 0;
  /* 2026-12-08（P2-9 ③）：两个写旗标都要中控令牌门。
     该件从 14 个中控意图传递可达，链内调用env里有令牌照常通行；直调无令牌即 BLOCKED。 */
  if (writeBaseline || writeCsrf) {
    const gate = require('./lib/tenonrail-console-gate.cjs');
    const v = gate.verify(process.env, 'tenonrail-security-scan');
    if (!v.ok) {
      console.error('[安全扫描·令牌门] ' + v.why + '　正路：node scripts/tenonrail-console.cjs "<意图>" --exec');
      return 7;
    }
  }
  let xss;
  let api;
  try {
    xss = scanXss(root);
    api = scanApiGuard(root);
  } catch (e) {
    console.error('[安全扫描] 读取失败：' + e.message);
    return 2;
  }
  const counts = summarize(xss.hits);
  const baselinePath = path.join(root, BASELINE.replace(/\//g, path.sep));
  const csrfPath = path.join(root, CSRF_BASELINE.replace(/\//g, path.sep));

  if (writeCsrf) {
    writeCsrfBaseline(csrfPath, api);
    console.log('[安全扫描·仅报告] CSRF 基线已重写：' + CSRF_BASELINE + '（写端点 ' + api.writeEndpoints + ' / ' + api.files + ' 件，无守卫 ' + api.unguarded.length + ' 件）');
    return 0;
  }

  if (writeBaseline) {
    fs.writeFileSync(baselinePath, JSON.stringify({ generatedAt: new Date().toISOString(), files: xss.files, counts: counts }, null, 2) + '\n');
    console.log('[安全扫描] 基线已重写：' + BASELINE + '（' + Object.keys(counts).length + ' 键 / ' + xss.hits.length + ' 处）');
    return 0;
  }

  let baseline;
  try {
    baseline = readBaseline(baselinePath);
  } catch (e) {
    console.error('[安全扫描] 基线解析失败：' + e.message);
    return 2;
  }
  const added = compareBaseline(counts, baseline);
  let csrfDrift = null;
  try {
    csrfDrift = compareCsrf(readCsrfBaseline(csrfPath), api);
  } catch (e) {
    csrfDrift = { hasBaseline: true, error: e.message };
  }
  const report = {
    xss: { files: xss.files, hits: xss.hits.length, added: added },
    csrf: api,
    csrfDrift: csrfDrift,
    baseline: BASELINE,
  };
  if (json) {
    console.log(JSON.stringify(report, null, 2));
    return added.length ? 1 : 0;
  }
  console.log('[安全扫描] XSS 汇点 ' + xss.hits.length + ' 处 / ' + xss.files + ' 件（基线 ' + Object.keys(baseline).length + ' 键）');
  if (added.length) {
    for (const a of added) console.log('[FAIL] 新增汇点 ' + a.key + '：基线 ' + a.before + ' → 现 ' + a.after);
  } else {
    console.log('[OK] 无基线外新增 XSS 汇点');
  }
  console.log('[安全扫描·仅报告] CSRF/权限：api 写端点 ' + api.writeEndpoints + ' / ' + api.files + ' 件；无守卫标记 ' + api.unguarded.length + ' 件');
  for (const u of api.unguarded.slice(0, 10)) console.log('  · ' + u.file);
  if (csrfDrift && csrfDrift.error) {
    console.log('[WARN] CSRF 基线解析失败：' + csrfDrift.error + '（仅报告，不影响退出码）');
  } else if (!csrfDrift || !csrfDrift.hasBaseline) {
    console.log('[安全扫描·仅报告] 无 CSRF 基线（可人工跑 --write-csrf-baseline 建档）');
  } else {
    console.log('[安全扫描·仅报告] CSRF 对基线：写端点 ' + api.writeEndpoints + '（' + (csrfDrift.writeEndpointsDelta >= 0 ? '+' : '') + csrfDrift.writeEndpointsDelta + '）、无守卫 ' + api.unguarded.length + '（新增 ' + (csrfDrift.newUnguarded.length) + '）');
    for (const f of csrfDrift.newUnguarded.slice(0, 10)) console.log('  · 新增无守卫：' + f);
  }
  return added.length ? 1 : 0;
}

module.exports = {
  BASELINE: BASELINE,
  RULES: RULES,
  scanSource: scanSource,
  isGuarded: isGuarded,
  scanApiGuard: scanApiGuard,
  readCsrfBaseline: readCsrfBaseline,
  writeCsrfBaseline: writeCsrfBaseline,
  compareCsrf: compareCsrf,
  CSRF_BASELINE: CSRF_BASELINE,
  summarize: summarize,
  compareBaseline: compareBaseline,
  readBaseline: readBaseline,
  run: run,
};

if (require.main === module) {
  process.exit(run());
}
