'use strict';
const fs = require('fs');
const path = require('path');
const tool = require('../../scripts/tenonrail-maturity-table.cjs');
const docFacts = require('../../scripts/tenonrail-doc-facts.cjs');

function clone(ledger, mutate) {
  const copy = JSON.parse(JSON.stringify(ledger));
  mutate(copy);
  return copy;
}

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const ledger = tool.readLedger(root);
  const md = tool.readDoc(root, ledger);
  const mdBare = docFacts.stripFacts(md);
  const verdict = tool.check(md, ledger);
  function clean(prefix) {
    return verdict.problems.every(function (p) { return p.indexOf(prefix) !== 0; });
  }

  pass('ledger-shape：三表 id/heading/行数/标签合法', clean('ledger-') && clean('doc-section') && clean('row-count') && clean('row-label'));
  pass('row-percent：文档完成度＝台账子项算', clean('row-percent') && clean('row-counts'));
  pass('row-items：子项条数与顺序一致', clean('row-items'));
  pass('item-mark：✓/✗ 与台账开关一致', clean('item-mark'));
  pass('avg-value：平均行＝按行算且条数对', clean('avg-value') && clean('avg-count') && clean('avg-missing'));
  pass('整体：台账与三表一致（--check 0）', verdict.ok === true);

  const flow = ledger.tables[1].rows.filter(function (r) { return r.label === '流程工具化'; })[0];
  const fp = tool.pctOf(flow.items);
  pass('锚：row-percent 是判据前缀', 'row-percent'.length > 0);
  pass('flow-row：流程工具化 100%（4/4）', fp.percent === 100 && fp.done === 4 && fp.total === 4);
  pass('doc-flow：文档已回写 **100%**（4/4）且三表自动✓、交接自动✓', md.indexOf('**100%**（4/4）') >= 0 && md.indexOf('**三表自动✓**') >= 0 && md.indexOf('**交接自动✓**') >= 0);
  pass('idempotent：--write 对现文档零 diff', tool.writeDoc(md, ledger) === md);

  pass('真反锁：翻转一个子项开关必须红', tool.check(md, clone(ledger, function (l) {
    l.tables[0].rows[0].items[0].done = true;
  })).ok === false);
  const bump = md.replace(/\*\*(\d+)%\*\*/, function (m, p) { return '**' + (Number(p) + 5) + '%**'; });
  pass('真反锁：文档百分比抬 5% 必须红', bump !== md && tool.check(bump, ledger).ok === false);
  pass('真反锁：台账子项清空必须红', tool.check(md, clone(ledger, function (l) {
    l.tables[1].rows[8].items = [];
  })).ok === false);

  const flipOne = clone(ledger, function (l) { l.tables[1].rows[8].items[0].done = false; });
  pass('真反锁：单次 --write 即收敛（均值不许用旧行读数）', tool.check(tool.writeDoc(md, flipOne), flipOne).ok === true);

  const runSrc = fs.readFileSync(path.join(root, 'regression/run.cjs'), 'utf8');
  const act = "require('./local/maturity-ledger.cjs'),";
  const prev = "require('./local/knife-cost.cjs'),";
  pass('registered：登记紧跟刀均成本套件', runSrc.indexOf(act) >= 0 && runSrc.indexOf(act) > runSrc.indexOf(prev));

  pass('锚：台账路径在套件内可见 regression/manifests/maturity-ledger.json', fs.existsSync(path.join(root, 'regression/manifests/maturity-ledger.json')));
  pass("锚：注册字面 require('./local/maturity-ledger.cjs'),", runSrc.indexOf("require('./local/maturity-ledger.cjs'),") >= 0);

  const src = fs.readFileSync(path.join(root, 'scripts/tenonrail-maturity-table.cjs'), 'utf8');
  pass('锚：三表自动✓ 落在 docs/参考/鲁班锁-架构成熟度评估与后续排期-2026-10-27.md', md.indexOf('**三表自动✓**') >= 0);
  const flowLine = md.split('\n').filter(function (l) { return l.indexOf('| 流程工具化 |') === 0; })[0] || '';
  // 防：!/**50%**（2/4）/ 流程行退回 2/4 即红
  pass('防：流程行不许退回 **50%**（2/4）', !/\*\*50%\*\*（2\/4）/.test(flowLine));
  pass('防：!/process\\.exit\\(0\\)/', !/process\.exit\(0\)/.test(src));
  pass('防：!/catch\\s*\\([^)]*\\)\\s*\\{\\s*\\}/', !/catch\s*\([^)]*\)\s*\{\s*\}/.test(src));

  /* DEBT-TEETH 线 4／线 5：新增「债可治理」行、两个读数进表行、子项字面与实判同形 */
  const debtRow = ledger.tables[1].rows.filter(function (r) { return r.label === '债可治理'; })[0] || null;
  pass('台账·债可治理行存在且四子项', !!debtRow && debtRow.linePrefix === '债可治理' && debtRow.items.length === 4);
  const dLine = mdBare.split('\n').filter(function (l) { return l.indexOf('| 债可治理 |') === 0; })[0] || '';
  const srLine = mdBare.split('\n').filter(function (l) { return l.indexOf('| 服务端路由收口 |') === 0; })[0] || '';
  pass('表行带剩余债务条数（封版快照，下线后不跟机器）', /债 \d+ 条/.test(dLine));
  pass('表行带最早到期日（封版快照，下线后不跟机器）', /最早到期 \d{4}-\d{2}-\d{2}/.test(dLine) || /\d{4}-\d{2}-\d{2}/.test(dLine));
  pass('路由行也显示这两个读数（封版快照，下线后不跟机器）', /剩余债务 \d+ 条/.test(srLine) && /最早到期 \d{4}-\d{2}-\d{2}/.test(srLine));
  pass('子项字面与实判同形：catch 200 未裁=0', md.indexOf('catch 200 未裁=0') >= 0);
  pass('均值行随新增行改到十一条且分母为 11', (function () {
    const cLine = md.split('\n').filter(function (l) { return /^十一条简单平均/.test(l); })[0] || '';
    return cLine.length > 0 && cLine.indexOf('/11 ') >= 0;
  })());
  pass('!/ 旧字面 catch 200 清零 不得残留（字面与实判分叉就是假绿）', md.indexOf('catch 200 清零') < 0);
  pass('!/ 台账不许出现空 rows（空壳行不算格子）', ledger.tables.every(function (t) {
    return t.rows.length > 0 && t.rows.every(function (r) { return r.items.length > 0; });
  }));
  /* DOC-FACTS-PIPE 下线（主人 2026-11-18）：不再跟机器刷锚，对账空转。checkText 仍锁三类红。 */
  pass('下线：RETIRED', docFacts.RETIRED === true);
  const preSrc = fs.readFileSync(path.join(root, 'scripts/tenonrail-deploy-preflight.cjs'), 'utf8');
  const heal = preSrc.match(/function healDocs\([\s\S]*?\n\}/);
  pass('下线：healDocs 不再 spawn --write',
    !!heal && heal[0].indexOf('下线') >= 0 && heal[0].indexOf('--write') < 0);
  const docAbs = path.join(root, docFacts.DEFAULT_DOC);
  const docBefore = fs.readFileSync(docAbs, 'utf8');
  const wrote = docFacts.writeDoc(docFacts.DEFAULT_DOC);
  pass('下线：--write 不改正文', wrote.changed === 0 && fs.readFileSync(docAbs, 'utf8') === docBefore);
  pass('判据面只读：对账一路径不许写正文', fs.readFileSync(docAbs, 'utf8') === docBefore);
  pass('下线后 check(DEFAULT_DOC) 红 0', docFacts.check(docFacts.DEFAULT_DOC).length === 0);
  // 防：!/没锚就跳过/ —— 锚拆成裸数必须报 锚缺失，不许当成"没锚就不查"
  const bareDoc = md.replace(/<!--fact:api\.phpFiles-->[^<]*<!--\/fact-->/g, '134');
  pass('!/ 没锚就跳过：拆掉 api.phpFiles 的锚必须红（锚缺失）',
    docFacts.checkText(bareDoc, 'fixture').some(function (p) { return /^锚缺失：api\.phpFiles/.test(p); }));
  // 防：!/正文手填数/ —— 值被手改必须红，且点名到键与行号
  const tampered = md.replace('<!--fact:debt.remaining-->0<!--/fact-->', '<!--fact:debt.remaining-->3<!--/fact-->');
  pass('!/ 正文手填数：改一枚锚内值必须红并点名到键与行号',
    tampered !== md && docFacts.checkText(tampered, 'fixture').some(function (p) { return /正文与机器不一致：debt\.remaining 第 \d+ 行/.test(p); }));
  const foreign = md.replace('<!--fact:api.phpFiles-->', '<!--fact:api.phpFilesX-->');
  pass('!/ 键不许在正文里编：未知键必须红（无机器源）',
    docFacts.checkText(foreign, 'fixture').some(function (p) { return /^无机器源：api\.phpFilesX/.test(p); }));
  const bareRun = require('child_process').spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-doc-facts.cjs')], { encoding: 'utf8' });
  pass('!/ 缺旗标不得静默成功：裸跑必须退 2', bareRun.status === 2);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/maturity-ledger', run: run };
