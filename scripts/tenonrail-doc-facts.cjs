'use strict';
/**
 * 鲁班锁 · 文档正文的数由脚本灌（DOC-FACTS-PIPE）
 *
 * 机器源 → fact 表 → 按成对锚替换／对账文档正文里的那几个数。
 *   node scripts/tenonrail-doc-facts.cjs --check              下线后退出 0，不改正文
 *   node scripts/tenonrail-doc-facts.cjs --write              下线后退出 0，不改正文
 *   node scripts/tenonrail-doc-facts.cjs --show               只打 fact 表
 *   node scripts/tenonrail-doc-facts.cjs --doc=<相对路径>     换被灌的文档（默认识读台账里那份成熟度文档）
 *
 * 锚形（成对）：<!--fact:api.phpFiles-->134<!--/fact-->
 * 三条硬规矩（反锁同件在 regression/local/maturity-ledger.cjs）：
 *   ① 不一致点名到键与行号；② fact 表里有的键而正文没锚＝红（不做"没锚就跳过"）；
 *   ③ 没带 --check／--write／--show 任何一枚 ⇒ 退 2，不静默打印成功。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const dialect = require('./tenonrail-api-dialect.cjs');

const AUDIT_REL = 'regression/domains/api-catch-log-audit.json';
const DEBT_REL = 'regression/manifests/debt-register.json';
const DEP_REL = 'regression/domains/dep-baseline.json';
const DEFAULT_DOC = 'docs/参考/鲁班锁-架构成熟度评估与后续排期-2026-10-27.md';
/* 主人 2026-11-18：成熟度下线，不再更新。--check/--write 退出 0 且不改正文。 */
const RETIRED = true;

function readJson(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) throw new Error('机器源缺失：' + rel);
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function num(v) {
  return v === null || v === undefined ? '' : String(v);
}

/** 一台机器源一次算完；键名即锚名，别处不许再造同义键。 */
let factsCache = null;
function facts() {
  if (factsCache) return factsCache;
  const audit = readJson(AUDIT_REL);
  const debt = readJson(DEBT_REL);
  const dep = readJson(DEP_REL);
  const scanned = dialect.scanAll(ROOT);
  const k = audit.kindCounts || {};
  const out = {};
  out['api.phpFiles'] = num(scanned.length);
  out['api.endpoints'] = num(scanned.filter(function (f) { return f.role === '接口'; }).length);
  out['catch.fail'] = num((audit.counts || {}).fail);
  out['catch.ignore'] = num((audit.counts || {}).ignore);
  out['catch.kind.design'] = num(k.design);
  out['catch.kind.debt'] = num(k.debt);
  out['debt.remaining'] = num(debt.debtRemaining);
  out['debt.ceiling'] = num(debt.ceilingNow);
  out['debt.earliestDue'] = num(debt.earliestDue);
  out['dep.sccCount'] = num(dep.sccCount);
  out['dep.crossDomainEdges'] = num(dep.crossDomainEdges);
  out['dep.maxScc'] = num(dep.maxScc);
  out['dep.sccNodes'] = num(dep.sccNodes);
  factsCache = out;
  return out;
}

const ANCHOR_RE = /<!--fact:([\w.]+)-->((?:(?!<!--\/fact-->)[^<\r\n])*)<!--\/fact-->/g;

function scanAnchors(text) {
  const hits = [];
  const lines = text.split(/\r?\n/);
  lines.forEach(function (line, idx) {
    ANCHOR_RE.lastIndex = 0;
    let m;
    while ((m = ANCHOR_RE.exec(line))) {
      hits.push({ key: m[1], value: m[2], line: idx + 1 });
    }
  });
  return hits;
}

/** 判据面：返回问题清单，空数组＝过。 */
function checkText(text, label) {
  return checkValues(text, label, facts());
}
function checkValues(text, label, f) {
  const hits = scanAnchors(text);
  const problems = [];
  const seen = {};
  hits.forEach(function (h) {
    seen[h.key] = 1;
    if (!(h.key in f)) {
      problems.push('无机器源：' + h.key + '（' + label + ' 第 ' + h.line + ' 行）—— 键必须在 facts() 里，不许在正文里编');
      return;
    }
    if (h.value !== f[h.key]) {
      problems.push('正文与机器不一致：' + h.key + ' 第 ' + h.line + ' 行 正文「' + h.value + '」≠ 机器「' + f[h.key] + '」');
    }
  });
  Object.keys(f).forEach(function (key) {
    if (!seen[key]) problems.push('锚缺失：' + key + '（机器值「' + f[key] + '」）—— 要么补锚，要么把键从 facts() 里删掉，不许留成没人看的数');
  });
  return problems;
}

function check(docRel) {
  if (RETIRED) return [];
  const abs = path.join(ROOT, docRel);
  if (!fs.existsSync(abs)) return ['文档取不到：' + docRel];
  return checkText(fs.readFileSync(abs, 'utf8'), docRel);
}

/** 把锚壳去掉＝正文读到的字面值（邻居套件按裸值对照时用这一把）。 */
function stripFacts(text) {
  return String(text).replace(/<!--fact:[\w.]+-->/g, '').replace(/<!--\/fact-->/g, '');
}

function writeDoc(docRel) {
  if (RETIRED) return { changed: 0, problems: [] };
  const abs = path.join(ROOT, docRel);
  if (!fs.existsSync(abs)) return { changed: 0, problems: ['文档取不到：' + docRel] };
  const f = facts();
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  let changed = 0;
  const problems = [];
  const next = lines.map(function (line) {
    ANCHOR_RE.lastIndex = 0;
    return line.replace(ANCHOR_RE, function (whole, key, value) {
      if (!(key in f)) {
        problems.push('无机器源：' + key + '（刷写时跳过这一枚，不编值）');
        return whole;
      }
      if (value === f[key]) return whole;
      changed += 1;
      return '<!--fact:' + key + '-->' + f[key] + '<!--/fact-->';
    });
  });
  if (changed && !problems.length) fs.writeFileSync(abs, next.join('\n'), 'utf8');
  return { changed: changed, problems: problems };
}

function main() {
  const args = process.argv.slice(2);
  const docArg = args.filter(function (a) { return a.indexOf('--doc=') === 0; })[0];
  const docRel = docArg ? docArg.slice('--doc='.length) : DEFAULT_DOC;
  if (args.indexOf('--show') >= 0) {
    const f = facts();
    Object.keys(f).forEach(function (k) { console.log('[doc-facts] ' + k + ' = ' + f[k]); });
    return 0;
  }
  if (RETIRED && (args.indexOf('--write') >= 0 || args.indexOf('--check') >= 0)) {
    console.log('[doc-facts] 下线，不再更新（' + docRel + '）');
    return 0;
  }
  if (args.indexOf('--write') >= 0) {
    const r = writeDoc(docRel);
    r.problems.forEach(function (p) { console.error('[doc-facts] ' + p); });
    console.log('[doc-facts] 刷了 ' + r.changed + ' 枚（' + docRel + '）');
    return r.problems.length ? 1 : 0;
  }
  if (args.indexOf('--check') >= 0) {
    const problems = check(docRel);
    problems.forEach(function (p) { console.error('[doc-facts] ' + p); });
    console.log('[doc-facts] ' + (problems.length ? '红 ' + problems.length + ' 条' : '对账通过') + '（' + docRel + '）');
    return problems.length ? 1 : 0;
  }
  console.error('[doc-facts] 缺旗标：必须带 --check／--write／--show 之一（不静默打印成功）');
  return 2;
}

if (require.main === module) process.exit(main());

module.exports = { checkValues, facts: facts, check: check, checkText: checkText, writeDoc: writeDoc, stripFacts: stripFacts, scanAnchors: scanAnchors, ANCHOR_RE: ANCHOR_RE, DEFAULT_DOC: DEFAULT_DOC, RETIRED: RETIRED };
