#!/usr/bin/env node
'use strict';
/**
 * 写稿机修稿能力判据（2026-11-25）
 * 九类稿况：识别准 + 机械类真修 + 语义类不编 + 唯一入口串 repair
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const REP = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-repair.cjs'));

function run() {
  const lines = [];
  let pass = 0, fail = 0;
  function ok(name, cond, detail) {
    const good = !!cond;
    lines.push((good ? '[OK] ' : '[FAIL] ') + name + (detail ? '：' + detail : ''));
    if (good) pass++; else fail++;
  }
  /* 2026-11-29 宿主路径根治：被测 REP.diagnose() 用 path.join(ROOT, planRel) 解析，
     夹具必须落在 ROOT 内——旧版放 os.tmpdir()（跨盘）⇒ path.relative 得到 <LOCAL_E>/... ⇒
     join(ROOT,...) 拼成 <PROJECT_HOME>\<LOCAL_E>/... 读不到 ⇒ symptoms=[] ⇒ 6 条全红（判据自身病，非产品）。
     改在 ROOT 内建独占临时目录，结束时只清理本次生成的稿。 */
  const tmpBase = path.join(ROOT, 'docs', 'wip', '__selftest-tmp');
  try { fs.mkdirSync(tmpBase, { recursive: true }); } catch (e) {}
  const d = fs.mkdtempSync(path.join(tmpBase, 'tenonrail-repair-suite-'));

  try {
  /* 夹具：正常稿（有甲乙节+正文） */
  const good = path.join(d, 'good.md');
  fs.writeFileSync(good, '# 好稿\n\n体裁：产品刀\n状态：未开刀\n\n## 甲\n\n- 正文一行足够长能过判定\n- 正文二行足够长能过判定\n\n## 已拍板\n\n- 拍板一行足够长能过判定\n\n## 乙\n\n- 正文三行足够长能过判定\n');
  const relGood = path.relative(ROOT, good);
  const dGood = REP.diagnose(relGood, { fast: true });
  ok('正常稿不报 empty/缺格', dGood.ok && !dGood.symptoms.some(function (s) {
    return s.id === 'empty' || s.id === 'lack-cell';
  }), dGood.symptoms.map(function (s) { return s.id; }).join('/'));

  /* 夹具：空稿 */
  const empty = path.join(d, 'empty.md');
  fs.writeFileSync(empty, '# 空稿\n\n体裁：产品刀\n状态：未开刀\n\n## 甲\n\n## 已拍板\n\n## 乙\n');
  const dEmpty = REP.diagnose(path.relative(ROOT, empty), { fast: true });
  /* 2026-11-27 补欠账 --seed --repair：空稿底层能力已补（tenonrail-draft-repair-shell），
     从"标待底层能力不假修"翻面为"ready:true 且走 shell 零件"。反向锁旧话术不许回来。 */
  ok('空稿报 empty（已补底层能力，走 shell 零件真修）', (function () {
    const e = dEmpty.symptoms.filter(function (s) { return s.id === 'empty'; })[0];
    return !!e && e.ready === true && /tenonrail-draft-repair-shell/.test(e.how || '') && !/待补/.test(e.how || '');
  })());

  /* 夹具：状态半截态。2026-11-26 口径修正——状态字面即事实，不再依赖机器账 seed 行
     （真稿 seed/kickoff 账里常无该行，旧口径漏判、人只能手改）。开刀态必报，
     未开刀态不误报；两个夹具正反验，防把"去掉 seed 依赖"做成恒报。 */
  const wrong = path.join(d, 'wrong.md');
  fs.writeFileSync(wrong, '# 误改\n\n体裁：产品刀\n状态：已开刀\n\n## 甲\n\n- 正文一行足够长能过判定\n- 正文二行足够长能过判定\n\n## 已拍板\n\n- 拍板一行足够长能过判定\n\n## 乙\n\n- 正文三行足够长能过判定\n');
  const dWrong = REP.diagnose(path.relative(ROOT, wrong), { fast: true });
  ok('无机器账 seed 的开刀态仍报状态冲突（状态字面即事实）',
    dWrong.symptoms.some(function (s) { return s.id === 'state-conflict'; }));
  const fresh = path.join(d, 'fresh.md');
  fs.writeFileSync(fresh, '# 新稿\n\n体裁：产品刀\n状态：未开刀\n\n## 甲\n\n- 正文一行足够长能过判定\n- 正文二行足够长能过判定\n\n## 已拍板\n\n- 拍板一行足够长能过判定\n\n## 乙\n\n- 正文三行足够长能过判定\n');
  const dFresh = REP.diagnose(path.relative(ROOT, fresh), { fast: true });
  ok('未开刀态不误报状态冲突（防恒报）',
    !dFresh.symptoms.some(function (s) { return s.id === 'state-conflict'; }));

  /* 语义类：改想法/写偏/加刀 必须识别为回问不编 */
  const dRewrite = REP.diagnose(relGood, { ask: '写偏了，改用另一种实现', fast: true });
  ok('改想法/写偏 → 回问不编', (function () {
    const s = dRewrite.symptoms.filter(function (x) { return x.id === 'rewrite'; })[0];
    return !!s && s.kind === 'ask' && s.ready === false;
  })());
  const dKnife = REP.diagnose(relGood, { ask: '给这张稿加一刀', fast: true });
  ok('加刀 → 回问刀心语义', dKnife.symptoms.some(function (s) { return s.id === 'add-knife'; }));

  /* 机械类：drift 检测逻辑在盘且标可修。不用真实稿做断言——稿况随并发窗变化（
     --check 时而 evidence-hold 时而 tree-dirty），判据必须稳定。行为已在实现时实测。 */
  const repSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-repair.cjs'), 'utf8');
  ok('drift 检测逻辑在盘且标可机械修', /chk\.drift && chk\.drift\.ok === false/.test(repSrc)
    && /id: 'drift', kind: 'mechanical', ready: true/.test(repSrc));
  const rDry = REP.repair(relGood, '', { apply: false, fast: true });
  ok('dry-run 不落盘（只报 dry/ask）', rDry.ok && rDry.stages.every(function (x) { return /=dry$|=ask$/.test(x); }));

  /* 唯一入口串联：ask.cjs 源码须含 repair 阶段（静态锁，跑真实入口太慢） */
  const askSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-ask.cjs'), 'utf8');
  ok('唯一入口串 repair 阶段', /tenonrail-draft-repair\.cjs/.test(askSrc) && /log\('repair'/.test(askSrc));
  ok('修稿输出人话不教语法', /修稿诊断/.test(askSrc) && /需要你/.test(askSrc));

  } finally {
    for (const name of ['good.md', 'empty.md', 'wrong.md', 'fresh.md']) {
      const file = path.join(d, name);
      try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    fs.rmdirSync(d);
    if (fs.existsSync(d)) throw Error('修稿测试临时目录未清理');
  }
  return { name: 'local/draft-repair', ok: fail === 0, pass: pass, fail: fail, lines: lines };
}
module.exports = { name: 'local/draft-repair', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[regression] pass=' + r.pass + ' fail=' + r.fail);
  process.exit(r.ok ? 0 : 1);
}
