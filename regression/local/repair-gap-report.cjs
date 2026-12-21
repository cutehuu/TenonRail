'use strict';
/**
 * 判据：修稿机缺口必须上报收工账（2026-11-26 主人问"进化机为什么没修写稿机"）。
 * 根因：修稿机 asked（state-conflict／ambiguous-cite 等待补底层能力）原来只打印人话、不进账，
 * 进化机 --intake 读收工账看不见 ⇒ 永远修不了。本判据锁住"缺口→账→进化机可见"这条接线。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const ask = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-ask.cjs'), 'utf8');

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
  }
  /* ask 在修稿诊断后必须 wr.end 写 repair-gap 信号 */
  const diagAt = ask.indexOf('修稿诊断：');
  const reportAt = ask.indexOf("phase: 'repair-gap'");
  pass('修稿缺口上报在诊断输出之后', diagAt >= 0 && reportAt > diagAt);
  pass('上报信号是 draft-machine-gap（进化机认得）', /kind:\s*'draft-machine-gap'/.test(ask));
  pass('上报走 work-report.end（不是只打印）', /wr\.end\(/.test(ask) && /require\('\.\/tenonrail-work-report\.cjs'\)/.test(ask));
  /* 真禁形：不许只 console.log asked 就完事 */
  pass('真禁形：asked 不许只打印不上报（形态一）', !/asked\.forEach\(function \(x\) \{ console\.log\(/.test(ask));
  pass('真禁形：asked 不许只打印不上报（形态二）', !/asked\.map\(function \(x\) \{ return console\.log\(/.test(ask));
  pass('真禁形：缺口上报不许静默吞（有 catch 留痕注释）', /上报失败不挡人话提示/.test(ask));

  return { name: 'local/repair-gap-report', ok: results.every(function (x) { return x.ok; }), lines: lines };
}
module.exports = { name: 'local/repair-gap-report', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[repair-gap-report] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
