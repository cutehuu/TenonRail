'use strict';
/**
 * 全局问题总账生成件（纯读，唯一被允许写百分比的地方）
 *
 * 为什么要它：2026-10-22 我手打过两个全局百分比（46%、52%），口径各带情绪，
 * 还把「速度那一类」的进度当成整个大计划的进度。主人定的规矩是
 * **完成度只能由生成件重算后报数**。所以：除本件写入的生成块之外，
 * 总账里出现任何百分比都由 `regression/local/stroke-discipline.cjs` 判红。
 *
 * 用法：node scripts/tenonrail-global-ledger.cjs            只打印，不写
 *       node scripts/tenonrail-global-ledger.cjs --write    写入总账的生成块
 *       node scripts/tenonrail-global-ledger.cjs --json     机器读
 *
 * 口径（不假装精确）：
 *   在册面 = 总账 §三 表格行数（人/刀只能加行，不能加百分比）
 *   待扫面 = 全量健康体检稿的表行数（430 条，尚未逐条入册 ⇒ 在册只是它的一角）
 *   完成度只由「读数」列推：正向＝有效完成，否掉＝被读数打脸，未取＝还不能算，不适用＝读数支撑的不改。
 *   四态互斥且之和必须等于在册数（不等于即红），所以完成度不是我手打的。
 * 两个百分比都相对**在册面**算；相对待扫面的比例只报「已入册多少」，不报完成度——
 * 因为分母里混着记录行与格子行，未清类之前任何"全局完成度"都是假的。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
/* 2026-11-17 退役：活的未修项在 docs/鲁班锁-未修复缺陷清单.md。
   本件只继续核这份归档里的生成块，不再把它当活账。 */
const LEDGER_REL = 'docs/历史方案/鲁班锁-全局问题总账.md';
const AUDIT_REL = 'docs/历史方案/鲁班锁-全量健康体检.md';
const BEGIN = '<!-- 生成-开始 tenonrail-global-ledger -->';
const END = '<!-- 生成-结束 tenonrail-global-ledger -->';

/* 三张词表只在这一处定义；总账 §二 写死同词，`regression/local/stroke-discipline.cjs` 直接引用本件，不再各存一份 */
const LEDGER_STATUS = ['未查', '已查未修', '已落源码', '已读数确认'];
const LEDGER_VERDICT = ['行为不合理', '本身写错', '对不上行为表', '读数支撑的不改', '意图未定', '新登记'];
const LEDGER_READOUT = ['正向', '否掉', '未取', '不适用'];
/* 例外分型三值（DEBT-TEETH 线 3）：边界决定＝不是债、是设计选择；契约冻结＝对外公开的形状锁死；技术债＝要还的 */
const LEDGER_KIND = ['边界决定', '契约冻结', '技术债'];

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function sectionOnly(md, titleRe) {
  const lines = String(md).split(/\r?\n/);
  let start = -1;
  lines.forEach(function (ln, i) {
    if (start < 0 && /^##\s/.test(ln) && titleRe.test(ln)) start = i;
  });
  if (start < 0) return { text: '', 表行: 0 };
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) { end = i; break; }
  }
  const body = lines.slice(start, end);
  return {
    text: body.join('\n'),
    表行: body.filter(function (l) {
      return /^\| /.test(l) && !/^\|\s*-+\s*\|/.test(l) && !/^\|\s*类别\s*\|/.test(l);
    }).length,
  };
}

function ledgerRows(md) {
  const rows = [];
  /* 只扫 §三 那张在册表：§一 的「来源」表与 §二 的「列定义」表不是问题条目，
     混进来会把在册面撑大、把完成度算低或算高（2026-10-22 首版就犯过一次）。 */
  const sec = sectionOnly(md, /三、/);
  String(sec.text).split(/\r?\n/).forEach(function (ln) {
    if (!/^\| /.test(ln)) return;
    if (/^\|\s*-+\s*\|/.test(ln)) return;
    if (/^\|\s*类别\s*\|/.test(ln)) return;
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    if (cells.length < 8) return;
    rows.push({ 类别: cells[1], 条目: cells[2], 状态: cells[3] || '', 结论: cells[4] || '', 读数: cells[5] || '', 类型: cells[6] || '', 凭据: cells[7] || '' });
  });
  rows.表行自证 = sec.表行;
  return rows;
}

function countAuditRows() {
  const md = read(AUDIT_REL);
  if (!md) return -1;
  return String(md).split(/\r?\n/).filter(function (l) { return /^\| /.test(l); }).length;
}

function pct(a, b) {
  if (!b) return '0.0';
  return (a / b * 100).toFixed(1);
}

function compute() {
  const md = read(LEDGER_REL);
  const all = ledgerRows(md);
  const 自证 = all.表行自证;
  const rows = all.filter(function (r) {
    return r.类别 && r.类别 !== '类别' && !/^\s*$/.test(r.条目);
  });
  /* 读数四态互斥，且四态之和必须等于在册数——这样"完成度"只能由真实行推出来，手不上打。 */
  const badRows = rows.filter(function (r) {
    return LEDGER_STATUS.indexOf(r.状态) < 0 || LEDGER_VERDICT.indexOf(r.结论) < 0
      || LEDGER_READOUT.indexOf(r.读数) < 0 || LEDGER_KIND.indexOf(r.类型) < 0;
  });
  const badKinds = rows.filter(function (r) { return LEDGER_KIND.indexOf(r.类型) < 0; });
  const kindBoundary = rows.filter(function (r) { return r.类型 === '边界决定'; });
  const kindFrozen = rows.filter(function (r) { return r.类型 === '契约冻结'; });
  const kindDebt = rows.filter(function (r) { return r.类型 === '技术债'; });
  const effective = rows.filter(function (r) { return r.读数 === '正向'; });
  const falsified = rows.filter(function (r) { return r.读数 === '否掉'; });
  const pending = rows.filter(function (r) { return r.读数 === '未取'; });
  const vetoed = rows.filter(function (r) { return r.读数 === '不适用'; });
  const openIntent = rows.filter(function (r) { return r.结论 === '意图未定' || r.结论 === '新登记'; });
  const auditRows = countAuditRows();
  return {
    生成时刻: new Date().toISOString().slice(0, 19).replace('T', ' ') + 'Z',
    在册条目数: rows.length,
    在册表行自证: 自证,
    待扫面_体检稿表行: auditRows,
    词表不合规行: badRows.map(function (r) { return r.条目.slice(0, 18) + '(状=' + r.状态 + '/结=' + r.结论 + '/读=' + r.读数 + ')'; }),
    四态之和: effective.length + falsified.length + pending.length + vetoed.length,
    有效完成: effective.length,
    被读数否掉: falsified.length,
    读数待取: pending.length,
    读数否决不改: vetoed.length,
    尚未定性: openIntent.length,
    分型_边界决定: kindBoundary.length,
    分型_契约冻结: kindFrozen.length,
    分型_技术债: kindDebt.length,
    分型之和: kindBoundary.length + kindFrozen.length + kindDebt.length,
    分型不合规行: badKinds.map(function (r) { return r.条目.slice(0, 18) + '(型=' + r.类型 + ')'; }),
    有效完成占在册: pct(effective.length, rows.length) + '%',
    在册占待扫面: pct(rows.length, auditRows > 0 ? auditRows : 0) + '%',
    说明: '有效完成占在册＝唯一可报的完成度；在册占待扫面只是"账扫到多远"，不是完成度。全局完成度在分母定死之前不报。',
  };
}

function render(s) {
  const L = [];
  L.push(BEGIN);
  L.push('## 生成块（唯一允许出现百分比的地方，由 `scripts/tenonrail-global-ledger.cjs --write` 重写）');
  L.push('');
  L.push('| 指标 | 数 |');
  L.push('|---|---|');
  L.push('| 生成时刻 | ' + s.生成时刻 + ' |');
  L.push('| 在册条目数 | ' + s.在册条目数 + ' |');
  L.push('| 待扫面（体检稿表行） | ' + s.待扫面_体检稿表行 + ' |');
  L.push('| 有效完成（读数＝正向） | ' + s.有效完成 + ' |');
  L.push('| 被读数否掉 | ' + s.被读数否掉 + ' |');
  L.push('| 读数待取（含已落源码） | ' + s.读数待取 + ' |');
  L.push('| 读数否决不改 | ' + s.读数否决不改 + ' |');
  L.push('| 尚未定性（意图未定＋新登记） | ' + s.尚未定性 + ' |');
  L.push('| 例外分型：边界决定／契约冻结／技术债 | ' + s.分型_边界决定 + '／' + s.分型_契约冻结 + '／' + s.分型_技术债 + ' |');
  L.push('| 分型不合规行 | ' + s.分型不合规行.length + ' |');
  L.push('| 词表不合规行 | ' + s.词表不合规行.length + ' |');
  L.push('| 有效完成占在册 | ' + s.有效完成占在册 + ' |');
  L.push('| 在册占待扫面 | ' + s.在册占待扫面 + ' |');
  L.push('');
  L.push(s.说明);
  L.push(END);
  return L.join('\n');
}

/** 三条自证：在册数＝§三 表行、词表零违规、读数四态之和＝在册数。任何一条不过就不许写块。 */
function verify(s) {
  const out = [];
  let ok = true;
  if (s.在册条目数 !== s.在册表行自证) {
    ok = false;
    out.push('[FAIL] 在册面不自证：条目 ' + s.在册条目数 + ' ≠ §三 表行 ' + s.在册表行自证 + '（范围扫错，先修生成件再谈完成度）');
  } else {
    out.push('[OK] 在册面自证：§三 表行 ' + s.在册表行自证 + ' 条 = 在册条目 ' + s.在册条目数 + ' 条');
  }
  if (s.词表不合规行.length) {
    ok = false;
    out.push('[FAIL] 词表不合规 ' + s.词表不合规行.length + ' 行（状态/结论/读数/类型必须逐字落在 §二 四张词表内）：' + s.词表不合规行.slice(0, 3).join('；'));
  } else {
    out.push('[OK] 词表：' + s.在册条目数 + ' 行的状态／结论／读数／类型全部合规（分型 ' + s.分型_边界决定 + '＋' + s.分型_契约冻结 + '＋' + s.分型_技术债 + '＝' + s.分型之和 + '）');
  }
  if (s.四态之和 !== s.在册条目数) {
    ok = false;
    out.push('[FAIL] 读数四态之和 ' + s.四态之和 + ' ≠ 在册 ' + s.在册条目数 + '（有行没填读数或有行填了两态）');
  } else {
    out.push('[OK] 读数四态相加＝在册数：' + s.有效完成 + '＋' + s.被读数否掉 + '＋' + s.读数待取 + '＋' + s.读数否决不改 + '＝' + s.在册条目数);
  }
  return { ok: ok, lines: out };
}

function main() {
  const argv = process.argv.slice(2);
  const s = compute();
  const v = verify(s);
  v.lines.forEach(function (l) { console.log(l); });
  if (!v.ok) process.exitCode = 1;
  if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(s, null, 2)); return; }
  if (argv.indexOf('--check') >= 0) return;
  if (argv.indexOf('--write') >= 0) {
    if (!v.ok) { console.log('[FAIL] 自证未过，拒绝写入生成块'); return; }
    const rel = path.join(ROOT, LEDGER_REL);
    let md = read(LEDGER_REL);
    const b = md.indexOf(BEGIN);
    const e = md.indexOf(END);
    const block = render(s);
    if (b >= 0 && e > b) md = md.slice(0, b) + block + md.slice(e + END.length);
    else md = String(md).replace(/\s*$/, '\n\n') + block + '\n';
    fs.writeFileSync(rel, md, 'utf8');
    console.log('[OK] 写入生成块：在册 ' + s.在册条目数 + '，有效完成 ' + s.有效完成 + '，占在册 ' + s.有效完成占在册);
    return;
  }
  console.log(render(s));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'regression', 'local', 'stroke-discipline.cjs')], { cwd: ROOT, encoding: 'utf8' });
  process.stdout.write(String(r.stdout || ''));
}

if (require.main === module) main();
module.exports = { compute: compute, verify: verify, render: render, LEDGER_STATUS: LEDGER_STATUS, LEDGER_VERDICT: LEDGER_VERDICT, LEDGER_READOUT: LEDGER_READOUT, LEDGER_KIND: LEDGER_KIND };
