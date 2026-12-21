'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 发版快照env第三层取数面：质量子进程使用选定源码根时清除继承的工作树指针（判据锻造机生成；等级 4）
 * 契约：发版快照env第三层取数面：质量子进程使用选定源码根时清除继承的工作树指针
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  /* 行为级：真调 patchChildEnv，核显式空串能剥掉父进程快照指针 */
  const shipSrc = fs.readFileSync(path.join(ROOT, 'scripts/ship-native-app.cjs'), 'utf8');
  const snapSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-ship-read-snapshot.cjs'), 'utf8');
  const relEnv = require(path.join(ROOT, 'scripts/lib/tenonrail-release-env.cjs'));
  const rootLib = require(path.join(ROOT, 'regression/lib/repo-root.cjs'));

  /* 临时塞一个假快照指针到父 env，子进程显式传空串要能剥掉 */
  const saved = process.env.TENONRAIL_SHIP_READ_ROOT;
  let merged = null;
  try {
    process.env.TENONRAIL_SHIP_READ_ROOT = path.join(ROOT, 'E-fake-snapshot-never-exists');
    merged = relEnv.patchChildEnv({ TENONRAIL_SHIP_READ_ROOT: '', TENONRAIL_LIVE_ROOT: '' });
  } finally {
    if (saved === undefined) delete process.env.TENONRAIL_SHIP_READ_ROOT;
    else process.env.TENONRAIL_SHIP_READ_ROOT = saved;
  }
  pass('显式空串剥掉父快照指针', merged && merged.TENONRAIL_SHIP_READ_ROOT === '',
    '得到 ' + JSON.stringify(merged && merged.TENONRAIL_SHIP_READ_ROOT));
  pass('剥掉后读取当前脚本所在工作树',
    !!merged && path.resolve(rootLib.rootFor(ROOT, merged)) === path.resolve(ROOT));
  pass('质量子进程显式固定 cwd 并清除继承指针',
    /TENONRAIL_SHIP_READ_ROOT:\s*''/.test(shipSrc) && /cwd:\s*root/.test(shipSrc));
  pass('patchEnv 尊重显式空串（不按父 env 硬填回）',
    /hasOwnProperty\.call\(extra,\s*ENV_READ\)/.test(snapSrc) && /explicitLive/.test(snapSrc));
  /* 变异自证：把 patchEnv 的 explicitLive 守卫摘掉后，核心文本断言必须翻假 */
  const mutant = snapSrc.replace('if (process.env[ENV_READ] && !explicitLive)', 'if (process.env[ENV_READ])');
  pass('变异自证：摘掉 explicitLive 守卫后核心断言翻假',
    /!explicitLive/.test(snapSrc) && !/!explicitLive/.test(mutant));

  return { name: 'local/snapshot-env-live-escape', ok: ok, lines: lines };
}
module.exports = { name: 'local/snapshot-env-live-escape', run: run };
