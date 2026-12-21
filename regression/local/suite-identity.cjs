'use strict';
/**
 * 套件身份收口（B1）· 预写锁（docs/鲁班锁-套件身份收口实施方案-2026-10-29.md）
 *
 * 守三件事：
 *   ① runner 拒收无名套件：无 name ⇒ 不跑 run()、当场 FAIL；
 *   ② 注册面每一把都有可点名的 name：11 件（含冻结件 lyric-split-short）一律在 run.cjs 注册面用
 *      Object.assign(require('./local/<件名>.cjs'), { name: 'local/<件名>' }) 补，正文一字不动；
 *   ③ 10 把旧套件与冻结件正文均与 HEAD 逐字节相等，判据不动。
 *
 * 逻辑链必改字面（与方案逐字）：
 *   const labelled = !!(suite && suite.name); / if (!suite || !suite.name) { / [FAIL] 套件缺 name 出口 /
 *   name: 'local/random-cut-sync' / Object.assign(require('./local/random-cut-sync.cjs'), { name: 'local/random-cut-sync' }) /
 *   Object.assign(require('./local/lyric-split-short.cjs'), { name: 'local/lyric-split-short' }) /
 *   require('./local/suite-identity.cjs'),
 * 防：!/无名套件照跑 run\(\)/
 * 防：!/有名字段仍被拦/
 * 防：!/(unnamed)/
 * 防：!/(unknown)/
 * 防：!/lyric-split-short.cjs/
 * 防：!/失败套件不记名/
 * 防：!/改了冻结件正文/
 * 防：!/新套件漏写 name 照进注册面/
 * 防：!/给 11 件顺手改判据/
 * 防：!/把 unnamed 改名后照跑/
 * 防：!/删除不可逆/
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { runSuites } = require('../lib/suite-runner.cjs');

const ROOT = repoRoot();
const RUN_REL = 'regression/run.cjs';
const FREEZE_REL = 'regression/local/old-suite-freeze.json';
const FROZEN = 'lyric-split-short';
const TEN = [
  'regression/local/handbook-timeout-gate.cjs',
  'regression/local/git-commit-gate.cjs',
  'regression/local/random-ahead-result.cjs',
  'regression/local/native-skin-zip.cjs',
  'regression/local/random-cut-sync.cjs',
  'regression/local/player-lyric-five.cjs',
  'regression/local/lyric-pack-owner.cjs',
  'regression/local/player-pinyin-host.cjs',
  'regression/local/work-comment-page.cjs',
  'regression/local/repair-dan-20260922.cjs',
];

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 60000 });
  } catch (e) {
    return null;
  }
}

function gitBlob(rel) {
  /* 按 blob 语义取工作树正文：先归一行尾，autocrlf 下工作树 CRLF 不得改哈希 */
  const out = execFileSync('git', ['hash-object', '--stdin'], {
    cwd: ROOT,
    input: read(rel).replace(/\r\n/g, '\n'),
    encoding: 'utf8'
  });
  return String(out).trim();
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* L1 无名夹具：不跑 run()、当场红 */
  const hits = { n: 0 };
  const r1 = await runSuites([{
    run: function () { hits.n += 1; return { ok: true, lines: ['[OK] 不该跑到这里'] }; },
  }], { timeoutMs: 4000 });
  const l1text = (r1.allLines[0] && (r1.allLines[0].lines || []).join('\n')) || '';
  pass('L1 无名套件：failed=1、零执行、红因写明',
    r1.failed === 1 && hits.n === 0 && /\[FAIL\] 套件缺 name 出口/.test(l1text)
      && r1.failNames.indexOf('(unnamed)') >= 0);

  /* L2 有名绿夹具：不误伤 */
  const r2 = await runSuites([{
    name: 'local/fixture-ok',
    run: function () { return { ok: true, lines: ['[OK] fixture'] }; },
  }], { timeoutMs: 4000 });
  pass('L2 有名绿夹具：failed=0、名可读出', r2.failed === 0 && r2.allLines[0].name === 'local/fixture-ok');

  /* L3 有名红夹具：失败仍点名 */
  const r3 = await runSuites([{
    name: 'local/fixture-red',
    run: function () { return { ok: false, lines: ['[FAIL] fixture'] }; },
  }], { timeoutMs: 4000 });
  pass('L3 有名红夹具：failed=1 且 failNames 含名字',
    r3.failed === 1 && r3.failNames.indexOf('local/fixture-red') >= 0);

  /* L4 冻结件：身份来自注册面补名；正文哈希仍等 pin
     ⚠ 2026-11-17 修：原先还断 `frozen.name === 'local/…'`，那是把「谁先 require」当判据——
     run.cjs 在注册面用 Object.assign 补名，改的是**同一进程里那个缓存对象**；本件被独立
     require（统计器 tenonrail-suite-stats 就是这么跑的）时 name 仍是 undefined。同一份代码因此
     有两个读数：经 run.cjs 绿、独立跑红，清册把它记成 12 红之一，纯属读数口径不齐。
     判据改成「注册面的补名字面在位」＋「冻结件本身仍可跑」＋「正文哈希仍等 pin」，
     三条都不依赖进程里有没有别人先动过缓存。 */
  const frozen = require('./' + FROZEN + '.cjs');
  const pins = JSON.parse(read(FREEZE_REL) || '{}');
  const pin = (pins.files || {})['regression/local/' + FROZEN + '.cjs'] || '';
  const frozenWrapper = "Object.assign(require('./local/" + FROZEN + ".cjs'), { name: 'local/" + FROZEN + "' })";
  pass('L4 冻结件：name 由注册面补、正文哈希仍等 pin',
    typeof frozen.run === 'function' && read(RUN_REL).indexOf(frozenWrapper) >= 0
      && !!pin && gitBlob('regression/local/' + FROZEN + '.cjs') === pin);

  /* L5 注册面：11 件（含冻结件）都在注册面补了 name，文件正文仍无 name 字段 */
  const runSrc = read(RUN_REL);
  const regs = [...runSrc.matchAll(/require\('\.\/(local|locks|remote)\/([^']+)\.cjs'\)/g)]
    .map(function (m) { return 'regression/' + m[1] + '/' + m[2] + '.cjs'; });
  const noWrapper = TEN.concat(['regression/local/' + FROZEN + '.cjs']).filter(function (rel) {
    const n = rel.replace(/^regression\/local\//, '').replace(/\.cjs$/, '');
    return runSrc.indexOf("Object.assign(require('./local/" + n + ".cjs'), { name: 'local/" + n + "' })") < 0;
  });
  const stillNamed = TEN.concat(['regression/local/' + FROZEN + '.cjs']).filter(function (rel) {
    const src = read(rel);
    const exp = (src.match(/module\.exports\s*=\s*\{([\s\S]{0,800})/) || [, ''])[1];
    return /\bname\b/.test(exp);
  });
  pass('L5 注册面：11 件都补了 name、文件正文仍无 name',
    regs.length > 300 && noWrapper.length === 0 && stillNamed.length === 0);

  /* L6 十件正文一字未动：与 HEAD 逐字节相等 */
  const badTen = TEN.filter(function (rel) {
    const head = git(['show', 'HEAD:' + rel]);
    if (head == null) return true;
    const a = read(rel).replace(/\r\n/g, '\n');
    const b = String(head).replace(/\r\n/g, '\n');
    return a !== b;
  });
  pass('L6 十件正文一字未动：与 HEAD 逐字节相等', badTen.length === 0);

  /* L7 runner 源码形状：判据在 run 之前 */
  const runnerSrc = read('regression/lib/suite-runner.cjs');
  pass('L7 runner：先判身份再跑，红因字面在',
    runnerSrc.indexOf('const labelled = !!(suite && suite.name);') >= 0
      && runnerSrc.indexOf('[FAIL] 套件缺 name 出口') >= 0
      && runnerSrc.indexOf('const labelled') < runnerSrc.indexOf('await withTimeout(suite.run(ctx)'));

  /* L8 新锁已挂：run.cjs 里有注册行 */
  pass('L8 新锁已注册', runSrc.indexOf("require('./local/suite-identity.cjs'),") >= 0);

  /* L9 禁无 name 照跑：name 判据必须在 suite.run 之前，不许搬到后面 */
  pass('L9 禁无 name 照跑：判据在 run 之前', !/await withTimeout\(suite\.run\(ctx\)[\s\S]{0,240}suite\.name/.test(runnerSrc));

  /* L10 禁改冻结件正文：正文里不许出现 name 字段（出现即说明被改过） */
  pass('L10 禁改冻结件正文：源码不含 name 字段', !/name\s*:/.test(read('regression/local/' + FROZEN + '.cjs')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/suite-identity', run: run };
