'use strict';
/* @forge-generated level=1 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 拆分器三级策略：拆子文件优先同目录不合回，闭包依赖降级内部拆，抬首包顶双锁同步；完整性检查剥注释+语法双检+回滚（判据锻造机生成；等级 1）
 * 契约：拆分器三级策略：拆子文件优先同目录不合回，闭包依赖降级内部拆，抬首包顶双锁同步；完整性检查剥注释+语法双检+回滚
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

  /* 行为级：真调拆分器纯函数，验三级策略与完整性 */
  const sm = require(path.join(ROOT, 'scripts/tenonrail-split-machine.cjs'));
  const ap = require(path.join(ROOT, 'scripts/lib/tenonrail-split-apply.cjs'));
  const src = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-split-machine.cjs'), 'utf8');
  const applySrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-split-apply.cjs'), 'utf8');
  const pb = fs.readFileSync(path.join(ROOT, 'regression/local/perf-budget.cjs'), 'utf8');
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/perf-budget.json'), 'utf8'));

  pass('上帝类定义：maxFn>150 或 lines>1500且maxFn>50',
    sm.isGod({ lines: 200, maxFn: 151 }) === true
    && sm.isGod({ lines: 1600, maxFn: 51 }) === true
    && sm.isGod({ lines: 1600, maxFn: 40 }) === false);
  pass('三级策略：可拆纯函数判①，闭包依赖降级②',
    sm.canSplitToSubFile('function a() {\n return global.X || 1;\n}\n'.split('\n'), 'a').ok === true
    && sm.canSplitToSubFile('function a() {\n return helper();\n}\n'.split('\n'), 'a').ok === false);
  pass('子文件同目录、不合回、登记清单主在前子在后',
    /path\.dirname\(rel\)/.test(applySrc) && /拆出不合回/.test(applySrc)
    && /子在前|主在前|marked/.test(applySrc));
  pass('抬首包顶双锁：判据数值与raiseLog都在',
    /firstScreen\.scripts <= \d+/.test(pb) && Array.isArray(cfg.raiseLog) && cfg.raiseLog.length > 0
    && /raiseLog/.test(applySrc));
  pass('规则删合回路：perf-budget不再要求合回原文件',
    !/必须回到「合回原文件」/.test(pb) && /拆出不合回|不合回/.test(pb));
  pass('完整性：剥注释+函数集合+语法双检+回滚',
    /注释/.test(src) && /lost/.test(src)
    && /syntaxCheck/.test(src) && /rollback/.test(applySrc));
  /* 变异自证：伪造丢函数当场红 */
  const lost = sm.integrityCheck('function a(){}\nfunction b(){}\n', 'function a(){}\n', 'scripts/x.js');
  pass('变异自证：丢函数当场红', lost.ok === false && lost.lost.indexOf('b') >= 0);

  return { name: 'local/split-machine-guard', ok: ok, lines: lines };
}
module.exports = { name: 'local/split-machine-guard', run: run };
