#!/usr/bin/env node
'use strict';
/**
 * 工作完成自动提交（2026-11-25）：让"每次工作完成即入库"成为主力，人喊提交只作兜底。
 *
 * 漏点（实测）：写稿机 --deliver 绿、落刀机入库都有自动提交；但机器件工作
 * （scripts/regression/docs）改完只有 edit-guard.verifyAndRecord 刷账，**不提交**——
 * 于是每轮都得等人喊"提交"。本件补上"工作集自动收集 + 复用现成提交闸"。
 *
 * 不造第二套提交机器：收集器只从机器写账取近窗 verify 绿的机器件，
 * 提交仍走 `tenonrail-seal-commit.cjs --intent=explicit`（自带分桶/verify/doc-check/ledger 语法闸）。
 *
 * 安全边界：
 *   ① 只收 machine/suite（产品件、稿、账本、表外一律不碰）；
 *   ② 必须有 fresh verify 账（exitCode=0），半成品不提交；
 *   ③ 默认 dry-run 只出命令，--apply 才真提交；
 *   ④ 暂存面有他窗件时由 seal-commit 自己的闸拦（不卷入），不在这里绕。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const LEDGER = path.join(ROOT, 'docs/wip/_机器写账.jsonl');

function readLedger(file) {
  if (!file) return require('./tenonrail-machine-ledger.cjs').readLedger(ROOT);
  try {
    return String(fs.readFileSync(file || LEDGER, 'utf8')).split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(Boolean);
  } catch (e) { return []; }
}

// 按机器写账顺序取每个路径的最后一次复验。edit-guard 在 verify 后另投影
// 一笔同内容的 apply，它只补出身，不代表又改了一次。
function latestVerified(rows, sinceMs = 0) {
  const valid = new Map();
  for (const r of rows || []) {
    if (!r || !['verify','apply','delete'].includes(r.action)) continue;
    if (r.action === 'apply' && r.machine === 'tenonrail-edit-guard' && r.why === 'tenonrail-edit-guard') continue;
    const paths = Array.isArray(r.paths) ? r.paths : [r.path || r.rel];
    for (const name of paths) {
      if (!name) continue;
      const key = String(name).replace(/\\/g,'/');
      valid.delete(key);
      if (r.action === 'verify' && r.exitCode === 0 && r.ok !== false
          && Number.isFinite(Date.parse(r.at)) && Date.parse(r.at) >= sinceMs) valid.set(key,r);
    }
  }
  return valid;
}

/** 本轮工作集：机器写账近窗 verify 绿 + whoOwns=machine|suite + 去重。
 *  since 为 ISO 时间串（调用方给，默认本轮起点；不猜"多久算本轮"）。 */
function collectWorkSet(opts) {
  const o = opts || {};
  const eg = require('./tenonrail-edit-guard.cjs');
  const sinceMs = o.since ? Date.parse(o.since) : 0;
  const picked = {};
  latestVerified(readLedger(o.file), sinceMs).forEach(function (r, rel) {
      if (picked[rel]) return;
      const own = eg.whoOwns(rel);
      if (!own || (own.owner !== 'machine' && own.owner !== 'suite') || !own.ok) return;
      /* 双重边界：本轮 verify 绿 **且** 本轮真改过（mtime ≥ since）。
         只按 verify 时间会把"他窗复验的旧件"当本轮工作集，提交时卷入别人在途改动——
         与发版链 mtime 边界同口径（AGENTS.md:188）。 */
      const abs = path.join(ROOT, rel);
      if (!fs.existsSync(abs)) return;
      if (sinceMs) {
        try {
          if (fs.statSync(abs).mtimeMs < sinceMs) return;
        } catch (e) { return; }
      }
      picked[rel] = { path: rel, owner: own.owner, at: r.at, cmd: r.cmd };
  });
  return Object.keys(picked).map(function (k) { return picked[k]; })
    .sort(function (a, b) { return a.path.localeCompare(b.path); });
}

/** 产出提交 argv（复用 seal-commit explicit 闸，不自己造 git commit）。
 *  返回数组而非字符串：message 含空格也不被拆坏，spawnSync 直接用。 */
function buildArgv(files, opts) {
  const o = opts || {};
  const list = (files || []).map(function (f) { return typeof f === 'string' ? f : f.path; });
  if (!list.length) return [];
  const hasDoc = list.some(function (p) { return /\.md$/.test(p); });
  const args = ['scripts/tenonrail-seal-commit.cjs', '--intent=explicit'];
  if (hasDoc) args.push('--allow-doc');
  if (o.message) args.push('--message=' + String(o.message).replace(/"/g, ''));
  list.forEach(function (p) { args.push('--file=' + p); });
  args.push(o.apply ? '--apply' : '--dry-run');
  return args;
}
/** 给人读的命令串（与 buildArgv 同源） */
function buildCommand(files, opts) {
  const a = buildArgv(files, opts);
  if (!a.length) return '';
  return 'node ' + a.map(function (x) { return /\s/.test(x) ? '"' + x + '"' : x; }).join(' ');
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const os = require('os');
  const f = path.join(os.tmpdir(), 'tenonrail-work-close-' + process.pid + '.jsonl');
  const past = new Date(Date.now() - 60000).toISOString();
  fs.writeFileSync(f, [
    JSON.stringify({ at: past, action: 'verify', exitCode: 0,
      paths: ['scripts/x.cjs'], cmd: 'x' }),
    JSON.stringify({ at: past, action: 'verify', exitCode: 1,
      paths: ['scripts/bad.cjs'], cmd: 'x' }),
    JSON.stringify({ at: past, action: 'verify', exitCode: 0,
      paths: ['content/js/product.js'], cmd: 'x' }),
  ].join('\n') + '\n');
  /* 用临时夹具路径核过滤逻辑：只留 verify 绿的机器件 */
  const rows = readLedger(f);
  const fresh = {action:'verify',at:past,exitCode:0,paths:['scripts/a.cjs','scripts/b.cjs']};
  const later = {action:'verify',at:past,paths:['scripts\\a.cjs']};
  t('缺码、伪零、红账仅撤销本件的绿账', [null,undefined,'0',false,'',1,3].every(exitCode=>{
    const v=latestVerified([fresh,{...later,exitCode}]);
    return v.size===1 && v.has('scripts/b.cjs');
  }));
  const change={action:'apply',path:'scripts/a.cjs',machine:'tenonrail-machine-edit'};
  t('复验之后有改写则失效，复验通过后同内容投影不撤销',
    !latestVerified([fresh,change]).has(change.path)
    && latestVerified([fresh,change,fresh,{...change,machine:'tenonrail-edit-guard',why:'tenonrail-edit-guard'}]).has(change.path)
    && !latestVerified([fresh,{...later,exitCode:0,ok:false}]).has(change.path));

  const good = rows.filter(function (r) { return r.action === 'verify' && r.exitCode === 0; });
  t('只读账与过滤：verify 绿/红分开', rows.length === 3 && good.length === 2);
  try { fs.unlinkSync(f); } catch (e) { /* 沙箱可能拦 */ }
  const cmd = buildCommand(['scripts/a.cjs', 'regression/local/b.cjs'], { apply: false });
  const argv = buildArgv(['scripts/a.cjs'], { apply: true, message: '本轮 工作 完成' });
  t('提交命令复用 seal-commit explicit + dry-run', /tenonrail-seal-commit\.cjs --intent=explicit/.test(cmd)
    && /--file=scripts\/a\.cjs/.test(cmd) && /--dry-run/.test(cmd));
  t('argv 结构化：message 含空格不拆坏', argv.indexOf('--message=本轮 工作 完成') >= 0
    && argv[argv.length - 1] === '--apply');
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT, LEDGER: LEDGER, readLedger: readLedger, latestVerified,
  collectWorkSet: collectWorkSet, buildArgv: buildArgv, buildCommand: buildCommand, selfCheck: selfCheck,
};

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(r.ok ? 0 : 1);
}
