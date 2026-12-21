'use strict';
/* 防：!/if\s*\(wantApk\)\s*\{[\s\S]{0,240}quality-scan/；防：!/preGate\('virus-clock'[^\n]*\)\s*preGate\('door1'/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function verifyFrozenSource(root) {
  const fs = require('node:fs'), path = require('node:path');
  const cp = require('node:child_process'), assert = require('node:assert/strict');
  const { sourceQualityGate } = require(path.join(root, 'scripts/ship-native-app.cjs'));
  const { gitAt, gitTargetEnv } = require(path.join(root, 'scripts/tenonrail-island-onboard.cjs'));
  const base = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-apk-quality-'));
  const live = path.join(base, 'main'), frozen = path.join(base, 'frozen');
  const product = 'content/js/release-test.js', baseline = 'regression/domains/quality-scan/quality-baseline.json';
  function git(at, args) {
    const result = gitAt(at, args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  function put(at, rel, text) {
    const dest = path.join(at, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, text);
  }
  function scan(command, args, opts) {
    calls.push(opts.cwd);
    assert.equal(command, 'node');
    assert.deepEqual(args, ['scripts/tenonrail-quality-scan.cjs', '--changed', '--all', '--strict']);
    assert.equal(opts.env.TENONRAIL_SHIP_READ_ROOT, '');
    const script = path.join(root, 'scripts/tenonrail-quality-scan.cjs');
    const source = 'require(process.argv[1]).main(process.cwd(), process.argv.slice(2))';
    const checked = cp.spawnSync(process.execPath, ['-e', source, script, ...args.slice(1)],
      { cwd: opts.cwd, env: { ...gitTargetEnv(), ...opts.env }, encoding: 'utf8', windowsHide: true });
    if (checked.status === null) throw checked.error || Error('扫描进程未退出');
    if (checked.status !== 0) assert.match(checked.stdout, /\[FAIL\] .*release-test\.js/, checked.stdout + checked.stderr);
    return checked.status === 0;
  }
  const calls = [];
  try {
    const green = 'module.exports = 1;\n', red = 'const missing = ;\n';
    put(live, product, green);
    put(live, 'regression/domains/path-map.json',
      JSON.stringify({domains:[{id:'fixture',paths:[product,'regression/local/fixture.cjs']}]}));
    put(live, 'regression/local/fixture.cjs', "'use strict';\n");
    put(live, 'regression/domains/quality-scan/scan-rules.json', JSON.stringify({ratchet:false}));
    const metrics = require(path.join(root, 'scripts/lib/tenonrail-quality-metrics.cjs'));
    const qaMap = require(path.join(root, 'scripts/lib/tenonrail-qa-path-map.cjs'));
    put(live, baseline, JSON.stringify(metrics.buildBaseline(live, qaMap.loadPathMap(live))) + '\n');
    git(live, ['init', '-q']);
    git(live, ['config', 'core.hooksPath', path.join(base, 'hooks')]);
    git(live, ['config', 'user.name', 'APK QA']);
    git(live, ['config', 'user.email', 'qa@example.invalid']);
    git(live, ['add', '--', product, 'regression']);
    git(live, ['commit', '-qm', 'valid source']);
    const head = git(live, ['rev-parse', 'HEAD']);
    git(live, ['worktree', 'add', '--detach', '--quiet', frozen, head]);
    const env = { TENONRAIL_SHIP_SNAPSHOT_ISO: '1', TENONRAIL_SHIP_READ_ROOT: frozen, TENONRAIL_SHIP_READ_HEAD: head };
    const original = fs.readFileSync(path.join(frozen, baseline), 'utf8');
    put(live, product, red);
    assert.equal(scan('node',['scripts/tenonrail-quality-scan.cjs','--changed','--all','--strict'],
      {cwd: live, env:{TENONRAIL_SHIP_READ_ROOT:'', TENONRAIL_LIVE_ROOT:''}}), false, '主仓红反例须真实执行');
    assert.equal(sourceQualityGate(frozen, scan, env), true, '后改主仓不会阻断已冻结绿树');
    put(live, product, green);
    put(frozen, product, red);
    assert.equal(sourceQualityGate(frozen, scan, env), false, '主仓绿不能覆盖冻结源码红');
    assert.equal(sourceQualityGate(live, scan, env), false);
    assert.equal(sourceQualityGate(frozen, scan, {...env, TENONRAIL_SHIP_READ_HEAD:'0'.repeat(40)}), false);
    assert.equal(fs.readFileSync(path.join(frozen, baseline), 'utf8'), original);
    assert.deepEqual(calls,[live,frozen,frozen]);
  } finally {
    if (path.dirname(frozen) === base && path.dirname(live) === base) fs.rmSync(base, {recursive:true,force:true});
  }
}


async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const ship = read('scripts/ship-native-app.cjs');
  const release = require('../../scripts/lib/tenonrail-release-decide.cjs').decide(repoRoot(), '打壳发版', 'HEAD');
  const orch = read('scripts/deploy-orchestrator.cjs');
  const QA = 'if (!sourceQualityGate(repoRoot, runSoft))';
  const iSyntax = ship.indexOf("preGate('syntax'");
  const iVirus = ship.indexOf("preGate('virus-clock'");
  const iQa = ship.indexOf(QA);
  const iDoor = ship.indexOf("preGate('door1'");
  /* 2026-11-28 口径跟形态：regression-local 门 2026-11-21 从 preGate 改成
     runSoftCapture('node', ['scripts/tenonrail-ci-clean-smoke.cjs', '--tree=.', '--only-rail=ship'])，
     旧字面 preGate('regression-local' 早已不在 ⇒ 钉它=S2 恒假红。改认实际调用形态（不钉行号）。 */
  const iLocal = ship.indexOf("runSoftCapture('node', ['scripts/tenonrail-ci-clean-smoke.cjs'");
  const iFails = ship.indexOf('if (preFails.length)');
  const iCheck = ship.indexOf('if (wantCheck)');
  const iBuild = ship.indexOf('  prepareApkInputs();', iCheck);
  const iBuildWorker = ship.indexOf("execute('node', ['scripts/build-mobile-app.cjs']");
  const iOta = ship.indexOf("run('node', ['scripts/publish-mobile-native-ota.cjs'");
  const iWantApk = ship.indexOf('if (wantApk) {');
  pass('S1 打包从实际源码根调用质量检查，失败记入前置闸', iQa > 0);
  try { verifyFrozenSource(repoRoot()); pass('冻结树绿、主仓红及反向均按冻结实物裁决，基线保留', true); }
  catch (error) { pass('冻结质量行为复验：' + error.message, false); }
  pass('S2 顺序 syntax<virus<quality<door1<local', iSyntax > 0 && iVirus > iSyntax && iQa > iVirus && iDoor > iQa && iLocal > iDoor);
  pass('S3 前置闸红在任何动作之前 exit（publish/build 均在 preFails 之后）', iBuildWorker > 0 && iFails > 0 && iFails < iBuild && iBuild < iOta);
  pass('S4 --check 只跑前置闸：早退在 exit 之后、build/publish 之前', ship.indexOf("process.argv.includes('--check')") > 0 && iCheck > iFails && iCheck < iBuild && iCheck < iOta);
  pass('独立 APK 输入复验仅在管理的冻结树内且早退，不能走正常外发路径',
    /if \(process\.argv\.includes\('--verify-apk-inputs'\)\) \{[\s\S]+?!canReplayApkInputs\(repoRoot\)[\s\S]+?prepareApkInputs\(run, true\);[\s\S]+?return;\s+\}\s+const plan = artifactPlan/.test(ship));
  pass('S5 主入口打壳口令经 store→apk_build 继承质量闸',
    release.preset === 'store' && release.bumpShell
    && orch.indexOf("id: 'apk_build'") > 0
    && orch.indexOf('ship-native-app.cjs') > orch.indexOf("id: 'apk_build'"));
  // 预检作为同轮第一道质量检查，apk_build 自身仍核验实际参与打包的源树。
  pass('S6 质量棘轮＝源码侧红线（preflight 判、qa_local 不判、deploy:fast 兜底）',
    /healQualityRedline\(frozen\);/.test(read('scripts/tenonrail-deploy-preflight.cjs'))
    && !/gate\(\s*'quality-scan'/.test(orch)
    && /quality-scan/.test(ship));
  pass('S7 质量凭据不同输入时回退严格扫描', /--strict/.test(ship) && /isFresh/.test(ship));
  pass('S8 APK 和热更共用质量门，失败汇总早于两种产出',
    iQa > 0 && iQa < iFails && iFails < iBuild && iFails < iOta
    && ship.slice(iQa, iDoor).includes('preFails.push(')
    && ship.slice(iFails, iCheck).includes('process.exit('));
  pass('S9 注册与计数', read('regression/run.cjs').indexOf("require('./local/ship-quality-gate.cjs'),") >= 0 && (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return j.incloud.indexOf('regression/local/ship-quality-gate.cjs') >= 0;
  })());
  pass('L2 禁旧：质量闸不许只挂在 APK 分支里（这次漏拦就是这个形状）',
    !/if\s*\(wantApk\)\s*\{[\s\S]{0,240}quality-scan/.test(ship));
  pass('L2 禁旧：virus-clock 不许紧挨 door1（那就是本次漏拦的无质检形状）',
    !/preGate\('virus-clock'[^\n]*\)\s*preGate\('door1'/.test(ship));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/ship-quality-gate', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
