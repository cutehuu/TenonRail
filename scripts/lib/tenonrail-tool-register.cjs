#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 工具册自动登记（2026-11-29 主人令「新增工具没登记，要有零件帮我记住」）
 *
 * 病：零件册 arch-parts.json 有自动登记闸（tenonrail-part-auto-register），
 *     但工具册 tenonrail-tools.json 靠人手动加——新增 scripts/tenonrail-*.cjs 时经常漏，
 *     要等 tool-registry 判据红了才发现（tenonrail-deploy-history.cjs 就漏过一次）。
 * 治：本件把「盘上 tenonrail-*.cjs ↔ 工具册」对账做成可自动补登的能力，
 *     挂进 pre-commit 自动登记闸——新增工具在提交那一刻自动进册，不靠人记。
 *
 * 默认条目：refs=1 / kind=core / status=active / when='（新登记，待补何时用）'。
 * 不猜用途（那是人/审查机的事），只保证"不漏登记"这条底线。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const REG = path.join(ROOT, 'regression/manifests/tenonrail-tools.json');

function onDisk() {
  try {
    return fs.readdirSync(path.join(ROOT, 'scripts'))
      .filter(function (f) { return /^tenonrail-.*\.cjs$/.test(f); })
      .map(function (f) { return 'scripts/' + f; }).sort();
  } catch (e) { return []; }
}
function readReg() {
  try { return JSON.parse(fs.readFileSync(REG, 'utf8')); } catch (e) { return null; }
}
function apply(files, opts) {
  const o = opts || {};
  const ledger = o.dryRun ? null : require('./tenonrail-machine-ledger.cjs');
  const before = o.dryRun ? null : ledger.readTrackedText(REG);
  let reg;
  try {reg=o.dryRun ? readReg() : before && JSON.parse(before);} catch {return {ok:false,why:'工具册无法解析，保留原件',done:[],files:[]};}
  if (!reg || !reg.tools) return { ok: false, why: '工具册读不到', done: [], files: [] };
  // 没有给出范围才做全盘核对。钩子传入的 [] 表示本笔没有工具，
  // 不能收走其他窗口的未提交脚本。命令行无路径的 --dry-run 仍可预览全盘。
  if (files !== undefined && !Array.isArray(files))
    return {ok:false,why:'工具登记范围不是路径列表',done:[],files:[]};
  const scope = files === undefined ? onDisk() : files;
  const candidates = [...new Set(scope.map(p=>String(p).replace(/\\/g,'/')))].filter(function (rel) {
    /* 2026-12-04 主人令（治产生条件）：删除工具也是 stagedPath，但它是「从册上移除」不是「新增」。
       旧版只按路径正则过滤，已删文件被当新工具登记回来（hook 每次提交删工具都复活死登记）。
       登记对象必须在盘上真实存在——与 tenonrail-part-registry 的登记校验同一口径。 */
    return /^scripts\/tenonrail-[^/]+\.cjs$/.test(rel) && fs.lstatSync(path.join(ROOT, rel),{throwIfNoEntry:false})?.isFile();
  });
  const missing = candidates.filter(function (p) { return !reg.tools[p]; });
  if (!missing.length) return { ok: true, done: [], files: [], why: '工具册已齐' };
  if (o.dryRun) return { ok: true, done: missing, files: [], why: 'dry-run：本应登记 ' + missing.length + ' 件' };
  missing.forEach(function (p) {
    reg.tools[p] = { refs: 1, kind: 'core', status: 'active', when: '（新登记，待补何时用）' };
  });
  ledger.replaceTrackedText(REG,before,JSON.stringify(reg,null,2)+'\n');
  return { ok: true, done: missing, files: ['regression/manifests/tenonrail-tools.json'],
    why: '自动登记 ' + missing.length + ' 个新工具到工具册' };
}
function selfCheck() {
  const disk = onDisk(), reg = readReg();
  const missing = disk.filter(function (p) { return !reg || !reg.tools[p]; });
  return { ok: missing.length === 0, missing: missing,
    checks: [
      { name: '工具册可读', ok: !!reg && !!reg.tools },
      { name: '盘上工具全在册', ok: missing.length === 0 },
      { name: 'dry-run 不写盘', ok: (function () {
        const before = fs.readFileSync(REG, 'utf8');
        apply([], { dryRun: true });
        return before === fs.readFileSync(REG, 'utf8');
      })() },
      { name: '已删工具不被当新工具登记', ok: (function () {
        const ghost = 'scripts/tenonrail-__deleted-fixture__.cjs';
        const r = apply([ghost], { dryRun: true });
        return r.done.length === 0;  /* 盘上不存在 ⇒ 不登记 */
      })() },
    ] };
}
if (require.main === module) {
  const a = process.argv.slice(2);
  if (!a.length) {
    console.log('工具登记：node scripts/tenonrail-console.cjs 造零件 --exec --registry=tools --sync；--dry-run 只列漏登');process.exit(0);
  }
  if (!(a.length === 1 && a[0] === '--self-check') && (!a.includes('--dry-run') || a.some(v => v.startsWith('--') && v !== '--dry-run'))) {
    console.error('[BLOCKED] 工具登记由中控“造零件 --exec --registry=tools --sync”或点名改件提交执行');process.exit(7);
  }
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    if (r.missing.length) console.log('缺登记：' + r.missing.slice(0, 8).join(', '));
    process.exit(r.ok ? 0 : 1);
  }
  const named = a.filter(x=>!x.startsWith('--'));
  const r = apply(named.length ? named : undefined, { dryRun:true });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
module.exports = { ROOT: ROOT, REG: REG, onDisk: onDisk, apply: apply, selfCheck: selfCheck };
