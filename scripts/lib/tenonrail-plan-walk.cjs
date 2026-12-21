'use strict';

/**
 * 论证/实现审计禁止把真机当函数走完（规范 §4.2-374 · 文档≥2026-10-03j）。
 * 闸仍不理解语义：只认「真机再看」类字样，以及可修段有没有 路径:行号。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const DEVICE_CLOSE = /真机第二轮才能|只能真机|真机再看|真机才能确认|效果只能真机|请真机验证|真机才能知道/;

function needsWalk(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-03') return true;
  return day === '2026-10-03' && letter >= 'j';
}

function needsGoalPath(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 'j';
}

function checkGoalPath(md, fails) {
  if (!needsGoalPath(planDocVer(md))) return;
  const argue = extractSection(md, /论证/) || '';
  if (!/可修/.test(argue) && !/走完判据：/.test(argue) && !/终点三问|终点判据/.test(md)) {
    return;
  }
  if (!/走完判据：/.test(argue)) {
    fails.push('论证须「走完判据：」落到会走到的函数路径:行号，禁止用过闸当三问（规范 §4.2-599）');
  } else if (!/\.(?:js|php|cjs|java):\d+/.test(argue)) {
    fails.push('走完判据必须有文件:行号（规范 §4.2-599）');
  }
  if (!/正确性：/.test(argue) || !/合理性：/.test(argue) || !/有效性：/.test(argue)) {
    fails.push('论证须写正确性：合理性：有效性：对着那次赋值，禁止只报闸绿（规范 §4.2-599）');
  }
  if (/(终点三问|终点判据：)/.test(md) && /(--check`?\s*绿|闸绿|checkWalk\s*绿)/.test(md) && !/走完判据：/.test(argue)) {
    fails.push('终点三问不得用 --check/闸绿代替函数走完（规范 §4.2-599）');
  }
}

function checkWalk(md, fails) {
  if (!needsWalk(planDocVer(md))) return;
  const argue = extractSection(md, /论证/) || '';
  const audit = extractSection(md, /实现审计/) || '';
  const sec = argue + '\n' + audit;
  if (DEVICE_CLOSE.test(sec)) {
    fails.push('论证/实现审计禁止把真机当函数走完，必须落到文件:行号（规范 §4.2-374）');
  }
  if (/可修/.test(argue) && !/\.(?:js|php|cjs|java):\d+/.test(argue)) {
    fails.push('可修必须落到文件:行号，禁止空口可修再推真机（规范 §4.2-374）');
  }
  checkGoalPath(md, fails);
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
  const bad = [];
  checkWalk(
    '文档版本：2026-10-03j\n## 论证\n可修。不可修。风险。真机再看才能确认消不掉。\n',
    bad
  );
  pass('真机再看红', bad.some(function (f) { return /真机当函数走完/.test(f); }));
  const noLine = [];
  checkWalk(
    '文档版本：2026-10-03j\n## 论证\n可修刀能消现象。不可修。风险。\n',
    noLine
  );
  pass('可修无行号红', noLine.some(function (f) { return /文件:行号/.test(f); }));
  const good = [];
  checkWalk(
    '文档版本：2026-10-03j\n## 论证\n可修 content/js/tenonrailLyricRetry.js:27 loadedPush。不可修。风险。\n',
    good
  );
  pass('有行号且无真机闭环绿', good.length === 0);
  const old = [];
  checkWalk(
    '文档版本：2026-10-03i\n## 论证\n可修。真机再看才能确认。\n',
    old
  );
  pass('03i 不追溯', old.length === 0);
  const gateGoal = [];
  checkWalk(
    '文档版本：2026-10-14j\n## 论证\n可修 content/js/tenonrailCutAlign.js:49。终点三问：--check 绿。\n',
    gateGoal
  );
  pass('14j 用过闸当三问红', gateGoal.some(function (f) { return /§4\.2-599/.test(f); }));
  const pathOk = [];
  checkWalk(
    '文档版本：2026-10-14j\n## 论证\n可修 content/js/tenonrailCutAlign.js:49。走完判据：flushAfterAlign content/js/tenonrailCutAlign.js:49 ok 须 engTid===want。正确性：错走法槽非空不再 ok。合理性：同一函数验槽。有效性：want≠eng 保持 pending。\n',
    pathOk
  );
  pass('14j 走完三性绿', pathOk.length === 0);
  const oldJ = [];
  checkWalk(
    '文档版本：2026-10-14i\n## 论证\n可修 content/js/tenonrailCutAlign.js:49。\n',
    oldJ
  );
  pass('14i 不追溯 599', oldJ.length === 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  checkWalk: checkWalk,
  checkGoalPath: checkGoalPath,
  selfCheck: selfCheck,
  needsWalk: needsWalk,
  needsGoalPath: needsGoalPath
};
