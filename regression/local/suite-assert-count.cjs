'use strict';
/**
 * 套件断言计数（B2 前置）· 预写锁（docs/鲁班锁-套件断言计数实施方案-2026-10-29.md）
 *
 * 同时核对本轮实际比较和兼容显示计数（[OK]/[PASS]/[FAIL] 行），
 * 逐套件打印 `suite asserts=<n>`，并写进 allLines。
 * 本锁不判零断言红（那是 B2），只钉「数得对、看得见、进得袋」。
 *
 * 必改字面（与方案逐字）：
 *   const asserts = lines.filter( / allLines.push({ name: name, ok: !!result.ok, lines: lines, asserts: asserts }); /
 *   suite asserts= / console.log('[regression] suite asserts=' + asserts + ': ' + name); /
 *   require('./local/suite-assert-count.cjs'),
 *
 * 防：!/[PASS] 不计入断言/
 * 防：!/零行当有断言/
 * 防：!/失败行不算断言/
 * 防：!/只数 OK/
 * 防：!/计数只在日志不进入 allLines/
 * 防：!/新锁没挂表/
 * 防：!/lines.length/
 * 防：!/[EVID]/
 * 防：!/passN/
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { runSuites } = require('../lib/suite-runner.cjs');

const ROOT = repoRoot();
const RUN_REL = 'regression/run.cjs';
const RUNNER_REL = 'regression/lib/suite-runner.cjs';

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function withLog(fn) {
  const orig = console.log;
  const out = [];
  console.log = function () {
    out.push(Array.prototype.slice.call(arguments).join(' '));
  };
  try {
    const r = await fn();
    return { r: r, out: out };
  } finally {
    console.log = orig;
  }
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  // 执行登记由运行器掌握。覆盖真实成功、压掉成功输出、仅复制文字和跨轮挪用。
  const freeze=require('./crash-log-accept-freeze.cjs');
  const legacy=require('./crash-log-accept.cjs');
  const result=async suites=>(await withLog(()=>runSuites(suites,{}))).r.allLines;
  const [notice,checked]=await result([legacy,freeze]);
  const details=require('../lib/suite-runner.cjs').suiteDetails('current',[notice,checked]).suites;
  const proof=details[1].evidence;
  pass('迁移声明只留兼容计数，实测为零',details[0].evidence?.source==='legacy-lines' &&
    details[0].evidence.executed===0 && details[0].evidence.passed===0);
  pass('冻结检查回查本轮预期、实际、结论和执行位置',checked.ok && proof?.source==='executed' &&
    proof.required===4 && proof.executed===4 && proof.passed===4 &&
    proof.records.map(r=>r.id).join(',')==='calls,directory,header,options' &&
    proof.records.every(r=>r.ok && r.actual===r.expected &&
      /^regression\/local\/crash-log-accept-freeze\.cjs:\d+:\d+$/.test(r.location)));
  const [silent,old,spoof,restored]=await result([
    {name:freeze.name,run:async ctx=>({ok:(await freeze.run(ctx)).ok})},
    {name:freeze.name,run:()=>checked},
    {name:freeze.name,run:()=>({ok:true,lines:['[OK] fixed'],evidence:proof})},
    freeze
  ]);
  pass('去掉成功文字仍有实测，照抄上轮回执或成功文字不能签过',silent.ok &&
    silent.evidence?.executed===4 && [old,spoof].every(s=>!s.ok && s.status==='missing' &&
      s.asserts===0 && s.evidence?.executed===0 && s.failures.some(f=>f.includes('缺少实测断言'))) &&
    restored.ok && restored.evidence?.executed===4);

  const three = ['[OK] a', '[PASS] b', '[FAIL] c', '[BOARD] 不算'];
  const cap1 = await withLog(function () {
    return runSuites([{ name: 'local/fix-three', run: function () { return { ok: true, lines: three }; } }], { timeoutMs: 4000 });
  });
  pass('L1 三形夹具：asserts=3 且日志打出 suite asserts=3',
    cap1.r.allLines[0] && cap1.r.allLines[0].asserts === 3
      && cap1.out.indexOf('[regression] suite asserts=3: local/fix-three') >= 0);

  const cap2 = await withLog(function () {
    return runSuites([{ name: 'local/fix-empty', run: function () { return { ok: true }; } }], { timeoutMs: 4000 });
  });
  pass('L2 空输出夹具：asserts=0 且日志照打',
    cap2.r.allLines[0] && cap2.r.allLines[0].asserts === 0
      && cap2.out.indexOf('[regression] suite asserts=0: local/fix-empty') >= 0);

  const cap3 = await withLog(function () {
    return runSuites([{ name: 'local/fix-fail', run: function () { return { ok: false, lines: ['[FAIL] x'] }; } }], { timeoutMs: 4000 });
  });
  pass('L3 只 FAIL 夹具：asserts=1',
    cap3.r.allLines[0] && cap3.r.allLines[0].asserts === 1);

  pass('L4 入袋：allLines[0].asserts 是数字', typeof (cap1.r.allLines[0] || {}).asserts === 'number');

  const runnerSrc = read(RUNNER_REL);
  pass('L5 runner 源码：打印行在三形正则之后',
    runnerSrc.indexOf('suite asserts=') >= 0 && runnerSrc.indexOf('(OK|PASS|FAIL)') >= 0
      && runnerSrc.indexOf('const asserts = lines.filter(') >= 0);

  pass('L6 新锁已注册', read(RUN_REL).indexOf("require('./local/suite-assert-count.cjs'),") >= 0);

  /* 2026-12-20 收窄：原来全仓禁 lines.length，误伤 suite-runner 合法的 if (lines.length) 打印判断。
     真正要禁的是"直接拿行数当断言数"，只钉 asserts 的赋值/字面。 */
  pass('L7 禁按行数冒充断言', !/asserts\s*[:=]\s*lines\.length/.test(runnerSrc));

  pass('L8 禁把 BOARD 算作断言', !/\[BOARD\]/.test(runnerSrc));

  pass('L9 禁改整轮 passN 口径', !/passN/.test(runnerSrc));

  pass('L10 禁把 asserts 留成 undefined', !/asserts === undefined/.test(runnerSrc));

  pass('L11 禁回到不带 asserts 的入袋形', !/allLines\.push\(\{ name: name, ok: !!result\.ok, lines: lines \}\)/.test(runnerSrc));

  /* ===== SUITE-ONLY-ASSERTS（2026-11-02）：套件把断言印成带前导空格 ⇒ 单把跑被判「0 用例」退 2。
         本族只认一种改法：套件打印形回归行首；runner 的行首锚与 run.cjs 的零用例 guard 都不许动。 ===== */
  const capInd = await withLog(function () {
    return runSuites([{ name: 'local/fix-indent', run: function () { return { ok: true, lines: ['  [OK] a', '  [PASS] b', '  [FAIL] c'] }; } }], { timeoutMs: 4000 });
  });
  pass('L12 缩进夹具仍计 0（守住现形：本刀不改行首计数判据，改的是套件打印）',
    (capInd.r.allLines[0] || {}).asserts === 0
      && capInd.out.indexOf('[regression] suite asserts=0: local/fix-indent') >= 0);

  const capReal = await withLog(function () {
    return runSuites([require('./native-host-lifecycle.cjs')], { timeoutMs: 90000 });
  });
  pass('L13 真件复算：native-host-lifecycle 经 runner 数得出断言（asserts>0），不再 0 用例',
    (function () {
      const s = (capReal.r.allLines || [])[0] || {};
      lines.push('[INFO] regression/local/native-host-lifecycle.cjs asserts=' + (s.asserts === undefined ? '?' : s.asserts) + ' ok=' + s.ok);
      return typeof s.asserts === 'number' && s.asserts > 0;
    })());

  const IND_RX = /push\(\s*(?:\(\s*cond\s*\?\s*)?["'`]\s+\[(OK|PASS|FAIL)\]/;
  /* 本刀存量清单＝14 行（15:5x 全仓现读，逐条 路径:行号）；改完每条都必须不再是缩进形，谁退回就点名到哪条 */
  const STOCK = [
    'regression/local/gate-blast-shell-gap.cjs:128',
    'regression/local/gate-blast-shell-gap.cjs:131',
    'regression/local/gate-blast-shell-gap.cjs:190',
    'regression/local/knife-speed-tools.cjs:62',
    'regression/local/knife-speed-tools.cjs:65',
    'regression/local/native-host-lifecycle.cjs:61',
    'regression/local/native-host-lifecycle.cjs:64',
    'regression/local/notify-table-ready.cjs:42',
    'regression/local/plan-auto-evolve.cjs:27',
    'regression/local/plan-evolve-compare.cjs:26',
    'regression/local/plan-forbid-paste.cjs:27',
    'regression/local/plan-session-span.cjs:27',
    'regression/local/plan-true-evolve.cjs:43',
    'regression/local/progress-save-once.cjs:29'
  ];
  const backsliding = STOCK.filter(function (at) {
    const cut = at.lastIndexOf(':');
    return IND_RX.test((read(at.slice(0, cut)).split(/\r?\n/)[Number(at.slice(cut + 1)) - 1] || ''));
  });
  pass('L14 存量 14 行逐条复算：没有一条还是缩进打印形（回退即点名到 路径:行号）', backsliding.length === 0);
  if (backsliding.length) lines.push('[INFO] 仍是缩进形：' + backsliding.join('、'));

  const indented = [];
  ['regression/local', 'regression/locks'].forEach(function (dir) {
    const abs = path.join(ROOT, dir.split('/').join(path.sep));
    let names = [];
    try { names = fs.readdirSync(abs).filter(function (f) { return /\.cjs$/.test(f); }); } catch (e) { return; }
    names.forEach(function (f) {
      fs.readFileSync(path.join(abs, f), 'utf8').split(/\r?\n/).forEach(function (ln, i) {
        if (IND_RX.test(ln)) indented.push(dir + '/' + f + ':' + (i + 1));
      });
    });
  });
  pass('L15 全仓扫面：regression/local 与 regression/locks 里不再有一把自造缩进断言行（清单外的新犯也拦）',
    indented.length === 0);
  if (indented.length) lines.push('[INFO] 仍带缩进打印：' + indented.slice(0, 6).join('、') + (indented.length > 6 ? '…' : '') + ' 共 ' + indented.length + ' 行');

  const runSrc = read(RUN_REL);
  pass('L16 零用例 guard 三件在位：if (!suites.length || passN === 0) ⇒ 打退出 2 文案后 process.exit(2)',
    runSrc.indexOf('if (!suites.length || passN === 0) {') >= 0
      && runSrc.indexOf('0 用例/0 pass：不算绿（退出 2）') >= 0
      && /if \(!suites\.length \|\| passN === 0\) \{[\s\S]{0,340}?process\.exit\(2\);/.test(runSrc));

  pass('L17 整轮 passN 与逐套 asserts 同一契约（都按行首数 [OK]，两处不许各定一套）',
    /const passN = [\s\S]{0,200}?\/\^\\\[OK\\\]\//.test(runSrc));

  /* 反锁：两条放宽形，见到就红 */
  const assertsBlock = (runnerSrc.match(/const asserts = lines\.filter\([\s\S]{0,220}?\)\.length;/) || [''])[0];
  pass('!/ 禁把断言计数放宽成去行首锚（去掉 ^ 后正文里任何 [OK] 字样都进计数＝四处计数一起漂）',
    assertsBlock.length > 0 && !/return\s*\/[^^]/.test(assertsBlock));
  pass('!/ 禁把零用例 guard 改成凑数判据（passN !== 0／< 0／>= 0 一放宽，0 用例也能绿）',
    !/passN\s*(?:!==\s*0|<\s*0|>=\s*0)/.test(runSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/suite-assert-count', run: run };
