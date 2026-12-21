'use strict';

/**
 * 鲁班锁 · 维修稿（体裁：维修稿）
 *
 * 只许测试器调度起稿；人手 --seed 维修稿 → 红。
 * 比快稿更短：要求／实测／缺口／原因／改法。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const KIND = '维修稿';

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

function isTesterDispatch() {
  return String(process.env.TENONRAIL_KNIFE_TESTER || '') === '1'
    || String(process.env.TENONRAIL_FROM_KNIFE_TESTER || '') === '1';
}

function assertTesterMaySeed() {
  if (!isTesterDispatch()) {
    return { ok: false, why: '维修稿只能由测试器起稿：落刀测红后 node scripts/tenonrail-knife-tester.cjs 会派生' };
  }
  return { ok: true };
}

function slugOf(planRel) {
  return path.basename(norm(planRel), '.md');
}

function nextRepairPath(parentPlan) {
  const dir = path.join(ROOT, 'docs', 'wip', '_repair');
  const base = slugOf(parentPlan);
  let n = 1;
  for (;;) {
    const rel = 'docs/wip/_repair/' + base + '-R' + n + '.md';
    if (!fs.existsSync(path.join(ROOT, rel))) return rel;
    n += 1;
    if (n > 99) return 'docs/wip/_repair/' + base + '-R' + Date.now() + '.md';
  }
}

/**
 * @param {{ parentPlan: string, requirement: string, observed: string, gap: string, cause: string, fix: string, testReport?: object }} o
 */
function buildRepairMarkdown(o) {
  o = o || {};
  const ver = new Date().toISOString().slice(0, 10) + 'a';
  const parent = norm(o.parentPlan || '');
  return [
    '# ' + (o.title || '维修续刀 · ' + slugOf(parent)),
    '',
    '对照标准：docs/鲁班锁-实施方案标准规范.md',
    '文档版本：' + ver,
    '体裁：' + KIND,
    '档：产品刀',
    '通道：日常',
    '状态：未开刀',
    '父稿：' + parent,
    '测试器：派生',
    '',
    '## 要求',
    '',
    String(o.requirement || '（父稿已拍板／金路径）').trim(),
    '',
    '## 实测',
    '',
    String(o.observed || '').trim() || '（模拟器未绿）',
    '',
    '## 缺口',
    '',
    String(o.gap || '').trim() || '（与要求不一致）',
    '',
    '## 原因',
    '',
    String(o.cause || '').trim() || '（待填刀心，测试器只记账）',
    '',
    '## 改法',
    '',
    String(o.fix || '').trim() || '（写 ## 落刀正文 后交 kickoff）',
    '',
    '## 落刀正文',
    '',
    '块 1：（测试器不代写 diff）',
    '',
    '本刀产品文件清单：（落刀前补）',
    '',
    '## 测试结案',
    '',
    '| 轮次 | 模拟器 | 回执 | 结论 |',
    '|---|---|---|---|',
    '| 0 | 红 | docs/wip/_knife-test/ | 待修 |',
    '',
  ].join('\n');
}

function writeRepairDraft(opts) {
  const gate = assertTesterMaySeed();
  if (!gate.ok) return gate;
  const rel = opts.target || nextRepairPath(opts.parentPlan);
  if (!/^docs\//.test(norm(rel))) return { ok: false, why: '维修稿须在 docs/' };
  const abs = path.join(ROOT, norm(rel));
  if (fs.existsSync(abs)) return { ok: false, why: '维修稿已存在：' + norm(rel) };
  const md = buildRepairMarkdown(opts);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, md, 'utf8');
  return { ok: true, path: norm(rel), md: md };
}

/* ── 自检单点（SSOT）：行为断言 ── */
function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  try {
    ck("KIND 是维修稿", KIND === "维修稿");
    const oldA = process.env.TENONRAIL_KNIFE_TESTER;
    const oldB = process.env.TENONRAIL_FROM_KNIFE_TESTER;
    delete process.env.TENONRAIL_KNIFE_TESTER;
    delete process.env.TENONRAIL_FROM_KNIFE_TESTER;
    ck("非测试器调度时 isTesterDispatch 为假", isTesterDispatch() === false);
    ck("非测试器调度时 assertTesterMaySeed 必须拒", assertTesterMaySeed().ok === false);
    process.env.TENONRAIL_KNIFE_TESTER = "1";
    ck("测试器调度时 isTesterDispatch 为真", isTesterDispatch() === true);
    ck("测试器调度时 assertTesterMaySeed 放行", assertTesterMaySeed().ok === true);
    if (oldA === undefined) delete process.env.TENONRAIL_KNIFE_TESTER; else process.env.TENONRAIL_KNIFE_TESTER = oldA;
    if (oldB !== undefined) process.env.TENONRAIL_FROM_KNIFE_TESTER = oldB;
    const np = nextRepairPath("docs/02-在途-夹具-2099-01-01.md");
    ck("nextRepairPath 落在 docs/wip/_repair 且带 -R 序号", /^docs\/wip\/_repair\/.+-R\d+\.md$/.test(np));
    ck("导出齐全（本作用域函数齐全）", [isTesterDispatch, assertTesterMaySeed, buildRepairMarkdown, writeRepairDraft, nextRepairPath]
      .every(function (f) { return typeof f === "function"; }));
  } catch (e) { ck("自检不抛异常：" + (e && e.message), false); }
  return { ok: t.length > 0 && t.every(function (c) { return c.ok; }), checks: t };
}

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { process.stdout.write((c.ok ? "[OK] " : "[FAIL] ") + c.name + "\n"); });
  process.exit(r.ok ? 0 : 1);
}
module.exports = {
  selfCheck,
  KIND: KIND,
  isTesterDispatch: isTesterDispatch,
  assertTesterMaySeed: assertTesterMaySeed,
  buildRepairMarkdown: buildRepairMarkdown,
  writeRepairDraft: writeRepairDraft,
  nextRepairPath: nextRepairPath,
};

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
