const { baseFor } = require('../lib/product-root.cjs');
'use strict';
/** 入库机：扫桶 + 阶段 B+C ledger/doc/code 自动入库 */
// 防：直接 spawn git commit
// 防：阶段 B 仍 require tenonrail-commit
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');

function deployStub() {
  try {
    const machine = require(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs'));
    return machine.deployContext();
  } catch (e) {
    return { gitBusy: false, deployRunning: false, applyBlocked: false, applyBlockWhy: [] };
  }
}

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  const bucketMod = require(path.join(ROOT, 'scripts/lib/tenonrail-seal-bucket.cjs'));
  const applyMod = require(path.join(ROOT, 'scripts/lib/tenonrail-seal-apply.cjs'));
  const dsp = require(path.join(ROOT, 'scripts/lib/tenonrail-seal-dispatch.cjs'));
  const editGuard = require(path.join(ROOT, 'scripts/lib/tenonrail-edit-guard.cjs'));
  const machine = require(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs'));

  pass('tenonrail-seal-machine.cjs 存在', fs.existsSync(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs')));
  pass('tenonrail-seal-bucket.cjs 存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-bucket.cjs')));
  pass('tenonrail-seal-apply.cjs 存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-apply.cjs')));
  pass('tenonrail-seal-dispatch.cjs 存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-dispatch.cjs')));

  const sc = machine.selfCheck();
  pass('--self-check 绿', sc.ok, sc.ok ? '' : String((sc.lines || []).slice(-2).join(' ')).slice(0, 120));

  const plan = bucketMod.buildBuckets({ batchSize: 25 });
  pass('--plan 数据可解析', !!(plan && plan.buckets));
  pass('阶段 C 标记', plan.phase === 'C-ledger-doc-code' || applyMod.defaultAutoBucketIds().length >= 3);
  pass('machine-code autoApply', bucketMod.bucketMeta('machine-code').autoApply === true);
  pass('默认 auto 桶含 machine-code', applyMod.defaultAutoBucketIds().indexOf('machine-code') >= 0);
  pass('verifyCodeBatch 导出', typeof applyMod.verifyCodeBatch === 'function');
  pass('validateExplicitPaths 导出', typeof bucketMod.validateExplicitPaths === 'function');
  pass('hasFreshVerifyRecord 导出', typeof editGuard.hasFreshVerifyRecord === 'function');
  pass('splitVerifyFresh 导出', typeof editGuard.splitVerifyFresh === 'function');
  pass('isMachineLedgerPath 导出', typeof editGuard.isMachineLedgerPath === 'function');
  pass('交付凭据归账本', editGuard.isMachineLedgerPath('docs/wip/_delivered/x.json') === true);
  pass('手册不算账本', editGuard.isMachineLedgerPath('docs/鲁班锁-入库机技术手册-2026-11-24.md') === false);
  pass('buildPlanFromListed 导出', typeof bucketMod.buildPlanFromListed === 'function');
  pass('buildPlanForArgv 导出', typeof bucketMod.buildPlanForArgv === 'function');
  pass('hygiene.classifyPaths 导出', typeof require(path.join(ROOT, 'scripts/tenonrail-git-hygiene.cjs')).classifyPaths === 'function');
  const listedPlan = bucketMod.buildPlanForArgv(
    ['--file=scripts/lib/tenonrail-seal-bucket.cjs'], { batchSize: 25 });
  pass('buildPlanForArgv --file listed', listedPlan.planSource === 'listed'
    && listedPlan.hygiene.listedOnly === true);
  const clListed = bucketMod.classifyPath('scripts/lib/tenonrail-seal-bucket.cjs', {
    phantomSet: {}, realMap: { 'scripts/lib/tenonrail-seal-bucket.cjs': { kind: 'mod' } }, untrackedSet: {},
  });
  pass('点名机器码桶', clListed.bucket === 'machine-code');
  pass('spawnSyncParallel 导出', typeof require(path.join(ROOT, 'scripts/lib/tenonrail-spawn-parallel.cjs')).spawnSyncParallel === 'function');
  /* 2026-11-25（本轮实证，链真被它停过）：并行取数原来靠 worker postMessage 回结果、
     主线程 Atomics.wait 等计数——主线程进了同步等待就永远收不到消息，每条都落「超时」。
     钉两件事：① 真跑 2 个任务必须拿到真输出（不是超时文案）；② worker 侧只写结果文件＋自己加计数。 */
  const parMod = require(path.join(ROOT, 'scripts/lib/tenonrail-spawn-parallel.cjs'));
  const parRes = parMod.spawnSyncParallel([
    { argv: ['-e', 'process.stdout.write("PARA")'], tag: 'a' },
    { argv: ['-e', 'process.stdout.write("PARB")'], tag: 'b' },
  ], { max: 2, timeoutMs: 20000 });
  pass('spawnSyncParallel 真跑：两条都拿到真输出（不许落 timeout 文案）',
    parRes.length === 2 && parRes.every(function (r) { return r.status === 0 && /PAR[AB]/.test(r.stdout); }));
  const parSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-spawn-parallel.cjs'), 'utf8');
  /* 注释里写来历（「初版用 worker_threads + Atomics.wait」）不算实现，禁形只对代码行判。 */
  const parCode = parSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/[^\n]*$/gm, '');
  pass('L2 禁 并行取数退回主线程等 postMessage（会全量超时）', !/parentPort\.postMessage/.test(parCode));
  pass('L2 禁 用 worker_threads + Atomics.wait 取子进程结果（实测会挂死）',
    !/worker_threads/.test(parCode) && !/Atomics\.wait/.test(parCode));
  pass('L2 须 子进程 stdin 显式 ignore（管道 stdin 永不关闭会挂死）', /'ignore'/.test(parCode));
  try {
    const assert = require('node:assert/strict'), os = require('node:os');
    const producer = require(path.join(ROOT, 'scripts/tenonrail-heart-drift-fix.cjs'));
    const {gitAt} = require(path.join(ROOT, 'scripts/tenonrail-island-onboard.cjs'));
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-heart-named-'));
    const rel = 'content/js/used.js', heart = 'regression/local/sample-heart.cjs';
    const foreign = 'regression/local/foreign.cjs', unrelated = 'content/js/other.js';
    const anchor = "pass('content/js/used.js:1 仍有现网原文（负锁）', s1.indexOf(\"Original caption\") >= 0, lines);\n";
    const ordinary = "pass('content/js/used.js:1 产品行为', s1.indexOf(\"Original caption\") >= 0, lines);\n";
    const ignored = "pass('content/js/other.js:1 仍有现网原文（负锁）', s2.indexOf(\"Foreign caption\") >= 0, lines);\n";
    const stillValid = ordinary.replace("Original caption", "Preserved caption");
    const oldHeart = anchor + stillValid + ignored;
    function put(file, content) {
      const dest = path.join(work, file);
      fs.mkdirSync(path.dirname(dest), {recursive:true});
      fs.writeFileSync(dest, content);
    }
    function git(...args) {
      const result = gitAt(work, args);
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    }
    try {
      put(rel, 'exports.caption = "Original caption"; // Preserved caption\n');
      put(unrelated, 'exports.caption = "Foreign caption";\n');
      put(heart, oldHeart);
      put(foreign, '// old\n');
      git('init', '-q'); git('config', 'core.hooksPath', path.join(work, 'hooks'));
      git('config', 'user.name', 'Heart scope'); git('config', 'user.email', 'heart@example.invalid');
      git('add', '--', rel, unrelated, heart, foreign); git('commit', '-qm', 'base');
      put(unrelated, '// foreign product change\n');
      put(foreign, '// foreign suite change\n');
      put(rel, 'exports.caption = "New caption"; // Preserved caption\n');
      assert.deepEqual(producer.stageProductHearts(work, [rel]), [], '产品只有工作树更改时不能更新断言');
      git('add', '--', rel);
      put(heart, ordinary);
      git('add', '--', heart);
      assert.throws(() => producer.stageProductHearts(work, [rel]), /同刀更新断言/);
      git('restore', '--staged', '--', heart);
      put(heart, oldHeart + '// same heart edited elsewhere\n');
      assert.throws(() => producer.stageProductHearts(work, [rel]), /保留原件/);
      assert.deepEqual(git('diff', '--cached', '--name-only').trim().split(/\r?\n/), [rel]);
      put(heart, oldHeart);
      assert.deepEqual(producer.stageProductHearts(work, [rel]), [heart]);
      const staged = git('show', ':' + heart);
      assert.match(staged, /Original caption"\) < 0/);
      assert.ok(staged.includes(stillValid) && staged.includes(ignored));
      git('commit', '-qm', 'only the named product and its derived heart');
      assert.ok(producer.isGeneratedHeartCommit(work, heart, [rel]));
      assert.ok(!producer.isGeneratedHeartCommit(work, foreign, [rel]));
      assert.equal(git('show', 'HEAD:' + foreign).trim(), '// old');
      assert.equal(fs.readFileSync(path.join(work, foreign), 'utf8'), '// foreign suite change\n');
      assert.match(fs.readFileSync(path.join(work, unrelated), 'utf8'), /foreign product change/);
    } finally {
      if (path.dirname(work) === os.tmpdir()) fs.rmSync(work, {recursive:true, force:true});
    }
    pass('真实 Git 点名只提交本轮产品与生成的锁，保留他窗与普通行为断言', true);
  } catch (error) {
    pass('真实 Git 点名验收：' + error.message, false);
  }
  /* 2026-11-25（实测第三次）：产品清单解析若不带行首锚，会先切到 §验收表 的表格行
     （`| 本刀产品文件清单：a | b:22 … | 刀A |`），于是清单只读出 1 件、
     C3 少写工作树行、apply 已落却回写不了执行记录。所有「按清单取路径」的件都必须带 ^ 锚。 */
  const listParsers = [
    'scripts/lib/tenonrail-knife-review.cjs',
    'scripts/lib/tenonrail-plan-cut-guard.cjs',
    'scripts/lib/tenonrail-plan-review-copy.cjs',
    'scripts/lib/tenonrail-plan-write-shell.cjs',
    'scripts/lib/tenonrail-plan-exec-readback.cjs',
  ];
  const unanchored = listParsers.filter(function (rel) {
    let src = '';
    try { src = fs.readFileSync(path.join(baseFor(ROOT, rel), rel), 'utf8'); } catch (e) { return true; }
    /* 取路径的 match 必须带 ^ 锚；存在「无锚的 ([^\\n]+) 取法」即红。 */
    return /match\(\/本刀产品文件清单\[：:\]\\s\*\(\[\^\\n\]\+\)\//.test(src);
  });
  pass('L2 禁 产品清单解析不带行首锚（会先切到验收表那一行）', unanchored.length === 0);
  const fakeCtx = { phantomSet: {}, realMap: { 'content/js/tenonrailStatusBar.js': { kind: 'mod' } }, untrackedSet: {} };
  pass('产品件分桶 block-product', bucketMod.classifyPath('content/js/tenonrailStatusBar.js', fakeCtx).bucket === 'block-product');
  const badEx = bucketMod.validateExplicitPaths(['content/js/tenonrailStatusBar.js']);
  pass('点名拦产品件', badEx.ok === false && badEx.blocked.length === 1);
  const rEx = dsp.runExplicit({
    argv: ['--file=content/js/tenonrailStatusBar.js', '--apply', '--dry-run'],
    deploy: deployStub(),
  });
  pass('点名产品 dry-run 拒', !rEx.ok && rEx.status === 2
    && /不在自动入库桶|block-product/.test(rEx.lines.join('\n')));
  pass('wip 稿归 block-deliver', bucketMod.classifyPath('docs/wip/在途测试稿.md', fakeCtx).bucket === 'block-deliver');
  const badDraft = bucketMod.validateExplicitPaths(['docs/wip/在途测试稿.md']);
  pass('点名拦 wip 稿', badDraft.ok === false);
  const po = applyMod.parseOnly(['--only=ledger,typo-bucket']);
  pass('parseOnly 丢弃非法桶', po.dropped.indexOf('typo-bucket') >= 0 && po.ids.indexOf('ledger') >= 0);
  pass('verifyLedgerBatch 导出', typeof applyMod.verifyLedgerBatch === 'function');
  pass('tenonrail-seal-verify-gate.cjs 存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-verify-gate.cjs')));
  const vg = require(path.join(ROOT, 'scripts/lib/tenonrail-seal-verify-gate.cjs'));
  pass('裸 --skip-verify 拒（lib）', vg.resolveSkipVerify(['--skip-verify']).reject === true);
  const os = require('node:os');
  const testHome = os.tmpdir();
  const testRoot = fs.mkdtempSync(path.join(testHome,'tenonrail-seal-ledger-proof-'));
  try {
    const badLedgerRel = 'ledger-syntax-probe.json';
    fs.writeFileSync(path.join(testRoot,badLedgerRel),'{ broken\n','utf8');
    const goodLedgerRel = 'ledger-valid.json';
    fs.writeFileSync(path.join(testRoot,goodLedgerRel),'{"ok":true}\n','utf8');
    const vLed = applyMod.verifyLedgerBatch([badLedgerRel],false,{root:testRoot});
    pass('ledger 坏 json 语法闸红，隔离同目录真 JSON 通过',
      vLed.ok === false && /FAIL.*ledger json/.test(vLed.lines.join('\n')) &&
      applyMod.verifyLedgerBatch([goodLedgerRel],false,{root:testRoot}).ok);
  } finally {
    if (path.dirname(testRoot)===testHome) fs.rmSync(testRoot,{recursive:true,force:true});
  }

  const rSk = applyMod.runApply({
    plan: plan,
    deploy: { gitBusy: false, deployRunning: false, applyBlocked: false, applyBlockWhy: [] },
    argv: ['--apply', '--dry-run', '--skip-verify'],
  });
  pass('裸 --skip-verify 拒（入口 apply）', !rSk.ok && rSk.status === 2
    && /TENONRAIL_SEAL_SKIP_VERIFY/.test(rSk.lines.join('\n')));

  pass('resolveSealMachineRoute 导出', typeof dsp.resolveSealMachineRoute === 'function');
  pass('路由 intent 优先 explicit', dsp.resolveSealMachineRoute(['--intent=ship', '--file=a', '--apply']).route === 'family-intent');
  pass('路由 点名+apply 优先 summon', dsp.resolveSealMachineRoute(['--file=AGENTS.md', '--apply']).route === 'explicit');
  pass('路由 裸 apply', dsp.resolveSealMachineRoute(['--apply']).route === 'apply');
  pass('路由 无参 指路不召唤', dsp.resolveSealMachineRoute([]).route === 'usage');
  pass('路由 召唤须 text', dsp.resolveSealMachineRoute(['--text=入库']).route === 'summon');
  pass('seal-guide 导出', typeof require(path.join(ROOT, 'scripts/lib/tenonrail-seal-guide.cjs')).buildGuidePayload === 'function');
  const msrcRoute = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs'), 'utf8');
  pass('入口用 resolveSealMachineRoute', /resolveSealMachineRoute/.test(msrcRoute));

  pass('召唤解析入库', dsp.parseSummonText('入库').id === 'auto');
  const rSum = dsp.runSummon({
    argv: ['--text=只计划'],
    deploy: deployStub(),
    plan: plan,
  });
  pass('--text 只计划 可跑', rSum.ok);
  pass('含 block-deliver 桶定义', plan && plan.buckets['block-deliver']);
  pass('含 ledger 桶定义', plan && plan.buckets.ledger);
  pass('桶定义整表输出（定义表里每个桶都在 plan.buckets，空桶也带 files=[]）', (function () {
    const ids = bucketMod.bucketIds();
    return ids.length > 0 && ids.every(function (id) {
      const x = (plan.buckets || {})[id];
      return !!x && Array.isArray(x.files) && !!x.label;
    });
  })());

  const deployIdle = { gitBusy: false, deployRunning: false, applyBlocked: false, applyBlockWhy: [] };
  const rDry = applyMod.runApply({
    plan: plan,
    deploy: deployIdle,
    argv: ['--apply', '--dry-run', '--max-batches=1'],
  });
  const dryOut = rDry.lines.join('\n');
  const hasBatch = /拟执行 [1-9]/.test(dryOut);
  if (hasBatch) {
    pass('--apply --dry-run 有批可预演', rDry.ok, 'exit=' + rDry.status);
    pass('dry-run 走 seal-commit', /tenonrail-seal-commit/.test(dryOut));
  } else {
    pass('dry-run 零批 exit 2', !rDry.ok && rDry.status === 2, 'exit=' + rDry.status);
    pass('dry-run 零批明示未入库', /无可 apply 批次/.test(dryOut));
  }
  const rShipDry = cp.spawnSync(process.execPath, ['scripts/tenonrail-seal-commit.cjs', '--intent=ship'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  pass('intent=ship 无 --apply 干跑', rShipDry.status === 0 && /"dry"/.test(rShipDry.stdout) === false,
    'ship dry-run exit=' + rShipDry.status);

  /* 2026-11-25（进化清单 L3）：原来传 idle 环境却断言必红——暂存空且 auto 桶有批时
     会真 git commit。改用 gitBusy 夹具，确定性地测拒绝，零副作用。 */
  const rApply = applyMod.runApply({
    plan: plan,
    deploy: { gitBusy: true, deployRunning: false, applyBlocked: true, applyBlockWhy: ['fixture: git busy'] },
    argv: ['--apply'],
  });
  pass('git 忙时裸 --apply 拒（零副作用夹具）', !rApply.ok
    && rApply.status === 2 && /禁止 apply|git busy/.test(rApply.lines.join('\n')), 'exit=' + rApply.status);

  const hb = fs.readFileSync(path.join(ROOT, 'docs/鲁班锁技术手册.md'), 'utf8');
  const sealHb = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-dispatch.cjs'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-guide.cjs'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-docs-steward-hook.cjs'), 'utf8');
  pass('总纲 §1b.1 点名入库机', /入库机/.test(hb) && hb.indexOf('tenonrail-seal-machine') >= 0);
  pass('入库机手册 §2 提交族表在', /tenonrail-commit/.test(sealHb) && /tenonrail-seal-commit\.cjs/.test(sealHb));

  const msrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs'), 'utf8');
  const alib = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-apply.cjs'), 'utf8');
  pass('真禁：入口不得 require commit 内核', !/require\([^)]*tenonrail-commit/.test(msrc));
  pass('真禁：入口不得 spawn git', !/spawnSync\(\s*['\"]git['\"]/.test(msrc));
  pass('L2 真锁：apply 经 seal-commit', /tenonrail-seal-commit\.cjs/.test(alib) && !/spawnSync\(\s*['\"]git['\"]/.test(alib));
  pass('apply 暂存面预检字面', /readStagedPaths/.test(alib) && /暂存面非空/.test(alib) && /tenonrail-git-hygiene/.test(alib));
  pass('apply verify 账本短路字面', /splitVerifyFresh/.test(alib) && /账本已覆盖/.test(alib));
  pass('手册无参不写成召唤', !/无参.*等同 --text=入库/.test(sealHb) && /无参不 apply/.test(sealHb) && /--guide/.test(sealHb));
  pass('手册 6e 审计节', /入库机手册 §6e/.test(sealHb) && /--check/.test(sealHb));

  const sealCommit = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-seal-commit.cjs'), 'utf8');
  pass('seal-commit explicit 分桶闸字面', sealCommit.indexOf('validateExplicitPaths') > 0);
  pass('seal-commit skip-verify 闸字面', sealCommit.indexOf('tenonrail-seal-verify-gate') > 0);
  const rScProd = cp.spawnSync(process.execPath, [
    'scripts/tenonrail-seal-commit.cjs', '--intent=explicit', '--file=content/js/tenonrailStatusBar.js',
  ], { cwd: ROOT, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  pass('seal-commit 旁路产品拒', rScProd.status === 2
    && /explicit 分桶|block-product/.test(String(rScProd.stdout || rScProd.stderr || '')));
  /* 2026-11-25（实测：这条原来 spawn 真提交、依赖「那个文件刚好是脏的」——文件干净时先撞分桶闸，
     红的是分桶不是双钥匙，属状态依赖的假红）。改成直接测双钥匙判据，确定性。 */
  const svg = require(path.join(ROOT, 'scripts/lib/tenonrail-seal-verify-gate.cjs'));
  const bareSk = svg.resolveSkipVerify(['--skip-verify'], {});
  pass('seal-commit 裸 skip-verify 拒（双钥匙）', bareSk.reject === true && bareSk.skip === false
    && /TENONRAIL_SEAL_SKIP_VERIFY/.test(String((bareSk.lines || []).join('\n'))));
  const keyedSk = svg.resolveSkipVerify(['--skip-verify'], { TENONRAIL_SEAL_SKIP_VERIFY: '1' });
  pass('seal-commit 带钥匙 skip-verify 放行', keyedSk.reject !== true && keyedSk.skip === true);

  const mcommit = require(path.join(ROOT, 'scripts/lib/tenonrail-machine-commit.cjs'));
  pass('machine-commit 白名单导出', typeof mcommit.machineCommitWhitelistIds === 'function');
  const mcBlk = mcommit.commitMachineEdit({ files: ['content/js/tenonrailStatusBar.js'], dryRun: true });
  pass('machine-commit 拦产品', mcBlk.ok === false && mcBlk.code === 2 && /白名单/.test(String(mcBlk.why || '')));
  const mcScr = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-machine-commit.cjs'), 'utf8');
  pass('machine-commit 调 validateExplicitPaths', mcScr.indexOf('validateExplicitPaths') > 0);
  /* 2026-11-25：临窗把逐件自证改成复用 seal-apply 的 verifyCodeBatch（账本短路搬了家）。
     判据认**两种形状**：旧（直调 hasFreshVerifyRecord/skip-ledger）或新（verifyCodeBatch + 账本短路在 seal-apply）。
     这样 HEAD 与工作树、提交前后都能过，不会因为「重构进行中」把发版卡死。 */
  const sealApplySrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-apply.cjs'), 'utf8');
  const shortOld = /hasFreshVerifyRecord/.test(mcScr) && /skip-ledger/.test(mcScr);
  const shortNew = /verifyCodeBatch/.test(mcScr)
    && /hasFreshVerifyRecord|skip-ledger/.test(sealApplySrc);
  pass('machine-commit 账本短路字面（旧直调或新复用 verifyCodeBatch）', shortOld || shortNew);

  const pcSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-plan-commit.cjs'), 'utf8');
  pass('plan-commit plan 权威参数', /--seal-authority=/.test(pcSrc) && /plan-write/.test(pcSrc)
    && /plan-cut/.test(pcSrc) && pcSrc.indexOf('assertFilesAllowedForPlan') > 0);
  pass('seal-commit plan 权威分路', sealCommit.indexOf('plan-cut') > 0 && sealCommit.indexOf('TENONRAIL_COMMIT_FROM_SEAL') > 0);
  const kg = require(path.join(ROOT, 'scripts/lib/tenonrail-commit-kernel-gate.cjs'));
  const gProd = kg.checkKernelApply(['content/js/tenonrailStatusBar.js'], {});
  pass('内核拒裸产品', gProd.ok === false && /内核拒|禁止裸/.test(String((gProd.lines || []).join(' '))));
  const gAuto = kg.checkKernelApply(['scripts/tenonrail-loop-guard.cjs'], {});
  pass('内核允 auto machine-code', gAuto.ok === true);
  const gPlan = kg.checkKernelApply(['content/js/tenonrailStatusBar.js'], {
    TENONRAIL_COMMIT_FROM_SEAL: '1',
    TENONRAIL_COMMIT_AUTHORITY: 'plan-cut',
  });
  pass('内核允 plan 权威旁路分桶', gPlan.ok === true);
  /* 2026-11-25（进化清单 R2/A1）：特权有正向锁不够，必须配越界反锁。 */
  const gPlanBad = kg.checkKernelApply(['content/js/tenonrailStatusBar.js'], {
    TENONRAIL_COMMIT_FROM_SEAL: '1', TENONRAIL_COMMIT_AUTHORITY: 'plan-foo',
  });
  pass('内核拒非白名单 plan-* 权威', gPlanBad.ok === false && gPlanBad.status === 2);
  const gShipBare = kg.checkKernelApply(['content/js/tenonrailStatusBar.js'], {
    TENONRAIL_DEPLOY_COMMIT_DURING_SHIP: '1',
  });
  pass('内核拒裸 ship env', gShipBare.ok === false
    && /authority/.test(String((gShipBare.lines || []).join(' '))));
  /* 2026-11-25b（第四轮自查）：上一版只堵了裸 ship env，仍留两个单 env 洞。 */
  const gNoAuth = kg.checkKernelApply(['content/js/tenonrailStatusBar.js'], {
    TENONRAIL_COMMIT_FROM_SEAL: '1',
  });
  pass('内核拒 FROM_SEAL 不带 authority', gNoAuth.ok === false);
  const gReleaseNoShip = kg.checkKernelApply(['content/js/tenonrailStatusBar.js'], {
    TENONRAIL_COMMIT_AUTHORITY: 'release-ship',
  });
  pass('内核拒 release-ship 不带 ship env', gReleaseNoShip.ok === false);
  const gListingProduct = kg.checkKernelApply(['content/js/tenonrailStatusBar.js'], {
    TENONRAIL_COMMIT_AUTHORITY: 'listing-facts',
    TENONRAIL_COMMIT_ALLOW_FILE: 'content/js/tenonrailStatusBar.js',
  });
  pass('内核拒 listing-facts 指向产品件', gListingProduct.ok === false);
  const gListingDoc = kg.checkKernelApply(['docs/鲁班锁-发版机技术手册-2026-11-18.md'], {
    TENONRAIL_COMMIT_AUTHORITY: 'listing-facts',
    TENONRAIL_COMMIT_ALLOW_FILE: 'docs/鲁班锁-发版机技术手册-2026-11-18.md',
  });
  pass('内核允 listing-facts 指向成熟度文档', gListingDoc.ok === true);
  const gShipSeal = kg.checkKernelApply(['scripts/tenonrail-loop-guard.cjs'], {
    TENONRAIL_DEPLOY_COMMIT_DURING_SHIP: '1', TENONRAIL_COMMIT_FROM_SEAL: '1', TENONRAIL_COMMIT_AUTHORITY: 'seal-explicit',
  });
  pass('内核允 seal 经发版窗收口', gShipSeal.ok === true);
  const commitSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-commit.cjs'), 'utf8');
  pass('tenonrail-commit apply 挂内核闸', commitSrc.indexOf('tenonrail-commit-kernel-gate') > 0);
  pass('tenonrail-commit isDoc 同源账本', /isMachineLedgerPath/.test(commitSrc));
  pass('召唤临窗 warn', /临窗只改台账/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-dispatch.cjs'), 'utf8')));
  pass('guide 临窗口令', /勿 --text=入库 背锅整套/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-guide.cjs'), 'utf8')));
  pass('buildPlanForArgv 字面', /buildPlanForArgv/.test(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs'), 'utf8')));
  pass('手册 短路径计划', /buildPlanForArgv/.test(sealHb) && /--scope=staged/.test(sealHb));

  return { name: 'local/seal-machine-plan', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/seal-machine-plan', run: run, timeoutMs: 180000 };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}