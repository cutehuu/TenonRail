'use strict';
/* 上云子集清单：例外写 localOnly，上云集 = regression/local/*.cjs 减例外。
   用法：--write 生成 / --check 校验 / --list 列上云集 / --run 走 run.cjs local --only。
   --verify-only=<套件名,...> 按发版冻结双树独立复验，不替代整轮质检，不写放行凭据。 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LOCAL = path.join(ROOT, 'regression', 'local');
const MANIFEST = path.join(ROOT, 'regression', 'ci-subset.json');

const INITIAL_LOCAL_ONLY = {
  'regression/local/mirror-sync.cjs': 'env:c-face',
  'regression/local/lyric-probe.cjs': 'env:c-face',
  'regression/local/ship-spec-lock.cjs': 'env:untracked-locks',
  'regression/local/plan-gate.cjs': 'env:untracked-plans',
  'regression/local/plan-impl-audit.cjs': 'env:untracked-plans',
  'regression/local/plan-l2-hardening.cjs': 'env:untracked-plans',
  'regression/local/line-orchestrator.cjs': 'env:untracked-plans',
  'regression/local/knife-process.cjs': 'env:untracked-locks',
  'regression/local/crash-pending.cjs': 'manual:no-run',
  'regression/local/dead-branch-truth.cjs': 'env:known-red',
  'regression/local/font-subset.cjs': 'env:known-red',
  'regression/local/gate-blast-shell-gap.cjs': 'manual:empty-red',
  'regression/local/gate-flag-wall-anchor.cjs': 'env:missing-plan',
  'regression/local/gate-self-hole.cjs': 'env:known-red',
  'regression/local/lifecycle-ledger.cjs': 'env:known-red',
  'regression/local/native-first-sound-slot-boundary.cjs': 'manual:no-run',
  'regression/local/play-family-fixes.cjs': 'env:known-red',
  'regression/local/probe-contract-loop.cjs': 'env:known-red',
  'regression/local/rollback-drill-claim-gate.cjs': 'manual:zero-assert',
  'regression/local/spec-clause-uniq-gate.cjs': 'manual:open-state'
};

const NET_RE = /\bhttps?\.(?:request|get)\s*\(|\bfetch\s*\(/;
const DEV_RE = /(?:execSync|spawnSync|execFileSync)\s*\([^\n]{0,120}\b(?:adb|emulator|gradlew?|java)\b/;

function classify(src) {
  if (NET_RE.test(src)) return 'network';
  if (DEV_RE.test(src)) return 'device';
  return '';
}

/** 套件形：`module.exports = { name…, run… }`（run 允许简写）。静态认，require 别人那把会有副作用。 */
function suiteShape(src) {
  const i = String(src || '').indexOf('module.exports');
  if (i < 0) return { name: false, run: false };
  const m = /module\.exports\s*=\s*\{([\s\S]{0,1000})/.exec(String(src).slice(i));
  const body = m ? m[1] : '';
  return { name: /\bname\b/.test(body), run: /\brun\b/.test(body) };
}

function listFiles() {
  return fs.readdirSync(LOCAL)
    .filter(function (f) { return /\.cjs$/.test(f); })
    .sort()
    .map(function (f) { return 'regression/local/' + f; });
}

function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  } catch (e) {
    return null;
  }
}

function loadLocalOnly() {
  const out = Object.assign({}, INITIAL_LOCAL_ONLY);
  const man = readManifest();
  ((man && man.localOnly) || []).forEach(function (x) {
    if (x && x.file) out[x.file] = String(x.reason || 'manual:kept');
  });
  return out;
}

function scan() {
  const localOnlyMap = loadLocalOnly();
  const all = listFiles();
  const incloud = [];
  const localOnly = [];
  all.forEach(function (rel) {
    const c = classify(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    const reason = localOnlyMap[rel] || (c ? c + ':rule' : '');
    if (reason) localOnly.push({ file: rel, reason: reason });
    else incloud.push(rel);
  });
  return {
    version: 1,
    generatedAt: new Date().toISOString().slice(0, 10),
    policy: 'incloud = regression/local/*.cjs - localOnly；localOnly 逐条给 reason（network/device/env/manual）',
    total: all.length,
    incloud: incloud,
    localOnly: localOnly
  };
}

function check() {
  const man = readManifest();
  const fresh = scan();
  const fails = [];
  if (!man) {
    fails.push('清单读不到：regression/ci-subset.json（开刀轮跑 --write）');
  } else {
    if (man.version !== 1) fails.push('version 不是 1');
    if (man.total !== fresh.total) fails.push('total 不符：' + man.total + ' != ' + fresh.total);
    if (JSON.stringify(man.incloud) !== JSON.stringify(fresh.incloud)) fails.push('incloud 与现扫不一致');
    if (JSON.stringify(man.localOnly) !== JSON.stringify(fresh.localOnly)) fails.push('localOnly 与现扫不一致');
  }
  if (fails.length) {
    fails.forEach(function (x) { console.log('[FAIL] ' + x); });
    process.exit(1);
  }
  console.log('[OK] 上云清单一致：total=' + fresh.total + ' incloud=' + fresh.incloud.length + ' localOnly=' + fresh.localOnly.length);
}

function write() {
  const prior=fs.existsSync(MANIFEST) ? fs.readFileSync(MANIFEST,'utf8') : null;
  const man=prior===null ? null : JSON.parse(prior);
  require('./lib/tenonrail-suite-count-lib.cjs').assertRegisteredSuites(ROOT,man);
  require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
  const data = scan();
  const known = {};
  ((man && man.incloud) || []).forEach(function (x) { known[x] = 1; });
  ((man && man.localOnly) || []).forEach(function (x) { if (x && x.file) known[x.file] = 1; });
  const allow = process.argv.filter(function (a) { return a.indexOf('--allow-shape=') === 0; })
    .map(function (a) { return a.slice('--allow-shape='.length); });
  /* 2026-11-11 事故：主窗留下的未完成稿 `regression/local/settings-main.cjs`（头部自写「尚未挂进 run.cjs」）
     被 --write 当成新套件扫进清单，491→492，A9 计数链当场红。新件必须先是「套件形」才准进清单。 */
  const bad = data.incloud.concat(data.localOnly.map(function (x) { return x.file; }))
    .filter(function (rel) { return !known[rel] && allow.indexOf(rel) < 0; })
    .filter(function (rel) {
      let src = '';
      try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return true; }
      const sp = suiteShape(src);
      return !(sp.name && sp.run);
    });
  if (bad.length) {
    console.log('[FAIL] 拒绝写入：有 ' + bad.length + ' 件是「新出现的非套件形」文件（没 name/run 出口）：');
    bad.forEach(function (rel) { console.log('  - ' + rel); });
    console.log('  这多半是没写完的稿或共享零件。要么移到 docs/wip/_int/，要么显式 --allow-shape=<rel> 放行。');
    process.exit(2);
  }
  // 套件登记已由三表产生端记账。相同清单不要仅因日期跨天改掉它的字节。
  const {SUB_REL}=require('./lib/tenonrail-suite-count-lib.cjs');
  const ledger=require('./lib/tenonrail-machine-ledger.cjs');
  const render=value=>JSON.stringify(value,null,2)+'\n';
  const same=man && render({...data,generatedAt:man.generatedAt})===render(man);
  if (!same) {
    // 单独派生只需要计数库和写账馆。不要为了写一张表加载三表登记器。
    const current=()=>fs.existsSync(MANIFEST) ? fs.readFileSync(MANIFEST,'utf8') : null;
    if (prior!==null && fs.existsSync(path.join(ROOT,'.git'))) {
      const diff=require('./lib/tenonrail-project-git.cjs').gitAt(ROOT,['diff','--quiet','HEAD','--',SUB_REL]);
      if (diff.status!==0) {
        const row=ledger.lastFor(ledger.readLedger(ROOT),SUB_REL);
        if (diff.status!==1 || row?.hash!==ledger.hashOfText(prior)) throw Error('登记有未核实的改动，保留现场：'+SUB_REL);
      }
    }
    const stat=prior!==null && fs.lstatSync(MANIFEST);
    if (stat && (!stat.isFile() || stat.nlink!==1)) throw Error('登记文件不是独立实物：'+SUB_REL);
    if (current()!==prior) throw Error('登记输入已变化：'+SUB_REL);
    const output=render(data);
    fs.writeFileSync(MANIFEST,output,{encoding:'utf8',flag:prior===null?'wx':'w'});
    try {
      if (current()!==output) throw Error('清单写后变化：'+SUB_REL);
      const row=ledger.record(ROOT,'apply',SUB_REL,{machine:'tenonrail-ci-subset',why:'tenonrail-ci-subset',operation:'generate'});
      if (!row || row.hash!==ledger.hashOfText(output) || current()!==output) throw Error('清单凭据与实物不符：'+SUB_REL);
    } catch (error) {
      if (current()===output) {
        if (prior===null) fs.unlinkSync(MANIFEST);
        else fs.writeFileSync(MANIFEST,prior,'utf8');
      }
      throw error;
    }
  } else if (prior===render(data) && fs.existsSync(path.join(ROOT,'.git'))) {
    // 老生成器可能只刷了当天日期。仅在原提交日期和现扫清单能逐字重建原凭据时恢复。
    const row=ledger.lastFor(ledger.readLedger(ROOT),SUB_REL);
    if (row?.machine==='tenonrail-suite-triad' && row.hash!==ledger.hashOfText(prior)) {
      const git=require('./lib/tenonrail-project-git.cjs').gitAt(ROOT,['show','HEAD:'+SUB_REL]);
      const date=git.status===0 && JSON.parse(git.stdout).generatedAt;
      const verified=render({...data,generatedAt:date});
      const stat=fs.lstatSync(MANIFEST);
      if (!date || ledger.hashOfText(verified)!==row.hash || !stat.isFile() || stat.nlink!==1
          || fs.readFileSync(MANIFEST,'utf8')!==prior) throw Error('无法核对原清单日期和写入凭据，保留现场');
      fs.writeFileSync(MANIFEST,verified,'utf8');
    }
  }
  console.log('[OK] 已写 regression/ci-subset.json：incloud=' + data.incloud.length + ' localOnly=' + data.localOnly.length);
}

function list() {
  const man = readManifest() || scan();
  man.incloud.forEach(function (x) { console.log(x); });
}

function run() {
  const man = readManifest() || scan();
  const selected = man.incloud.map(file => path.basename(file, '.cjs'));
  const snapshot = require('./lib/tenonrail-ship-read-snapshot.cjs');
  const names = selected.join(',');
  let material;
  try {
    if (snapshot.needsPageMirror(selected) || require('./lib/tenonrail-paths.cjs').projectHome() !== ROOT) {
      material = snapshot.materialize({root: ROOT, purpose: 'verification'});
      if (!material.ok) throw new Error(material.why);
      snapshot.applyProcessEnv(material);
    }
    const work = material ? material.wt : ROOT;
    const r = spawnSync(process.execPath, [path.join(work, 'regression', 'run.cjs'), 'local', '--only=' + names], {
      cwd: work,
      stdio: 'inherit',
      env: snapshot.patchEnv({TENONRAIL_EVOLVE_RERUN: '1', TENONRAIL_MAIN_ROOT: ROOT, TENONRAIL_CLEAN_GIT_ROOT: ROOT}),
    });
    if (r.error) throw r.error;
    process.exitCode = r.status ?? 1;
  } finally {
    if (material?.wt) {
      const cleaned = snapshot.teardown({root: ROOT, wt: material.wt});
      if (!cleaned.ok) throw new Error(cleaned.why);
    }
  }
}

// 只复放点名故障，不签发体检报告。与 clean-smoke 共用子进程环境及套件点名规则。
function verifyOnly(input) {
  const names=input.split(',');
  const available=new Set(readManifest().incloud.map(file=>path.basename(file,'.cjs')));
  if(!names.length || names.length>32 || (new Set(names)).size!==names.length ||
     names.some(name=>!/^[-a-z0-9_]+$/i.test(name) || !available.has(name))) {
    throw Error('须逐一点名 1 至 32 把已登记上云套件，不能夹带其他参数');
  }
  const smoke=require('./tenonrail-ci-clean-smoke.cjs');
  const snapshot=require('./lib/tenonrail-ship-read-snapshot.cjs');
  const mat=snapshot.materialize({root:ROOT,purpose:'verification',runId:'suite-replay-'+require('node:crypto').randomUUID()});
  try {
    if (!mat.ok) throw Error(mat.why);
    const env={TENONRAIL_CLEAN_GIT_ROOT:ROOT,TENONRAIL_MAIN_ROOT:ROOT,TENONRAIL_CLEAN_VERIFY_ROOT:mat.wt,
      TENONRAIL_CLEAN_VERIFY_HEAD:mat.sha,TENONRAIL_CLEAN_VERIFY_PRODUCT_HEAD:mat.productSha,TENONRAIL_EVOLVE_RERUN:'1'};
    const list=names.map(n=>'local/'+n);
    console.log('[冻结点验] '+mat.sha+' / '+mat.productSha+' '+list.join(','));
    const result=smoke.run(process.execPath,[path.join(mat.wt,'regression/run.cjs'),'local',
      '--only='+list.join(','),'--timeout=120000'],mat.wt,env,Math.min(120000*names.length+30000,900000));
    if(result.error)throw result.error;
    const log=String(result.stdout||'')+'\n'+String(result.stderr||'');
    process.stdout.write(log);
    const passed=new Set(Array.from(log.matchAll(/^\[regression\] suite OK: (?:local\/)?([-a-z0-9_]+)\s*$/gmi),m=>'local/'+m[1]));
    if(result.status!==0 || smoke.ranCount(log,0)!==names.length || !list.every(n=>passed.has(n))) {
      process.exitCode=1;
      console.error('冻结点验未全部通过或未按预期执行原套件');
    }
  } finally {
    if (mat.wt) {
      const clean=snapshot.teardown({root:ROOT,wt:mat.wt});
      if(!clean.ok)throw Error(clean.why);
    }
  }
}

function main() {
  const args = process.argv.slice(2);
  if (args.some(a=>a.startsWith('--verify-only'))) {
    if(args.length!==1 || !args[0].startsWith('--verify-only='))throw Error('冻结点验仅接收 --verify-only=<套件名,...>');
    return verifyOnly(args[0].slice('--verify-only='.length));
  }
  if (args.indexOf('--write') >= 0) return write();
  if (args.indexOf('--list') >= 0) return list();
  if (args.indexOf('--json') >= 0) return process.stdout.write(JSON.stringify(scan(), null, 2) + '\n');
  if (args.indexOf('--run') >= 0) return run();
  return check();
}

if (require.main === module) main();
module.exports = { classify: classify, scan: scan, listFiles: listFiles, readManifest: readManifest, suiteShape: suiteShape, NET_RE: NET_RE, DEV_RE: DEV_RE };
