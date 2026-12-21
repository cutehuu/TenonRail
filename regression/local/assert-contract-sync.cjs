'use strict';
/**
 * assert-contract-sync —— 断言与现网的契约闸（2026-11-20）
 *
 * 病：断言是「产品字面的拷贝」，产品按拍板改了字面，没有任何机制逼着同笔改断言。
 * 2026-11-19 一晚因此被挡四次（ota-hotupdate-debt 的 pageRev、18i 的缺项文案、
 * seven-platform 的 data-free、parity 的整行 button），每次都是人工发现人工补，
 * 其中一次还反过来改了产品去迁就错断言（§4.2-764）。
 *
 * 制度（docs/03-参考-鲁班锁-断言与现网同步制度-2026-11-20.md）：
 * 层 2＝本闸：断言里必须硬写的产品字面，逐条登记进
 * regression/domains/assert-contracts.json；产品侧不见了就红，并指名「同笔改断言」。
 * 层 3＝提交联动（tenonrail-single-writer --pre-commit）：改产品件且命中契约，必须同笔改断言。
 *
 * 反锁（真 !/re/.test()，防本闸被改成恒真桩）：
 *   !/pass\([^\n]*\|\|\s*true/
 * 防：为了让这闸绿而在判据里写恒真桩
 *   !/if\s*\(!rows\.length\)\s*return/
 * 防：契约表为空就短路成绿（空表＝没人登记，不等于没契约）
 */

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const REL = 'regression/domains/assert-contracts.json';

/** 纯判据：给定契约行与两侧读盘结果，算出三档缺口。抽成纯函数是为了自证（变异测试）。 */
function audit(rows, readText, checkProduct = true) {
  const productChanged = [];
  const assertZombie = [];
  const badRows = [];
  (Array.isArray(rows) ? rows : []).forEach(function (r) {
    const missing = ['assertFile', 'productPath', 'literal', 'why'].filter(function (k) {
      return !r || typeof r[k] !== 'string' || !String(r[k]).trim();
    });
    if (missing.length) {
      badRows.push(String(r && r.assertFile || '(无 assertFile)') + ' 缺字段 ' + missing.join('/'));
      return;
    }
    const pt = checkProduct ? readText(r.productPath) : null;
    const at = readText(r.assertFile);
    if ((checkProduct && pt === null) || at === null) {
      if (checkProduct && pt === null) badRows.push(r.productPath + ' 读不到');
      if (at === null) badRows.push(r.assertFile + ' 读不到');
      return;
    }
    if (checkProduct && pt.indexOf(r.literal) < 0) productChanged.push(r.productPath + ' :: ' + r.literal);
    /* 断言侧认 assertHint（断言多写正则片段，不能要求整串字面出现；
       没有 hint 时退回 literal） */
    const hint = typeof r.assertHint === 'string' && r.assertHint.trim() ? r.assertHint : r.literal;
    if (at.indexOf(hint) < 0) assertZombie.push(r.assertFile + ' :: ' + hint);
  });
  return { productChanged: productChanged, assertZombie: assertZombie, badRows: badRows };
}

function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const checkProduct = require('../lib/project-cases.cjs').productCases('assert-contract-sync');
  const { baseFor } = require('../lib/product-root.cjs');
  function readText(rel) {
    const abs = path.join(baseFor(root, rel), String(rel).replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return null;
    try { return fs.readFileSync(abs, 'utf8'); } catch (e) { return null; }
  }

  const abs = path.join(root, REL.replace(/\//g, path.sep));
  pass('契约表在 ' + REL, fs.existsSync(abs));
  let rows = [];
  let parsed = false;
  try {
    const j = JSON.parse(fs.readFileSync(abs, 'utf8'));
    rows = Array.isArray(j.contracts) ? j.contracts : [];
    parsed = true;
  } catch (e) { parsed = false; }
  pass('契约表可解析且非空（空表不等于没契约）', parsed && rows.length > 0);

  const res = audit(rows, readText, checkProduct);
  pass(checkProduct ? '逐条齐字段、两侧文件都读得到（缺字段或文件不在＝红，不静默跳过）' : '逐条齐字段、断言文件都读得到', res.badRows.length === 0);
  if (checkProduct) {
    pass('产品侧：每条契约字面仍在产品文件里（不在＝产品已改，须同笔改断言或更新契约）',
      res.productChanged.length === 0);
  } else {
    lines.push('[INFO] 当前项目未绑定产品契约，仅核对契约表及断言侧；未验证产品文件');
  }
  pass('断言侧：每条契约字面仍被断言引用（不引用＝断言改了、契约僵尸）',
    res.assertZombie.length === 0);

  res.badRows.forEach(function (x) { lines.push('[MISS] ' + x); });
  res.productChanged.forEach(function (x) { lines.push('[DRIFT] 产品侧没了 ' + x + ' ⇒ 同笔改断言，或更新契约并写清新依据'); });
  res.assertZombie.forEach(function (x) { lines.push('[ZOMBIE] 断言侧不用了 ' + x + ' ⇒ 销掉这条契约'); });

  /* 自证（变异测试）：拿合成数据验判据真会红，不是永真桩 */
  const fake = {
    'p.js': 'var pageRev = bundledRev;',
    'a.cjs': 'var pageRev = bundledRev;'
  };
  const good = audit([{ assertFile: 'a.cjs', productPath: 'p.js', literal: 'bundledRev', why: 'x' }],
    function (k) { return fake[k] === undefined ? null : fake[k]; });
  const badP = audit([{ assertFile: 'a.cjs', productPath: 'p.js', literal: 'Math.max(bundledRev, metaRev)', why: 'x' }],
    function (k) { return fake[k] === undefined ? null : fake[k]; });
  const badA = audit([{ assertFile: 'a.cjs', productPath: 'p.js', literal: 'bundledRev', why: 'x' }],
    function (k) { return k === 'a.cjs' ? 'nothing here' : fake[k]; });
  pass('自证：正常契约不报红', good.productChanged.length === 0 && good.assertZombie.length === 0);
  pass('自证：产品侧漂了必报（DRIFT 非空）', badP.productChanged.length === 1);
  pass('自证：断言侧不用了必报（ZOMBIE 非空）', badA.assertZombie.length === 1);

  const row = [{ assertFile: 'a.cjs', productPath: 'p.js', literal: 'bundledRev', why: 'x' }];
  const machineOnly = audit(row, k => {
    if (k !== 'a.cjs') throw Error('未接管时读取了产品文件');
    return 'nothing here';
  }, false);
  pass('自证：空仓仍查断言是否漂移和缺失', machineOnly.assertZombie.length === 1 &&
    audit(row, () => null, false).badRows.length === 1);
  pass('自证：接管项目后产品文件缺失必报', audit(row, k => k === 'a.cjs' ? fake[k] : null).badRows.length === 1);

  const self = fs.readFileSync(__filename, 'utf8');
  /* 反锁：逐行扫「同一行里同时出现 pass( 、两条竖线、true」= 恒真桩。
     不用正则匹配源码，避免「判据匹配到自己这一行」的自匹配陷阱。 */
  const PIPE2 = '|' + '|';
  const truthyStub = self.split('\n').filter(function (ln) {
    return ln.indexOf('pass(') >= 0 && ln.indexOf(PIPE2) >= 0 && ln.indexOf('true') >= 0;
  });
  pass('反锁：本件不得写恒真桩', truthyStub.length === 0);
  pass('反锁：不得留「契约表为空就绿」的短路', !/if\s*\(!rows\.length\)\s*return/.test(self));
  /* 反锁 2：读表异常时不许静默当绿（catch 里把 ok 置真＝把闸关掉）。
     2026-11-20 建件时只写了一条真反锁，被 suite-name-forbid-survive 的「<2 条」抓出来，
     正好证明那条闸在干活。 */
  pass('反锁：契约表读不了不得静默当绿（catch 里不许把 ok 置真）', !/catch\s*\([^)]*\)\s*\{[^}]*ok\s*=\s*true/.test(self));

  return { ok: ok, lines: lines, name: 'local/assert-contract-sync', contracts: rows.length };
}

module.exports = {
  name: 'local/assert-contract-sync',
  run: run,
  audit: audit,
  REL: REL
};

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
