'use strict';
/* 防：!/2026-\d\d-\d\d/（到期与豁免的比较写成日历常量＝要么到点自锁挡发版，要么半夜改日期放水）；
   防：!/"release_waiver":\s*\{\s*\}/（豁免位留一个空对象＝没批也算批）；
   防：!/"debtRemaining":\s*0/（把读数手填成 0＝债还在、表上没了；审计册清零后这格改由机器对账接管，见 D24） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const audit = require('../../scripts/tenonrail-catch-log-audit.cjs');
const regTool = require('../../scripts/tenonrail-debt-register.cjs');

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8').replace(/\r\n/g, '\n'); }
function jsonAt(rel) { return JSON.parse(read(rel)); }
/* 「手填 0」与「真清零」是两件事：审计册还有债时登记册写 0＝红；审计册清零后读数必须是 0（写非 0 由 D2 对账拦）。 */
function zeroFillRefused(registerSrc, debtCount) {
  if (debtCount > 0) { return !/"debtRemaining":\s*0\b/.test(registerSrc); }
  return /"debtRemaining":\s*0\b/.test(registerSrc);
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }
/* 契约册与 10e 的 GOLD 必须逐件同形：GOLD 不是导出量，按块取（读本仓自己的源码，不吞外部输入） */
function goldFromSuite() {
  const src = read('regression/local/n2-route-batch10e.cjs');
  const block = /const GOLD = \{[\s\S]*?\n\};/.exec(src);
  if (!block) return null;
  return vm.runInNewContext('(' + block[0].replace(/^const GOLD = /, '').replace(/;$/, '') + ')');
}
function matchesGold(frozen, gold) {
  if (!gold || !Array.isArray(frozen)) return false;
  const files = Object.keys(gold);
  if (frozen.length !== files.length) return false;
  return files.every(function (file) {
    const hit = frozen.filter(function (x) { return x.file === file; })[0];
    return !!hit && JSON.stringify(gold[file]) === JSON.stringify(hit.bodies) && gold[file][0][0] === hit.envelope;
  });
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const root = repoRoot();
  const base = jsonAt(regTool.AUDIT_REL);
  const reg = jsonAt(regTool.REGISTER_REL);
  const contract = jsonAt(regTool.CONTRACT_REL);
  const wl = require('../manifests/session-boot-whitelist.cjs');
  const r = regTool.check(root);
  r.fails.forEach(function (x) { lines.push('[FAIL] ' + x); });
  const debtRows = base.rows.filter(function (x) { return x.kind === 'debt'; });

  pass('D1 单一入口不另立口径（登记册只指向 catch 审计）', String(reg.sourceOfTruth) === regTool.AUDIT_REL && !!read(regTool.AUDIT_REL));
  pass('D2 剩余债务条数是机器读数（登记＝实算）', Number(reg.debtRemaining) === debtRows.length);
  pass('D3 最早到期日是机器读数（登记＝实算最小 due）', (function () {
    const dues = base.rows.map(function (x) { return String(x.due); }).sort();
    return String(reg.earliestDue) === dues[0] && !!reg.earliestDue;
  })());
  pass('D4 分型五数与四处实物一致', (function () {
    const kc = reg.kindCounts;
    return Number(kc.debt) === debtRows.length
      && Number(kc.design) === base.rows.filter(function (x) { return x.kind === 'design'; }).length
      && Number(kc.boundary) === Object.keys(wl.entries).length
      && Number(kc.frozen) === (contract.frozen || []).length
      && Number(kc.open) === (contract.open_debt || []).length;
  })());
  pass('D5 登记债上限等于现读壳号档', (function () {
    const tier = audit.appliedTier(base.ceilingSchedule, audit.shellCodeNow(root));
    return !!tier && Number(reg.ceilingNow) === Number(tier.ceiling)
      && Number(reg.appliesFromShellCode) === Number(tier.appliesFromShellCode);
  })());
  pass('D6 生效档锚在发版事件（由现读壳号推出，不写日历日）', (function () {
    const code = audit.shellCodeNow(root);
    const tier = audit.appliedTier(base.ceilingSchedule, code);
    return !!tier && Number(reg.appliesFromShellCode) === Number(tier.appliesFromShellCode)
      && code >= Number(base.ceilingSchedule[0].appliesFromShellCode);
  })());
  pass('D7 每条债都带一句还法与一处解锁面', (reg.debtList || []).every(function (x) { return String(x.how || '').length >= 8 && String(x.unlock || '').length >= 8; }));
  pass('D8 可还项清单与审计的债一一对应', (reg.debtList || []).length === debtRows.length && debtRows.every(function (d) {
    return (reg.debtList || []).some(function (x) { return x.file === d.file && Number(x.line) === Number(d.line); });
  }));
  pass('D9 豁免位只许 null 或三键齐全', (function () {
    const w = reg.release_waiver;
    if (w === null) return true;
    return !!w && typeof w === 'object' && Object.keys(w).sort().join(',') === 'granted_by,reason,until';
  })());
  pass('D10 判据整体绿（审计自证＋登记册对账）', r.ok === true && r.fails.length === 0);
  pass('D11 反跑：登记册整体判绿时读数在场（债数与到期日都非空）', r.ok === true && String(r.earliestDue).length === 10 && r.debtRemaining >= 0);

  /* 豁免三跑：缺理由／过期＝红；有效豁免只放行那一班发版，读数与阶梯判据照旧 */
  pass('D12 反跑：豁免理由少于 12 字即红', (function () {
    const bad = clone(reg);
    bad.release_waiver = { reason: '内测放行', granted_by: '站长', until: '2099-01-01' };
    return regTool.check(root, { register: bad }).fails.some(function (f) { return f.indexOf('豁免理由缺或少于 12 字') === 0; });
  })());
  pass('D13 反跑：豁免写成过去时即红', (function () {
    const bad = clone(reg);
    bad.release_waiver = { reason: '本轮内测发版前的一次性放行，债与到期照旧显示', granted_by: '站长', until: '2000-01-01' };
    return regTool.check(root, { register: bad }).fails.some(function (f) { return f.indexOf('豁免已过期') === 0; });
  })());
  pass('D14 有效豁免不吞读数（两个数仍在、只关掉 shipBlock）', (function () {
    const good = clone(reg);
    good.release_waiver = { reason: '本轮内测发版前的一次性放行，债与到期照旧显示', granted_by: '站长', until: '2099-01-01' };
    const x = regTool.check(root, { register: good });
    return x.waiverActive === true && Number(x.debtRemaining) === Number(reg.debtRemaining)
      && String(x.earliestDue) === String(reg.earliestDue)
      && x.summaryLine.indexOf('债 ') === 0 && x.summaryLine.indexOf('最早到期') > 0 && x.summaryLine.indexOf('豁免在位') > 0;
  })());
  pass('D15 反跑：把读数手填小（吞债）即红', (function () {
    const bad = clone(reg);
    bad.debtRemaining = Number(reg.debtRemaining) - 1;
    return regTool.check(root, { register: bad }).fails.some(function (f) { return f.indexOf('debtRemaining 登记') === 0; });
  })());
  pass('D16 反跑：账上还留着已不存在的债即红（债清零后这一格仍是牙：清单里凭空加一条＝漏删的那一半）', (function () {
    const bad = clone(reg);
    bad.debtList = (bad.debtList || []).concat([{
      file: 'api/content/search.php', line: 999, owner: '站长', due: '2099-01-01',
      how: '反跑夹具：造一条不在审计册里的可还项', unlock: '反跑夹具：同笔四处随便填一句'
    }]);
    const f = regTool.check(root, { register: bad }).fails;
    return f.some(function (x) { return x.indexOf('可还项清单里有已还掉/不存在的债 api/content/search.php:999') === 0; });
  })());
  pass('D17 反跑：超档时有效豁免也不解除阶梯判据', (function () {
    const good = clone(reg);
    good.release_waiver = { reason: '本轮内测发版前的一次性放行，债与到期照旧显示', granted_by: '站长', until: '2099-01-01' };
    const x = regTool.check(root, { register: good });
    const heavy = clone(base);
    const tier = audit.appliedTier(heavy.ceilingSchedule, 999999);
    const need = Number(tier.ceiling) + 1;
    heavy.rows.forEach(function (row, i) { if (i < need) row.kind = 'debt'; });
    heavy.kindCounts.debt = heavy.rows.filter(function (row) { return row.kind === 'debt'; }).length;
    heavy.kindCounts.design = heavy.rows.filter(function (row) { return row.kind === 'design'; }).length;
    const over = audit.judge(heavy, audit.scan(root), { shellCode: 999999 });
    return x.waiverActive === true && over.some(function (f) { return f.indexOf('超档') >= 0; });
  })());

  /* 契约 v1：11 条金路径与 10e 的 GOLD 逐件同形；redemption-code 待裁按债带到，不许空白 */
  const gold = goldFromSuite();
  pass('D18 契约册冻结 11 件且与 10e GOLD 同形', (contract.frozen || []).length === 11 && matchesGold(contract.frozen, gold));
  pass('D19 反跑：契约册漏登一件冻结端点就与 GOLD 对不上', (function () {
    const dropped = (contract.frozen || []).slice(0, 10);
    return matchesGold(dropped, gold) === false;
  })());
  pass('D20 契约册只许两档之一（frozen 不带窗口，migrate 必须带窗口与下线日）', (function () {
    if (contract.policy === 'frozen') return contract.retire_when === null && contract.migrate_window === null;
    if (contract.policy === 'migrate') return !!contract.retire_when && !!contract.migrate_window;
    return false;
  })());
  pass('D21 待裁那条按债登记且带 due（redemption-code 不许留空白）', (function () {
    const o = contract.open_debt || [];
    return o.length === 1 && o[0].kind === 'debt' && audit.DUE_RE.test(String(o[0].due)) && !!o[0].owner
      && String(o[0].undo_when || '').length >= 8 && o[0].file === 'api/redemption-code.php';
  })());
  pass('D22 分型两问之和＝在册数（防漏判）', (function () {
    return base.kindCounts.debt + base.kindCounts.design === base.rows.length
      && base.rows.every(function (x) { return audit.KINDS.indexOf(x.kind) >= 0 && (x.q2 === '是' || x.q2 === '否'); });
  })());

  const runSrc = read('regression/run.cjs');
  pass('D23 点名套件已注册', runSrc.indexOf("require('./local/debt-register.cjs'),") >= 0);
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  const regSrc = read(regTool.REGISTER_REL);
  pass('!/ 到期与豁免比较不得写死日历常量', !/2026-\d\d-\d\d/.test(selfSrc));
  pass('!/ 豁免位不得留空对象', !/"release_waiver":\s*\{\s*\}/.test(regSrc));
  pass('!/ 读数不得手填成 0（审计册还有债时写 0＝债还在、表上没了；审计真清零时读数必须就是 0，两侧都不许松）', zeroFillRefused(regSrc, debtRows.length));
  pass('D24 反跑：把审计册改回仍记着债的那一形，同一读数即红', (function () {
    const fake = clone(base);
    fake.rows[0] = Object.assign({}, fake.rows[0], { kind: 'debt' });
    fake.kindCounts.debt = fake.rows.filter(function (r) { return r.kind === 'debt'; }).length;
    fake.kindCounts.design = fake.rows.length - fake.kindCounts.debt;
    return zeroFillRefused(regSrc, fake.rows.filter(function (r) { return r.kind === 'debt'; }).length) === false;
  })());
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/debt-register', run: run };
if (require.main === module) {
  run().then(function (x) { x.lines.forEach(function (l) { console.log(l); }); process.exit(x.ok ? 0 : 1); });
}
