'use strict';

/**
 * 承接失败方案 / 空转目标（规范 §4.2-524 · 文档≥2026-10-09ac）。
 * 旧方案声称的人目标没达成，再写方案时必须写「承接教训：」含未达成、缺环、本刀补。
 * 禁止论证「更快/少跑」却把达成目标的后半段写进「明确不做」。
 * 闸不理解语义：只认节名与必有词。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsPriorFail(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ac';
}

function citesPriorPlan(md) {
  const src = String(md || '');
  if (/覆盖已有优化/.test(src) && /实施方案\.md/.test(extractSection(src, /覆盖已有优化/) || '')) {
    return true;
  }
  if (/被覆盖：|承接：|点名被覆盖/.test(src) && /实施方案\.md/.test(src)) return true;
  return false;
}

function claimsFaster(md) {
  return /更快|少跑|只跑相关|发版变短|发版短一截/.test(String(md || ''));
}

function leavesHalfOut(md) {
  return /分类刀不在|分类不在本方案|没标域就照跑|未分类套件|不在本方案给.*写域/.test(String(md || ''));
}

function hasLesson(md) {
  const src = String(md || '');
  if (!/承接教训：/.test(src)) return false;
  const i = src.indexOf('承接教训：');
  const zone = src.slice(i, i + 800);
  return /未达成/.test(zone) && /缺环/.test(zone) && /本刀补/.test(zone);
}

function checkPriorFail(md) {
  const fails = [];
  if (!needsPriorFail(planDocVer(md))) return fails;
  const src = String(md || '');
  const prior = citesPriorPlan(src);
  const hollow = claimsFaster(src) && leavesHalfOut(src);
  if (!prior && !hollow) return fails;
  if (!hasLesson(src)) {
    if (hollow) {
      fails.push(
        '论证/进化写更快或少跑，却把达成目标的后半段写进明确不做或坑：须写「承接教训：」含未达成、缺环、本刀补（规范 §4.2-524）'
      );
    } else {
      fails.push(
        '承接或覆盖未达成目标的旧方案：须写「承接教训：」含未达成、缺环、本刀补（规范 §4.2-524）'
      );
    }
  }
  return fails;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const hollow = [
    '文档版本：2026-10-09ac',
    '本轮进化：更快。少跑无关域。',
    '## 明确不做',
    '不在本方案给 300 套手工写域。没标域就照跑。',
    '## 论证',
    '可修。'
  ].join('\n');
  pass('空转红', checkPriorFail(hollow).length >= 1);
  const fixed = hollow + '\n承接教训：未达成发版变短。缺环是套件无 domains。本刀补 suite-labels.json。\n';
  pass('有教训绿', checkPriorFail(fixed).length === 0);
  const old = '文档版本：2026-10-09aa\n本轮进化：更快。\n没标域就照跑。\n';
  pass('旧文档不追溯', checkPriorFail(old).length === 0);
  const cover = [
    '文档版本：2026-10-09ac',
    '## 覆盖已有优化',
    '被覆盖：docs/鲁班锁-回归按域发版实施方案.md。人看见的行为仍由 selectShipSuites 承担。',
    '## 论证',
    '可修。'
  ].join('\n');
  pass('覆盖无教训红', checkPriorFail(cover).length >= 1);
  return { ok: ok, lines: lines };
}

module.exports = {
  needsPriorFail: needsPriorFail,
  checkPriorFail: checkPriorFail,
  selfCheck: selfCheck
};
