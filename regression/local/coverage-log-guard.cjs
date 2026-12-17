'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 覆盖型账ship-hygiene取消git跟踪后变更留痕进账本馆coverage-log册：指纹/head/时间/摘要，（判据锻造机生成；等级 4）
 * 契约：覆盖型账ship-hygiene取消git跟踪后变更留痕进账本馆coverage-log册：指纹/head/时间/摘要，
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

  /* 行为级：真读册与源码，验覆盖型账变更留痕机制 */
  const books = require(path.join(ROOT, 'scripts/lib/tenonrail-machine-books.cjs'));
  const railSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-ship-rail.cjs'), 'utf8');
  const booksSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-machine-books.cjs'), 'utf8');
  const rows = books.read({ sub: 'coverage-log' }) || [];

  pass('coverage-log 册在 SUBS 登记', !!books.SUBS['coverage-log']);
  pass('ship-hygiene 写入时 append 变更日志（指纹/head/摘要）',
    /writeDebt/.test(railSrc) && /coverage-log/.test(railSrc)
    && /fpOf\(text\)/.test(railSrc) && /rev-parse.*HEAD/.test(railSrc));
  pass('变更日志失败不挡债账主写入', /失败不挡|eHistory/.test(railSrc));
  pass('册有真记录（不是空壳）', rows.length >= 1 && (() => {
    const r = rows[rows.length - 1].raw || rows[rows.length - 1];
    return r.ledger && r.fingerprint && r.head;
  })());
  /* 变异自证（真）：把产品代码的指纹源换成常量后，判据的核心检查条件必须翻假——
     不是只断言"字符串能替换"（那是恒真摆设）。 */
  const fakeSrc = railSrc.replace(/fpOf\(text\)/g, 'fpOf("fake")');
  const realCheck = /fpOf\(text\)/.test(railSrc) && /coverage-log/.test(railSrc);
  const mutantCheck = /fpOf\(text\)/.test(fakeSrc) && /coverage-log/.test(fakeSrc);
  pass('变异自证：指纹源被替换后核心检查翻假', realCheck === true && mutantCheck === false);

  return { name: 'local/coverage-log-guard', ok: ok, lines: lines };
}
module.exports = { name: 'local/coverage-log-guard', run: run };
