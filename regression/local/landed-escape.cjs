'use strict';
/* @forge-generated level=1 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 落刀逃生口判据（行为级）：真调纯函数 check，验三件齐放行、缺件拒放。
 * 契约：刀已落完、修改无误、测试绿，只是稿/流程卡住 ⇒ 放行；缺任一 ⇒ 拒。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  const MOD = path.join(ROOT, 'scripts', 'lib', 'tenonrail-landed-escape.cjs');
  const mod = require(MOD);
  pass('零件导出 check/selfCheck', typeof mod.check === 'function' && typeof mod.selfCheck === 'function');
  const sc = mod.selfCheck();
  pass('零件 selfCheck 绿', sc.ok === true, sc.checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.name; }).join('；'));

  /* ① 行为级真调：**冻结夹具**（不读易变真稿）。
     2026-11-28 根因：旧判据读一份真稿 d8207a，那份稿的产品后来又被别的刀改了 ⇒
     landed/exact 变 false ⇒ 发版 clean-smoke 假红。判据取数面必须与"被判逻辑"同源、与"真稿时态"解耦：
     用内存 reader 注入一份固定的稿/产品/套件内容，测的是 check 三件齐的逻辑本身，真稿怎么变都不影响。 */
  const FIX_PLAN = 'docs/wip/_drafts/__escape_frozen_fixture__.md';
  const FIX_PROD = 'content/js/__escape_frozen_fixture__.js';
  const FIX_SUITE = 'regression/local/landed-escape.cjs';   /* 用本套件自身当"在盘本刀套件" */
  const fixedDoc = [
    '体裁：快稿', '状态：已落刀',
    '## 落刀正文',
    '块 1：`' + FIX_PROD + '`。原文：', '',
    '```', 'OLD_LINE_SHOULD_GONE', '```', '',
    '换成：', '', '```', 'NEW_LINE_MARKER_20261128', '```', '',
    '本刀闸/规范文件清单：' + FIX_SUITE, ''
  ].join('\n');
  const fixedProd = 'var x = "NEW_LINE_MARKER_20261128";\n';   /* 新句在、旧句不在 */
  const frozenReader = function (rel) {
    if (rel === FIX_PLAN) return fixedDoc;
    if (rel === FIX_PROD) return fixedProd;
    if (rel === FIX_SUITE) return '/* 冻结夹具：本刀套件在盘 */';
    return '';
  };
  const r = mod.check(FIX_PLAN, { dryRun: true, reader: frozenReader });
  pass('red-cause-opaque 防红：冻结夹具三件齐 ⇒ 放行（不依赖真稿时态）',
    r.ok === true && r.facts.landed && r.facts.exact && r.facts.tests,
    JSON.stringify(r.facts));

  /* 变异自证：不存在的稿 ⇒ 缺件拒放（不是恒真放行） */
  const fake = mod.check('docs/wip/_drafts/__never_exists_landed_escape__.md', { dryRun: true });
  pass('变异自证：无稿 ⇒ 拒放（非恒真）', fake.ok === false && fake.missing.length > 0,
    JSON.stringify(fake.missing));

  /* ② 块头解析：拍板块头（机器产出）必须认 */
  const blk = mod.landBlocks('## 落刀正文\n\n块 1（拍板 1）：`content/x.js`。原文：\n\n```\nold\n```\n\n换成：\n\n```\nnew\n```\n');
  pass('拍板块头解析出 1 块（消费端认机器产出）', blk.length === 1 && blk[0].newText === 'new');

  /* L2 真禁形（suite-count 登记要求 ≥2 条 ASCII 强禁形）：防逃生口退化成恒真放行/绕过闸。
     只扫 check() 函数体——repair() 里「已是标准格式 return ok:true」是正当早退，不算恒真放行。 */
  const src = fs.readFileSync(MOD, 'utf8');
  const ci = src.indexOf('function check(');
  const cj = src.indexOf('\nfunction ', ci + 10);
  const checkSrc = ci < 0 ? '' : src.slice(ci, cj < 0 ? src.length : cj);
  pass('禁形：check 不许恒真 return ok:true（只扫 check 体）', !/return\s*\{\s*ok\s*:\s*true/.test(checkSrc));
  pass('禁形：逃生口不许跳过套件判定直接放行', !/facts\.tests\s*=\s*true\s*;/.test(checkSrc));

  return { name: 'local/landed-escape', ok: ok, lines: lines };
}
module.exports = { name: 'local/landed-escape', run: run };
