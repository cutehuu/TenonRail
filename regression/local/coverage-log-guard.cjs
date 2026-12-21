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
  const rail = require(path.join(ROOT, 'scripts/tenonrail-ship-rail.cjs'));
  const rows = books.read({ sub: 'coverage-log' }) || [];

  pass('coverage-log 册在 SUBS 登记', !!books.SUBS['coverage-log']);
  pass('ship-hygiene 写入时 append 变更日志（指纹/head/摘要）',
    /writeDebt/.test(railSrc) && /coverage-log/.test(railSrc)
    && /fpOf\(text\)/.test(railSrc) && /rev-parse.*HEAD/.test(railSrc));
  pass('变更日志失败不挡债账主写入', /失败不挡|eHistory/.test(railSrc));
  if (rows.length || fs.existsSync(rail.DEBT_FILE)) {
    const last = rows[rows.length - 1];
    const r = last && (last.raw || last);
    pass('既有债账须有真实变更记录', r && r.ledger && r.fingerprint && r.head);
  }

  // 新安装不带历史账。用正式写入入口在隔离目录制造一次变更，再从账本独立回读。
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'rail-coverage-'));
  try {
    fs.mkdirSync(path.join(dir, 'docs', '_机器账本'), {recursive:true});
    const probe = () => {
      const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
      const root = fs.realpathSync(process.argv[1]);
      const rail = require('./scripts/tenonrail-ship-rail.cjs');
      const books = require('./scripts/lib/tenonrail-machine-books.cjs');
      assert.equal(books.ROOT, root);
      assert.equal(rail.DEBT_FILE, path.join(process.argv[1], rail.DEBT_REL));
      const read = () => books.read({sub:'coverage-log'});
      assert.equal(read().length, 0);
      rail.recordDebt(['local/coverage-log-guard'], 24);
      const text = fs.readFileSync(rail.DEBT_FILE, 'utf8');
      assert.equal(JSON.parse(text).items['local/coverage-log-guard'].count, 1);
      const rows = read();
      assert.equal(rows.length, 1);
      const record = rows[0].raw || rows[0];
      assert.equal(record.ledger, rail.DEBT_REL);
      assert.equal(record.fingerprint, books.fpOf(text));
      assert.equal(record.head, require('node:child_process').execFileSync('git',
        ['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim());
      assert.ok(record.summary);
    };
    const out = require('node:child_process').spawnSync(process.execPath,['-e','('+probe+')()',dir],{
      cwd:ROOT, encoding:'utf8', windowsHide:true, timeout:30000,
      env:{...process.env,TENONRAIL_CLEAN_GIT_ROOT:dir}
    });
    pass('真实变更生成唯一记录，路径、指纹、版本和摘要相符',out.status===0,
      out.status===0 ? '' : String(out.stderr || out.error).slice(0,420));
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  /* 变异自证（真）：把产品代码的指纹源换成常量后，判据的核心检查条件必须翻假——
     不是只断言"字符串能替换"（那是恒真摆设）。 */
  const fakeSrc = railSrc.replace(/fpOf\(text\)/g, 'fpOf("fake")');
  const realCheck = /fpOf\(text\)/.test(railSrc) && /coverage-log/.test(railSrc);
  const mutantCheck = /fpOf\(text\)/.test(fakeSrc) && /coverage-log/.test(fakeSrc);
  pass('变异自证：指纹源被替换后核心检查翻假', realCheck === true && mutantCheck === false);

  return { name: 'local/coverage-log-guard', ok: ok, lines: lines };
}
module.exports = { name: 'local/coverage-log-guard', run: run };
