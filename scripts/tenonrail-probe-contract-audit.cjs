'use strict';
/**
 * tenonrail-probe-contract-audit · 合同差集榜（刀 B）
 * （docs/鲁班锁-真正确性检查实施方案.md）
 *
 * 三张榜：
 *   ① 合同背离/未定榜 —— 代码写死的期望值 ↔ 行为表数字规格
 *   ② 成功当故障榜     —— reason 词形是成功/兜底/过渡，但按现网名单它仍会进维修单
 *   ③ 孪生表漂移榜     —— JS 与 PHP 两份噪声词表的差集
 * 判据全在 scripts/lib/tenonrail-probe-contract.cjs，本件只组榜与打印（§4.2-634）。
 *
 * 用法：node scripts/tenonrail-probe-contract-audit.cjs [--json] [--top=40]
 */
const path = require('path');
const c = require('./lib/tenonrail-probe-contract.cjs');

const ROOT = path.resolve(__dirname, '..');

function diffHardExpectations() {
  const contracts = c.loadContracts(ROOT);
  const hard = c.extractHardExpectations(ROOT);
  const rows = hard.map(function (h) {
    const inTable = !!contracts.nums[h.value];
    return {
      file: h.file, line: h.line, value: h.value, expr: h.expr,
      判定: inTable ? '合同有同名数字，需人核对是否同义' : '合同未定',
      级别: inTable ? '中' : '高',
    };
  });
  const undef = rows.filter(function (r) { return r.判定 === '合同未定'; });
  return { all: rows, 未定: undef, 有值待核: rows.length - undef.length };
}

function rankSuccessPersisted() {
  const rows = c.extractProbeContracts(ROOT);
  const seen = {};
  const out = [];
  rows.forEach(function (r) {
    const cls = c.classifyReason(r.reason);
    if (cls === '故障态' || cls === '未分类') return;
    const route = c.persistRoute(ROOT, r.reason, r.probe, r.persist);
    if (route !== '崩溃表') return;   // follow通道与不入库都不算「成功也进维修单」
    const key = r.reason + '@' + r.file;
    if (seen[key]) return;
    seen[key] = 1;
    out.push({ reason: r.reason, 词形: cls, probe: r.probe || '(未取到)', file: r.file, line: r.line, persist字段: r.persist || '(未写)', 级别: '高' });
  });
  return out.sort(function (a, b) { return a.file.localeCompare(b.file) || a.line - b.line; });
}

function rankTwinDrift() {
  const d = c.noiseTwinDrift(ROOT);
  return d;
}

/** follow 通道榜：走 api/follow-read/probe.php 的 reason（崩溃表与 accept_events 都看不见它们） */
function rankFollowChannel() {
  const rows = c.extractProbeContracts(ROOT);
  const seen = {};
  rows.forEach(function (r) {
    if (c.persistRoute(ROOT, r.reason, r.probe) !== 'follow通道') return;
    const b = seen[r.reason] = seen[r.reason] || { reason: r.reason, probe: r.probe, sites: [] };
    b.sites.push(r.file + ':' + r.line);
  });
  return Object.keys(seen).map(function (k) { return seen[k]; }).sort(function (a, b) { return b.sites.length - a.sites.length; });
}

function main() {
  const asJson = process.argv.indexOf('--json') >= 0;
  const top = Number((process.argv.find(function (a) { return /^--top=/.test(a); }) || '--top=40').split('=')[1]);
  const drift = diffHardExpectations();
  const persisted = rankSuccessPersisted();
  const twin = rankTwinDrift();
  const follow = rankFollowChannel();

  if (asJson) {
    process.stdout.write(JSON.stringify({
      contract: { 未定: drift.未定, 有值待核: drift.有值待核, 总数: drift.all.length },
      successPersisted: persisted,
      twin: twin,
      followChannel: follow,
    }, null, 2) + '\n');
    return 0;
  }
  process.stdout.write('[合同差集] 硬期望值 ' + drift.all.length + ' 处：合同未定 ' + drift.未定.length + ' 条，有同名值待核 ' + drift.有值待核 + ' 条\n');
  drift.未定.slice(0, top).forEach(function (r) {
    process.stdout.write('  高 ' + r.file + ':' + r.line + ' 值 ' + r.value + ' —— 行为表里找不到这个数（' + r.expr.slice(0, 70) + '）\n');
  });
  process.stdout.write('[成功当故障] 词形是成功/兜底/过渡、按现网名单仍会进维修单：' + persisted.length + ' 条\n');
  persisted.slice(0, top).forEach(function (r) {
    process.stdout.write('  高 ' + r.file + ':' + r.line + ' reason=' + r.reason + '（' + r.词形 + '，probe=' + r.probe + '）\n');
  });
  process.stdout.write('[孪生噪声表] JS ' + (twin.countJs || 0) + ' 词 / PHP ' + (twin.countPhp || 0) + ' 词 → '
    + (twin.ok ? '一致' : '漂移 只在JS:[' + twin.onlyJs.join(',') + '] 只在PHP:[' + twin.onlyPhp.join(',') + ']') + '\n');
  if (!twin.ok) process.stdout.write('  高 两份名单各存一处，改一侧就漂（判据只该住一份）\n');
  process.stdout.write('[follow 通道] 走 api/follow-read/probe.php 的 reason：' + follow.length + ' 个'
    + '（崩溃表与 accept_events 都看不见 ⇒ 计数面对它们只能写 判据缺席，不许当沉默）\n');
  follow.slice(0, top).forEach(function (f) {
    process.stdout.write('  中 ' + f.reason + '（probe=' + f.probe + '，' + f.sites.length + ' 处：' + f.sites.slice(0, 2).join(' , ') + '）\n');
  });
  return 0;
}

module.exports = {
  diffHardExpectations: diffHardExpectations,
  rankContractDrift: diffHardExpectations,
  rankSuccessPersisted: rankSuccessPersisted,
  rankTwinDrift: rankTwinDrift,
  rankFollowChannel: rankFollowChannel,
};

if (require.main === module) process.exit(main());
