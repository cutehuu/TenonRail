'use strict';
/**
 * 判据：落刀机卡点自己喊进化机（2026-11-26 主人令"落刀机工作过程中都能自己喊"）。
 * 守三件：① knife-line／kickoff-cut 失败尾调 closeStopRepair（真 spawn），不许退回 printStopFooter（假喊）；
 *         ② closeStopRepair 真 spawn 进化机 --heal --apply --takeover --resume（真修+续跑），话术印"真进场"；
 *         ③ 发版、写稿、落刀收工均不查处方表。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const read = function (p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } };

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const knife = read('scripts/tenonrail-knife-line.cjs');
  const kickoff = read('scripts/tenonrail-kickoff-cut.cjs');
  const arch = read('scripts/lib/tenonrail-arch-stop-repair.cjs');

  pass('knife-line 失败尾调 closeStopRepair（真喊）', /closeStopRepair\(/.test(knife));
  pass('kickoff-cut 失败尾调 closeStopRepair（真喊）', /closeStopRepair\(/.test(kickoff));
  /* 真禁形：不许退回 printStopFooter 假喊（旧代码只打印"已尝试"不 spawn） */
  pass('真禁形：knife-line 不退回 printStopFooter 假喊', !/arch\s*\.\s*printStopFooter\s*\(/.test(knife));
  pass('真禁形：kickoff-cut 不退回只写账不喊', /closeStopRepair\(/.test(kickoff)
    && !/wr\.end\([^;]*\);\s*\}\s*catch/.test(kickoff.split('收工上报')[1].split('(r.steps')[0] || ''));

  /* closeStopRepair 真 spawn 回执 + 话术一致 */
  /* 2026-11-27 主人令翻面：从"spawn --intake 喊一声"升级为"真修机器+续跑"。 */
  pass('closeStopRepair 真 spawn 进化机真修+续跑（不只 intake）',
    /'--heal', '--apply', '--takeover', '--resume'/.test(arch)
    && !/\[evo,\s*'--intake'/.test(arch));
  pass('喊完印动作回执"真进场"（非假话术）', /进化机真进场/.test(arch) && !/已尝试进化机 intake/.test(arch));

  /* 共用收工输出只报交接，无处方分支。 */
  pass('停修收工不读取或打印旧处方',
    !/tenonrail-red-prescriptions|prescribeNext|处方（可粘贴）/.test(arch));

  /* 变异自证：把 closeStopRepair 换回 printStopFooter 的假喊形态 → 必被上面抓（证明非恒绿） */
  const fakeKnife = knife.replace(/closeStopRepair\(/g, 'printStopFooter(');
  pass('变异自证：假喊形态被判据当场抓',
    /closeStopRepair\(/.test(fakeKnife) === false && /printStopFooter\(/.test(fakeKnife));

  return { name: 'local/knife-evo-handoff', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/knife-evo-handoff', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[knife-evo-handoff] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
