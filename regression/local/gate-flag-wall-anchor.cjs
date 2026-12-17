#!/usr/bin/env node
/* 2026-10-29 退役：契约针对历史当轮，现网已演进；按规范 §4.2-671 只标不删体。 */
/* 刀 F 锁件（⑨ 的补刀）：
   §4.2-677 闸门旗标两形同判、未知即红；§4.2-678 红样无真锚不立墙。
   2026-10-20 落刀轮转正锁（phase=after）；改前字节按钉死的补刀父 01483188 取，只报不拦。
   手跑施力：本刀不写 regression/run.cjs 注册面（他窗在途一行 halfhour-open-faults）。 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
/* 方案档 2026-10-29 被「收文档整理」误删（那笔声称归档 5 份，实际只有它被 D 掉、没有改名目标），
   2026-11-17 从 f31dde57a^ 原样恢复进 docs/历史方案/。本件仍按 docs/某方案.md 取，
   靠回落库去找归档件——装在件内而不是只靠统计器，否则独立 `node 本件` 必 ENOENT。 */
require('../../scripts/lib/tenonrail-docs-read.cjs').installFsFallback();

const ROOT = path.join(__dirname, '..', '..');
const PLAN_REL = 'docs/鲁班锁-热更生效证据与刷新提示实施方案.md';
const SPEC_REL = 'docs/鲁班锁-实施方案标准规范.md';
const GATE_REL = 'scripts/tenonrail-plan-gate.cjs';
const FLAG_REL = 'scripts/lib/tenonrail-plan-arg-flag.cjs';
const RETRO_REL = 'scripts/tenonrail-plan-retro.cjs';
const CUT_REL = 'scripts/tenonrail-cut-retro.cjs';
const PRE_REF = '01483188';

/* 反锁字面：与方案 §逻辑链／§实现细节／§自测回归 逐字节同形 */
const FORBIDS = [
  '!/const argv = process.argv.slice(2);/',
  "!/x.wall = x.candidate ? '1' : '';/",
  '!/wall: wallOn(g),/',
];

/* 逻辑链环 8-11 的必改字面（§4.2-127：这些字面必须逐条能在本套件正文里数到） */
const ACTS = [
  'splitEqFlags', 'unknownRc', 'x.candidate && x.anchor', 'anc.anchor ? wallOn(g)',
  'appliedThisSession', 'pendingAfterApply', 'hasPendingOtaReload',
];

const lines = [];
let ok = true;
function pass(name, cond) {
  if (cond) lines.push('[OK] ' + name);
  else { ok = false; lines.push('[FAIL] ' + name); }
}
function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel.split('/').join(path.sep)), 'utf8');
}
function headBlob(ref, rel) {
  const {productGitRoot} = require('../lib/product-root.cjs');
  const {gitAt} = require('../../scripts/lib/tenonrail-project-git.cjs');
  const result = gitAt(productGitRoot(ROOT), ['show', ref + ':' + rel]);
  if (result.status !== 0) throw Error(String(result.stderr || '改前字节读不到').trim());
  return result.stdout;
}
function spawnGate(args) {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs')].concat(args),
    { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }) });
}
function run() {
  const plan = readRel(PLAN_REL);
  const spec = readRel(SPEC_REL);
  const gate = readRel(GATE_REL);
  const flag = readRel(FLAG_REL);
  const retro = readRel(RETRO_REL);
  const cut = readRel(CUT_REL);
  const argFlag = require(path.join(ROOT, FLAG_REL));

  // ---- 契约 ----
  pass('契约：本刀闸清单点名 11 件（A 案 6 件＋刀 F 5 件），产品清单仍 6 件',
    (plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1].split('、').length === 11
      && (plan.match(/本刀产品文件清单：([^\n]+)/) || [, ''])[1].split('、').length === 6);
  pass('契约：旗标件导出六符号齐（FLAGS／flagBase／splitEqFlags／unknownFlags／rejectUnknownFlag／selfCheck）',
    ['FLAGS', 'flagBase', 'splitEqFlags', 'unknownFlags', 'rejectUnknownFlag', 'selfCheck']
      .every(function (k) { return argFlag[k] !== undefined; }));

  // ---- §4.2-677：正锁＋真跑 ----
  pass('正锁：gate 的 main 真转调旗标件（拆形、拦未知、非 0 即退三处字面都在）',
    /const argv = argFlag\.splitEqFlags\(process\.argv\.slice\(2\)\);/.test(gate)
      && /const unknownRc = argFlag\.rejectUnknownFlag/.test(gate)
      && /if \(unknownRc\) process\.exit\(unknownRc\);/.test(gate));
  // Check both forms with a current, isolated plan. The archived plan is only
  // a historical evidence source and may no longer satisfy today's gates.
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-plan-flag-'));
  const fixture = path.join(dir, 'flag-route.md');
  try {
    fs.writeFileSync(fixture, [
      '# 旗标路由取证',
      '体裁：取证件',
      '状态：未开刀',
      '## 现网缺口清单',
      '同一份隔离稿应经两种参数进入同一判定。',
      '## 三态表',
      '本样本无落刀正文，正向只核查取证与未开刀状态。',
      '## 判据去向',
      '本次比对退出码和相同的实际闸门输出。',
      '## 未达终点',
      '当前样本不改产品，也没有批准开刀。',
    ].join('\n'));
    for (const [flag, marker] of [
      ['--check', /\[evidence 绿\] 取证件/],
      ['--cut-guard', /\[OK\] 开刀守卫跳过：未开刀/],
    ]) {
      const eq = spawnGate([flag + '=' + fixture]);
      const space = spawnGate([flag, fixture]);
      pass('行为：两种参数均进入 ' + flag + ' 的真实判定',
        eq.status === 0 && space.status === 0 && marker.test(eq.stdout)
        && eq.stdout === space.stdout && eq.stderr === space.stderr);
    }
  } finally {
    if (fs.existsSync(fixture)) fs.unlinkSync(fixture);
    fs.rmdirSync(dir);
  }
  pass('行为：未知旗标即红（退出码 2、写明是哪一枚、带 §4.2-677，且不落说明书那枝）', (function () {
    const r = spawnGate(['--chek=docs/某稿.md']);
    return r.status === 2 && /未知旗标/.test(r.stderr) && /--chek=docs/.test(r.stderr) && /§4\.2-677/.test(r.stderr);
  })());
  pass('行为：等号空值不吞旗标（--check= 光杆仍报「要跟方案 md 路径」）', (function () {
    const r = spawnGate(['--check=']);
    return r.status === 2 && /要跟方案 md 路径/.test(r.stderr);
  })());

  // ---- §4.2-678：两处落墙判据带锚，且不分叉 ----
  pass('正锁：写方案轮落墙必须 (candidate && anchor)',
    /x\.wall = \(x\.candidate && x\.anchor\) \? '1' : '';/.test(retro)
      && /x\.candidate && !x\.anchor/.test(retro));
  pass('正锁：落刀轮同一口径（anc.anchor 才 wallOn）',
    /wall: anc\.anchor \? wallOn\(g\) : '',/.test(cut));
  pass('目标：两套 selfCheck 真跑全 ok，且四条新断言都在判决行里', (function () {
    const a = require(path.join(ROOT, RETRO_REL)).selfCheck();
    const b = require(path.join(ROOT, CUT_REL)).selfCheck();
    const want = [
      '墙必须带真锚：闸自己的汇总句只记账不立墙（§4.2-678）',
      '同一条红句出现两次仍立墙（锚在盘上时照旧武装）',
      '反向：去掉锚这道门，无锚汇总句又会武装成墙',
      '墙必须带真锚（§4.2-678）：无锚候选只记账，有锚且够重复才武装',
    ];
    const all = a.lines.concat(b.lines);
    return a.ok === true && b.ok === true && want.every(function (w) {
      return all.indexOf('[OK] ' + w) >= 0;
    });
  })());

  // ---- 反向：把锚门退回旧形，selfCheck 必须红（证明不是恒绿夹具） ----
  pass('反向：退回无锚也武装的旧形，那条「墙必须带真锚」必须当场红（证明锚门真在拦东西）', (function () {
    const Module = require('node:module');
    const filename = path.join(ROOT, RETRO_REL);
    const fixture = new Module(filename, module);
    fixture.filename = filename;
    fixture.paths = module.paths.concat(Module._nodeModulePaths(path.dirname(filename)));
    fixture._compile(retro.replace(
      "x.wall = (x.candidate && x.anchor) ? '1' : '';",
      "x.wall = x.candidate ? '1' : '';"), filename);
    const flipped = fixture.exports.selfCheck();
    return flipped.ok === false
      && flipped.lines.some(function (l) { return /^\[FAIL\] 墙必须带真锚：/.test(l); });
  })());

  // ---- 反锁字面与逻辑链字面（§4.2-127／119D：对产品体正则可被回退违反，且 ≥2 条） ----
  pass('正锁：逻辑链环 8-11 的必改字面都能在本套件正文里逐条数到（§4.2-127）',
    ACTS.every(function (a) { return ownText().indexOf(a) >= 0; }));
  pass('反锁 L2（对产品体，回退即红）：闸 main 的裸 slice(2) 一形不得回场',
    !/const argv = process\.argv\.slice\(2\);/.test(gate));
  pass('反锁 L2（对产品体，回退即红）：两处落墙旧形不得回场，且按裸串再数一遍',
    !/x\.wall = x\.candidate \? '1' : '';/.test(retro)
      && !/wall: wallOn\(g\),/.test(cut)
      && cut.indexOf("wall: anc.anchor ? wallOn(g) : '',") >= 0
      && retro.indexOf("x.wall = (x.candidate && x.anchor) ? '1' : '';") >= 0);
  pass('反锁字面三处同形（逻辑链／实现细节／自测回归／本套件）逐条核',
    FORBIDS.every(function (t) {
      const body = t.slice(2, t.length - 1);
      return plan.indexOf(t) >= 0 && ownText().indexOf(body) >= 0;
    }));
  function ownText() { return readRel('regression/local/gate-flag-wall-anchor.cjs'); }
  pass('反锁：gate 的裸 slice(2) 旧形不在 main 里（别处仍可有，按 main 枝体核）',
    gate.replace(/\r/g, '').indexOf('const argv = process.argv.slice(2);') < 0);
  pass('反锁：两处落墙判据的旧形各自消失',
    retro.indexOf("x.wall = x.candidate ? '1' : '';") < 0
      && cut.indexOf('wall: wallOn(g),') < 0);
  pass('反锁：本刀不写 run.cjs 注册面（他窗在途）',
    fs.readFileSync(path.join(ROOT, 'regression/run.cjs'), 'utf8')
      .indexOf('gate-flag-wall-anchor') < 0);

  // ---- 目标：条文与盖章同笔 ----
  pass('目标：§4.2-677 与 §4.2-678 在盘，盖章已抬到 19i（≥ 比较，不写等值）',
    /\| 677 \|/.test(spec) && /\| 678 \|/.test(spec) && /规范规则至：(?:2026-10-(?:19[i-z]|[2-9]\d[a-z]?)|2026-1[1-2]-\d{2}[a-z]*|202[7-9]-\d{2}-\d{2}[a-z]*)。/.test(spec));

  // ---- 改前现场（只报不拦） ----
  try {
    const preGate = headBlob(PRE_REF, GATE_REL);
    const preRetro = headBlob(PRE_REF, RETRO_REL);
    const preCut = headBlob(PRE_REF, CUT_REL);
    const preSpec = headBlob(PRE_REF, SPEC_REL);
    lines.push('[EVID] 改前现场（按钉死的补刀父 ' + PRE_REF + ' 取字节，只报不拦）：'
      + '旧裸 slice(2) ' + (preGate.match(/const argv = process\.argv\.slice\(2\);/g) || []).length + ' 处、'
      + '旧无锚落墙 ' + (preRetro.match(/x\.wall = x\.candidate \? '1' : '';/g) || []).length + ' 处、'
      + '旧落刀无锚门 ' + (preCut.match(/wall: wallOn\(g\),/g) || []).length + ' 处、'
      + '改前规范有无 677/678：' + (/\| 677 \|/.test(preSpec) || /\| 678 \|/.test(preSpec) ? '有' : '无') + '。');
  } catch (e) {
    lines.push('[EVID] 改前字节取不到（' + e.message.split('\n')[0] + '）——只报不拦。');
  }
  return { ok: ok, lines: lines };
}

const r = run();
r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
process.stdout.write('gate-flag-wall-anchor suite ' + (r.ok ? 'OK' : 'RED')
  + '（phase=after；§4.2-677/678 两坑）' + '\n');
module.exports = { run: run, FORBIDS: FORBIDS, PLAN_REL: PLAN_REL, PRE_REF: PRE_REF };
if (require.main === module) process.exit(r.ok ? 0 : 1);
