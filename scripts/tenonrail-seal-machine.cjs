#!/usr/bin/env node
'use strict';
/**
 * 入库机（2026-11-24）：扫工作区 → 分桶 → 计划分批 seal（内核仍 tenonrail-commit）
 * 阶段 A：只读 --scan / --plan / --status
 * 阶段 B+C：--apply [--dry-run] [--only=ledger,machine-doc,machine-code] [--max-batches=N]（发版 idle、无 index.lock；machine-code 先 verify）
 *
 *   node scripts/tenonrail-seal-machine.cjs --status
 *   node scripts/tenonrail-seal-machine.cjs --scan
 *   node scripts/tenonrail-seal-machine.cjs --plan [--json]
 *   node scripts/tenonrail-seal-machine.cjs --apply --dry-run
 *   node scripts/tenonrail-seal-machine.cjs --apply [--only=ledger] [--max-batches=1]
 *   node scripts/tenonrail-seal-machine.cjs              # 无参：指路（不 apply）
 *   node scripts/tenonrail-seal-machine.cjs --guide      # JSON 正路
 *   node scripts/tenonrail-seal-machine.cjs --text "入库"
 *   node scripts/tenonrail-seal-machine.cjs --file=a.js --apply
 *   node scripts/tenonrail-seal-machine.cjs --intent=ship --dry-run
 *   node scripts/tenonrail-seal-machine.cjs --self-check
 */
if (require.main === module) {
  require('./lib/tenonrail-sweep-hook.cjs').attach('seal-machine');
  require('./lib/tenonrail-docs-steward-hook.cjs').attach('seal-machine');  /* 2026-11-26 只读文档报告接缝 */
}

/* 手册 §3 命令面锚（surface 只扫可执行层字面，不单读块注释） */
const SEAL_MACHINE_FLAGS = [
  '--text', '--text=', '--file', '--file=', '--intent', '--intent=', '--concurrent',
  '--guide', '--help',
  '--apply', '--dry-run', '--only=', '--max-batches=', '--skip-verify',
  '--status', '--scan', '--plan', '--json', '--self-check', '--allow-doc', '--reuse-staged',
  '--scope=', '--scope', '--topic', '--topic=',
  '--close-work', '--since=', '--message=',
];

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HANDBOOK = 'docs/鲁班锁技术手册.md';
const SEAL_HANDBOOK = 'docs/鲁班锁-入库机技术手册-2026-11-24.md';

/* 两份手册都与入库机一同版本化。联接或冻结仓只能读本树，不能借用主仓或产品副本。 */
function deployContext() {
  let watch = {};
  try {
    watch = require('./tenonrail-watch-seal.cjs');
  } catch (e) {
    watch = {};
  }
  const running = typeof watch.deployRunning === 'function' ? watch.deployRunning() : false;
  const gitBusy = typeof watch.gitBusy === 'function' ? watch.gitBusy() : fs.existsSync(path.join(ROOT, '.git', 'index.lock'));

  let state = null;
  try {
    const r = spawnSync(process.execPath, ['scripts/lib/tenonrail-deploy-state.cjs', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    });
    if (r.status === 0) state = JSON.parse(String(r.stdout || '{}'));
  } catch (e) { /* 无账 */ }

  const applyBlocked = running || gitBusy;
  let why = [];
  if (running) why.push('发版链 state=running');
  if (gitBusy) why.push('index.lock 存在');

  return { deployRunning: running, gitBusy: gitBusy, applyBlocked: applyBlocked, applyBlockWhy: why, deployState: state };
}

function printStatus() {
  const d = deployContext();
  const head = require('./lib/tenonrail-git-read.cjs').shortHead(ROOT);
  console.log('[入库机] HEAD=' + head);
  console.log('[入库机] 发版在跑：' + (d.deployRunning ? '是' : '否') + (d.gitBusy ? '　git 忙：是' : ''));
  if (d.deployState && d.deployState.state) {
    console.log('[入库机] 状态账：' + d.deployState.state + ' preset=' + (d.deployState.preset || '') +
      ' step=' + (d.deployState.currentStep || d.deployState.step || ''));
  }
  if (d.gitBusy) {
    console.log('[入库机] git 忙：禁止实入，可先 --plan / --apply --dry-run');
  } else if (d.deployRunning) {
    console.log('[入库机] 发版在跑：正常全量 auto 暂不开放；可 --concurrent、点名 --file=、或门面 --intent=ship');
  } else {
    console.log('[入库机] idle：可召唤入库、--apply 自动桶、点名 --file=');
  }
}

function printScan(plan, dIn) {
  /* 2026-11-25（进化清单 P3）：--plan 已在 main 取过一次 deployContext，
     每次 spawn tenonrail-deploy-state --json 都花钱；传进来复用，召唤 handoff 仍自带默认。 */
  const d = dIn || deployContext();
  console.log('[入库机] 脏件统计：真改 ' + plan.hygiene.real + '／未跟踪 ' + plan.hygiene.untracked +
    '／幻影 ' + plan.hygiene.phantom + '／暂存 ' + plan.hygiene.staged);
  if (d.applyBlocked) console.log('[入库机] 发版/锁：' + d.applyBlockWhy.join('；') + ' → 勿在本窗 apply');
  const order = [
    'ledger', 'machine-doc', 'machine-code', 'phantom', 'skip',
    'block-deliver', 'block-hand-knife', 'block-product', 'block-handwrite',
    'block-binary', 'block-state', 'block-unknown',
  ];
  order.forEach(function (id) {
    const b = plan.buckets[id];
    if (!b || !b.files.length) return;
    console.log('');
    console.log('## ' + b.label + '（' + b.files.length + '） phase=' + b.phase +
      (b.autoApply ? '　可 --apply 自动入库' : ''));
    b.files.slice(0, 12).forEach(function (f) {
      console.log('  - ' + f.path + (f.next ? ' → ' + f.next : f.why ? ' （' + f.why + '）' : ''));
    });
    if (b.files.length > 12) console.log('  ... 另有 ' + (b.files.length - 12) + ' 件');
    if (b.batches && b.batches.length) {
      console.log('  拟分批：' + b.batches.length + ' 笔（每笔≤25）');
    }
  });
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(n, c) { lines.push((c ? '[OK] ' : '[FAIL] ') + n); if (!c) ok = false; }

  pass('入库机入口存在', fs.existsSync(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs')));
  pass('分桶 lib 存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-bucket.cjs')));
  const bucket = require('./lib/tenonrail-seal-bucket.cjs');
  const plan = bucket.buildBuckets({ batchSize: 25 });
  pass('buildBuckets 有 buckets', plan.buckets && typeof plan.buckets === 'object');
  pass('phantom 分桶键存在', !!bucket.bucketMeta('phantom'));
  pass('block-deliver 分桶键存在', !!bucket.bucketMeta('block-deliver'));
  const hb = fs.readFileSync(path.join(ROOT, HANDBOOK), 'utf8');
  const sealHb = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-dispatch.cjs'), 'utf8');
  pass('总纲 §1b.1 点名入库机', hb.indexOf('tenonrail-seal-machine') >= 0 && /入库机/.test(hb));
  pass('入库机手册 §2 提交族', /tenonrail-seal-commit\.cjs/.test(sealHb) && /scripts\/tenonrail-seal-commit\.cjs/.test(sealHb));
  /* 2026-11-25b：原来读的是手册文本，删掉真实转调也绿。改读调度源码的行为面。 */
  const dspSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-dispatch.cjs'), 'utf8');
  pass('仍走 tenonrail-seal-commit 内核', /tenonrail-seal-commit\.cjs/.test(dspSrc)
    && /spawnSync\(/.test(dspSrc));
  const src = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs'), 'utf8');
  pass('阶段 B+C apply lib 存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-apply.cjs')));
  pass('调度 lib 存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-seal-dispatch.cjs')));
  pass('入口不直接 spawn git', !/spawnSync\(\s*['\"]git['\"]/.test(src));
  pass('validateExplicitPaths 导出', typeof bucket.validateExplicitPaths === 'function');
  pass('buildPlanForArgv 导出', typeof bucket.buildPlanForArgv === 'function');
  const draftCl = bucket.classifyPath('docs/wip/在途测试稿.md', {
    phantomSet: {},
    realMap: { 'docs/wip/在途测试稿.md': { kind: 'mod' } },
    untrackedSet: {},
  });
  pass('wip 稿归 block-deliver', draftCl.bucket === 'block-deliver');
  /* 2026-11-25b：原来是常量查自己的常量表，永远绿。改成行为断言——
     门面判据真能拒绝裸 --skip-verify（它才有资格代表"命令面含这道闸"）。 */
  const svgChk = require('./lib/tenonrail-seal-verify-gate.cjs').resolveSkipVerify(['--skip-verify']);
  pass('命令面含 --skip-verify（行为验）', SEAL_MACHINE_FLAGS.indexOf('--skip-verify') >= 0
    && svgChk.reject === true);
  /* 2026-11-25（进化清单 R1）：入口 / guide / dispatch 三份 flag 表双向核；
     新增 flag 只改一处时这里红，不再靠肉眼比对。 */
  pass('命令面三表一致', (function () {
    const guide = require('./lib/tenonrail-seal-guide.cjs');
    const dsp = require('./lib/tenonrail-seal-dispatch.cjs');
    const text = guide.usageArray().join(' ') + ' ' + dsp.usageLines().join(' ');
    const used = text.match(/--[a-z][a-z-]*/g) || [];
    /* 2026-11-25b：改为双向——用到的必须登记，登记的也必须真出现在 usage 面，
       表里遗留拼错的 flag 现在会红。 */
    const missing = used.filter(function (f) {
      return SEAL_MACHINE_FLAGS.indexOf(f) < 0 && SEAL_MACHINE_FLAGS.indexOf(f + '=') < 0;
    });
    const ghost = SEAL_MACHINE_FLAGS.filter(function (f) {
      /* flag 本身已带 --，不要再加一层前缀（2026-11-25b 实测自伤）。 */
      const bare = f.replace(/=$/, '');
      return text.indexOf(bare) < 0;
    });
    return missing.length === 0 && ghost.length === 0;
  })());
  const vg = require('./lib/tenonrail-seal-verify-gate.cjs');
  pass('skip-verify 无 env 拒', vg.resolveSkipVerify(['--skip-verify']).reject === true);
  pass('skip-verify env=1 放行', vg.resolveSkipVerify(['--skip-verify'], { TENONRAIL_SEAL_SKIP_VERIFY: '1' }).skip === true);
  const dsp = require('./lib/tenonrail-seal-dispatch.cjs');
  pass('路由 intent 优先 explicit', dsp.resolveSealMachineRoute(['--intent=ship', '--dry-run']).route === 'family-intent');
  /* 收工自动提交（2026-11-25）：主力的安全锚——显式点名、verify 绿账、复用 explicit 闸 */
  pass('收工提交：不点名 + --apply 须拒（不卷他窗）', (function () {
    const src = fs.readFileSync(path.join(__dirname, 'tenonrail-seal-machine.cjs'), 'utf8');
    return /拒绝 --close-work --apply 未点名/.test(src)
      && /named\.filter\(function \(p\) \{ return !verified/.test(src);
  })());
  pass('点名入库与最新有效复验凭据一致', require('./lib/tenonrail-work-close-commit.cjs').selfCheck().ok);
  pass('收工提交：复用 seal-commit explicit（不造第二套 git commit）', (function () {
    const wc = require('./lib/tenonrail-work-close-commit.cjs');
    const argv = wc.buildArgv(['scripts/a.cjs'], { apply: true });
    return argv[0] === 'scripts/tenonrail-seal-commit.cjs' && argv.indexOf('--intent=explicit') === 1
      && argv[argv.length - 1] === '--apply' && typeof wc.collectWorkSet === 'function';
  })());

  return { ok: ok, lines: lines };
}

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

function argVals(argv, name) {
  const p = '--' + name + '=';
  const out = [];
  argv.forEach(function (a) { if (a.indexOf(p) === 0) out.push(a.slice(p.length)); });
  return out;
}

function hasPrimaryReadonly(argv) {
  return argv.indexOf('--status') >= 0 || argv.indexOf('--scan') >= 0 || argv.indexOf('--plan') >= 0
    || argv.indexOf('--self-check') >= 0;
}

function main() {
  const argv = process.argv.slice(2);
  const dispatch = require('./lib/tenonrail-seal-dispatch.cjs');
  const bucketMod = require('./lib/tenonrail-seal-bucket.cjs');
  const route = dispatch.resolveSealMachineRoute(argv);

  /* 工作完成自动提交（2026-11-25）：从机器写账取本轮 verify 绿的机器件，
     复用 seal-commit explicit 闸提交——让"做完即入库"成为主力，人喊提交只作兜底。
     默认 dry-run 只出命令；--apply 才真提交；暂存面有他窗件由 seal-commit 闸拦。 */
  if (argv.indexOf('--close-work') >= 0) {
    const wc = require('./lib/tenonrail-work-close-commit.cjs');
    const argV = function (name) {
      const p = '--' + name + '=';
      const h = argv.filter(function (a) { return a.indexOf(p) === 0; })[0] || '';
      return h ? h.slice(p.length) : '';
    };
    /* 正路：显式点名 --file= 才是可靠边界（共享工作区里时间窗分不清我与他窗）；
       不传 --file 时从账本取候选，但 warn 必须点名复核，不自动全收。 */
    const named = argv.filter(function (a) { return a.indexOf('--file=') === 0; })
      .map(function (a) { return a.slice('--file='.length); });
    let files;
    if (named.length) {
      const eg = require('./lib/tenonrail-edit-guard.cjs');
      const verified = wc.latestVerified(wc.readLedger());
      const unverified = named.filter(function (p) { return !verified.has(String(p).replace(/\\/g, '/')); });
      if (unverified.length) {
        console.error('[入库机] 拒绝提交：以下点名件没有 verify 绿账（先跑 self-check/doc-check 并记账）：' + unverified.join('、'));
        process.exit(3);
      }
      files = named.map(function (p) {
        const rel = String(p).replace(/\\/g, '/');
        const own = eg.whoOwns(rel);
        return { path: rel, owner: own && own.owner };
      });
    } else {
      /* 不点名只出候选清单：共享工作区里时间窗分不清"我的活"和"他窗的活"，
         491 件候选一旦 --apply 就是把整个工作区卷进去。强制显式点名才是安全主力。 */
      if (argv.indexOf('--apply') >= 0) {
        console.error('[入库机] 拒绝 --close-work --apply 未点名：账本候选可能含他窗在途件。'
          + '正路：--close-work --file=<本轮你改的件> --apply（可重复 --file=）。');
        process.exit(3);
      }
      files = wc.collectWorkSet({ since: argV('since') });
      if (files.length) console.log('[warn] 未点名 --file=：以下是账本候选（仅供参考，不会提交），请点名复核');
    }
    if (!files.length) {
      console.log('[入库机] 本轮无机器件可提交（先给改动件跑 --verify 记账，或直接 --file= 点名）。');
      process.exit(2);
    }
    const cmd = wc.buildCommand(files, { apply: argv.indexOf('--apply') >= 0, message: argV('message') });
    console.log('[入库机] 收工提交：' + files.length + ' 件机器件' + (named.length ? '（显式点名）' : '（账本候选）'));
    files.forEach(function (f) { console.log('  - ' + f.path); });
    console.log('  ' + cmd);
    if (argv.indexOf('--apply') < 0) {
      console.log('  （dry-run；加 --apply 真提交，走 seal-commit explicit 全套闸）');
      process.exit(0);
    }
    const cp = require('child_process');
    /* 用结构化 argv（不是命令串拆分），message 含空格也不坏 */
    const parts = wc.buildArgv(files, { apply: true, message: argV('message') });
    const r = cp.spawnSync(process.execPath, parts, { cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 600000 });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    process.exit(require('./lib/tenonrail-exit-codes.cjs').childExit(r.status, r.signal, r.error));
  }

  if (route.route === 'self-check') {
    const r = selfCheck();
    r.lines.forEach(function (ln) { console.log(ln); });
    process.exit(r.ok ? 0 : 1);
  }
  if (route.route === 'status') {
    printStatus();
    process.exit(0);
  }
  if (argv.indexOf('--guide') >= 0 || argv.indexOf('--help') >= 0) {
    const guide = require('./lib/tenonrail-seal-guide.cjs');
    const topic = (function () {
      const h = argv.filter(function (a) { return a.indexOf('--topic=') === 0; })[0];
      return h ? h.slice('--topic='.length) : 'all';
    })();
    const payload = guide.buildGuidePayload(topic);
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    guide.sealRoadLines().forEach(function (ln) { console.log(ln); });
    process.exit(0);
  }
  if (route.route === 'usage') {
    const guide = require('./lib/tenonrail-seal-guide.cjs');
    const payload = Object.assign(guide.buildGuidePayload('all'), {
      verdict: 'usage-red',
      message: '缺子命令。先 node scripts/tenonrail-seal-machine.cjs --guide；对话「入库」用 --text=入库',
    });
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    dispatch.usageLines().forEach(function (ln) { console.log(ln); });
    process.exit(2);
  }

  if (route.route === 'family-intent') {
    const deploy = deployContext();
    const r = dispatch.runFamilyIntent({ argv: argv, deploy: deploy });
    r.lines.forEach(function (ln) { console.log(ln); });
    process.exit(r.ok ? 0 : (r.status || 1));
  }

  if (route.route === 'explicit') {
    const deploy = deployContext();
    const r = dispatch.runExplicit({ argv: argv, deploy: deploy });
    r.lines.forEach(function (ln) { console.log(ln); });
    process.exit(r.ok ? 0 : (r.status || 1));
  }

  if (route.route === 'summon') {
    const text = argVal(argv, 'text');
    const deploy = deployContext();
    const plan = bucketMod.buildPlanForArgv(argv.length === 0 ? ['--text=入库'] : argv, { batchSize: 25 });
    const summonArgv = argv.length === 0 ? ['--text=入库'] : (text ? argv : ['--text=' + argv[0]]);
    const loop = require('./tenonrail-loop-guard.cjs');
    const gate = loop.check({ key: 'seal-machine:summon' });
    if (!gate.ok) {
      console.error('[入库机] ⛔ 死循环拦：' + gate.why);
      process.exit(7);
    }
    const r = dispatch.runSummon({ argv: summonArgv, deploy: deploy, plan: plan });
    if (r.handoff === 'plan') printScan(plan, deploy);
    r.lines.forEach(function (ln) { console.log(ln); });
    if (r.ok) loop.record({ key: 'seal-machine:summon', result: 'ok' });
    else if (r.status !== 2) loop.record({ key: 'seal-machine:summon', result: 'fail', sample: 'summon' });
    process.exit(r.ok ? 0 : (r.status || 1));
  }

  if (route.route === 'apply') {
    const loop = require('./tenonrail-loop-guard.cjs');
    const applyLib = require('./lib/tenonrail-seal-apply.cjs');
    const defaultOnly = applyLib.defaultAutoBucketIds().join(',');
    const key = 'seal-machine:apply:' + (argv.filter(function (a) {
      return a.indexOf('--only=') === 0;
    })[0] || defaultOnly);
    const gate = loop.check({ key: key });
    if (!gate.ok) {
      console.error('[入库机] ⛔ 死循环拦：' + gate.why);
      process.exit(7);
    }
    const deploy = deployContext();
    const bucket = require('./lib/tenonrail-seal-bucket.cjs');
    const plan = bucket.buildPlanForArgv(argv, { batchSize: 25 });
    const r = applyLib.runApply({ plan: plan, deploy: deploy, argv: argv });
    r.lines.forEach(function (ln) { console.log(ln); });
    if (r.ok) loop.record({ key: key, result: 'ok' });
    else if (r.status !== 2) loop.record({ key: key, result: 'fail', sample: String(r.lines.join(' ')).slice(0, 160) });
    process.exit(r.ok ? 0 : (r.status || 1));
  }
  const asJson = argv.indexOf('--json') >= 0;
  const bucket = bucketMod;
  const plan = bucket.buildPlanForArgv(argv, { batchSize: 25 });
  const dctxPlan = deployContext();
  const payload = Object.assign({}, plan, {
    deploy: dctxPlan,
    phase: 'C-ledger-doc-code',
    applyBlocked: dctxPlan.applyBlocked,
  });

  if (route.route === 'plan') {
    if (plan.hygiene && plan.hygiene.planFastHint) {
      console.log('[warn] ' + plan.hygiene.planFastHint);
    }
    if (plan.planSource === 'listed') {
      console.log('[入库机] 短路径计划（' + (plan.hygiene.listedOnly ? 'listed' : plan.planSource) + '）');
    }
    if (asJson) {
      process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    } else {
      printScan(plan, dctxPlan);
      const auto = Object.keys(plan.buckets).filter(function (k) { return plan.buckets[k].autoApply; });
      const autoN = auto.reduce(function (n, k) { return n + plan.buckets[k].files.length; }, 0);
      console.log('');
      console.log('[入库机] 计划：可自动入库约 ' + autoN + ' 件（ledger + machine-doc + machine-code）');
      console.log('[入库机] 预演：node scripts/tenonrail-seal-machine.cjs --apply --dry-run');
      console.log('[入库机] 实入：node scripts/tenonrail-seal-machine.cjs --status 确认 idle 后 --apply');
    }
    process.exit(0);
  }
  if (route.route === 'scan') {
    if (plan.hygiene && plan.hygiene.planFastHint) console.log('[warn] ' + plan.hygiene.planFastHint);
    printScan(plan, dctxPlan);
    process.exit(0);
  }
  dispatch.usageLines().forEach(function (ln) { console.log(ln); });
  process.exit(2);
}

if (require.main === module) main();

module.exports = { deployContext: deployContext, selfCheck: selfCheck };