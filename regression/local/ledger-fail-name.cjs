'use strict';

/**
 * regression/local/ledger-fail-name.cjs
 * 活路动作名：ledgerFailName
 * 方案：docs/鲁班锁-台账失败行带锚实施方案.md（状态：未开刀）。
 *
 * 防：失败行只有同一句，缺哪条墙、哪条锚要再打开函数才知道。
 * 防：!/fails.push('开工门：台账有补句未点名');/
 *
 * 状态位：开刀当天只把 OPENED 从 false 翻成 true，下面断言一字不改。
 */

const fs = require('fs');
const path = require('path');

const OPENED = true;
const ROOT = path.join(__dirname, '..', '..');
const REL = 'scripts/tenonrail-plan-retro.cjs';
const CUT = 'scripts/tenonrail-cut-retro.cjs';
const SELF = 'regression/local/ledger-fail-name.cjs';

function run() {
  const fails = [], lines = [];
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails.push(name);
  }
  const src = fs.readFileSync(path.join(ROOT, REL), 'utf8');
  const cut = fs.readFileSync(path.join(ROOT, CUT), 'utf8');
  fs.readFileSync(path.join(ROOT, SELF), 'utf8');
  const bare = "fails.push('开工门：台账有补句未点名');";
  const withAnc = "fails.push('开工门：台账有补句未点名 ' + anc);";
  pass('失败行带锚与 OPENED 同翻', src.indexOf(withAnc) >= 0 === OPENED);
  pass('光句与未开刀同在', (src.indexOf(bare) >= 0) === !OPENED);
  pass('剥句函数与 OPENED 同翻', src.indexOf('function peelLedgerFail(') >= 0 === OPENED);
  pass('补行开关与 OPENED 同翻', src.indexOf("'fill-names'") >= 0 === OPENED);
  pass('预览开关与 OPENED 同翻', src.indexOf("'dry-run'") >= 0 === OPENED);
  pass('落刀取样也剥', cut.indexOf('retro.peelLedgerFail(') >= 0 === OPENED);
  pass('L2 禁止失败行只有光句', !/fails\.push\('ledger-bare'\)/.test(src));
  pass('L2 禁止另写第二套剥法', !/function peelLedgerFailAgain\(/.test(cut));
  if (OPENED) {
    const retro = require('../../scripts/tenonrail-plan-retro.cjs');
    const input = '前文 写方案门：这面墙还没变成检查\n';
    const rows = [{fileFace:[],samples:[{wall:'1',needle:'写方案门：这面墙还没变成检查'}]}];
    const held = retro.fillFromRows(input,rows);
    pass('无账时不生成处置，有账且正文未出现才生成',retro.fillFromRows(input,[]).hold.length===0
      && retro.fillFromRows('其他正文',rows).addedWall===1);
    pass('正文已有的墙句不自动不采纳', held.hold.indexOf('写方案门：这面墙还没变成检查') >= 0
      && held.md.indexOf('不采纳：`写方案门：这面墙还没变成检查`') < 0);
    pass('带路径的失败行剥回原句', retro.peelLedgerFail('[FAIL] 开工门：台账有补句未点名 regression/local/ship-spec-lock.cjs') === '[FAIL] 开工门：台账有补句未点名');
    pass('带路径的台账失败行不另立墙', retro.selfCheck().lines.indexOf('[OK] 带路径的台账失败行不另立墙') >= 0);
    pass('非路径后缀也剥回原句', retro.peelLedgerFail('写方案门：这面墙还没变成检查 不是路径的墙句') === '写方案门：这面墙还没变成检查');
  }
  return { ok: fails.length === 0, fails: fails, lines: lines };
}

module.exports = { name: 'ledger-fail-name', run: run, OPENED: OPENED };

if (require.main === module) {
  const outcome = run();
  if (outcome.ok) process.stdout.write('[OK] ledger-fail-name\n');
  else outcome.fails.forEach(function (f) { process.stderr.write('[FAIL] ' + f + '\n'); });
  process.exit(outcome.ok ? 0 : 1);
}
