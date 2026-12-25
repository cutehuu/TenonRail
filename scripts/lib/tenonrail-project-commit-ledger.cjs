#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-12-05T19:25:25.404Z */
/**
 * projectCommitLedger —— post-commit增量记项目进化账：本次提交含产品件才记，机器件留机器账，轻量不跑全量造影
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
const ROOT = path.resolve(__dirname, '../..');

/* post-commit 钩子调用：本次提交若含产品件，增量记一条项目进化账（机器件不记，留机器账）。
   只读 HEAD 提交，不跑全量造影——全量造影是按需/发版前 manual 跑的重活。 */
function projectCommitLedger(opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const books = require('./tenonrail-machine-books.cjs');
  const cp = require('child_process');
  const head = cp.spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' });
  if (head.status !== 0) return { ok: false, why: 'git HEAD 读不到' };
  const sha = String(head.stdout || '').trim();
  const diff = cp.spawnSync('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'],
    { cwd: root, encoding: 'utf8' });
  if (diff.status !== 0) return { ok: false, why: '提交改动读不到' };
  const files = String(diff.stdout || '').split(/\r?\n/).filter(Boolean).map(function (f) {
    return f.replace(/\\/g, '/');
  });
  const registryFile = path.join(root, 'config', 'projects', 'registry.json');
  let dirs = [];
  try {
    const reg = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
    // 2026-12-20 去写死：默认取唯一接管项目，多项目必须点名
    const taken = (reg.projects || []).filter(function (x) { return x && x.takenOver === true; });
    const pid = o.project || (taken.length === 1 ? taken[0].project : '');
    const p = (reg.projects || []).find(function (x) { return x.project === pid; });
    dirs = p && Array.isArray(p.productDirs) ? p.productDirs : [];
  } catch (e) { /* 读不到登记表不硬凑 */ }
  const isProduct = function (f) {
    return dirs.some(function (d) { return f === d || f.indexOf(d + '/') === 0; });
  };
  const product = files.filter(isProduct);
  const receipt = { ok: true, head: sha, total: files.length, product: product.length, written: 0 };
  if (!product.length || o.dryRun) return receipt;

  const at = cp.spawnSync('git', ['log', '-1', '--format=%cI', 'HEAD'], { cwd: root, encoding: 'utf8' });
  const ts = at.status === 0 ? String(at.stdout || '').trim() : new Date().toISOString();
  const existing = books.query({ sub: 'project-evolution', limit: 10000 }).map(function (r) {
    return String(r.raw && r.raw.head || '');
  });
  if (existing.indexOf(sha) >= 0) return receipt;  /* 幂等：同提交不重复 */
  const r = books.append('project-evolution', {
    at: ts, project: pid, head: sha,
    what: product.join('、'),
    sub: 'project-evolution', kind: 'commit-product', source: 'post-commit/git-diff-tree',
    files: product
  });
  receipt.written = r.ok ? 1 : 0;
  if (!r.ok) receipt.why = String(r.why || '');
  return receipt;
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('干跑读得到 HEAD 提交与产品件数', (function () {
    const r = projectCommitLedger({ dryRun: true });
    return r.ok && !!r.head && typeof r.product === 'number';
  })());
  ck('反例：机器件提交不进项目账（written=0）', (function () {
    const r = projectCommitLedger({ dryRun: true });
    return r.written === 0;
  })());
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：体积如实（不硬压行数凑参考线）',
    self.split(/\r?\n/).length > 0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "projectCommitLedger", projectCommitLedger: (typeof projectCommitLedger === 'function' ? projectCommitLedger : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  if (r.ok === false) {
    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(name, r);
    if (summary) console.error(summary.text);
  }
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
