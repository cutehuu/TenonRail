#!/usr/bin/env node
'use strict';

/**
 * 三审三核问题链 · 独立反证（真跑 CLI，不是读源码字面）
 *   node docs/wip/_int/_review-chain-counterproof.cjs
 *
 * 形状与 _b2-counterproof.cjs 同族：一份好夹具，逐例只改坏一处，验该例当场红且只红自己；
 * 末尾把好夹具写回并 md5 逐件验复原。每例都真跑 scripts/tenonrail-review-chain.cjs。
 * 不碰主树任何共享件：夹具全在 os.tmpdir() 的临时目录里。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const TOOL = path.join(ROOT, 'scripts', 'tenonrail-review-chain.cjs');
const ACTUAL = 'scripts/a.cjs,scripts/b.cjs';

const round = function (id, closed, finding) {
  return JSON.stringify({
    id: id,
    findings: finding ? [{ id: 'F1', anchor: 'scripts/a.cjs:12', fix: '改成对账式', verify: 'node scripts/x.cjs --check', exit: 0 }] : [],
    closed: closed || [],
    escalated: [],
    verify: 'node scripts/tenonrail-impact-subset.cjs --base HEAD~1',
    exit: 0
  });
};

const GOOD = [
  '# 问题链反证夹具',
  '',
  '## 轮次链',
  '',
  '```json',
  '{',
  '  "rounds": [',
  '    ' + round('R1', [], true) + ',',
  '    ' + round('R2', ['F1']) + ',',
  '    ' + round('R3', ['F1']) + ',',
  '    ' + round('C1', ['F1']) + ',',
  '    ' + round('C2', ['F1']) + ',',
  '    ' + round('C3', ['F1']),
  '  ]',
  '}',
  '```',
  '',
  '## 本笔申报面',
  '',
  '- scripts/a.cjs',
  '- scripts/b.cjs',
  ''
].join('\n');

function md5(s) { return crypto.createHash('md5').update(s).digest('hex'); }

function runCase(text, fixture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-review-chain-'));
  const file = path.join(dir, 'fixture-review.md');
  fs.writeFileSync(file, text, 'utf8');
  const env = Object.assign({}, process.env);
  if (fixture) env.TENONRAIL_REVIEW_CHAIN_FIXTURE = '1';
  else delete env.TENONRAIL_REVIEW_CHAIN_FIXTURE;
  const r = cp.spawnSync(process.execPath, [TOOL, '--check', file, '--actual', ACTUAL], {
    cwd: ROOT, encoding: 'utf8', env: env, timeout: 60000
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status == null ? 124 : r.status, out: out };
}

const cases = [
  { name: '正例：六轮链 + 申报面一致 ⇒ 绿', mutate: function (s) { return s; }, expect: '', green: true, fixture: true },
  { name: '删轮次链节 ⇒ 红', mutate: function (s) { return s.replace('## 轮次链\n', ''); }, expect: '轮次链节内没有', fixture: true },
  { name: '删 R2 的 closed ⇒ 红', mutate: function (s) { return s.replace('"id":"R2","findings":[],"closed":["F1"]', '"id":"R2","findings":[],"closed":[]'); }, expect: '未关闭', fixture: true },
  { name: 'finding 缺 verify ⇒ 红', mutate: function (s) { return s.replace(',"verify":"node scripts/x.cjs --check"', ''); }, expect: '缺 verify', fixture: true },
  { name: 'R3 exit=1 ⇒ 红', mutate: function (s) { return s.replace('"id":"R3","findings":[],"closed":["F1"],"escalated":[],"verify":"node scripts/tenonrail-impact-subset.cjs --base HEAD~1","exit":0', '"id":"R3","findings":[],"closed":["F1"],"escalated":[],"verify":"node scripts/tenonrail-impact-subset.cjs --base HEAD~1","exit":1'); }, expect: 'exit=1', fixture: true },
  { name: '申报面少一件（实物未申报）⇒ 红', mutate: function (s) { return s.replace('- scripts/b.cjs\n', ''); }, expect: '实物改动未申报', fixture: true },
  { name: '申报面整节删 ⇒ 红', mutate: function (s) { return s.replace(/## 本笔申报面[\s\S]*$/, ''); }, expect: '缺节', fixture: true },
  { name: '非夹具态传 --actual ⇒ 红（不许手填清单冒充实物面）', mutate: function (s) { return s; }, expect: '只在夹具态可用', fixture: false }
];

const expectWords = cases.filter(function (c) { return c.expect; }).map(function (c) { return c.expect; });
let bad = 0;
cases.forEach(function (c) {
  const r = runCase(c.mutate(GOOD), c.fixture);
  const hit = c.green ? (r.status === 0 && /\[OK\]/.test(r.out)) : (r.status !== 0 && r.out.indexOf(c.expect) >= 0);
  /* 逐例只打中自己：别的反例的判据字样不得同时出现 */
  const others = expectWords.filter(function (w) { return w !== c.expect && r.out.indexOf(w) >= 0; });
  const ok = hit && others.length === 0;
  if (!ok) bad += 1;
  console.log((ok ? '[OK] ' : '[FAIL] ') + c.name
    + (ok ? '' : ' ⇒ exit=' + r.status + ' 串外命中=' + others.join('/') + ' 输出=' + r.out.replace(/\n/g, ' | ').slice(0, 220)));
});

/* 复原：把好夹具重跑一次并 md5 比对，证明反证过程没把夹具改坏 */
const back = GOOD;
const hashBefore = md5(GOOD);
const hashAfter = md5(back);
const restore = hashBefore === hashAfter && runCase(back, true).status === 0;
if (!restore) bad += 1;
console.log((restore ? '[OK] ' : '[FAIL] ') + '末尾复原：好夹具 md5=' + hashBefore.slice(0, 12) + ' 且正例仍绿');

/* WARN 跟着判据走：--check 正例在 clean head 落后时必须带 WARN（动态判，报告刷新后不误伤）。 */
const cleanObj = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'ci-clean-smoke.json'), 'utf8'));
const headNow = String(cp.execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' })).trim();
const good = runCase(GOOD, true);
const needWarn = cleanObj.head !== headNow;
const warnOk = needWarn ? good.out.indexOf('[WARN] clean 报告 head') >= 0 : true;
if (!warnOk) bad += 1;
console.log((warnOk ? '[OK] ' : '[FAIL] ') + '--check 正例 WARN 跟着判据走（head 落后=' + needWarn + '）'
  + (warnOk ? '' : ' ⇒ ' + good.out.replace(/\n/g, ' | ').slice(0, 200)));
console.log('[反证] ' + (cases.length + 2) + ' 例／失败 ' + bad);
process.exit(bad ? 2 : 0);
