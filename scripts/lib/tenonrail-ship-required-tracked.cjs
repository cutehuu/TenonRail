#!/usr/bin/env node
'use strict';
/**
 * 发版零件必须已入库（2026-11-21）
 *
 * 病：全量体检走 git worktree --detach HEAD，未跟踪的 scripts 在快照树里不存在，
 *     F53/F55/F56、ship-snapshot、防红 guards 的 existsSync 整包假红，空转 7–9 分钟。
 * 法：建快照 / 开链之前用 git cat-file 核零件是否在该 SHA；缺则先入库，不准退回主树体检。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

/** 发版窗 existsSync 会点到的机器零件（缺一件 = 快照假红） */
const REQUIRED = [
  'scripts/tenonrail-island-build.cjs',
  'scripts/lib/tenonrail-post-cut-islands.cjs',
  'scripts/tenonrail-seal-commit.cjs',
  'scripts/lib/tenonrail-ship-snapshot.cjs',
  'scripts/lib/tenonrail-ship-read-snapshot.cjs',
  'scripts/tenonrail-part-catalog.cjs',
  'scripts/lib/tenonrail-part-catalog.cjs',
  'scripts/lib/tenonrail-red-repair-prevent.cjs',
  'scripts/tenonrail-red-summon-hook.cjs',
  'scripts/lib/tenonrail-ship-required-tracked.cjs',
  // 公开版安装只分发稳定规则，修复运行账在本地形成。原仓仍逐件核对其能力账。
  path.basename(__filename)==='tenonrail-ship-required-tracked.cjs'
    ? 'regression/lib/red-prevention-baseline.cjs'
    : 'regression/manifests/red-repair-capability.json',
];

function runGit(root, args) {
  return cp.spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 2 * 1024 * 1024,
  });
}

function headSha(root) {
  return String(runGit(root, ['rev-parse', 'HEAD']).stdout || '').trim();
}

function inTree(root, sha, rel) {
  const r = runGit(root, ['cat-file', '-e', sha + ':' + rel.replace(/\\/g, '/')]);
  return r.status === 0;
}

function onDisk(root, rel) {
  try {
    return fs.existsSync(path.join(root, rel.split('/').join(path.sep)));
  } catch (e) {
    return false;
  }
}

/**
 * @param {string} [root]
 * @param {string} [sha]
 * @returns {{ ok: boolean, sha: string, missing: {rel:string, kind:string}[], untracked: string[], absent: string[] }}
 */
function check(root, sha) {
  const live = path.resolve(root || ROOT);
  const at = String(sha || '').trim() || headSha(live);
  const missing = [];
  REQUIRED.forEach(function (rel) {
    if (at && inTree(live, at, rel)) return;
    missing.push({ rel: rel, kind: onDisk(live, rel) ? 'untracked' : 'absent' });
  });
  return {
    ok: missing.length === 0,
    sha: at,
    missing: missing,
    untracked: missing.filter(function (m) { return m.kind === 'untracked'; }).map(function (m) { return m.rel; }),
    absent: missing.filter(function (m) { return m.kind === 'absent'; }).map(function (m) { return m.rel; }),
  };
}

function summary(c) {
  const x = c || check();
  if (x.ok) return '齐';
  const bits = [];
  if (x.untracked.length) bits.push('未跟踪 ' + x.untracked.join('、'));
  if (x.absent.length) bits.push('盘上没有 ' + x.absent.join('、'));
  return bits.join('；') || '缺零件';
}

/**
 * 把盘上有、SHA 里没有的零件入库。盘上没有的不能造。
 * @returns {{ ok: boolean, sha?: string, why?: string, committed?: string[] }}
 */
function heal(opts) {
  const o = opts || {};
  const live = path.resolve(o.root || ROOT);
  const c = check(live, o.sha);
  if (c.ok) return { ok: true, skipped: true, sha: c.sha, why: '已齐' };
  if (c.absent.length) {
    return { ok: false, why: '盘上没有，无法入库：' + c.absent.join('、'), absent: c.absent };
  }
  const files = c.untracked;
  if (!files.length) return { ok: false, why: summary(c) };
  const commit = require('./tenonrail-machine-commit.cjs').commitMachineEdit({
    files: files,
    message: o.message || 'machine: 发版零件入库（防快照假红）',
    allowDuringShip: o.allowDuringShip !== false,
  });
  if (!commit.ok) {
    return { ok: false, why: commit.why || commit.out || '入库失败', committed: files };
  }
  const after = check(live);
  return {
    ok: after.ok,
    sha: commit.sha || after.sha,
    committed: files,
    why: after.ok ? '' : summary(after),
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(n, c) {
    lines.push((c ? '[OK] ' : '[FAIL] ') + n);
    if (!c) ok = false;
  }
  pass('零件清单≥8', REQUIRED.length >= 8);
  pass('含 F53 建岛器', REQUIRED.indexOf('scripts/tenonrail-island-build.cjs') >= 0);
  pass('含 F55 快照闸', REQUIRED.indexOf('scripts/lib/tenonrail-ship-snapshot.cjs') >= 0);
  pass('含 F56 总册', REQUIRED.indexOf('scripts/tenonrail-part-catalog.cjs') >= 0);
  pass('含只读快照库', REQUIRED.indexOf('scripts/lib/tenonrail-ship-read-snapshot.cjs') >= 0);
  pass('含防红拓展库', REQUIRED.indexOf('scripts/lib/tenonrail-red-repair-prevent.cjs') >= 0);
  const c = check(ROOT);
  pass('check 返回 missing 数组', Array.isArray(c.missing) && typeof c.ok === 'boolean');
  pass('summary 非空', !!summary(c));
  return { ok: ok, lines: lines };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (l) { console.log(l); });
    return r.ok ? 0 : 1;
  }
  const c = check(ROOT);
  console.log('[发版零件] ' + (c.ok ? '已入库' : '未齐') + ' @' + String(c.sha).slice(0, 12) + ' ' + summary(c));
  if (argv.indexOf('--heal') >= 0 && !c.ok) {
    const h = heal({ allowDuringShip: true });
    console.log('[发版零件] heal ' + (h.ok ? '绿' : '红') + (h.sha ? ' ' + h.sha : '') + (h.why ? ' ' + h.why : ''));
    return h.ok ? 0 : 1;
  }
  return c.ok ? 0 : 1;
}

module.exports = {
  REQUIRED: REQUIRED,
  check: check,
  heal: heal,
  summary: summary,
  selfCheck: selfCheck,
};

if (require.main === module) process.exit(main());
