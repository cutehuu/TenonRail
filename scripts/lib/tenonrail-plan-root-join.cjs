'use strict';

/**
 * 维修方案接上日常排障的自审与追问（规范 §4.2-653 · 文档≥2026-10-18n）。
 * 只读「函数推演」，调用 checkRootAsk / checkRootChase。
 * 不搬步骤表，不跑热更后复测（写作期没有 after-dump）。
 * 与自证五步同一组意思：追问·1=错走法，追问·2=调用方，
 * 自审·从→到能消=改完从→到，自审·是不是根因=自证结论。不另起一张表。
 * 闸不审根因对不对。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');
const { checkRootAsk, checkRootChase } = require('./tenonrail-root-layer.cjs');

function needsPlanRootJoin(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-18') return true;
  return day === '2026-10-18' && letter >= 'n';
}

function checkPlanRootJoin(md, fails) {
  if (!needsPlanRootJoin(planDocVer(md))) return;
  if (!/维修|排障/.test(String(md || ''))) return;
  const sec = extractSection(md, /函数推演/) || '';
  const ask = checkRootAsk(sec);
  if (ask.bad) {
    fails.push(
      '维修函数推演须结案前自审（与排障 claim 同一组标签，不另起表）：' +
        ask.why +
        '（规范 §4.2-653）'
    );
  }
  const chase = checkRootChase(sec);
  if (chase.bad) {
    fails.push(
      '维修函数推演须追问到赋值尽头（追问·1=错走法，追问·2=调用方）：' +
        chase.why +
        '（规范 §4.2-653）'
    );
  }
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
  const old = [];
  checkPlanRootJoin('文档版本：2026-10-18m\n维修\n## 函数推演\n对的走法 错的走法\n', old);
  pass('18m 不追溯', old.length === 0);
  const feat = [];
  checkPlanRootJoin('文档版本：2026-10-18n\n加功能\n## 函数推演\n对的走法\n', feat);
  pass('非维修不跑', feat.length === 0);
  const miss = [];
  checkPlanRootJoin('文档版本：2026-10-18n\n维修实施方案\n## 函数推演\n对的走法 错的走法\n', miss);
  pass('缺自审红', miss.some(function (f) { return /自审/.test(f); }));
  pass('缺追问红', miss.some(function (f) { return /追问/.test(f); }));
  const good = [
    '文档版本：2026-10-18n',
    '维修实施方案',
    '## 函数推演',
    '对的走法 错的走法',
    '自审·记账或赋值：赋值',
    '自审·谁让条件为真：content/js/tenonrailPlayWorkSettle.js:35',
    '自审·四选一：没包住',
    '自审·从→到能消：是',
    '自审·是不是根因：是',
    '追问·1：content/js/tenonrailCutTimeStale.js:27 `if (core._cutPending) return;`',
    '追问·2：content/js/tenonrailPlayWorkSettle.js:35 `if (!ok && cutN) return;`',
    '函数尽头：content/js/tenonrailPlayWorkSettle.js:21 `var authMs = markOk ? Number(mark.auth) || 0 : -1;`',
    '下一层还有：无',
    '追问·尽头：是',
  ].join('\n');
  const hit = [];
  checkPlanRootJoin(good, hit);
  pass('齐则不红', hit.length === 0);
  if (hit.length) pass('齐则不红明细 ' + hit.join(' | '), false);
  return { ok: ok, lines: lines };
}

module.exports = {
  needsPlanRootJoin: needsPlanRootJoin,
  checkPlanRootJoin: checkPlanRootJoin,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const r = selfCheck();
  process.stdout.write(r.lines.join('\n') + '\n');
  process.exit(r.ok ? 0 : 1);
}
