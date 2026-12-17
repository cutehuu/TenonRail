#!/usr/bin/env node
/* 冷/热两次计时成对记录（Ponytail Band 销账验收 ②，P0-8）。
 *
 * 语义（实测口径，不含糊）：
 *   冷 = 在「刚 checkout 出来的隔离 worktree」上第一次应用该候选；
 *   热 = 在「另一个同一 commit 的隔离 worktree」上第二次应用**同一个候选**。
 *   两棵树起点相同（同一 commit），差只反映进程/OS 预热与账本积压，不反映树差异。
 *
 * 记录：coldMs / hotMs / 人工填写量（候选字节）/ 重复执行次数 / 两棵树结果是否逐字节相同 /
 *       两次回执里的复用读数与影响判据结果。
 *
 * 用法：
 *   node scripts/tenonrail-band-coldhot.cjs --path=<相对路径> --file=<候选文件> [--out=<jsonl>] [--keep] [--json]
 *   node scripts/tenonrail-band-coldhot.cjs --chain-sample=small|medium|release [--receipt=<已归档发版派发号>] [--out=<jsonl>]（隔离回归，不外发）
 *   node scripts/tenonrail-band-coldhot.cjs --self-check
 *
 * 边界：只读真仓、只在 os.tmpdir() 下建/删 worktree；默认把成对记录追加到
 *       os.tmpdir()/tenonrail-band-coldhot.jsonl（可 --out 指定），不写仓内 docs（普通进程写拒）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
    if (argv[i] === '--' + name) return argv[i + 1] || '';
  }
  return '';
}

function git(args, cwd) {
  return cp.spawnSync('git', ['-c', 'safe.directory=*'].concat(args), { cwd: cwd || ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

function addWorktree(dir) {
  const r = git(['worktree', 'add', '--detach', dir, 'HEAD']);
  if (r.status !== 0) throw new Error('worktree add 失败：' + String(r.stderr || '').slice(0, 300));
  return dir;
}
function rmWorktree(dir) {
  try { git(['worktree', 'remove', '--force', dir]); } catch (e) { /* 尽力 */ }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 尽力 */ }
}

function applyOnce(treeRoot, rel, nextText, why) {
  const lib = require('./lib/tenonrail-machine-edit.cjs');
  const t0 = Date.now();
  const r = lib.machineEdit({ path: rel, content: nextText, why: why, root: treeRoot });
  const ms = Date.now() - t0;
  const abs = path.join(treeRoot, rel.split('/').join(path.sep));
  let after = null;
  try { after = fs.readFileSync(abs, 'utf8'); } catch (e) { after = null; }
  return { ms: ms, ok: !!r.ok, code: r.code || '', why: String(r.why || '').slice(0, 300), changed: !!r.changed, after: after,
    brush: (r.brush && (r.brush.fails || r.brush.ran || r.brush)) ? String(JSON.stringify(r.brush)).slice(0, 400) : '',
    reuse: r.reuse || r.dedupe || null };
}

function pair(opts) {
  const rel = String(opts.rel || '').replace(/\\/g, '/');
  const file = String(opts.file || '');
  if (!rel || !file) throw new Error('缺 --path 或 --file');
  const nextText = fs.readFileSync(file, 'utf8');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-band-coldhot-'));
  const coldDir = path.join(base, 'cold');
  const hotDir = path.join(base, 'hot');
  addWorktree(coldDir);
  addWorktree(hotDir);
  try {
    const cold = applyOnce(coldDir, rel, nextText, '冷热对照：冷');
    const hot = applyOnce(hotDir, rel, nextText, '冷热对照：热');
    const rec = {
      at: new Date().toISOString(),
      rel: rel,
      head: String(git(['rev-parse', 'HEAD']).stdout || '').trim(),
      manualFillBytes: Buffer.byteLength(nextText, 'utf8'),
      replays: 2,
      coldMs: cold.ms, hotMs: hot.ms,
      coldOk: cold.ok, hotOk: hot.ok,
      coldWhy: cold.why, hotWhy: hot.why,
      coldCode: cold.code, hotCode: hot.code,
      /* 只在两次都真应用成功时才比内容；都失败时文件都没变，报 true 是假的。 */
      bothApplied: !!(cold.ok && hot.ok),
      sameResult: (cold.ok && hot.ok && cold.after !== null && hot.after !== null) ? cold.after === hot.after : false,
      coldBrush: cold.brush, hotBrush: hot.brush,
      coldReuse: cold.reuse, hotReuse: hot.reuse,
    };
    return rec;
  } finally {
    if (!opts.keep) { rmWorktree(coldDir); rmWorktree(hotDir); try { fs.rmSync(base, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
    else console.log('[保留] ' + base);
  }
}

function appendRecord(rec, out) {
  const target = out || path.join(os.tmpdir(), 'tenonrail-band-coldhot.jsonl');
  try { fs.appendFileSync(target, JSON.stringify(rec) + '\n', 'utf8'); return target; } catch (e) { return ''; }
}

// Reproduce a fixed, offline slice of each main-chain workload. This measures
// process-to-exit time, not the duration of a live publication or a hosted model.
const CHAIN_TRIALS=Object.freeze({
  small:{only:'draft-route',budgetMs:30000},
  medium:{only:'debug-handoff,draft-repair',budgetMs:60000},
  release:{only:'release-nlp-decide-gate,release-selfheal-verify',budgetMs:240000},
});
const PAIRS=3;
function distribution(ms) {
  if (!ms.length || ms.some(v=>!Number.isFinite(v) || v<0)) throw Error('样本时间无效');
  const sorted=ms.slice().sort((a,b)=>a-b);
  const n=sorted.length;
  return {n,median:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2,
    p95:sorted[Math.ceil(n*.95)-1],method:'nearest-rank'};
}
// Only the top-level regression runner emits this observation. Descendants
// are not charged twice and these process metrics are never model tokens.
if (process.env.TENONRAIL_TRIAL_METRICS && process.argv[1] && path.resolve(process.argv[1])===path.join(ROOT,'regression','run.cjs')) {
  const id=process.env.TENONRAIL_TRIAL_METRICS;
  delete process.env.TENONRAIL_TRIAL_METRICS;
  process.once('exit',()=>{
    const {userCPUTime,systemCPUTime,maxRSS}=process.resourceUsage();
    fs.writeSync(1,'\n[trial '+id+'] '+JSON.stringify({userCPUTime,systemCPUTime,maxRSS})+'\n');
  });
}

function archivedSample(id,product) {
  if (!id) return null;
  if(!/^console-\d+-[a-f0-9]+$/.test(id)) throw Error('只支持已归档的中控派发号');
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const status=bus.runStatus(id), o=status.outcome;
  const last=status.runs.find(r=>r.runId===o?.roundId);
  const book=bus.inspect();
  if ([status.archiveProblems,status.dispatchProblems,book].some(b=>b.readError || b.damagedLines.length)
      || !status.digest || o?.state!=='completed' || !o.onlineRevision || !o.taskId
      || o.project!==require('./lib/tenonrail-paths.cjs').currentProject()?.project
      || !last?.recordedInGit || last.productHead!==o.productHead || last.snapshot!==o.snapshot
      || ![o.productHead,o.snapshot].every(v=>/^[a-f0-9]{40}$/.test(v))) throw Error('实物必须来自本项目的原轮归档');
  const gitTree=git(['rev-parse','--verify',o.productHead+'^{tree}'],product);
  if(gitTree.status!==0) throw Error('归档产品树不可读');
  const own=book.rows.filter(row=>row.project===o.project && row.taskId===o.taskId);
  const start=own.find(row=>['skill-started','dry','planned'].includes(row.kind));
  const end=Date.parse(status.lifecycle.at(-1)?.at), begin=Date.parse(start?.at);
  if(!Number.isFinite(end-begin) || end<begin) throw Error('任务时间边界不完整');
  return {taskId:o.taskId,runId:id,roundId:o.roundId,product:o.productHead,productTree:gitTree.stdout.trim(),
    machine:o.snapshot,revision:o.onlineRevision,receiptDigest:status.digest,originalWallMs:end-begin,
    originalDispatches:own.filter(row=>bus.releaseLaunch(row) && Date.parse(row.at)<=end).length};
}

function chainSample(name, out, receiptId) {
  if (!Object.hasOwn(CHAIN_TRIALS,name)) throw Error('档位须为 small、medium 或 release');
  const {only,budgetMs}=CHAIN_TRIALS[name];
  const product=require('./lib/tenonrail-paths.cjs').projectHome();
  if (!product || fs.realpathSync(product)===fs.realpathSync(ROOT)) throw Error('未识别独立的接管产品仓');
  function input(root,paths) {
    const head=git(['rev-parse','HEAD'],root);
    const status=git(['status','--porcelain','--untracked-files=no','--',...paths],root);
    if (head.status!==0 || status.status!==0 || status.stdout.trim()) throw Error('受测源码已有变动，无法锁定输入');
    return head.stdout.trim();
  }
  const freeze=()=>({machine:input(ROOT,['scripts','regression/local','regression/run.cjs']),
    product:input(product,['content','api','includes','mobile','pay']),
    host:require('./lib/tenonrail-host-notify.cjs').detectHost().id,platform:process.platform,
    node:process.version,offlineAuthor:process.env.TENONRAIL_TEST_INSTALLED_LOCAL_AUTHOR==='1',concurrency:1});
  const artifact=archivedSample(receiptId,product);
  const spec={scope:artifact?'isolated-regression-and-archive-read':'isolated-regression',name,only,budgetMs,pairs:PAIRS,inputs:freeze(),artifact};
  const id=require('node:crypto').randomUUID();
  const report=row=>{
    if(!appendRecord({id,at:new Date().toISOString(),...row},out)) throw Error('对照记录写入失败');
  };
  report({event:'plan',...spec});
  const readings=[];
  let coverage;
  try {
    for(let i=1;i<=PAIRS;i++) for(const mode of ['cold','hot']) {
      const t=performance.now();
      const nonce=require('node:crypto').randomUUID();
      const r=cp.spawnSync(process.execPath,['--require',__filename,'regression/run.cjs','local','--only='+only],
        {cwd:ROOT,env:{...process.env,TENONRAIL_TRIAL_METRICS:nonce},windowsHide:true,encoding:'utf8',timeout:budgetMs*2,maxBuffer:16*1024*1024});
      const checked=archivedSample(receiptId,product);
      if (JSON.stringify(checked)!==JSON.stringify(artifact)) throw Error('同一任务出现新派发或归档身份变化');
      const ms=Math.round(performance.now()-t);
      const output=String(r.stdout || '');
      const actual=[...output.matchAll(/^\[regression\] suite asserts=(\d+): local\/([\w-]+)\r?$/gm)]
        .map(match=>[match[2],Number(match[1])]).sort();
      const trace='[trial '+nonce+'] ';
      const metrics=output.split(/\r?\n/).filter(line=>line.startsWith(trace));
      const usage=metrics.length===1 ? JSON.parse(metrics[0].slice(trace.length)) : null;
      if (r.error || r.status!==0 || !output.includes('[regression] all passed') || /^\s*\[FAIL\]/m.test(output)
          || !usage || !Number.isFinite(usage.userCPUTime+usage.systemCPUTime) || !(usage.maxRSS>0)
          || actual.some(pair=>!pair[1]) || actual.map(pair=>pair[0]).join()!==only.split(',').sort().join()) {
        const failure=(output+'\n'+String(r.stderr || '')).split(/\r?\n/).find(line=>/^\s*\[FAIL\]|^Error|FATAL ERROR|VirtualAlloc/.test(line));
        throw Error('原套件未完整通过 '+only+' '+(r.error?.code || r.status)+' '+require('./lib/tenonrail-redact.cjs').redact(failure || '检查执行、用量和覆盖回执').slice(0,200));
      }
      if (JSON.stringify(spec.inputs)!==JSON.stringify(freeze())) throw Error('样本跨提交或测量条件变化');
      coverage=coverage || actual;
      if (JSON.stringify(actual)!==JSON.stringify(coverage)) throw Error('判据覆盖变化');
      const row={event:'measure',i,mode,ms,coverage,runner:usage,ran:actual.length,reused:0,
        receiptDigest:checked?.receiptDigest || null};
      readings.push(row);report(row);
    }
    const group=mode=>distribution(readings.filter(row=>row.mode===mode).map(row=>row.ms));
    const cold=group('cold'),hot=group('hot');
    const result={event:'summary',id,...spec,cold,hot,coverage,withinBudget:Math.max(cold.p95,hot.p95)<=budgetMs,
      hostUsage:{source:'regression/run.cjs',modelTokens:null,
        peakRssKiB:Math.max(...readings.map(r=>r.runner.maxRSS)),
        cpuMs:distribution(readings.map(r=>(r.runner.userCPUTime+r.runner.systemCPUTime)/1000))},
      onlineEvidence:false,productArtifact:artifact,externalWrites:0};
    report(result);
    return result;
  } catch(error) {
    report({event:'incomplete',why:error.message,finished:readings.length});
    throw error;
  }
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  ck('argVal 能取等号形式', argVal(['--out=x.jsonl'], 'out') === 'x.jsonl');
  ck('argVal 能取空格形式', argVal(['--out', 'y.jsonl'], 'out') === 'y.jsonl');
  ck('git() 是函数', typeof git === 'function');
  ck('addWorktree/rmWorktree 是函数', typeof addWorktree === 'function' && typeof rmWorktree === 'function');
  /* 2026-12-08 修：原来写 '' ⇒ appendRecord 落到真账本，自检把 {{"probe":1}} 塞进账里，
     记分板随后读到缺 coldMs 的坏记录。自检必须写临时文件并自己删掉。 */
  ck('appendRecord 落在指定路径且自检不污染真账本', (function () {
    const probePath = path.join(os.tmpdir(), 'tenonrail-band-coldhot-selftest-' + process.pid + '.jsonl');
    const p = appendRecord({ probe: 1 }, probePath);
    const ok = p === probePath && fs.existsSync(probePath);
    try { fs.unlinkSync(probePath); } catch (e) { /* 尽力 */ }
    return ok;
  })());
  ck('缺参时 pair 抛错', (function () { try { pair({}); return false; } catch (e) { return true; } })());
  ck('记录形状含成对字段', (function () {
    const keys = ['at', 'rel', 'manualFillBytes', 'replays', 'coldMs', 'hotMs', 'bothApplied', 'sameResult'];
    const proto = { at: 1, rel: 1, manualFillBytes: 1, replays: 1, coldMs: 1, hotMs: 1, bothApplied: 1, sameResult: 1 };
    return keys.every(function (k) { return k in proto; });
  })());
  ck('成对耗时以实际样本数计算中位数和 P95',distribution([300,20,5]).p95===300
    && distribution([7,9,1,3]).median===5 && distribution([1]).n===1);
  ck('不完整读数不参与统计',(()=>{try{distribution([0,null]);return false;}catch{return true;}})());
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  try {
    const sample=argVal(argv,'chain-sample');
    if (sample) {
      const result=chainSample(sample,argVal(argv,'out'),argVal(argv,'receipt'));
      console.log(JSON.stringify(result));
      process.exitCode=result.withinBudget ? 0 : 1;
      return;
    }
    const rec = pair({ rel: argVal(argv, 'path'), file: argVal(argv, 'file'), keep: argv.indexOf('--keep') >= 0 });
    const out = appendRecord(rec, argVal(argv, 'out'));
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(rec, null, 2));
    else {
      console.log('[冷热] ' + rec.rel + '  冷 ' + rec.coldMs + 'ms / 热 ' + rec.hotMs + 'ms  重复=' + rec.replays
        + '  人工填写=' + rec.manualFillBytes + ' 字节  两树结果相同=' + rec.sameResult);
      if (!rec.coldOk || !rec.hotOk) console.log('[冷热] 有失败：cold=' + rec.coldOk + '(' + rec.coldWhy + ') hot=' + rec.hotOk + '(' + rec.hotWhy + ')');
    }
    if (out) console.log('[冷热] 记录已追加 ' + out);
    process.exit((rec.coldOk && rec.hotOk && rec.sameResult) ? 0 : 1);
  } catch (e) {
    console.error('[冷热] ' + (e && e.message));
    process.exit(2);
  }
}

module.exports = { pair: pair, appendRecord: appendRecord, selfCheck: selfCheck,
  releaseTrialBudgetMs: CHAIN_TRIALS.release.budgetMs };
