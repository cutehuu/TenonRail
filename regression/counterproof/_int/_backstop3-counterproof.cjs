#!/usr/bin/env node
'use strict';
/**
 * REVIEW-BACKSTOP-3 独立反证：三条补强各自的「拦住 / 不误伤」两向。
 *
 * 原则：钉关系，不钉快照。
 *   - lint 的判据用「夹具目录对拍」验，不去改动现网反证件；
 *   - 存量零误伤是硬要求：12 份现网 counterproof 必须全绿。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const LINT = path.join(ROOT, 'scripts/tenonrail-counterproof-lint.cjs');
const SPEC = 'docs/鲁班锁-实施方案标准规范.md';
const SSE = 'regression/local/ship-spec-lock.cjs';
const KPLAN = 'docs/wip/_drafts/REVIEW-BACKSTOP-3-三审三验补强三条-判据稿-2026-11-09.md';

let total = 0, bad = 0;
function report(cond, name, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' ⇒ ' + String(detail).slice(0, 300) : '')); }
}
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };
function lint(dir) {
  const a = ['--dir=' + dir, '--json'];
  const r = cp.spawnSync(process.execPath, [LINT].concat(a), { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  let j = null;
  try { j = JSON.parse(String(r.stdout || '')); } catch (e) { j = null; }
  return { status: r.status, json: j, raw: String(r.stdout || '') + String(r.stderr || '') };
}

/* ── 0. 稿面 ─────────────────────────────────────────────── */
const planMd = read(KPLAN);
report(/开刀父提交\s*=\s*HEAD[：:]\s*[0-9a-fA-F]{7,40}/.test(planMd), '补强稿带开刀父提交锚');
report(planMd.indexOf('反证夹具本身能不能跑通') >= 0
  && planMd.indexOf('计数类断言一律用相对量') >= 0
  && planMd.indexOf('跑得通但读数可疑') >= 0,
  '稿内三条措辞逐字（B1／B2／B3）');

/* ── 1. 规范三条在盘 ─────────────────────────────────────── */
const spec = read(SPEC);
report(/\| 736 \|/.test(spec) && /反证夹具本身能不能跑通/.test(spec), '规范 §4.2-736 在盘且含 B1 短语');
report(/\| 737 \|/.test(spec) && /计数类断言一律用相对量/.test(spec) && /开刀父提交/.test(spec),
  '规范 §4.2-737 在盘且含 B2 两半');
report(/\| 738 \|/.test(spec) && /跑得通但读数可疑/.test(spec), '规范 §4.2-738 在盘且含 B3 短语');

/* ── 2. 检查位在盘（防规范被删） ─────────────────────────── */
const sse = read(SSE);
report(sse.indexOf('§4.2-736') >= 0 && sse.indexOf('§4.2-737') >= 0 && sse.indexOf('§4.2-738') >= 0,
  'ship-spec-lock 三条检查位在盘');

/* ── 3. 存量零误伤：现网 12 份必须全绿 ───────────────────── */
const live = lint(path.join(ROOT, 'docs', 'wip', '_int'));
report(live.status === 0 && live.json && live.json.hits === 0,
  '现网存量 *counterproof*.cjs 全绿（零误伤）',
  'status=' + live.status + ' hits=' + (live.json && live.json.hits) + ' 文件=' + (live.json && live.json.files.length));

/* ── 4. 夹具对拍：L1（B2 前半）／L2（B2 后半）／L3（B1 弱形式） ── */
const TMP = path.join(os.tmpdir(), 'backstop3-' + process.pid);
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
function put(name, body) { fs.writeFileSync(path.join(TMP, name), body, 'utf8'); }

/* L1 正：代码行取 HEAD */
put('a-counterproof.cjs', "const x = cp.execFileSync('git', ['show', 'HEAD:' + rel]);\nconsole.log('[OK] x');\n"); // lint-ok 这是夹具字符串，本身就是被测的坏形态，不是本件真去取数
const r1 = lint(TMP);
const h1 = r1.json ? r1.json.files[0].hits : [];
report(r1.status === 1 && h1.some(function (h) { return h.rule === 'B2-HEAD'; }),
  'L1 正：代码行用 HEAD: 取改前版本 ⇒ 红', JSON.stringify(h1));

/* L1 反：同样内容在注释里 ⇒ 绿 */
put('a-counterproof.cjs', "// 说明：不许用 git show HEAD:x 取改前版\nconst y = 1;\nconsole.log('[OK] y');\n");
const r2 = lint(TMP);
report(r2.status === 0, 'L1 反：同样内容写在注释里 ⇒ 绿', r2.raw.slice(0, 200));

/* L2 正：计数类钉死快照 */
put('a-counterproof.cjs', "const kn = { n: 8 };\nreport(kn.n === 7, 'x');\n"); // lint-ok 夹具字符串：这里要造的就是「钉死快照」的坏形态
const r3 = lint(TMP);
const h3 = r3.json ? r3.json.files[0].hits : [];
report(r3.status === 1 && h3.some(function (h) { return h.rule === 'B2-COUNT'; }),
  'L2 正：计数类 n === 7 钉死快照 ⇒ 红', JSON.stringify(h3)); // lint-ok 这是断言名称字符串，描述被测坏形态，非本件断言

/* L2 反：相对量三种形态全绿 */
put('a-counterproof.cjs',
  "const kn = { n: 8 }, baseN = 7, afterAdd = 8;\n"
  + "report(kn.n >= 7, 'x');\nreport(afterAdd === baseN + 1, 'y');\nreport(/目标 \\d+，差 \\d+/.test('目标 10，差 2'), 'z');\n"
  + "report(lockOk === 16, 'w');\n");
const r4 = lint(TMP);
report(r4.status === 0, 'L2 反：n >= 7 / === baseN + 1 / 正则 \\d+ 全绿（且 lockOk === 16 不误伤）', r4.raw.slice(0, 200));

/* L3 正-a：语法错 */
put('a-counterproof.cjs', "function ( {\nconsole.log('[OK] x');\n");
report(lint(TMP).status === 1, 'L3 正-a：语法错 ⇒ 红');

/* L3 正-b：无任何断言载体 */
put('a-counterproof.cjs', "console.log('跑了');\n");
const r6 = lint(TMP);
const h6 = r6.json ? r6.json.files[0].hits : [];
report(r6.status === 1 && h6.some(function (h) { return h.rule === 'B1-NO-ASSERT'; }),
  'L3 正-b：全文无断言载体 ⇒ 红', JSON.stringify(h6));

/* L3 反：三种真实载体形态都认（本轮实测被误伤过三次，各留一例） */
put('a-counterproof.cjs', "function report(c){}\nfunction pass(c){}\nreport(true,'x');\n");
const r7a = lint(TMP).status;
put('a-counterproof.cjs', "const cases=[{expect:'轮次链节内没有'}];\nconsole.log('[OK] 正例');\n");
const r7b = lint(TMP).status;
put('a-counterproof.cjs', "let passN=0,badN=0;\nconsole.log('=== 反证：' + 6 + ' 例 ===');\n");
const r7c = lint(TMP).status;
report(r7a === 0 && r7b === 0 && r7c === 0,
  'L3 反：report/pass、用例表 expect、passN/badN 三种载体形态均被认',
  'a=' + r7a + ' b=' + r7b + ' c=' + r7c);

/* 用法错：目录不存在 ⇒ 退 2 */
const r8 = cp.spawnSync(process.execPath, [LINT, '--dir=' + path.join(TMP, 'nope')], { cwd: ROOT, encoding: 'utf8' });
report(r8.status === 2, '用法错：目录不存在 ⇒ 退 2（不静默成功）', 'status=' + r8.status);

fs.rmSync(TMP, { recursive: true, force: true });

/* ── 5. 既有面不退化 ─────────────────────────────────────── */
const KP = require(path.join(ROOT, 'scripts/lib/tenonrail-knife-process.cjs'));
const NAMES = [
  '三审三核问题链与效果读数-判据稿-2026-11-09',
  '三审三核改造-第二刀-挂接check-判据稿-2026-11-09',
  '三审三核改造-第三刀-轮次链哈希口径-判据稿-2026-11-09',
  '三审三核改造-第四刀-增量门右端有界-判据稿-2026-11-09',
  '三审三核改造-第五刀-体检A22效果读数-判据稿-2026-11-09',
  '三审三核改造-第六刀-主窗直做快稿对账改判-判据稿-2026-11-09',
  'K37-a-1-枢纽回边倒置-判据稿-2026-11-09',
  'KNIFE-COUNT-READING-刀数读数-判据稿-2026-11-09'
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
report(lockOk === 16 && lockBad.length === 0, '十六把锁 lockSatisfies 16/16（本刀不动任何稿与锁）', JSON.stringify(lockBad));

const g = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=dep-graph'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(g.status === 0 && /pass=48/.test(String(g.stdout || '')), 'dep-graph 48/48', 'exit=' + g.status);
const s2 = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=ship-spec-lock'],
  { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }), timeout: 300000 });
report(s2.status === 0 && /suite OK/.test(String(s2.stdout || '')), 'ship-spec-lock 全绿（含新增三条检查位）', 'exit=' + s2.status);

console.log('[反证] ' + (bad ? '失败 ' + bad + ' 例' : '全绿') + '／共 ' + total + ' 例');
process.exit(bad ? 2 : 0);
