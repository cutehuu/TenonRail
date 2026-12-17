'use strict';
/**
 * 判据：写稿机 → 进化机接线（2026-11-26）
 * 主人裁决的架构：写稿/落刀这类正常机器**不需要处方表**——问题都是未知的，解决一次就没了，
 * 不会重复出现。机制＝坏了直接喊进化机，进化机现场诊断+真修机器件+续跑（不写稿不落刀），修好再继续。
 * 处方表只属于发版修红器（那些确实不能做成机器能力、须人点头的红）。
 *
 * 所以本判据守三件：
 *   ① SIGNAL_ROUTES 分诊认得写稿机缺口（owner=edit-guard/gray）；
 *   ② 卡点修红器（tenonrail-draft-stop-repair）真落账＋同步喊进化机真修+续跑，且**无处方表依赖**；
 *   ③ 处方表**不含** draft-machine-gap 条目（写稿机红不是"已知复发红"，不该进处方表）。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const wr = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-work-report.cjs'));
const sr = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-draft-stop-repair.cjs'));

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  /* ① 分诊认得写稿机缺口（只分诊，不开药） */
  const r = wr.routeSignal({ kind: 'draft-machine-gap' });
  pass('分诊认得 draft-machine-gap（owner=edit-guard/gray）',
    r.owner === 'edit-guard' && r.zone === 'gray' && r.matched === 'kind');

  /* ② 卡点修红器：落账＋同步喊进化机，且无处方表 */
  const gap = sr.build('fill', '语义槽：拍板1 无唯一现网锚 heartUnfillable', 'docs/wip/_drafts/x.md');
  pass('卡点→draft-machine-gap 信号（needsEvolution）',
    gap.signals[0].kind === 'draft-machine-gap' && gap.needsEvolution === true);
  const srSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-draft-stop-repair.cjs'), 'utf8')
    .split(/\r?\n/).filter(function (l) { return !/^\s*(\*|\/\/|\/\*)/.test(l); }).join('\n');
  pass('卡点修红器无处方表依赖（坏了直接喊进化机）',
    !/require\([^)]*tenonrail-red-prescriptions/.test(srSrc) && !/\bprescribe\s*\(/.test(srSrc));

  /* ③ 处方表不含写稿机条目（正常机器红不复发，不该进处方表） */
  const rxSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-red-prescriptions.cjs'), 'utf8');
  const rxBody = rxSrc.slice(rxSrc.indexOf('const PRESCRIPTIONS'), rxSrc.lastIndexOf('];'));
  pass('处方表不含 draft-machine-gap（写稿机红不进处方表）',
    !/id:\s*'draft-machine-gap'/.test(rxBody));

  /* 真禁形（ASCII 强反锁）：不许把处方表塞回写稿机、不许把卡点修红器写成只记账不喊 */
  pass('真禁形：处方表不新增写稿机 id（非退化空表）',
    !/const\s+PRESCRIPTIONS\s*=\s*\[\]/.test(rxSrc) && !/id:\s*'draft-machine-gap'/.test(rxBody));
  /* 2026-11-27 主人令「自进化不是说说而已」翻面：旧锁只要求 spawn --intake（喊一声等人），
     新锁要求 --heal --apply --takeover --resume（真修机器+续跑）。反向锁旧的独占 intake 路径不许回来。 */
  pass('真禁形：卡点修红器真修+续跑（不只 intake 喊一声）',
    /'--heal', '--apply', '--takeover', '--resume'/.test(srSrc)
    && !/\[EVO, '--intake'/.test(srSrc)
    && !/needsEvolution:\s*false/.test(srSrc));

  /* 变异自证：分类可翻转（指示牌词在/不在 kind 不同） */
  const withSign = sr.build('fill', '提示吐了 --fill 内部件', '');
  const withoutSign = sr.build('fill', '语义槽：拍板1 无唯一现网锚', '');
  pass('变异自证：指示牌词在/不在 → 分类可翻转',
    withSign.signals[0].kind === 'tool-anomaly'
    && withoutSign.signals[0].kind === 'draft-machine-gap');

  return { name: 'local/draft-evo-handoff', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/draft-evo-handoff', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[draft-evo-handoff] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
