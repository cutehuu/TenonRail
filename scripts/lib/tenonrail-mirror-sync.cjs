#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 镜像写时同步（2026-11-26，主人令"做"）
 *
 * 正路（见 docs/03-参考-鲁班锁-镜像写时同步的利弊论证-2026-11-26.md）：
 *   只在「content 真变了（镜像不绿）」时、在落刀施工步重建一次；
 *   check 绿就跳过（幂等快路径）；走 tenonrail-page-build --write（自带归档+回滚+enterBuild 互斥）；
 *   不入 pre-commit 提交闸；每次决策留痕到 work-log。
 *
 * 用口：
 *   node scripts/lib/tenonrail-mirror-sync.cjs --check        只读：要不要同步
 *   node scripts/lib/tenonrail-mirror-sync.cjs --sync         条件同步（绿则跳过）
 *   node scripts/lib/tenonrail-mirror-sync.cjs --self-check
 *   lib.syncIfNeeded(root, opts) → {ok, action:skip|build|fail, why, ms, detail}
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const mirror = require('../tenonrail-mirror-check.cjs');
const books = require('./tenonrail-machine-books.cjs');
const ROOT = path.resolve(__dirname, '..', '..');

/** 纯决策（2026-11-29 根治3：拆掉静默跳过）：
 *  镜像绿→skip（真幂等）；镜像红且没失败过→build；
 *  镜像红且同指纹失败过→stuck（防抖但仍要喊，不再伪装成 skip/ok）；force 优先。
 *  旧版把 stuck 也返回 skip + ok:true，上游以为没事——前后两张皮静默存活的帮凶。 */
function decide(mirrorOk, sameIdFailedBefore, forced) {
  if (forced) return 'build';
  if (mirrorOk) return 'skip';
  if (sameIdFailedBefore) return 'stuck';
  return 'build';
}

/** 当前 lock 的 build_id（作幂等键）。 */
function buildId(root) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(root || ROOT, 'regression/domains/page-build.json'), 'utf8'));
    return String(d.build_id || '');
  } catch (e) { return ''; }
}

/** 上次同一 build_id 是否已经尝试失败过（防反复重建）。 */
function failedBefore(id, root) {
  if (!id) return false;
  const rows = books.read({ sub: 'work-log' }) || [];
  return rows.some(function (r) {
    const raw = r.raw || r;
    return raw.mirrorSync === true && raw.mirrorBuildId === id && raw.mirrorAction === 'fail';
  });
}

function logDecision(action, id, ms, detail, root) {
  try {
    books.append('work-log', {
      at: new Date().toISOString(), event: 'mirror-sync', kind: '记录', auto: true,
      what: '镜像写时同步：' + action, why: detail || '', machine: 'knife-line',
      mirrorSync: true, mirrorAction: action, mirrorBuildId: id, mirrorMs: ms || 0,
    });
  } catch (e) { /* 记账失败不挡同步 */ }
}

function syncIfNeeded(rootDir, opts) {
  const root = rootDir || ROOT;
  const o = opts || {};
  const t0 = Date.now();
  const check = mirror.check(root);
  const id = buildId(root);
  const action = decide(check.ok === true, failedBefore(id, root), o.force === true);
  if (action === 'skip') {
    const why = '镜像已绿，跳过（毫秒级 check）';
    if (o.log !== false) logDecision('skip', id, Date.now() - t0, why, root);
    return { ok: true, action: 'skip', why: why, mirrorOk: true, ms: Date.now() - t0 };
  }
  /* 镜像红但同指纹已失败过：防抖不重建，但必须诚实地喊出来——
     ok:false + mirrorOk:false + action:stuck，让落刀/CI/人看得见"镜像没同步"。 */
  if (action === 'stuck') {
    const why = '镜像不绿，且同一 build_id 上次重建失败过，防抖跳过——先修根因再 force 重建';
    if (o.log !== false) logDecision('stuck', id, Date.now() - t0, why, root);
    return { ok: false, action: 'stuck', why: why, mirrorOk: false, ms: Date.now() - t0 };
  }
  if (o.dryRun) return { ok: true, action: 'build', why: 'dry-run：本应重建', ms: 0 };
  /* 真重建：CLI 走完整 enterBuild 互斥 + archivePage/restore 回滚。 */
  let r;
  try {
    r = cp.spawnSync(process.execPath, ['scripts/tenonrail-page-build.cjs', '--write'], {
      cwd: root, encoding: 'utf8', timeout: o.timeout || 300000, maxBuffer: 32 * 1024 * 1024,
    });
  } catch (e) {
    const why = '重建起不来：' + ((e && e.message) || e);
    if (o.log !== false) logDecision('fail', id, Date.now() - t0, why, root);
    return { ok: false, action: 'fail', why: why, ms: Date.now() - t0 };
  }
  const ms = Date.now() - t0;
  const out = String((r && r.stdout) || '') + String((r && r.stderr) || '');
  if (!r || r.status !== 0) {
    const why = '重建失败：' + out.slice(-300);
    if (o.log !== false) logDecision('fail', id, ms, why, root);
    return { ok: false, action: 'fail', why: why, ms: ms, stdout: out.slice(-500) };
  }
  const after = mirror.check(root);
  if (after.ok !== true) {
    const why = '重建后镜像仍不绿（异常，已由 page-build verify 兜底）';
    if (o.log !== false) logDecision('fail', id, ms, why, root);
    return { ok: false, action: 'fail', why: why, ms: ms };
  }
  if (o.log !== false) logDecision('build', buildId(root), ms, 'content 变更后重建，镜像已绿', root);
  return { ok: true, action: 'build', why: '已重建，镜像绿', ms: ms };
}

function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  add('镜像绿就跳过（幂等快路径）', decide(true, false, false) === 'skip');
  add('镜像红且没失败过就重建', decide(false, false, false) === 'build');
  add('同指纹失败过→stuck（不再静默 skip）', decide(false, true, false) === 'stuck');
  add('stuck 与 skip 严格区分（红≠绿）', decide(false, true, false) !== decide(true, false, false));
  add('显式 force 优先', decide(true, true, true) === 'build');
  add('当前镜像真绿（跑前基线）', mirror.check(ROOT).ok === true);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { ROOT: ROOT, decide: decide, buildId: buildId, failedBefore: failedBefore,
  syncIfNeeded: syncIfNeeded, selfCheck: selfCheck };

if (require.main === module) {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  const opts = { dryRun: a.indexOf('--check') >= 0, force: a.indexOf('--force') >= 0 };
  const r = syncIfNeeded(ROOT, opts);
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
