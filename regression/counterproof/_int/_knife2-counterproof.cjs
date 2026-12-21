#!/usr/bin/env node
'use strict';

/**
 * 三审三核改造 · 第二刀独立反证
 *   node docs/wip/_int/_knife2-counterproof.cjs
 *
 * 与第一刀 _review-chain-counterproof.cjs 同族：真跑 CLI（tenonrail-plan-gate.cjs --check /
 * tenonrail-review-chain.cjs --check / tenonrail-knife-postflight.cjs --plan），逐例只打中自己；
 * WARN 通道与坏读数用工具本体 collect/judge 纯函数夹具复核。
 * 夹具全在 os.tmpdir()，不碰主树任何共享件；末尾 md5 复原校验。
 *
 * 判据本体只在 scripts/tenonrail-review-chain.cjs，本脚本不复制第二份口径。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const GATE = path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs');
const TOOL = path.join(ROOT, 'scripts', 'tenonrail-review-chain.cjs');
const POST = path.join(ROOT, 'scripts', 'tenonrail-knife-postflight.cjs');
const PLAN = 'docs/wip/_drafts/三审三核改造-第二刀-挂接check-判据稿-2026-11-09.md';
const HIST = 'docs/wip/大块A-剩余两对互环实施方案.md';

function git(args) {
  return String(cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' })).trim();
}
/* 动态取 HEAD~1：无论反证在签锁前或签锁后跑，增量区间都指向真实存在的一笔。 */
const PARENT_SHA = git(['rev-parse', 'HEAD~1']);
const REAL_FILE = git(['diff', '--name-only', PARENT_SHA + '..HEAD'])
  .split('\n').map(function (x) { return x.trim(); })
  .filter(function (x) { return /^(scripts|regression|content|api|includes|mobile)\//.test(x); });

function round(id, closed, finding) {
  return JSON.stringify({
    id: id,
    findings: finding ? [{ id: 'F1', anchor: 'scripts/a.cjs:12', fix: '改成对账式', verify: 'node scripts/x.cjs --check', exit: 0 }] : [],
    closed: closed || [],
    escalated: [],
    verify: 'node scripts/tenonrail-impact-subset.cjs --base HEAD~1',
    exit: 0
  });
}
function chainText(breakIt) {
  const rows = [
    round('R1', [], true),
    round('R2', breakIt ? [] : ['F1']),
    round('R3', breakIt ? [] : ['F1']),
    round('C1', breakIt ? [] : ['F1']),
    round('C2', breakIt ? [] : ['F1']),
    round('C3', breakIt ? [] : ['F1'])
  ];
  return JSON.stringify({ rounds: JSON.parse('[' + rows.join(',') + ']') });
}
/** opts: chain(boolean good/bad) | declare(array) | parent(boolean) */
function fixture(opts) {
  const parts = ['# 第二刀反证夹具', ''];
  if (opts.chain != null) {
    parts.push('## 轮次链', '', '```json', chainText(opts.chain === 'bad'), '```', '');
  }
  if (opts.declare) {
    parts.push('## 本笔申报面', '');
    opts.declare.forEach(function (d) { parts.push('- ' + d); });
    parts.push('');
  }
  if (opts.parent) parts.push('开刀父提交 = HEAD：' + PARENT_SHA, '');
  return parts.join('\n');
}
function md5(s) { return crypto.createHash('md5').update(s).digest('hex'); }

/** 真跑 gate --check，只取「三审三核：」前缀的红行（其余基础红与增量门无关）。 */
function gateLines(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-knife2-'));
  const file = path.join(dir, 'fixture.md');
  fs.writeFileSync(file, text, 'utf8');
  const env = Object.assign({}, process.env);
  delete env.TENONRAIL_REVIEW_CHAIN_FIXTURE;
  const r = cp.spawnSync(process.execPath, [GATE, '--check', file], {
    cwd: ROOT, encoding: 'utf8', env: env, timeout: 120000
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  fs.rmSync(dir, { recursive: true, force: true });
  return {
    status: r.status == null ? 124 : r.status,
    out: out,
    chain: out.split('\n').filter(function (l) { return l.indexOf('[FAIL] 三审三核：') === 0; })
  };
}

const GOOD = fixture({ chain: 'good', declare: REAL_FILE.length ? REAL_FILE : ['scripts/a.cjs'], parent: true });
const GOOD_HASH = md5(GOOD);

const gateCases = [
  { name: '增量门① 真实历史实施方案零新增红', text: fs.readFileSync(path.join(ROOT, HIST), 'utf8'), expect: '', zero: true },
  { name: '增量门② 无任何节的历史稿零新增红', text: fixture({}), expect: '', zero: true },
  { name: '正例：链收敛 + 申报面齐 ⇒ 零新增红', text: GOOD, expect: '', zero: true },
  { name: '有轮次链节但删 closed ⇒ 红「未关闭」', text: fixture({ chain: 'bad', declare: REAL_FILE.length ? REAL_FILE : ['scripts/a.cjs'], parent: true }), expect: '未关闭' },
  { name: '有申报面节但缺开刀父提交 ⇒ 红「增量起点不明」', text: fixture({ declare: ['scripts/a.cjs'] }), expect: '增量起点不明' },
  { name: '申报面漏列实物件 ⇒ 红「实物改动未申报」', text: fixture({ declare: ['scripts/zzz-not-real.cjs'], parent: true }), expect: '实物改动未申报' }
];

const expectWords = gateCases.filter(function (c) { return c.expect; }).map(function (c) { return c.expect; });
let bad = 0;
function report(ok, name, extra) {
  if (!ok) bad += 1;
  console.log((ok ? '[OK] ' : '[FAIL] ') + name + (ok ? '' : ' ⇒ ' + String(extra || '').replace(/\n/g, ' | ').slice(0, 260)));
}

gateCases.forEach(function (c) {
  const r = gateLines(c.text);
  const hit = c.zero
    ? r.chain.length === 0
    : r.chain.some(function (l) { return l.indexOf(c.expect) >= 0; });
  /* 逐例只打中自己：别的反例的判据字样不得同时出现在三审三核红行里 */
  const others = expectWords.filter(function (w) {
    return w !== c.expect && r.chain.some(function (l) { return l.indexOf(w) >= 0; });
  });
  report(hit && others.length === 0, c.name,
    'chain=' + r.chain.join(' / ') + ' 串外命中=' + others.join('/') + ' exit=' + r.status);
});

/* 生产态 --actual 硬门：真跑 review-chain CLI，不设夹具 env。 */
(function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-knife2-'));
  const file = path.join(dir, 'fixture.md');
  fs.writeFileSync(file, GOOD, 'utf8');
  const env = Object.assign({}, process.env);
  delete env.TENONRAIL_REVIEW_CHAIN_FIXTURE;
  const r = cp.spawnSync(process.execPath,
    [TOOL, '--check', file, '--actual', 'scripts/a.cjs', '--since', PARENT_SHA],
    { cwd: ROOT, encoding: 'utf8', env: env, timeout: 60000 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  fs.rmSync(dir, { recursive: true, force: true });
  report(r.status === 2 && out.indexOf('只在夹具态可用') >= 0,
    '生产态传 --actual ⇒ exit 2「只在夹具态可用」', 'exit=' + r.status + ' out=' + out);
})();

/* WARN 只打不判：真跑 postflight CLI。
   坑 #32：断言钉关系不钉快照——clean.head 与 HEAD 相等时按设计不打 WARN，
   全量 clean 刷新后这一态会出现；只许验「落后必打／相等必不打」这条关系。 */
(function () {
  const cleanHead = String(JSON.parse(fs.readFileSync(
    path.join(ROOT, 'regression', 'manifests', 'ci-clean-smoke.json'), 'utf8')).head || '');
  const nowHead = git(['rev-parse', 'HEAD']);
  const needWarn = cleanHead !== nowHead;
  const r = cp.spawnSync(process.execPath, [POST, '--plan=' + PLAN],
    { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
  const stdout = String(r.stdout || '');
  const stderr = String(r.stderr || '');
  const hasWarn = stdout.indexOf('[WARN] clean 报告 head') >= 0;
  const warnJudged = stderr.split('\n').some(function (l) { return l.indexOf('[FAIL]') === 0 && l.indexOf('WARN') >= 0; });
  report(hasWarn === needWarn && !warnJudged,
    '真跑 postflight：WARN 动态两态（clean.head≠HEAD=' + needWarn + ' ⇒ stdout 含 WARN=' + hasWarn + '）且不进红绿判定',
    'needWarn=' + needWarn + ' hasWarn=' + hasWarn + ' warnJudged=' + warnJudged + ' exit=' + r.status
      + ' stdout尾=' + stdout.slice(-160).replace(/\n/g, ' | '));
})();

/* WARN 通道与坏读数：直接调工具本体 collect/judge（不读源码字面）。 */
(function () {
  const pf = require(POST);
  const base = pf.collect(PLAN);
  const without = pf.judge(Object.assign({}, base, { warns: [] }));
  const withWarn = pf.judge(Object.assign({}, base, { warns: ['[WARN] fixture'] }));
  report(JSON.stringify(without) === JSON.stringify(withWarn),
    'judge 对 warns 完全不敏感（WARN 只打不判）',
    'without=' + JSON.stringify(without) + ' with=' + JSON.stringify(withWarn));
  const badRead = pf.judge(Object.assign({}, base, { readings: { ok: false, why: 'fixture' } }));
  report(badRead.some(function (x) { return x.indexOf('坏读数不许当绿') >= 0; }),
    '坏读数当场红（readings.ok=false）', JSON.stringify(badRead));
})();

/* 末尾复原：好夹具 md5 不变，正例仍零新增红。 */
const restore = md5(GOOD) === GOOD_HASH && gateLines(GOOD).chain.length === 0;
report(restore, '末尾复原：好夹具 md5=' + GOOD_HASH.slice(0, 12) + ' 且正例仍零新增红');

console.log('[反证] ' + (gateCases.length + 5) + ' 例／失败 ' + bad);
process.exit(bad ? 2 : 0);
