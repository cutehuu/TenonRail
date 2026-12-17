#!/usr/bin/env node
'use strict';
/**
 * 发版监督修红：闸面/产品类技术债在同一进程内续修（登记套件、收口提交、闸面补跑）。
 * 不碰主人停点（不可逆、对外承诺、产品语义未定）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

function repoRoot() {
  return path.resolve(__dirname, '..', '..');
}

function runNode(root, relArgs, opts) {
  const o = opts || {};
  const r = cp.spawnSync(process.execPath, relArgs, {
    cwd: root,
    encoding: 'utf8',
    timeout: o.timeout || 0,
    windowsHide: true,
    env: Object.assign({}, process.env, o.env || {}),
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    code: r.status == null ? 1 : r.status,
    out: String(r.stdout || '') + String(r.stderr || ''),
  };
}

function gitTracked(root, rel) {
  const r = cp.spawnSync('git', ['cat-file', '-e', 'HEAD:' + rel], {
    cwd: root,
    encoding: 'utf8',
  });
  return r.status === 0;
}

/** run.cjs 里 require 了、磁盘有文件、git 未跟踪 → 登记 + add */
function findRegisteredNotInGit(root) {
  const runSrc = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');
  const re = /require\('\.\/local\/([^']+)'\)/g;
  const out = [];
  let m;
  while ((m = re.exec(runSrc))) {
    const rel = 'regression/local/' + m[1].replace(/\\/g, '/');
    if (rel.indexOf('.cjs') < 0) continue;
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) continue;
    if (!gitTracked(root, rel)) out.push(rel);
  }
  return out.filter(function (p, i, a) { return a.indexOf(p) === i; });
}

function reportUnsealedSuites(rels) {
  return rels.map(rel=>({id:'suite-unsealed:'+rel,ok:false,note:'套件产出方须点名入库，本次保留工作区和暂存面'}));
}

function runSupervisorShipRepair(root) {
  root = root || repoRoot();
  const steps = [];
  const pending = findRegisteredNotInGit(root);
  if (pending.length) return {ok:false,steps:reportUnsealedSuites(pending),pending};
  const wr = runNode(root, ['scripts/tenonrail-suite-count.cjs', '--write'], { timeout: 120000 });
  steps.push({ id: 'suite-count-write', ok: wr.code === 0 });

  const roster = runNode(root, ['scripts/tenonrail-clean-roster-sync.cjs'], { timeout: 600000 });
  if (roster.code !== 0 && roster.code !== 2) {
    steps.push({ id: 'roster-sync', ok: false, note: roster.out.slice(-500) });
  } else {
    steps.push({ id: 'roster-sync', ok: true, note: roster.code === 2 ? '需全量（跳过）' : 'ok' });
  }

  let sealOk = true;
  let sealNote = '无候选，跳过';
  const dry = runNode(root, ['scripts/tenonrail-release-commit.cjs', '--json'], { timeout: 120000 });
  let cand = [];
  try {
    const j = JSON.parse(dry.out);
    cand = j.candidates || [];
  } catch (eDry) { /* */ }
  if (cand.length) {
    sealOk = false;
    sealNote = '缺本轮归属凭据，实际产生端点名入库：'+cand.join('、');
  }
  steps.push({ id: 'seal-commit', ok: sealOk, note: sealNote });

  const ok = steps.every(function (s) { return s.ok !== false; });
  return { ok: ok, steps: steps, pending: pending };
}

module.exports = {
  repoRoot: repoRoot,
  findRegisteredNotInGit: findRegisteredNotInGit,
  runSupervisorShipRepair: runSupervisorShipRepair,
};