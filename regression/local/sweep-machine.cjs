#!/usr/bin/env node
'use strict';
/* tenonrail:suite-machine seed=2026-11-19T19:23:25.769Z */
/**
 * sweep-machine —— 清扫机：本任脏件才清，活稿与产品树保活，十三宿主自挂
 *
 * 来历：清扫机：任务结束只清本任脏件，不碰活稿与反证，宿主 CLI 自挂（含 kickoff-cut）
 *
 * 填法（机器只给形状，判据内容必须对着现网读）：
 *   · 每条 pass 都要能在现网找到它锁的字面：路径:行号 + 反引号原文
 *   · 至少两条反锁：!/…/.test(源码)，防「把判据改松」这类回潮
 *   · 读不到盘就判红
 * 收尾：node scripts/tenonrail-suite-machine.cjs --check sweep-machine
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();

function read(rel) {
  const p = path.join(ROOT, String(rel).replace(/\\/g, path.sep));
  try { return fs.readFileSync(p, 'utf8'); } catch (e) { return ''; }
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const lib = read('scripts/lib/tenonrail-sweep.cjs');
  const recyc = read('scripts/lib/tenonrail-sweep-recycle.cjs');
  const hook = read('scripts/lib/tenonrail-sweep-hook.cjs');
  const cli = read('scripts/tenonrail-sweep-machine.cjs');
  const orch = read('scripts/tenonrail-line-orchestrator.cjs');
  const registered=JSON.parse(read('regression/manifests/tenonrail-tools.json')).tools;
  const api=require('../../scripts/lib/tenonrail-sweep.cjs');
  const sc = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-sweep-machine.cjs'), '--self-check'], {
    cwd: ROOT, encoding: 'utf8', timeout: 60000, windowsHide: true
  });

  pass('清扫入口在工具册且运行库可调用',cli.includes('--self-check') &&
    Object.hasOwn(registered,'scripts/tenonrail-sweep-machine.cjs') &&
    typeof api.begin==='function' && typeof api.end==='function');
  /* 2026-11-26：清扫只在入库机退出挂，编排层既不带 attach 也不 spawn（旧口径要求 attach('orch') 已废）。 */
  pass('编排层不 spawn 也不挂清扫机', !/tenonrail-sweep-machine/.test(orch) && !/\.attach\('orch'\)/.test(orch));
  pass('挂钩不得抛给宿主', !/throw /.test(hook) && /try \{/.test(hook) && /TENONRAIL_SWEEP_OFF/.test(hook));
  pass('保活产品树与在途与活草稿', /content\|api\|includes\|mobile/.test(lib) && /docs\/02-在途-/.test(lib) && /docs\/wip\/_drafts\/x\.md/.test(lib) && /counterproof/.test(lib));
  /* 2026-11-24 夜（主人令「从根上让漏登记不可能」）：宿主表**不再手写**——`tenonrail-sweep-hosts.cjs
     --write` 扫 attach 点生成 `regression/manifests/sweep-hosts.json`；`tenonrail-sweep.HOSTS` 读这份派生件。
     这条判「派生件新鲜」：表与 attach 点不一致就红，修法只有一条 `--write`（机械动作，不需要判断）。
     旧的手写表＋逐名对齐已随之消失（漏登记没有可漏的第二个写处）。 */
  (function () {
    const cp2 = require('child_process');
    const chk = cp2.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-sweep-hosts.cjs'), '--check'], {
      cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    });
    pass('宿主表由 attach 点派生且新鲜（漏登记不可能；不新鲜＝红，修法一条 --write）',
      chk.status === 0,
      String(chk.stderr || '').split(/\r?\n/).filter(Boolean).slice(0, 3).join('；'));
    const manifest = require(path.join(ROOT, 'regression/manifests/sweep-hosts.json'));
    const listed = Object.keys((manifest && manifest.hosts) || {});
    /* 2026-11-26：派生表只该有入库机两个宿主，不许编排器宿主（orch）混进来。 */
    pass('派生表只覆盖入库机宿主（实际 ' + listed.length + ' 个）',
      listed.length === 2 && listed.indexOf('seal-machine') >= 0 && listed.indexOf('seal-commit') >= 0
      && listed.indexOf('orch') < 0);
  })();
  pass('探路口令不折照且宿主退出 light', /function isProbeArgv/.test(hook) && /o\.light/.test(recyc) && /tenonrail-tmp-janitor/.test(lib) && /resolveEndPid/.test(lib) && /skipped: 'light'/.test(lib) && /s\.error/.test(lib) && /--check/.test(hook) && /--text/.test(hook) && /SIGINT/.test(hook) && /opendirSync/.test(recyc) && /待核文件/.test(lib) && /function pidReused/.test(lib) && /minAgeMs/.test(recyc));
  pass('运行时仅两个入库宿主挂清扫，不在编排层另起入口',
    Object.keys(api.HOSTS).sort().join(',')==='seal-commit,seal-machine' &&
    !orch.includes('tenonrail-sweep-machine.cjs') && !/require\(\s*['"][^'"]*\/tenonrail-sweep-hook\.cjs['"]/.test(orch)
    && Object.keys(api.HOSTS).every(host=>read('scripts/tenonrail-'+host+'.cjs')
      .includes("require('./lib/tenonrail-sweep-hook.cjs').attach('"+host+"')")));
  /* 2026-11-24 防红类在册（sweep-host-table-drift）：漏表两头堵——逐名对齐判红 + attach() 运行时
     对未登记宿主跳过并留痕。这条钉住类不蒸发、结构消除理由不空。 */
  pass('防红类在册 sweep-host-table-drift（attach 校验＋逐名对齐，结构性消除）', (function () {
    let cls = {};
    try { cls = require(path.join(ROOT, 'regression/manifests/red-prevention-classes.json')).classes || {}; } catch (eC) { cls = {}; }
    const c = cls['sweep-host-table-drift'] || {};
    return c.level === 'eliminated-structural'
      && String((c.prevent || {}).noMutatorWhy || '').length >= 10
      && /未登记宿主，跳过清扫/.test(hook);
  })());
  const scOk = sc.status === 0 && /\[自检\] 全绿/.test(sc.stdout || '');
  if (!scOk) {
    /* 2026-11-20：clean-smoke 在 525 套件压力下此格红过一次，主树单跑绿。
       不涂绿、不调阈值，只把失败自检的 [FAIL] 行印进报告——下次红直接点名是哪一项。 */
    String(sc.stdout || '').split(/\r?\n/).filter(function (l) { return /\[FAIL\]/.test(l); })
      .slice(0, 8).forEach(function (l) { lines.push('  [EVID] sweep selfcheck ' + l.trim()); });
    if (sc.error) lines.push('  [EVID] sweep selfcheck 进程异常 ' + String(sc.error.message || sc.error).slice(0, 160));
  }
  pass('--self-check 全绿', scOk);
  const recycle = require(path.join(ROOT, 'scripts/lib/tenonrail-sweep-recycle.cjs'));
  const worktree = String.raw`<OTHER_HOME>\.cache\tmp\tenonrail-worktree`;
  const temp = worktree + String.raw`\docs\wip\_fixture.md`;
  const stable = worktree + String.raw`\AGENTS.md`;
  const userFile = String.raw`C:\Users\Owner\Desktop\audio.ogg`;
  const original = Buffer.from('\u0000' + temp + '\u0000', 'utf16le');
  const deps = { root: worktree, isJunk: rel => rel === 'docs/wip/_fixture.md' };
  pass('回收站只按原路径选本任脏件，保留缓存目录中的活工作树和个人文件',
    !/Clear-RecycleBin/.test(recyc) && recycle.parseOrigFromI(original) === temp
    && recycle.isRecycleJunkOrig(temp, deps) && !recycle.isRecycleJunkOrig(stable, deps)
    && !recycle.isRecycleJunkOrig(userFile, deps));
  pass('侧车白名单含各软件缓存且活 TEMP 不 rd', /function cacheCatalog/.test(recyc) && /function drainMixedTemp/.test(recyc) && /com\.qodercn\.app\.stable/.test(recyc) && /Doubao/.test(recyc) && /活 TEMP 禁止整目录 rd/.test(recyc) && /isKickable/.test(recyc));
  pass('回收站不把桌面音频当脏件', /hero_0059_2\.ogg/.test(lib) && /睡前故事不是脏件/.test(lib));
  pass('L2 反锁：不得用 rmSync 删草稿目录（会把活稿一起清掉）', !/rmSync\([^)]*_drafts/.test(lib));
  pass('L2 反锁：Ctrl+C 退出码不得被改成 0（吞掉中断）', !/process\.exit\(0\)/.test(hook));

  /* ── 残渣两层（2026-11-20c）─────────────────────────────────
     第 1 层按形态（tmp／_tmp-／⚠／待核夹），第 2 层按产出者（RESIDUE 表，逐条点名谁产的）。
     扩口径的前提是「活状态一件都不许清」，所以正反两面一起钉；
     再加一条「新族只报不清」——名字像残渣不等于残渣，清错一件活的比留十件脏的贵。 */
  const sweepLib = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-sweep.cjs'));
  pass('残渣表带产出者与理由（逐条点名，不是通配）',
    Array.isArray(sweepLib.RESIDUE) && sweepLib.RESIDUE.length >= 4
    && sweepLib.RESIDUE.every(function (r) { return r.re instanceof RegExp && !!r.by && !!r.why; })
    && typeof sweepLib.residueOf === 'function' && typeof sweepLib.residueSuspects === 'function');
  pass('残渣：三族该清（套件 pid 稿／凭据夹具／bridge 自测）',
    sweepLib.isJunk('docs/wip/_receipt-suite-1.md') && sweepLib.isJunk('docs/wip/_stamp-suite-1.md')
    && sweepLib.isJunk('docs/wip/_receipt-test-19644.md') && sweepLib.isJunk('docs/wip/_bridge-surface-selftest.js'));
  pass('L2 反锁：活状态／账本／正式快照一律不清（扩口径的刹车）',
    !sweepLib.isJunk('docs/wip/_队列.json') && !sweepLib.isJunk('docs/wip/_托管.lock')
    && !sweepLib.isJunk('docs/wip/_机器收工账.jsonl') && !sweepLib.isJunk('docs/wip/_进化机事件账.jsonl')
    && !sweepLib.isJunk('docs/wip/bridge-surface-675.json') && !sweepLib.isJunk('docs/wip/_22-plan-freeze.lock')
    && !sweepLib.isJunk('docs/wip/_domain-switch.log'));
  pass('L2 反锁：残渣表不得退化成 docs/wip 通配（会把活件一起清）',
    !/if \(\/\^docs\\\/wip\\\/_\/\*\.test\(n\)\)/.test(lib) && /const RESIDUE = \[/.test(lib));
  pass('可疑新族只报不清（status 带 suspects，CLI 印「可疑新族」）',
    /suspects: residueSuspects\(root\)/.test(lib) && /可疑新族/.test(cli));
  /* 2026-11-20：G8 探路秒退被 exit 钩子的 git 卡到超时（发版 qa_local 真红）。
     锁两件事：探路调用带 TENONRAIL_SWEEP_OFF；钩子认这个旗标就整体跳过。 */
  const pgSem = read('regression/local/plan-gate-semantics.cjs');
  pass('探路 spawn 关清扫钩子（G8 秒退不被 exit 钩子拖超时）',
    /PROBE_ENV/.test(pgSem) && /TENONRAIL_SWEEP_OFF: '1'/.test(pgSem)
    && /Object\.assign\(\{\}, PROBE_ENV, \{ TENONRAIL_EVOLVE_RERUN/.test(pgSem));
  pass('钩子认 TENONRAIL_SWEEP_OFF=1 直接不挂', /TENONRAIL_SWEEP_OFF/.test(hook));
  /* 2026-11-20：套件机 --next 输出完 39 行后 45 秒不退出（exit 钩子跑 git 拖住），
     加 TENONRAIL_SWEEP_OFF=1 立刻 exit 1。只读命令一律不该挂清扫机。 */
  const hookLib = require('../../scripts/lib/tenonrail-sweep-hook.cjs');
  const probes = ['--next', '--who', '--doc-check', '--ledger', '--triage', '--decide',
    '--self-check', '--status', '--check', '--draft'];
  pass('只读命令都在探测表里（--next/--who/--doc-check/--ledger/--triage/--decide 不挂清扫机）',
    probes.every(function (f) { return hookLib.isProbeArgv([f]) === true; }));
  pass('写命令不在探测表里（--seed/--repair/--apply 仍要挂，脏件要扫）',
    ['--seed', '--repair', '--apply'].every(function (f) { return hookLib.isProbeArgv([f]) === false; }));
  /* 2026-11-25：--renew 双态干跑被误判成写命令，退出清扫 10s（vs 0.38s），
     逼出 repair 的 fast 模式绕开——判据钉住双态判定，防回退。 */
  pass('--renew 双态：干跑不挂清扫，带 --write 仍挂',
    hookLib.isProbeArgv(['--renew', 'docs/x.md']) === true
    && hookLib.isProbeArgv(['--renew', 'docs/x.md', '--write']) === false);
  /* 2026-11-25（接口接缝体检）：入库机只读口令按宿主识别，不能全局加——
     写稿机 --plan 是写命令，全局加会让它产出的脏件没人清。 */
  pass('入库机只读口令按宿主识别（--plan/--scan/--guide 不挂清扫）',
    ['--plan', '--scan', '--guide'].every(function (f) {
      return hookLib.isProbeArgv([f], 'seal-machine') === true
        && hookLib.isProbeArgv([f], 'seal-commit') === true;
    }));
  pass('L2 反锁：写稿机 --plan 仍挂清扫；组合 --apply --plan 不算只读',
    hookLib.isProbeArgv(['--plan'], 'draft') === false
    && hookLib.isProbeArgv(['--apply', '--plan'], 'seal-machine') === false);
  const wmSem = read('regression/local/writing-machine.cjs');
  pass('写稿机探路 spawn 也关清扫钩子（--deliver 缺稿秒退不被拖超时）',
    /const PROBE_ENV = Object\.assign\([\s\S]{0,160}TENONRAIL_SWEEP_OFF: '1'/.test(wmSem)
    && /function draftCli\(args\)[\s\S]{0,350}\[CLI, \.\.\.args\][\s\S]{0,120}env: \{ \.\.\.PROBE_ENV/.test(wmSem)
    && /draftCli\(\['--deliver'\]\)\.status === 2/.test(wmSem));

  const recycLib = require('../../scripts/lib/tenonrail-sweep-recycle.cjs');
  pass('回收站：仓落在缓存 TEMP 下不误杀 AGENTS', !recycLib.isRecycleJunkOrig('<LOCAL_ENV_HOME>/.cache/tmp/repo/AGENTS.md', {
    root: '<LOCAL_ENV_HOME>/.cache/tmp/repo', isJunk: function () { return false; }, isAlwaysEphemeral: function () { return false; },
  }));
  pass('反锁：缓存 TEMP 下的仓内 tmp 件仍判脏', recycLib.isRecycleJunkOrig('<LOCAL_ENV_HOME>/.cache/tmp/repo/.workbuddy/tmp/a.cjs', {
    root: '<LOCAL_ENV_HOME>/.cache/tmp/repo', isJunk: function () { return false; }, isAlwaysEphemeral: function () { return false; },
  }));

  /* 2026-11-26 主人令：清扫器只在入库机退出时挂；其余机器运行中一律不带。
     派生宿主表 sweep-hosts.json 现只认 seal-machine/seal-commit；这里真核表内容＋反向核无残留 attach。 */
  const sweepHosts = require(path.join(ROOT, 'regression/manifests/sweep-hosts.json'));
  const hostKeys = Object.keys((sweepHosts && sweepHosts.hosts) || {}).sort();
  pass('宿主表只留入库机两个', hostKeys.length === 2 && hostKeys[0] === 'seal-commit' && hostKeys[1] === 'seal-machine');
  const sealHosts = [
    ['seal-commit', 'scripts/tenonrail-seal-commit.cjs'],
    ['seal-machine', 'scripts/tenonrail-seal-machine.cjs']
  ];
  sealHosts.forEach(function (h) {
    const src = read(h[1]);
    pass('入库宿主 ' + h[0] + ' 自挂', src.indexOf(".attach('" + h[0] + "')") >= 0 && /require\.main\s*===\s*module/.test(src));
  });
  /* 反锁：其余 CLI 不许再挂清扫钩（运行中带清扫 = 秒级拖成分钟级）。 */
  const noSweep = ['tenonrail-draft-machine.cjs','tenonrail-kickoff-cut.cjs','tenonrail-daily-debug.cjs','tenonrail-plan-cut.cjs',
    'tenonrail-knife-line.cjs','tenonrail-evolution-machine.cjs','tenonrail-line-orchestrator.cjs','deploy-orchestrator.cjs'];
  pass('非入库机器不挂清扫（反锁）', noSweep.every(function (f) {
    return read('scripts/' + f).indexOf("tenonrail-sweep-hook.cjs').attach(") < 0;
  }));

  return { ok: ok, lines: lines, name: 'local/sweep-machine' };
}

module.exports = { name: 'local/sweep-machine', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
