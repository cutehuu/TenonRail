'use strict';

/**
 * 发版闸强制重跑：发版链那条「全量 local」必须带 TENONRAIL_EVOLVE_RERUN=1。
 *
 * 防：!/preGate\('virus-clock'/,（其它 gate 不许被加 opts）
 * 防：!/deploy-/（本锁不认 deploy 脚本里的任何豁免）
 * 防：!/process\.env\.TENONRAIL_EVOLVE_RERUN = /（不许在 preGate 里自拼 env）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const SHIP = 'scripts/ship-native-app.cjs';
const RUN = 'regression/run.cjs';

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const ship = read(SHIP);
  const runc = read('regression/run.cjs');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* 逻辑链必改字面（与方案逐字）：
     function preGate(label, cmd, args, opts) / runSoft(cmd, args, opts) / env: buildEnv(opts && opts.env),
     preGate('regression-local', 'node', ['regression/run.cjs', 'local'], { env: { TENONRAIL_EVOLVE_RERUN: '1' } });
     process.env / regression/run.cjs / run.cjs / deploy-* */

  pass('L1 preGate 接 opts 并透传给 runSoft',
    /function preGate\(label, cmd, args, opts\)/.test(ship) && /runSoft\(cmd, args, opts\)/.test(ship));
  pass('L1 runSoft 仍把 opts.env 交给 buildEnv', /env: buildEnv\(opts && opts\.env\),/.test(ship));
  pass('L1 全量 local 那道门带 TENONRAIL_EVOLVE_RERUN',
    /TENONRAIL_EVOLVE_RERUN: '1'/.test(ship));
  /* 2026-11-25（主人令：发版就是 ship 链）：apk_build 的回归与 qa_local 同入口同轨——
     `tenonrail-ci-clean-smoke --tree=. --only-rail=ship`，只装 ship 轨（约 546 把），不再整跑 742。
     增量由 clean 的重跑集决定；机器/卫生轨归日常 clean 与提交门，不在这里记账。 */
  pass('L1 apk_build 走 ship 轨入口（与 qa_local 同源，不整跑 742）',
    /tenonrail-ci-clean-smoke\.cjs', '--tree=\.', '--only-rail=ship'/.test(ship)
    && /TENONRAIL_CLEAN_GIT_ROOT/.test(ship) && /TENONRAIL_CLEAN_SNAP_HEAD/.test(ship));
  pass('L2 禁 apk_build 退回整包 regression/run.cjs local（会跑 machine/hygiene 轨）',
    !/'regression\/run\.cjs', 'local'\]/.test(ship));
  pass('L1 其它三条 gate 逐字未变',
    /preGate\('syntax', 'node', \['scripts\/assert-syntax-changed\.cjs'\]\);/.test(ship)
    && /preGate\('virus-clock', 'node', \['scripts\/tenonrail-virus-clock\.cjs'\]\);/.test(ship)
    && /preGate\('door1', 'node', \['scripts\/tenonrail-ship-door1\.cjs'\]\);/.test(ship));
  pass('L1 没有在 preGate 里自拼 process.env', !/process\.env\.TENONRAIL_EVOLVE_RERUN = /.test(ship));
  pass('L2 旧形（不带 env 的全量 gate）不许回来', ship.length > 500 && !/preGate\('regression-local', 'node', \['regression\/run\.cjs', 'local'\]\);/.test(ship));
  pass('L2 旧形（preGate 两参调 runSoft）不许回来', ship.length > 500 && !/runSoft\(cmd, args\);/.test(ship));
  const SELF_REQ = "'./local/ship-rerun-local.cjs'";
  pass('L1 本锁已注册进 run.cjs', runc.indexOf(SELF_REQ) >= 0);

  /* 所有跑全量 local 的调用点都必须带 env（命中数 = 带 env 数）。
     2026-11-25：船坞那道门已改走 clean 的 ship 轨入口，本文件里不再有 `run.cjs local`；
     调用点降为 0 时这条不再有意义，改由上面「L2 禁 退回整包」钉住不许回来。 */
  const calls = ship.match(/regression\/run\.cjs', 'local'\]/g) || [];
  const withEnv = ship.match(/regression\/run\.cjs', 'local'\], \{ env: \{ TENONRAIL_EVOLVE_RERUN: '1' \} \}\)/g) || [];
  pass('L1 发版链里 run.cjs local 调用点数 = 带 env 数（0 也合法：已改走 clean ship 轨入口）',
    calls.length === withEnv.length);
  const skipLib = read('scripts/lib/tenonrail-evolve-skip.cjs');
  const orc = read('scripts/deploy-orchestrator.cjs');
  pass('L1 编排器 runCommand(cmd, args, ctx, opts) 接 opts', /function runCommand\(cmd, args, ctx, opts\)/.test(orc));
  pass('L1 OTA 编排的 qa_local 也带 TENONRAIL_EVOLVE_RERUN',
    /'regression-local',[\s\S]{0,200}TENONRAIL_EVOLVE_RERUN: '1'/.test(orc)
    && /const childEnv\s*=\s*releaseEnv\.patchChildEnv\(\(opts && opts\.env\) \|\| \{\}\)/.test(orc)
    && /env: \{ \.\.\.childEnv,\s*\.\.\.require\('\.\/lib\/tenonrail-deploy-entry-guard\.cjs'\)\.artifactEnv\(args\[0\], workRoot, ctx\.stateOpts\?\.runId,\s*false,\s*args\.slice\(1\),\s*childEnv\)/.test(orc)
    && require('../../scripts/lib/tenonrail-release-env.cjs').patchChildEnv({TENONRAIL_EVOLVE_RERUN:'1'}).TENONRAIL_EVOLVE_RERUN === '1');
  const shipReuse = /--reuse-clean/.test(ship) && /skipRegression/.test(ship)
    && /preGate\('syntax'/.test(ship) && /if \(!skipRegression\)/.test(ship);
  pass('L1 --reuse-clean 只跳 regression-local，四道前置闸仍跑', shipReuse);
  /* 2026-11-23 防红：`--reuse-clean` 必须看两份账（日常＋快照）。只看日常账时，
     隔离发版明明快照账刚全绿也会判"不新鲜"⇒ 又跑 662 套件、还撞上快照里跑不了的套件
     （实测 apk_build 白烧 22 分钟）。 */
  pass('L1 --reuse-clean 认快照账（日常账过期也放行）', (function () {
    const ready = read('scripts/tenonrail-ship-ready.cjs');
    return /ci-clean-smoke\.snapshot\.json/.test(ready) && /function cleanOnly\(\)/.test(ready);
  })());
  pass('L1 进化缓存本体未被本刀改（只在发版链禁用）',
    /TENONRAIL_EVOLVE_RERUN/.test(ship) && /process\.env\.TENONRAIL_EVOLVE_RERUN === '1'/.test(skipLib)
    && /function shouldSkip\(/.test(skipLib));
  /* 2026-11-25（今晚连停 5 轮的真根）：`--reuse-clean` 的判据在 cleanOnly()，它靠
     `TENONRAIL_SHIP_READ_HEAD` 认出「本轮快照 head」；而编排器非隔离模式启动时把这变量删了 ⇒
     snapHead 永远为空 ⇒ fresh=false ⇒ apk_build 每轮白跑整包（682 local＋60 locks≈12 分钟），
     而且整跑不受三轨约束：machine／hygiene 红也把 apk_build 打红（§⑤e 只让 ship 轨红挡发版）。
     钉住：apk_build 那一步必须把本轮 shipReadHead 作为 TENONRAIL_SHIP_READ_HEAD 传回子进程。 */
  pass('L1 apk_build 把本轮 shipReadHead 传回（否则整包白跑＋机器账红挡发版）',
    /shipReadHead/.test(orc) && /TENONRAIL_SHIP_READ_HEAD: apkHead/.test(orc));
  pass('L2 禁 apk_build 退回不带 env 的裸调用（那样 reuse-clean 又失效）',
    !/\['scripts\/ship-native-app\.cjs', '--apk', '--reuse-clean'\], ctx, \{ stallKillMs: 15 \* 60 \* 1000 \}\)/.test(orc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/ship-rerun-local', run: run };
