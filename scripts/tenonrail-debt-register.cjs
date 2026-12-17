#!/usr/bin/env node
'use strict';
/**
 * 债登记册读数（只读）。条数入口是 regression/manifests/debt-register.json 与
 * regression/domains/api-catch-log-audit.json。未修缺陷的活清单是
 * docs/鲁班锁-未修复缺陷清单.md。本件不另立口径，只做三件事：
 *   1) 把「剩余债务条数／最早到期日／当前生效上限档」从审计那本算出来；
 *   2) 与 regression/manifests/debt-register.json 里手抄的读数逐一对账（漂了就红）；
 *   3) 判一次性豁免的形状，并保证豁免吞不掉读数（读数被吞＝红）。
 * 用法：node scripts/tenonrail-debt-register.cjs [--json]
 * 牙齿：套件 regression/local/debt-register.cjs 进 regression/local/，
 *       同进 clean 的 incloud 面与发版前置（scripts/tenonrail-ship-ready.cjs 读 clean 报告的 fail）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const AUDIT_REL = 'regression/domains/api-catch-log-audit.json';
const REGISTER_REL = 'regression/manifests/debt-register.json';
const CONTRACT_REL = 'regression/manifests/api-legacy-contract.json';
const WHITELIST_REL = 'regression/manifests/session-boot-whitelist.cjs';

function readRel(root, rel) {
  try { return fs.readFileSync(path.join(root || ROOT, String(rel).replace(/\//g, path.sep)), 'utf8'); } catch (e) { return ''; }
}
function jsonAt(root, rel) {
  const s = readRel(root, rel);
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { return null; }
}
function key(r) { return r.file + ':' + r.line; }

/* 债务可还项清单：每条一句还法（还哪一处、怎么还、还完动哪把锁） */
function debtList(base) {
  return (base.rows || []).filter(function (r) { return r.kind === 'debt'; }).map(function (r) {
    return { file: r.file, line: r.line, owner: r.owner, due: r.due, undo_when: r.undo_when, why: r.why };
  });
}
function contractCounts(contract, whitelist) {
  if (!contract) return { frozen: -1, open: -1 };
  return {
    frozen: (contract.frozen || []).length,
    open: (contract.open_debt || []).length,
    boundary: Object.keys((whitelist && whitelist.entries) || {}).length
  };
}
function check(root, opts) {
  const o = opts || {};
  const nowMs = o.nowMs || Date.now();
  const base = jsonAt(root, AUDIT_REL);
  const reg = o.register || jsonAt(root, REGISTER_REL);
  const contract = jsonAt(root, CONTRACT_REL);
  let whitelist = null;
  try { whitelist = require(path.join(root || ROOT, WHITELIST_REL.replace(/\//g, path.sep))); } catch (e) { whitelist = null; }
  const fails = [];
  if (!base || !base.rows) { return { ok: false, fails: ['读不到 catch 审计基线（单一入口断了，后面都不许判绿）'], readings: null }; }
  const auditTool = require('./tenonrail-catch-log-audit.cjs');
  const live = o.live || auditTool.scan(root || ROOT);
  fails.push.apply(fails, auditTool.judge(base, live, { root: root || ROOT, nowMs: nowMs }));
  const rd = auditTool.readings(base, root || ROOT);
  if (!reg) fails.push('读不到债登记册 regression/manifests/debt-register.json');
  if (!contract) fails.push('读不到对外契约册 regression/manifests/api-legacy-contract.json');
  if (!whitelist) fails.push('读不到引导例外白名单 regression/manifests/session-boot-whitelist.cjs');
  if (reg) {
    if (String(reg.sourceOfTruth) !== AUDIT_REL) fails.push('登记册的单一入口写错：' + reg.sourceOfTruth);
    if (Number(reg.debtRemaining) !== rd.debtRemaining) fails.push('debtRemaining 登记 ' + reg.debtRemaining + ' ≠ 实算 ' + rd.debtRemaining);
    if (String(reg.earliestDue) !== String(rd.earliestDue)) fails.push('earliestDue 登记 ' + reg.earliestDue + ' ≠ 实算 ' + rd.earliestDue);
    if (Number(reg.ceilingNow) !== rd.ceilingNow) fails.push('ceilingNow 登记 ' + reg.ceilingNow + ' ≠ 现读壳号的债上限 ' + rd.ceilingNow);
    if (Number(reg.appliesFromShellCode) !== rd.appliesFromShellCode) fails.push('appliesFromShellCode 登记 ' + reg.appliesFromShellCode + ' ≠ 现读档 ' + rd.appliesFromShellCode);
    const kc = reg.kindCounts || {};
    if (Number(kc.debt) !== rd.debtRemaining || Number(kc.design) !== rd.designRemaining) {
      fails.push('分型计数与实算不符：登记 债' + kc.debt + '／设计' + kc.design + '，实算 债' + rd.debtRemaining + '／设计' + rd.designRemaining);
    }
    const cc = contractCounts(contract, whitelist);
    if (Number(kc.boundary) !== cc.boundary) fails.push('边界决定计数 ' + kc.boundary + ' ≠ 白名单条目 ' + cc.boundary);
    if (Number(kc.frozen) !== cc.frozen) fails.push('契约冻结计数 ' + kc.frozen + ' ≠ 契约册 ' + cc.frozen);
    if (Number(kc.open) !== cc.open) fails.push('待裁计数 ' + kc.open + ' ≠ 契约册 open_debt ' + cc.open);
    const dl = debtList(base);
    const regDl = reg.debtList || [];
    if (regDl.length !== dl.length) fails.push('可还项清单条数 ' + regDl.length + ' ≠ 实算债 ' + dl.length);
    dl.forEach(function (d) {
      const hit = regDl.filter(function (x) { return key(x) === key(d); })[0];
      if (!hit) { fails.push('可还项清单缺这条债 ' + key(d)); return; }
      if (!hit.how || String(hit.how).length < 8) fails.push('这条债没写还法（一句怎么还）' + key(d));
      if (String(hit.due) !== String(d.due)) fails.push('这条债的到期与审计不符 ' + key(d));
      if (String(hit.owner) !== String(d.owner)) fails.push('这条债的负责人与审计不符 ' + key(d));
    });
    regDl.forEach(function (x) {
      if (!dl.some(function (d) { return key(d) === key(x); })) fails.push('可还项清单里有已还掉/不存在的债 ' + key(x) + '（还完须同笔删行）');
    });
    const w = auditTool.judgeWaiver(reg.release_waiver, nowMs);
    fails.push.apply(fails, w.fails);
    const sum = [rd.debtRemaining, rd.earliestDue, rd.ceilingNow];
    if (w.active && (!rd.earliestDue || rd.debtRemaining < 0)) fails.push('豁免把读数吞掉了（债条数或最早到期读不出来）');
    if (!sum.every(function (x) { return x !== undefined && x !== null && String(x) !== ''; })) fails.push('读数缺一格：债条数／最早到期／上限必须同时在场');
    return {
      ok: fails.length === 0,
      fails: fails,
      readings: rd,
      debtRemaining: rd.debtRemaining,
      designRemaining: rd.designRemaining,
      earliestDue: rd.earliestDue,
      ceilingNow: rd.ceilingNow,
      waiver: reg.release_waiver || null,
      waiverActive: w.active,
      shipBlock: fails.length > 0 && !w.active,
      summaryLine: '债 ' + rd.debtRemaining + ' 条／最早到期 ' + rd.earliestDue + '／上限 ' + rd.ceilingNow + (w.active ? '（豁免在位：' + reg.release_waiver.granted_by + ' 至 ' + reg.release_waiver.until + '，读数与阶梯照旧）' : '')
    };
  }
  return { ok: false, fails: fails, readings: rd, shipBlock: true, summaryLine: '债读数取不到（登记册缺失）' };
}
/* 壳号走进下一档时，登记册的债上限必须跟着现读走。升壳的唯一入口调用它，不靠人手改这两个数。 */
function planFromShell(root, code, before = readRel(root, REGISTER_REL)) {
  const source = readRel(root,AUDIT_REL);
  if (!source && !before) return {skipped:true,changed:false};
  if (!source || !before) throw Error('壳号债务档位缺审计源或登记册');
  const audit = JSON.parse(source);
  JSON.parse(before);
  const tool = require('./tenonrail-catch-log-audit.cjs');
  const tier = tool.appliedTier(audit.ceilingSchedule,Number(code));
  const values = {ceilingNow:tier ? Number(tier.ceiling) : 0, appliesFromShellCode:tier ? Number(tier.appliesFromShellCode) : 0};
  let after = before;
  for (const [field,value] of Object.entries(values)) {
    const pattern = new RegExp('("' + field + '"\\s*:\\s*)\\d+','g');
    if (!Number.isSafeInteger(value) || [...before.matchAll(pattern)].length !== 1) throw Error('壳号债务档位无法核定：' + field);
    after = after.replace(pattern,(_match,prefix) => prefix + value);
  }
  return {...values,rel:REGISTER_REL,count:1,before,after,changed:after !== before};
}

function main() {
  const r = check(ROOT);
  if (process.argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ ok: r.ok, fails: r.fails, readings: r.readings, waiver: r.waiver, shipBlock: r.shipBlock }, null, 2));
  } else if (r.ok) {
    console.log('[OK] 债登记册与审计同源：' + r.summaryLine);
  } else {
    r.fails.forEach(function (x) { console.error('[FAIL] ' + x); });
  }
  process.exit(r.ok ? 0 : 1);
}
if (require.main === module) main();
module.exports = { check: check, planFromShell, debtList: debtList, contractCounts: contractCounts, AUDIT_REL: AUDIT_REL, REGISTER_REL: REGISTER_REL, CONTRACT_REL: CONTRACT_REL, WHITELIST_REL: WHITELIST_REL };
