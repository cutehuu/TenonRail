'use strict';
/**
 * 入库机 · 场景调度（召唤 / 收口门面 / 自动桶）
 * 不直接 git commit；发版收口仍只经 tenonrail-seal-commit。
 */
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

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

function parseSummonText(text) {
  const t = String(text || '').trim();
  if (!t) return { id: 'auto', label: '默认入库', wantApply: true };
  /* 2026-11-25（进化清单 A2）：点名词优先于召唤词。
     原来 ^入库 先命中，"入库这个文件" 被吞成全量入库（只计划/收口反而排在后面）。
     安全序：只读 → 发版收口 → 点名提示 → 自动桶。 */
  if (/^(只计划|只看计划|分桶|扫描|计划)/.test(t) || /只读|不要提交/.test(t)) {
    return { id: 'plan', label: '只读分桶计划', wantApply: false };
  }
  if (/发版.*收口|收口|preflight|ship/.test(t)) {
    return { id: 'ship', label: '发版收口门面', wantApply: !/预演|干跑|dry/i.test(t) };
  }
  if (/点名|这批|文件/.test(t) && !/自动/.test(t)) {
    return { id: 'explicit-hint', label: '须配合 --file=', wantApply: true };
  }
  if (/^(入库|入账|提交一下|都提交|都入库|帮我入库)/.test(t)) return { id: 'auto', label: '工作区自动桶入库', wantApply: true };
  return { id: 'auto', label: '入库（未识别句式，走自动桶）', wantApply: true };
}

function sealCommitArgvFrom(opts) {
  const argv = (opts.argv || []).slice();
  const out = ['scripts/tenonrail-seal-commit.cjs'];
  const intent = argVal(argv, 'intent') || opts.intent || 'explicit';
  out.push('--intent=' + intent);
  if (argVal(argv, 'plan')) out.push('--plan=' + argVal(argv, 'plan'));
  if (argVal(argv, 'preset')) out.push('--preset=' + argVal(argv, 'preset'));
  argVals(argv, 'file').forEach(function (f) { out.push('--file=' + f); });
  if (argv.indexOf('--allow-doc') >= 0 || opts.allowDoc) out.push('--allow-doc');
  if (argv.indexOf('--reuse-staged') >= 0) out.push('--reuse-staged');
  /* 2026-11-25（进化清单 L1）：双钥匙必须一路透传到门面，否则本层日志说"已跳过"、
     下游 seal-commit 仍照跑 verify（既没提速也说谎）。env 钥匙仍由 spawn 继承。 */
  if (argv.indexOf('--skip-verify') >= 0) out.push('--skip-verify');
  const msg = argVal(argv, 'message');
  if (msg) out.push('--message=' + msg);
  if (opts.apply) out.push('--apply');
  return out;
}

function runSealCommit(opts) {
  const cargs = sealCommitArgvFrom(opts);
  const r = spawnSync(process.execPath, cargs, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: process.env,
  });
  return {
    ok: r.status === 0,
    status: r.status,
    out: String(r.stdout || '') + String(r.stderr || ''),
    cmd: 'node ' + cargs.join(' '),
  };
}

function judgePathsWarn(paths) {
  /* 标准化：收拢到 tenonrail-deploy-commit-guard.judgePathsWarn（不再自带副本） */
  return require('./tenonrail-deploy-commit-guard.cjs').judgePathsWarn(paths);
}

/**
 * 与 tenonrail-seal-machine.cjs main 同序的路由表（回归锁优先级，防旁路）
 */
function resolveSealMachineRoute(argv) {
  const a = argv || [];
  if (a.indexOf('--self-check') >= 0) return { route: 'self-check' };
  if (a.indexOf('--status') >= 0) return { route: 'status' };
  const intent = argVal(a, 'intent');
  if (intent && intent !== 'auto') return { route: 'family-intent', intent: intent };
  const namedFiles = argVals(a, 'file');
  if (namedFiles.length && (a.indexOf('--apply') >= 0 || a.indexOf('--dry-run') >= 0)) {
    return { route: 'explicit' };
  }
  if (a.indexOf('--guide') >= 0 || a.indexOf('--help') >= 0) return { route: 'guide' };
  if (a.length === 0) return { route: 'usage' };
  const text = argVal(a, 'text');
  const hasPrimaryReadonly = a.indexOf('--scan') >= 0 || a.indexOf('--plan') >= 0;
  const canSummon = (!!text || (a.length === 1 && a[0] === '入库'))
    && !hasPrimaryReadonly
    && a.indexOf('--apply') < 0
    && a.indexOf('--dry-run') < 0
    && !namedFiles.length
    && !intent;
  if (canSummon) return { route: 'summon' };
  if (a.indexOf('--apply') >= 0 || a.indexOf('--dry-run') >= 0) return { route: 'apply' };
  if (a.indexOf('--plan') >= 0) return { route: 'plan' };
  if (a.indexOf('--scan') >= 0) return { route: 'scan' };
  return { route: 'usage' };
}

function filterConcurrentSafe(paths) {
  /* 标准化：收拢到 tenonrail-deploy-commit-guard.filterConcurrentSafe（不再自带副本） */
  return require('./tenonrail-deploy-commit-guard.cjs').filterConcurrentSafe(paths);
}

/**
 * 点名入库（对话窗 --file= 或 seal-commit 直通）
 */
function runExplicit(opts) {
  const argv = opts.argv || [];
  const deploy = opts.deploy || {};
  const files = argVals(argv, 'file');
  const dryRun = argv.indexOf('--dry-run') >= 0;
  const wantApply = argv.indexOf('--apply') >= 0 && !dryRun;
  const lines = ['[入库机] 场景：点名入库（explicit）　' + files.length + ' 件'];

  if (!files.length) {
    lines.push('[FAIL] 点名入库须 --file=路径（可多个）');
    return { ok: false, status: 2, lines: lines };
  }
  const bucket = require('./tenonrail-seal-bucket.cjs');
  const pathGate = bucket.validateExplicitPaths(files);
  if (!pathGate.ok) {
    lines.push('[FAIL] 点名路径不在自动入库桶（禁止旁路产品/稿/幻影）：');
    pathGate.blocked.forEach(function (b) {
      lines.push('  - ' + b.path + ' → ' + b.bucket + (b.hint ? '（' + String(b.hint).slice(0, 120) + '）' : ''));
    });
    lines.push('[入库机] 产品面走写稿机→落刀机；在途稿走 --deliver；幻影先 tenonrail-git-hygiene --fix-phantom');
    /* 2026-11-25（进化清单 S3）：根级口径不再被误当 explicit 目标，提示直接给出正路。 */
    lines.push('[入库机] 根级 AGENTS.md / .cursor/rules 走 node scripts/tenonrail-edit-tail.cjs --flush（不能 explicit --file=）');
    return { ok: false, status: 2, lines: lines };
  }
  const svGate = require('./tenonrail-seal-verify-gate.cjs').resolveSkipVerify(argv);
  if (svGate.reject) {
    svGate.lines.forEach(function (ln) { lines.push(ln); });
    return { ok: false, status: 2, lines: lines };
  }
  svGate.lines.forEach(function (ln) { lines.push(ln); });
  const skipVerify = svGate.skip;
  if (!skipVerify && (wantApply || dryRun)) {
    const applyLib = require('./tenonrail-seal-apply.cjs');
    const listed = bucket.classifyPathsListed(files);
    const docFiles = listed.filter(function (x) { return x.bucket === 'machine-doc'; }).map(function (x) { return x.path; });
    const codeFiles = listed.filter(function (x) { return x.bucket === 'machine-code'; }).map(function (x) { return x.path; });
    const ledgerFiles = listed.filter(function (x) { return x.bucket === 'ledger'; }).map(function (x) { return x.path; });
    if (docFiles.length) {
      const v = applyLib.verifyDocBatch(docFiles, false);
      v.lines.forEach(function (ln) { lines.push(ln); });
      if (!v.ok) {
        lines.push('[FAIL] 点名入库 doc-check 未绿');
        return { ok: false, status: 1, lines: lines };
      }
    }
    if (codeFiles.length && wantApply) {
      const v = applyLib.verifyCodeBatch(codeFiles, dryRun);
      v.lines.forEach(function (ln) { lines.push(ln); });
      if (!v.ok) {
        lines.push('[FAIL] 点名入库 verify 未绿');
        return { ok: false, status: 1, lines: lines };
      }
    }
    if (ledgerFiles.length && wantApply) {
      const v = applyLib.verifyLedgerBatch(ledgerFiles, false);
      v.lines.forEach(function (ln) { lines.push(ln); });
      if (!v.ok) {
        lines.push('[FAIL] 点名入库 ledger json 语法未绿');
        return { ok: false, status: 1, lines: lines };
      }
    }
  }
  if (wantApply && deploy.gitBusy) {
    lines.push('[FAIL] index.lock 存在，稍后再试');
    return { ok: false, status: 2, lines: lines };
  }
  const warn = judgePathsWarn(files);
  if (warn) lines.push('[warn] ' + warn);

  const r = runSealCommit({
    argv: argv,
    intent: 'explicit',
    allowDoc: argv.indexOf('--allow-doc') >= 0 || files.some(function (f) { return /\.md$/i.test(f); }),
    apply: wantApply,
  });
  if (dryRun) lines.push('[dry-run] ' + r.cmd);
  else if (r.out.trim()) r.out.trim().split('\n').slice(-10).forEach(function (ln) { lines.push(ln); });
  if (!wantApply && !dryRun) {
    lines.push('[FAIL] 加 --apply 实入或 --dry-run 预演');
    return { ok: false, status: 2, lines: lines };
  }
  if (wantApply && !r.ok) {
    lines.push('[FAIL] seal-commit exit ' + r.status);
    return { ok: false, status: r.status || 1, lines: lines };
  }
  lines.push(wantApply ? '[OK] 点名已入库' : '[OK] 预演完成');
  return { ok: true, status: 0, lines: lines };
}

/**
 * 收口门面：ship / cut / write
 */
function runFamilyIntent(opts) {
  const argv = opts.argv || [];
  const deploy = opts.deploy || {};
  const intent = argVal(argv, 'intent') || opts.intent;
  const dryRun = argv.indexOf('--dry-run') >= 0;
  const wantApply = argv.indexOf('--apply') >= 0 && !dryRun;
  const lines = ['[入库机] 场景：收口门面 intent=' + intent];

  if (!intent || intent === 'explicit') {
    lines.push('[FAIL] 缺 --intent=ship|cut|write');
    return { ok: false, status: 2, lines: lines };
  }
  if (intent === 'ship' && wantApply && deploy.deployRunning) {
    lines.push('[warn] 发版在跑：ship 实 apply 通常由 preflight 链触发；手动请先 --dry-run');
  }
  if (wantApply && deploy.gitBusy) {
    lines.push('[FAIL] index.lock 存在');
    return { ok: false, status: 2, lines: lines };
  }
  if (intent === 'cut' || intent === 'write') {
    if (!argVal(argv, 'plan') && wantApply) {
      lines.push('[FAIL] cut/write 须 --plan=<稿>');
      return { ok: false, status: 2, lines: lines };
    }
  }
  const r = runSealCommit({ argv: argv, apply: wantApply && !dryRun });
  if (dryRun || !wantApply) {
    lines.push('[dry-run] ' + r.cmd);
    if (r.out.trim()) lines.push(r.out.trim().slice(0, 800));
    return { ok: r.status === 0, status: r.status === 0 ? 0 : (r.status || 1), lines: lines };
  }
  if (r.out.trim()) r.out.trim().split('\n').slice(-10).forEach(function (ln) { lines.push(ln); });
  if (!r.ok) {
    lines.push('[FAIL] seal-commit exit ' + r.status);
    return { ok: false, status: r.status || 1, lines: lines };
  }
  lines.push('[OK] 收口门面完成');
  return { ok: true, status: 0, lines: lines };
}

/**
 * 主人喊「入库」：看状态 → 分桶 → idle 全量 apply；发版在跑则并发安全子集 + 预演其余
 */
function runSummon(opts) {
  const argv = opts.argv || [];
  const deploy = opts.deploy || {};
  const plan = opts.plan;
  const text = argVal(argv, 'text') || '入库';
  const parsed = parseSummonText(text);
  const lines = [];
  lines.push('[入库机] 召唤：「' + text + '」→ ' + parsed.label);
  if (plan && plan.hygiene && plan.hygiene.planFastHint) {
    lines.push('[warn] ' + plan.hygiene.planFastHint);
  }
  if (plan && plan.planSource === 'listed') {
    lines.push('[入库机] 短路径 plan（planSource=listed）');
  }
  if (parsed.id === 'auto' && parsed.wantApply) {
    lines.push('[warn] 临窗只改台账/手册：用 node scripts/tenonrail-seal-commit.cjs --intent=explicit --apply --file=…');
    lines.push('[warn] 勿背锅整套：--text=入库 会 buildBuckets + 多批 verify + commit；仅台账+文档：--only=ledger,machine-doc');
    lines.push('[warn] 勿与 seal-machine-plan 等同笔（未改套件时）；暂存面混件 → git restore --staged . 或 --reuse-staged 集合一致');
  }

  if (parsed.id === 'plan') {
    lines.push('[入库机] 只读计划（未 commit）');
    return { ok: true, status: 0, lines: lines, handoff: 'plan' };
  }
  if (parsed.id === 'explicit-hint') {
    lines.push('[FAIL] 点名入库请用：node scripts/tenonrail-seal-machine.cjs --file=路径1 --file=路径2 --apply [--allow-doc]');
    return { ok: false, status: 2, lines: lines };
  }
  if (parsed.id === 'ship') {
    const subArgv = argv.concat(['--intent=ship']);
    if (!parsed.wantApply) subArgv.push('--dry-run');
    else if (subArgv.indexOf('--apply') < 0) subArgv.push('--apply');
    return runFamilyIntent({ argv: subArgv, deploy: deploy });
  }

  const applyLib = require('./tenonrail-seal-apply.cjs');
  const bulkBlocked = deploy.applyBlocked;
  const concurrent = bulkBlocked && deploy.deployRunning && !deploy.gitBusy;

  if (bulkBlocked && !concurrent) {
    lines.push('[入库机] 全量自动 apply 暂不开放：' + (deploy.applyBlockWhy || []).join('；'));
    const dryArgv = argv.concat(['--apply', '--dry-run']);
    const dr = applyLib.runApply({ plan: plan, deploy: deploy, argv: dryArgv, mode: 'normal' });
    dr.lines.forEach(function (ln) { lines.push(ln); });
    lines.push('[入库机] idle 后实入：node scripts/tenonrail-seal-machine.cjs --apply');
    lines.push('[入库机] 或点名：node scripts/tenonrail-seal-machine.cjs --file=… --apply --allow-doc');
    return { ok: dr.ok, status: dr.ok ? 0 : (dr.status || 1), lines: lines };
  }

  const applyArgv = argv.slice();
  if (applyArgv.indexOf('--apply') < 0) applyArgv.push('--apply');
  if (concurrent) {
    if (applyArgv.indexOf('--concurrent') < 0) applyArgv.push('--concurrent');
    lines.push('[入库机] 并发入库：自动桶且非发版表面件（machine-code 先 verify）');
  }
  const ar = applyLib.runApply({
    plan: plan,
    deploy: deploy,
    argv: applyArgv,
    mode: concurrent ? 'concurrent' : 'normal',
  });
  ar.lines.forEach(function (ln) { lines.push(ln); });
  if (!ar.ok && concurrent) {
    lines.push('[入库机] 并发子集失败；可改用 --file= 点名较小一批');
  }
  return { ok: ar.ok, status: ar.ok ? 0 : (ar.status || 1), lines: lines, done: ar.done };
}

function usageLines() {
  return [
    '[入库机] 鲁班锁 · 入库机 — 先指路再入库',
    '  指路：node scripts/tenonrail-seal-machine.cjs --guide',
    '  状态：node scripts/tenonrail-seal-machine.cjs --status',
    '  召唤（实入）：node scripts/tenonrail-seal-machine.cjs --text=入库',
  '  自动桶：--apply [--dry-run] [--only=ledger,machine-doc,machine-code] [--concurrent]',
  '  点名：--file=路径 --apply [--allow-doc]',
  '  门面：--intent=ship|cut|write [--plan=稿] [--apply|--dry-run]',
  '  只读：--status | --scan | --plan [--json]',
  ];
}

module.exports = {
  parseSummonText: parseSummonText,
  resolveSealMachineRoute: resolveSealMachineRoute,
  runSummon: runSummon,
  runExplicit: runExplicit,
  runFamilyIntent: runFamilyIntent,
  filterConcurrentSafe: filterConcurrentSafe,
  usageLines: usageLines,
};