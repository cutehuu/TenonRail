'use strict';
/**
 * 上帝类调查 + 拆分改造记录工具（2026-11-27 主人令：上帝类情况调查完建账挂记忆馆，
 * 拆分改造记录也记录）。
 *
 * 命令：
 *   --survey <扫描日志>   从 tenonrail-quality-scan 的「上帝类存量」行提取全量清单入册(kind=调查)
 *   --split <文件> --level=<级别> --before=<行/块> --after=<行/块> --evidence=<判据>
 *                          记一次拆分改造入册(kind=拆分)
 *   --query [文件]        查册（走账本馆 query）
 *   --self-check          自检（纯函数部分）
 *
 * 三级改造策略（主人 2026-11-27 定）：
 *   ① 优先拆子文件（非首包/动态加载件才可行；首包顶零余量时不可）
 *   ② 不适合分文件的，内部拆巨函数（不动文件结构/首包/依赖图，最安全）
 *   ③ 都不适合的，才抬基线（须有前两级不行的证据，否则放水）
 *
 * 账本馆子册 god-class 是真相源；本工具只是写入口，不另造存储。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const books = require('./lib/tenonrail-machine-books.cjs');
const SUB = 'god-class';

/** 从扫描日志提取上帝类行：[OK] 上帝类存量 <path> 行N 函数块M */
function parseSurvey(logText) {
  const out = [];
  String(logText || '').split(/\r?\n/).forEach(function (ln) {
    const m = /上帝类存量\s+(\S+)\s+行(\d+)\s+函数块(\d+)/.exec(ln);
    if (m) out.push({ file: m[1], lines: Number(m[2]), maxFn: Number(m[3]) });
  });
  return out;
}

/** 首包判定：在 version-lists 的 $jsFiles 里的文件 = 首包件；拆它会撞首包件数硬线。 */
/* 2026-12-08（拆耦合）：产品根解析。version-lists 属产品件，不在机器仓。 */
function _prodRoot() {
  try {
    const _c = require('./lib/tenonrail-project-config.cjs');
    const _p = _c.project();
    const home = String((_p && _p.projectHome) || '').replace(/\\/g, '/');
    if (home) return home;
  } catch (e) { /* 回落机器仓 */ }
  return ROOT;
}

function inFirstBundle(file) {
  /* 2026-12-08：允许用环境变量覆盖首包清单目录（自检用夹具，生产走项目根）。 */
  const dir = process.env.TENONRAIL_VERSION_LISTS_DIR ? String(process.env.TENONRAIL_VERSION_LISTS_DIR) : path.join(_prodRoot(), 'content', 'version-lists');
  /* 看不到产品目录就按"非首包"处理：与 inFirstBundle=true 的分支结论相同（都建议 ②内部拆巨函数）。 */
  if (!fs.existsSync(dir)) return false;
  const lists = fs.readdirSync(dir).filter(function (f) { return /\.php$/.test(f); });
  const rel = String(file || '').replace(/\\/g, '/');
  return lists.some(function (f) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    return src.indexOf(rel) >= 0 || src.indexOf(rel.replace(/^content\//, '')) >= 0;
  });
}

/** 三级建议：首包件→②/③；非首包且大→①可拆子文件；小件→②。 */
function advise(row) {
  if (row.maxFn >= 300) return { level: '①优先拆子文件', why: '函数块≥300，巨型逻辑成块，优先分文件（非首包时）' };
  if (inFirstBundle(row.file)) return { level: '②内部拆巨函数', why: '首包件，拆子文件撞件数硬线；内部抽函数最安全' };
  return { level: '②内部拆巨函数', why: '先内部抽函数；分文件仅当逻辑域清晰且非首包' };
}

function writeSurvey(rows, head) {
  let n = 0;
  rows.forEach(function (r) {
    const a = advise(r);
    const ok = books.append(SUB, {
      kind: '调查', file: r.file, lines: r.lines, maxFn: r.maxFn,
      level: a.level, adviseWhy: a.why, inFirstBundle: inFirstBundle(r.file),
      head: head || '', at: new Date().toISOString(),
      raw: { file: r.file, lines: r.lines, maxFn: r.maxFn, advise: a }
    });
    if (ok.ok !== false) n++;
  });
  return n;
}

function writeSplit(o) {
  return books.append(SUB, {
    kind: '拆分', file: o.file, lines: o.afterLines, maxFn: o.afterMaxFn,
    level: o.level, splitOk: o.evidenceOk !== false,
    before: o.before, after: o.after, evidence: o.evidence,
    at: new Date().toISOString(),
    raw: o
  });
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const sample = '[OK] 上帝类存量 content/js/a.js 行360 函数块213\n[OK] 上帝类存量 content/js/b.js 行1409 函数块187\n';
  const rows = parseSurvey(sample);
  ck('解析全量清单', rows.length === 2 && rows[0].lines === 360 && rows[0].maxFn === 213);
  ck('解析不吞无关行', parseSurvey('随便一行\n[OK] 别的').length === 0);
  ck('大函数块建议拆子文件', advise({ file: 'x.js', maxFn: 400 }).level.indexOf('①') === 0);
  ck('小函数块建议内部拆', advise({ file: 'y.js', maxFn: 170 }).level.indexOf('②') === 0);
  ck('册在SUBS登记', !!books.SUBS[SUB]);
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[上帝类工具] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

function usage() {
  console.log('用法：node scripts/tenonrail-god-class.cjs --survey <扫描日志> | --split <文件> --level=<级别> --before=<行/块> --after=<行/块> --evidence=<判据> | --query [文件] | --self-check');
}

function main() {
  const a = process.argv.slice(2);
  if (!a.length) { usage(); return 0; }
  if (a[0] === '--self-check') return selfCheck().ok ? 0 : 1;
  if (a[0] === '--survey') {
    const rows = parseSurvey(fs.readFileSync(path.resolve(ROOT, a[1]), 'utf8'));
    const head = require('child_process').execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const n = writeSurvey(rows, head);
    console.log('[上帝类] 调查入册 ' + n + ' 条（head=' + head + '）');
    return 0;
  }
  if (a[0] === '--split') {
    const arg = function (k) { const p = a.find(function (x) { return x.indexOf('--' + k + '=') === 0; }); return p ? p.slice(k.length + 3) : ''; };
    const r = writeSplit({ file: a[1], level: arg('level'), before: arg('before'), after: arg('after'),
      evidence: arg('evidence'), evidenceOk: arg('evidence') !== 'FAIL',
      beforeLines: Number((arg('before').match(/^(\d+)/) || [])[1]) || 0,
      beforeMaxFn: Number((arg('before').match(/\d+$/) || [])[0]) || 0,
      afterLines: Number((arg('after').match(/^(\d+)/) || [])[1]) || 0,
      afterMaxFn: Number((arg('after').match(/\d+$/) || [])[0]) || 0 });
    console.log('[上帝类] 拆分记录入册：' + a[1] + '（' + arg('level') + '）');
    return r && r.ok === false ? 1 : 0;
  }
  if (a[0] === '--query') {
    const rows = books.read({ sub: SUB }) || [];
    const filter = a[1];
    rows.forEach(function (r) {
      const raw = r.raw || r;
      if (!filter || String(raw.file || '').indexOf(filter) >= 0) {
        console.log((raw.kind || '?') + ' ' + (raw.file || '') + ' ' + (raw.lines || '') + '行/' + (raw.maxFn || '') + '块 ' + (raw.level || ''));
      }
    });
    return 0;
  }
  usage(); return 2;
}

module.exports = { parseSurvey: parseSurvey, inFirstBundle: inFirstBundle, advise: advise,
  writeSurvey: writeSurvey, writeSplit: writeSplit, selfCheck: selfCheck, SUB: SUB };
if (require.main === module) process.exit(main());
