'use strict';

/**
 * 体裁「维修稿」专用通道（测试器派生续刀，短于子稿、不同于维修实施方案）。
 *
 * 判定只认 deep-root parseIdentity.kind === 维修稿；
 * 禁止用正文「维修」二字掉进 plan-write-shell 的 /维修|排障/ 全套。
 */

const deep = require('./tenonrail-plan-deep-root.cjs');

const REPAIR_SECTIONS = ['要求', '实测', '缺口', '原因', '改法', '落刀正文', '测试结案'];

function toLf(s) {
  return String(s == null ? '' : s).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function isRepairKind(md) {
  const id = deep.parseIdentity(toLf(md));
  return id.ok && id.kind === deep.KIND_REPAIR;
}

function checkRepairSubstance(md) {
  const fails = [];
  const src = toLf(md);
  if (!isRepairKind(src)) {
    return ['非维修稿体裁（parseIdentity）'];
  }
  REPAIR_SECTIONS.forEach(function (h) {
    if (!new RegExp('##\\s*' + h + '(\\s|$)').test(src)) {
      fails.push('维修稿缺 ## ' + h);
    }
  });
  if (!/^父稿：/m.test(src)) fails.push('维修稿须写 父稿：');
  if (!/^测试器：派生/m.test(src)) fails.push('维修稿须写 测试器：派生');
  const listLine = (src.match(/^本刀产品文件清单[：:][^\n]*/m) || [''])[0];
  if (!/(content|api|includes|mobile|pay)\//.test(listLine) && !/无（纯闸刀）/.test(listLine)) {
    fails.push('维修稿本刀产品文件清单须可解析（产品路径）或 无（纯闸刀）');
  }
  try {
    const km = require('./tenonrail-knife-machine.cjs');
    const land = km.parseLand(src, []);
    if ((land.problems || []).length) {
      fails.push('落刀正文：' + land.problems[0]);
    } else if (!(land.steps && land.steps.length >= 1)) {
      fails.push('维修稿落刀正文须有可拆步');
    }
  } catch (e) {
    fails.push('落刀正文解析失败：' + String((e && e.message) || e).slice(0, 80));
  }
  if (!/金路径：/.test(src) && !/## 要求/.test(src)) {
    fails.push('维修稿须写 金路径： 或在 ## 要求 里写清验收');
  }
  return fails;
}

/** plan-gate --check 维修稿早退：只核本通道，不跑四十一节全套。 */
function checkRepairPlan(md) {
  const fails = checkRepairSubstance(md);
  return { fast: fails.length === 0, fails: fails, missing: fails.slice() };
}

function selfTest() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const r = require('./tenonrail-repair-draft.cjs');
  const md = r.buildRepairMarkdown({ parentPlan: 'docs/wip/_drafts/t.md', requirement: '金路径：点首页作品' });
  pass('isRepairKind 认体裁', isRepairKind(md));
  const sub = checkRepairSubstance(md);
  pass('派生模板缺清单/可拆步（未填前允许红）', sub.length >= 1);
  const filled = md
    .replace('本刀产品文件清单：（落刀前补）', '本刀产品文件清单：content/js/foo.js')
    .replace(
      '块 1：（测试器不代写 diff）',
      'content/js/foo.js 里把 `aaaaaa` 换成：\n```\nbbbbbb\n```'
    );
  const sub2 = checkRepairSubstance(filled);
  pass('填齐清单+步后物质绿', sub2.length === 0);
  pass('非维修稿不误认', !isRepairKind('体裁：子稿\n档：产品刀\n'));
  return { ok: ok, lines: lines };
}

if (require.main === module) {
  const r = selfTest();
  (r.lines || []).forEach(function (l) { process.stdout.write(l + '\n'); });
  process.exit(r.ok ? 0 : 1);
}

module.exports = {
  REPAIR_SECTIONS: REPAIR_SECTIONS,
  isRepairKind: isRepairKind,
  checkRepairSubstance: checkRepairSubstance,
  checkRepairPlan: checkRepairPlan,
  selfTest: selfTest,
};