#!/usr/bin/env node
'use strict';
/**
 * 收口提交门面（架构盘点 §11）：唯一 git 纪律仍走 tenonrail-commit.cjs。
 *
 *   node scripts/tenonrail-seal-commit.cjs --intent=ship --apply [--preset=preflight]
 *   node scripts/tenonrail-seal-commit.cjs --intent=cut --plan=<稿> [--apply]
 *   node scripts/tenonrail-seal-commit.cjs --intent=write --plan=<稿> [--apply]
 *   node scripts/tenonrail-seal-commit.cjs --intent=explicit --file=a --file=b [--apply] [--allow-doc] [--skip-verify]
 *   --skip-verify 须 TENONRAIL_SEAL_SKIP_VERIFY=1（与入库机同闸）
 *   node scripts/tenonrail-seal-commit.cjs --self-check
 */
if (require.main === module) {
  require('./lib/tenonrail-sweep-hook.cjs').attach('seal-commit');
  require('./lib/tenonrail-docs-steward-hook.cjs').attach('seal-commit');  /* 2026-11-26 只读文档报告接缝 */
}

const { spawnSync } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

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

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(n, c) { lines.push((c ? '[OK] ' : '[FAIL] ') + n); if (!c) ok = false; }
  const src = require('fs').readFileSync(path.join(__dirname, 'tenonrail-release-commit.cjs'), 'utf8');
  pass('release-commit 经门面或 tenonrail-commit', /tenonrail-seal-commit|tenonrail-commit\.cjs/.test(src));
  pass('门面导出 intent', typeof module.exports.run === 'function'
    && typeof module.exports.runExplicitIntent === 'function');
  const pc = require('fs').readFileSync(path.join(__dirname, 'lib/tenonrail-plan-commit.cjs'), 'utf8');
  pass('plan-commit 经 seal plan 权威', /--seal-authority=/.test(pc) && /plan-write/.test(pc) && /plan-cut/.test(pc));
  pass('内核 apply 闸字面', require('fs').readFileSync(path.join(__dirname, 'tenonrail-commit.cjs'), 'utf8').indexOf('tenonrail-commit-kernel-gate') > 0);
  const sc = require('fs').readFileSync(__filename, 'utf8');
  /* 2026-11-25b：原来只查自己源码里有没有这两个字符串（删掉调用也绿）。改行为：
     喂产品件 + explicit 必须 status 2；裸 skip-verify 必须 reject。 */
  const gateProd = runExplicitIntent(['--intent=explicit', '--apply'], ['content/js/tenonrailStatusBar.js']);
  pass('explicit 分桶闸（行为验）', !!gateProd && gateProd.ok === false && gateProd.status === 2);
  const gateSkip = require('./lib/tenonrail-seal-verify-gate.cjs').resolveSkipVerify(['--skip-verify']);
  pass('explicit skip-verify 闸（行为验）', gateSkip.reject === true);
  /* 2026-11-25（进化清单 A4）：自检自身不许写恒真短路（原来一项永绿）。 */
  const selfSrc = String(selfCheck).replace(/\s+/g, ' ');
  pass('自检无恒真断言', !/\|\|\s*true/.test(selfSrc));
  return { ok: ok, lines: lines };
}

function runExplicitIntent(args, files) {
  const lines = [];
  const bucket = require('./lib/tenonrail-seal-bucket.cjs');
  const authority = argVal(args, 'seal-authority');
  const plan = argVal(args, 'plan');
  if (args.includes('--target-product')) {
    if (authority!=='plan-cut' || !plan) return {ok:false,status:2,out:'产品仓点名入库只接落刀稿'};
    const check=require('./lib/tenonrail-plan-commit.cjs').assertProductFilesForCut(plan,files);
    if (!check.ok) return {ok:false,status:2,out:check.why};
    return null;
  }
  if (authority === 'plan-cut' || authority === 'plan-write') {
    if (!plan) {
      return { ok: false, status: 2, out: '[FAIL] plan 权威缺 --plan=' };
    }
    const pc = require('./lib/tenonrail-plan-commit.cjs');
    const phase = authority === 'plan-write' ? 'write' : 'cut';
    const v = pc.assertFilesAllowedForPlan(plan, phase, files);
    if (!v.ok) {
      lines.push('[FAIL] plan 权威：路径不在本稿允许集');
      (v.blocked || []).forEach(function (p) { lines.push('  - ' + p); });
      if (v.why) lines.push('  ' + v.why);
      return { ok: false, status: 2, out: lines.join('\n') };
    }
  } else {
    const pathGate = bucket.validateExplicitPaths(files);
    if (!pathGate.ok) {
      lines.push('[FAIL] explicit 分桶：路径不在自动入库桶');
      pathGate.blocked.forEach(function (b) {
        lines.push('  - ' + b.path + ' → ' + b.bucket);
      });
      return { ok: false, status: 2, out: lines.join('\n') };
    }
  }
  const svGate = require('./lib/tenonrail-seal-verify-gate.cjs').resolveSkipVerify(args);
  if (svGate.reject) {
    return { ok: false, status: 2, out: svGate.lines.join('\n') };
  }
  const apply = args.indexOf('--apply') >= 0;
  const skipVerify = svGate.skip;
  let verifyFiles = files;
  if (args.includes('--delete')) {
    const fs = require('fs');
    const deletedArg = args.find(arg => arg.startsWith('--deleted-path=')) || '';
    const deleted = deletedArg.slice('--deleted-path='.length);
    const absent = files.filter(rel => !fs.existsSync(path.join(ROOT, rel)));
    if (absent.length !== 1 || absent[0] !== deleted
      || spawnSync('git', ['cat-file', '-e', 'HEAD:' + deleted], { cwd: ROOT, stdio: 'ignore' }).status !== 0) {
      return { ok: false, status: 2, out: '删除须点名一个已跟踪且确实不在盘的文件' };
    }
    verifyFiles = files.filter(rel => rel !== deleted);
  }
  /* 2026-12-05 批量撤稿：已从盘上删除的件没有内容可验，从 verify 集里剔除（逐件仍由分桶/入库口径把关）。 */
  if (args.indexOf('--delete') < 0) {
    const fsx = require('fs');
    verifyFiles = verifyFiles.filter(function (rel) { return fsx.existsSync(path.join(ROOT, rel)); });
  }
  if (apply && !skipVerify) {
    const applyLib = require('./lib/tenonrail-seal-apply.cjs');
    const listed = bucket.classifyPathsListed(verifyFiles);
    const docFiles = listed.filter(function (x) { return x.bucket === 'machine-doc'; }).map(function (x) { return x.path; });
    const codeFiles = listed.filter(function (x) { return x.bucket === 'machine-code'; }).map(function (x) { return x.path; });
    const ledgerFiles = listed.filter(function (x) { return x.bucket === 'ledger'; }).map(function (x) { return x.path; });
    if (docFiles.length) {
      const v = applyLib.verifyDocBatch(docFiles, false);
      if (!v.ok) {
        lines.push.apply(lines, v.lines);
        lines.push('[FAIL] explicit doc-check 未绿');
        return { ok: false, status: 1, out: lines.join('\n') };
      }
    }
    if (codeFiles.length) {
      const v = applyLib.verifyCodeBatch(codeFiles, false);
      if (!v.ok) {
        lines.push.apply(lines, v.lines);
        lines.push('[FAIL] explicit verify 未绿');
        return { ok: false, status: 1, out: lines.join('\n') };
      }
    }
    if (ledgerFiles.length) {
      const v = applyLib.verifyLedgerBatch(ledgerFiles, false);
      if (!v.ok) {
        lines.push.apply(lines, v.lines);
        lines.push('[FAIL] explicit ledger json 语法未绿');
        return { ok: false, status: 1, out: lines.join('\n') };
      }
    }
  }
  return null;
}

function run(argv) {
  const args = argv || process.argv.slice(2);
  const intent = argVal(args, 'intent') || 'explicit';
  const apply = args.indexOf('--apply') >= 0;
  const plan = argVal(args, 'plan');
  const preset = argVal(args, 'preset');

  if (intent === 'ship') {
    const rcArgs = ['scripts/tenonrail-release-commit.cjs', '--json'];
    if (preset) rcArgs.push('--preset=' + preset);
    if (apply) rcArgs.push('--apply');
    /* 2026-11-29：透传 TENONRAIL_RELEASE_T0——发版起跑时刻必须传到 release-commit，
       否则它读 state 账 startedAt（晚几秒），发版瞬间之后的改动会被收口吞进快照。 */
    const r = spawnSync(process.execPath, rcArgs, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      env: Object.assign({}, process.env) });
    return { ok: r.status === 0, status: r.status, out: String(r.stdout || '') + String(r.stderr || '') };
  }
  if (intent === 'cut' || intent === 'write') {
    if (!plan) return { ok: false, status: 2, out: '缺 --plan=' };
    const fn = intent === 'cut' ? 'commitAfterKnife' : 'commitAfterDeliver';
    const pc = require('./lib/tenonrail-plan-commit.cjs');
    if (!apply) {
      const coll = intent === 'cut' ? pc.collectCutFiles(plan) : pc.collectWriteFiles(plan);
      return { ok: coll.ok !== false, status: 0, out: JSON.stringify(coll), dry: true };
    }
    const cm = pc[fn](plan, {});
    return { ok: !!cm.ok, status: cm.ok ? 0 : (cm.code || 1), out: JSON.stringify(cm) };
  }
  const files = argVals(args, 'file');
  if (!files.length) return { ok: false, status: 2, out: 'explicit 须 --file=' };
  const explicitGate = runExplicitIntent(args, files);
  if (explicitGate) return explicitGate;
  const cargs = ['scripts/tenonrail-commit.cjs'];
  files.forEach(function (f) { cargs.push('--file=' + f); });
  if (args.indexOf('--allow-doc') >= 0) cargs.push('--allow-doc');
  if (args.includes('--delete')) cargs.push('--delete');
  if (apply && args.includes('--wait-producer')) cargs.push('--wait-producer');
  if (args.indexOf('--reuse-staged') >= 0) cargs.push('--reuse-staged');
  const msg = argVal(args, 'message');
  if (msg) cargs.push('--message=' + msg);
  if (apply) cargs.push('--apply');
  const sealAuth = argVal(args, 'seal-authority') || 'seal-explicit';
  const env = Object.assign({}, process.env, {
    TENONRAIL_COMMIT_FROM_SEAL: '1',
    TENONRAIL_COMMIT_AUTHORITY: sealAuth,
    TENONRAIL_COMMIT_PRODUCT: args.includes('--target-product') ? '1' : '0',
  });
  // 从产品目录进入后，子进程会切回机器根。先固定已核对的项目。
  let selected, home;
  if (env.TENONRAIL_COMMIT_PRODUCT==='1') {
    const paths=require('./lib/tenonrail-paths.cjs');
    selected=paths.currentProject()?.project;
    home=selected && paths.projectHome(selected);
    if (!home) return {ok:false,status:2,out:'产品提交缺唯一项目或根目录'};
    env.TENONRAIL_PROJECT=selected;
  }
  const r = spawnSync(process.execPath, cargs, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: env,
  });
  if (home && apply && (r.status===0 || r.status===3)) {
    const sha=/^\[commit\] 已提交 ([a-f0-9]{7,64})（/m.exec(String(r.stdout || ''))?.[1];
    let recorded;
    try { recorded=require('./tenonrail-worklog.cjs').logProductCommit(home,selected,sha); }
    catch (error) { recorded={ok:false,why:error.message}; }
    if (!recorded.ok) {
      // 提交已落，沿用已提交待核对的状态，明确区分工作账与索引问题。
      const ref=sha && require('./lib/tenonrail-project-git.cjs').gitAt(home,['--no-replace-objects','rev-parse','--verify',sha+'^{commit}']);
      const productSha=ref?.status===0 ? ref.stdout.trim() : '';
      const why='产品已提交，工作留痕未完成：'+(recorded.why||'工作账写入失败');
      return {ok:false,status:3,productSha,worklogPending:true,why,
        out:String(r.stdout||'')+String(r.stderr||'')+'\n[工作留痕] '+productSha+' '+why+'\n'};
    }
  }
  return { ok: r.status === 0, status: r.status, out: String(r.stdout || '') + String(r.stderr || '') };
}

function main() {
  const argv = process.argv.slice(2);
  /* 2026-11-28 口径纠正（主人裁决）：任务单只管**单写者**——发版机有自己的 gate/失败即停，
     写稿机有自己的 --deliver 终点，都不套任务单。这里（入库闸）不再查任务单；
     任务单闸改焊在单写者修改口 tenonrail-machine-edit.cjs（仅 agent 改机器件时生效）。 */
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (ln) { process.stdout.write(ln + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  /* 2026-11-23 主人令（「自己陷入死循环这种事，有没有办法用机器拦」）：
     先把"同一入口同一目标、连续 N 次失败、期间世界没变"这道闸挡在前面——
     本次事故就是在这个入口原地重试七次。成功清零，失败累计；世界变了自动重新计数。 */
  const loop = require('./tenonrail-loop-guard.cjs');
  const keyOf = (function () {
    const intent = (function () {
      const h = argv.filter(function (a) { return a.indexOf('--intent=') === 0; })[0] || '';
      return h ? h.slice('--intent='.length) : 'explicit';
    })();
    const plan = (function () {
      const h = argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '';
      return h ? h.slice('--plan='.length) : '';
    })();
    if (plan) return 'seal-commit:' + intent + ':' + plan;
    const fsArg = argv.filter(function (a) { return a.indexOf('--file=') === 0; })
      .map(function (a) { return a.slice('--file='.length); }).sort().join(',');
    return 'seal-commit:' + intent + ':' + (fsArg || 'no-files');
  })();
  const gate = loop.check({ key: keyOf });
  if (!gate.ok) {
    process.stderr.write('[seal-commit] ⛔ 死循环拦：' + gate.why + '\n');
    process.stderr.write('  先回话说明卡在哪，或换路（让世界指纹变）；原地再试不会再被执行。\n');
    process.stderr.write('  确实要重试：node scripts/tenonrail-loop-guard.cjs --reset --key=' + keyOf + '\n');
    process.exit(7);
  }
  const r = run(argv);
  if (r.out) process.stdout.write(r.out);
  if (!r.ok && !r.dry) process.stderr.write('[seal-commit] 红\n');
  /* 用法错（status 2）不算"同类失败"：那不是世界没变地空转，是参数没给对。 */
  if (r.ok) loop.record({ key: keyOf, result: 'ok' });
  else if (Number(r.status) !== 2) {
    loop.record({ key: keyOf, result: 'fail', sample: String(r.out || '').replace(/\s+/g, ' ').slice(0, 160) });
  }
  process.exit(r.ok ? 0 : (r.status || 1));
}

module.exports = { run: run, selfCheck: selfCheck, runExplicitIntent: runExplicitIntent };

if (require.main === module) main();
