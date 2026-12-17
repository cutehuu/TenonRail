#!/usr/bin/env node
'use strict';
/**
 * REVIEW-LANE-3 独立反证：三类坑 / 两条通道（§4.2-739）
 *
 * 原则：钉关系，不钉快照。
 *   - 规范三句用「缺句样本对拍」验，不靠读一次就宣称在盘；
 *   - 检查位必须能因缺句而红（三句各一例）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SPEC = 'docs/鲁班锁-实施方案标准规范.md';
const SSE = 'regression/local/ship-spec-lock.cjs';
const PLAN = 'docs/wip/_drafts/REVIEW-LANE-3-三类坑两条通道-判据稿-2026-11-09.md';

let total = 0, bad = 0;
function report(cond, name, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' ⇒ ' + String(detail).slice(0, 260) : '')); }
}
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

/* 检查位用的三个正则，必须与 ship-spec-lock 里逐字同源 */
const R1 = /当场改代码/;
const R2 = /不进「下一刀检查项」/;
const R3 = /为什么不能当场改/;
const gate = function (s) { return R1.test(s) && R2.test(s) && R3.test(s); };

/* ── 1. 稿面 ─────────────────────────────────────────────── */
const planMd = read(PLAN);
report(/开刀父提交\s*=\s*HEAD[：:]\s*[0-9a-fA-F]{7,40}/.test(planMd), '稿带开刀父提交锚');
report(planMd.indexOf('当场改代码') >= 0 && planMd.indexOf('不进「下一刀检查项」') >= 0
  && planMd.indexOf('为什么不能当场改') >= 0, '稿内三条判据逐字在');
report(planMd.indexOf('只立稿') >= 0 || planMd.indexOf('不签锁') >= 0, '稿内写明状态（只立稿/不签锁）');

/* ── 2. 规范 §4.2-739 在盘且三句齐 ───────────────────────── */
const spec = read(SPEC);
report(/\| 739 \|/.test(spec), '规范 §4.2-739 在盘');
report(gate(spec), '规范含三条关键短语（当场改代码／不进下一刀／为什么不能当场改）');
report(/改判据要重签两把锁/.test(spec), '规范写明「下一刀改」的合法理由');

/* ── 3. 检查位在盘 ───────────────────────────────────────── */
const sse = read(SSE);
report(sse.indexOf('§4.2-739') >= 0, 'ship-spec-lock 有 §4.2-739 检查位');
report(/当场改代码/.test(sse) && /不进「下一刀检查项」/.test(sse) && /为什么不能当场改/.test(sse),
  '检查位三正则与对拍同源');

/* ── 4. 缺句必红（三句各一例，证明检查位真的会拦） ────────── */
/* 用全局替换：同一短语在规范里可能出现多次（第一处可能在 739 之前的条目里），
   replace(R1) 只换首个，换完还有第二个 ⇒ 假绿（首跑就是这么红的）。 */
const noR1 = spec.replace(/当场改代码/g, 'XXX');
const noR2 = spec.replace(/不进「下一刀检查项」/g, 'YYY');
const noR3 = spec.replace(/为什么不能当场改/g, 'ZZZ');
report(noR1 !== spec && !gate(noR1), '缺「当场改代码」⇒ 检查位红');
report(noR2 !== spec && !gate(noR2), '缺「不进下一刀检查项」⇒ 检查位红');
report(noR3 !== spec && !gate(noR3), '缺「为什么不能当场改」⇒ 检查位红');
report(gate(spec), '三句齐全 ⇒ 检查位绿（正例）');

/* ── 5. 既有面 ───────────────────────────────────────────── */
const KP = require(path.join(ROOT, 'scripts/lib/tenonrail-knife-process.cjs'));
const NAMES = [
  '三审三核问题链与效果读数-判据稿-2026-11-09',
  '三审三核改造-第二刀-挂接check-判据稿-2026-11-09',
  '三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09',
  '三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09',
  '三审三核改造-第五刀-体检A22效果读数-判据稿-2026-11-09',
  '三审三核改造-第六刀-主窗直做快稿对账改判-判据稿-2026-11-09',
  'K37-a-1-枢纽回边倒置-判据稿-2026-11-09',
  'KNIFE-COUNT-READING-刀数读数-判据稿-2026-11-09',
  'REVIEW-BACKSTOP-3-三审三验补强三条-判据稿-2026-11-09'
];
let lockOk = 0, lockBad = [];
NAMES.forEach(function (n) {
  const p = 'docs/wip/_drafts/' + n + '.md';
  const md = read(p);
  const b = KP.planBlob(ROOT, p, md);
  ['gap3', 'check3'].forEach(function (k) {
    let ok = false;
    try { ok = KP.lockSatisfies(read('docs/wip/' + n + '-' + k + '.lock'), p, b, k); } catch (e) { ok = false; }
    if (ok) lockOk++; else lockBad.push(n.slice(0, 12) + '-' + k);
  });
});
report(lockOk === 18 && lockBad.length === 0, '十八把锁 lockSatisfies 18/18（本刀不动任何已签稿与锁）', JSON.stringify(lockBad));

const s = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=ship-spec-lock'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(s.status === 0 && /suite OK/.test(String(s.stdout || '')), 'ship-spec-lock 全绿（含 739 新检查位）', 'exit=' + s.status);
const d = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=dep-graph'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(d.status === 0 && /pass=48/.test(String(d.stdout || '')), 'dep-graph 48/48', 'exit=' + d.status);

console.log('[反证] ' + (bad ? '失败 ' + bad + ' 例' : '全绿') + '／共 ' + total + ' 例');
process.exit(bad ? 2 : 0);
