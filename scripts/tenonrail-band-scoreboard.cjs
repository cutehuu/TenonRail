#!/usr/bin/env node
/* 影响记分板（Ponytail Band 销账验收 ③，P0-8）。
 *
 * 三个实测口径，全部取自真实数据源，取不到的标缺证，不编：
 *   更快   = 任务账里的命令耗时（tenonrail-token-meter --tasks --summary --json 的 elapsedMs）
 *            + 冷热对照对（os.tmpdir()/tenonrail-band-coldhot.jsonl 的 coldMs/hotMs）
 *   省成本 = 入库复用率（meter 的 reuse：observed/total/median）
 *            + 影响判据命中（meter 的 impactChecks，对比全量体检把数）
 *   最少代码 = git 的增删行（--numstat），只统计机器件路径（scripts/ regression/）
 *
 * 用法：
 *   node scripts/tenonrail-band-scoreboard.cjs --quality=initial|795-799|release --project=<项目> [--task=<任务>] [--run=<派发>] [--json]
 *   node scripts/tenonrail-band-scoreboard.cjs --quality=debug --project=<项目> --before=<原派发> --run=<新派发> [--json]
 *   node scripts/tenonrail-band-scoreboard.cjs --history [--project=<项目>] [--task=<任务>] [--run=<派发>] [--band=compact|full|off] [--json]
 *   node scripts/tenonrail-band-scoreboard.cjs [--days=7] [--json] [--self-check]
 *
 * 边界：只读。不改账、不判定红绿；数字取不到就写「缺证」。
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

/** 任务账汇总（复用计量件，不重复实现）。 */
function taskSummary(days) {
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-token-meter.cjs'), '--tasks', '--summary', '--json',...(days?['--days='+days]:[])],
    { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 32 * 1024 * 1024 });
  const out = String(r.stdout || '');
  const i = out.indexOf('[');
  if (r.status!==0 || i < 0) return { ok: false, why: '计量件没有输出 JSON（退 ' + r.status + '）' };
  try { return { ok: true, rows: JSON.parse(out.slice(i)) }; } catch (e) { return { ok: false, why: 'JSON 解析失败' }; }
}

/** 冷热对照对（取最近 N 对）。 */
function validPair(r,now) {
  if(r?.scope!==undefined){
    const {cold:a,hot:b}=r;
    const valid=(item,ms)=>item && item.ms===ms && item.project && item.project===r.project &&
      /^console-\d{13}-[a-f0-9]{12}$/.test(item.runId) && /^[a-f0-9]{40}$/.test(item.commit) &&
      /^[a-f0-9]{40}$/.test(item.tree) && /^[a-f0-9]{64}$/.test(item.sha256) &&
      (item.source==='absent' || /^[a-f0-9]{64}$/.test(item.source)) && item.source!==item.sha256;
    if(r.scope!=='isolated-machine' || !valid(a,r.coldMs) || !valid(b,r.hotMs) ||
      a.runId===b.runId || a.source!==b.source || a.tree!==b.tree || a.sha256!==b.sha256 || a.verified!==b.verified)return false;
  }
  return r?.bothApplied===true && r.sameResult===true && r.coldOk===true && r.hotOk===true && r.replays===2 &&
    [r.coldMs,r.hotMs].every(n=>Number.isFinite(n) && n>0) && /^[a-f0-9]{40,64}$/.test(r.head) &&
    typeof r.rel==='string' && !!r.rel && Date.parse(r.at)<=now;
}
function coldHotPairs(limit) {
  const p = path.join(os.tmpdir(), 'tenonrail-band-coldhot.jsonl');
  if (!fs.existsSync(p)) return { ok: false, why: '还没有冷热记录（先跑 tenonrail-band-coldhot）', pairs: [] };
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);
  const pairs = [];
  const now=Date.now();
  lines.forEach(function (l) {
    try {
      const r = JSON.parse(l);
      /* 2026-12-08：只收真正的成对记录。账本里混进坏行或探针行时不该弄坏整个读数。 */
      if (validPair(r,now)) pairs.push(r);
    } catch (e) { /* 坏行跳过 */ }
  });
  return { ok: pairs.length > 0, why: pairs.length ? '' : '没有两次均成功且结果一致的记录', pairs: pairs.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)).slice(-(limit||20)) };
}

/** 机器件增删行（git numstat）。 */
function diffStats(days) {
  const r = cp.spawnSync('git', ['-c', 'safe.directory=*', 'log', '--since=' + (days || 7) + '.days.ago',
    '--numstat', '--format=%H', '--', 'scripts', 'regression'],
    { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return { ok: false, why: 'git log 失败：' + String(r.stderr || '').slice(0, 120) };
  let commits = 0, add = 0, del = 0;
  const perCommit = [];
  let cur = { add: 0, del: 0 };
  String(r.stdout || '').split(/\r?\n/).forEach(function (l) {
    if (/^[0-9a-f]{40}$/.test(l)) { if (cur.add || cur.del) perCommit.push(cur); cur = { add: 0, del: 0 }; commits += 1; return; }
    const m = /^(\d+)\t(\d+)\t/.exec(l);
    if (m) { cur.add += Number(m[1]); cur.del += Number(m[2]); add += Number(m[1]); del += Number(m[2]); }
  });
  if (cur.add || cur.del) perCommit.push(cur);
  const sizes = perCommit.map(function (c) { return c.add + c.del; }).sort(function (a, b) { return a - b; });
  const median = sizes.length ? sizes[Math.floor(sizes.length / 2)] : null;
  return { ok: perCommit.length > 0, commits: perCommit.length, add: add, del: del, medianLines: median,
    why: perCommit.length ? '' : '窗口内没有机器件改动' };
}

function build(opts={}) {
  const days=opts.days??7;
  if(!Number.isSafeInteger(days)||days<1)throw Error('统计窗口需正整数天数');
  const t = taskSummary(days);
  const ch = coldHotPairs(opts.pairs);
  const d = diffStats(opts.days);
  const rows = (t.ok ? t.rows : []).map(function (r) {
    return {
      kind: r.kind,
      tasks: r.tasks,
      inputPairs:r.inputPairs,
      requests:r.requests,
      elapsedMedianMs: r.elapsedMs && r.elapsedMs.median,
      elapsedTotalMs: r.elapsedMs && r.elapsedMs.total,
      elapsedMissing: r.elapsedMs && r.elapsedMs.missing,
      reuseObserved: r.reuse && r.reuse.observed,
      reuseMissing: r.reuse && r.reuse.missing,
      reuseTotal: r.reuse && r.reuse.total,
      impactMedian: r.impactChecks && r.impactChecks.median,
    };
  });
  const lastPair=ch.pairs.at(-1),now=Date.now();
  const recent=lastPair && Date.parse(lastPair.at)>=now-days*86400000;
  const evidence=lastPair && {scope:'isolated-machine',at:lastPair.at,head:lastPair.head,rel:lastPair.rel,
    coldMs:lastPair.coldMs,hotMs:lastPair.hotMs,replays:2,sameResult:true,stale:!recent,
    ...(lastPair.scope?{project:lastPair.project,taskId:lastPair.taskId,cold:lastPair.cold,hot:lastPair.hot}:{legacy:true})};
  return {
    at: new Date(now).toISOString(),days,
    faster: {
      taskElapsed: t.ok ? rows : ('缺证：' + t.why),
      coldHot: recent?evidence:'缺证：'+(lastPair?'上次隔离候选对照 '+lastPair.at+'，已超出 '+days+' 天窗口':ch.why),
      lastIsolated:evidence??null,
    },
    cheaper: t.ok ? rows.map(function (r) {
      return {
        kind: r.kind,
        /* observed＝有多少任务带该读数；total＝复用件数之和。两者不同量纲，不写成 a/b。 */
        reuse: { observed: r.reuseObserved, missing: r.reuseMissing, sumPieces: r.reuseTotal },
        impactMedian: r.impactMedian,
        requests:r.requests,
      };
    }) : ('缺证：' + t.why),
    leastCode: d.ok ? { days: opts.days, commits: d.commits, add: d.add, del: d.del, medianLines: d.medianLines } : ('缺证：' + d.why),
  };
}

// 逐笔保留任务、派发和轮次，步骤累计不冒充任务历时。
function worstLines(w,debug=false) {
  const out=[], {slowestTask:t,slowestRound:r,slowestRework:b}=w;
  const where=s=>s.taskId+' '+s.runId+(s.roundId && s.roundId!==s.runId?' 轮次 '+s.roundId:'');
  out.push(t?'全程最慢 '+where(t)+'，耗时 '+t.wallMs+' ms':'全程最慢缺少耗时记录');
  if (r) out.push((debug?'排障派发耗时最长 ':'单轮步骤累计最长 ')+where(r)+'，'+r.stepMs+' ms');
  if (b) out.push('单次返工计时最长 '+where(b)+'，失败轮步骤累计 '+b.stepMs+' ms，至下一轮 '
    +b.nextRoundId+' 的间隔 '+b.betweenMs+' ms，合计 '+b.trackedMs+' ms');
  for (const e of w.errors) {
    const detail=e.errors.length?'出错步骤 '+e.errors.join('、'):e.exitCode!=null?'退出码 '+e.exitCode:'出错步骤缺证';
    out.push('出错样本 '+where(e)+'，'+detail+(!debug && !e.ok && e.trackedMs==null?'，单次返工时长缺证':''));
  }
  if (!w.errors.length) out.push('本组无出错轮次');
  return out;
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  ck('argVal 等号形式', argVal(['--days=3'], 'days') === '3');
  ck('argVal 空格形式', argVal(['--days', '5'], 'days') === '5');
  ck('taskSummary 真跑有结果', (function () { const r = taskSummary(); return r.ok && Array.isArray(r.rows) && r.rows.length > 0; })());
  ck('diffStats 能读到机器件提交', (function () { const r = diffStats(7); return r.ok && r.commits > 0; })());
  ck('coldHotPairs 形状（有记录则每条含 coldMs/hotMs）', (function () {
    const r = coldHotPairs(5);
    return r.pairs.every(function (p) { return typeof p.coldMs === 'number' && typeof p.hotMs === 'number'; });
  })());
  ck('build 三块齐全', (function () {
    const b = build({ days: 7, pairs: 3 });
    return !!b.faster && !!b.cheaper && !!b.leastCode;
  })());
  ck('按工种展示去重发起请求，不按派发统计 token', (function () {
    const {cheaper}=build({days:7,pairs:3});
    return Array.isArray(cheaper) && cheaper.every(r=>{
      const q=r.requests, v=q?.observed;
      return !('tokens' in r) && !('coverage' in r) && q?.scope==='model-request' &&
        q.distinct<=q.linked && (q.distinct ? v?.inputTokens+v?.outputTokens===v?.tokens : v?.tokens==null);
    });
  })());
  const pair={bothApplied:true,coldOk:true,hotOk:true,sameResult:true,replays:2,head:'a'.repeat(40),
    rel:'scripts/test.cjs',coldMs:1,hotMs:2,at:new Date().toISOString()};
  const now=Date.now();
  ck('候选对照排除未应用、失败、异果、将来和坏计时',validPair(pair,now) &&
    [{bothApplied:false},{coldOk:false},{sameResult:false},{at:new Date(now+10000).toISOString()},{hotMs:-1}]
      .every(x=>!validPair({...pair,...x},now)));
  const copy={ms:1,project:'p',runId:'console-1234567890123-aaaaaaaaaaaa',tree:'a'.repeat(40),
    source:'b'.repeat(64),sha256:'c'.repeat(64),commit:'d'.repeat(40),verified:1};
  const real={...pair,scope:'isolated-machine',project:'p',cold:copy,hot:{...copy,ms:2,runId:'console-1234567890123-bbbbbbbbbbbb'}};
  ck('新对照须有两次不同派发且树、候选、项目相符',validPair(real,now) &&
    [{tree:'b'.repeat(40)},{runId:copy.runId},{sha256:copy.source},{project:'q'},{ms:3}]
      .every(x=>!validPair({...real,hot:{...real.hot,...x}},now)));
  const example={taskId:'example',runId:'dispatch',roundId:'old',ok:false,stepMs:80,errors:['gate'],trackedMs:null};
  const detail=worstLines({slowestTask:{...example,wallMs:700},slowestRound:example,errors:[example]}).join('\n');
  ck('最慢与出错分列，能定位失败步骤且缺返工时长不编零',
    detail.includes('全程最慢') && detail.includes('出错样本 example dispatch 轮次 old') &&
    detail.includes('出错步骤 gate') && detail.includes('返工时长缺证') && !detail.includes('合计 0 ms'));
  t.push(...require('./lib/tenonrail-release-score.cjs').selfCheck());
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.some(v=>v==='--quality'||v.startsWith('--quality='))) {
    try {
      const sample=argVal(argv,'quality');
      const report=require('./lib/tenonrail-release-score.cjs').collect({sample,project:argVal(argv,'project'),
        taskId:argVal(argv,'task'),runId:argVal(argv,'run'),before:argVal(argv,'before')});
      if (argv.includes('--json')) console.log(JSON.stringify(report,null,2));
      else if (sample==='debug') {
        for (const q of [report.before,report.after]) console.log(q.taskId+' '+q.runId+' 退出 '+q.exitCode+'，全程 '+q.wallMs+' ms');
        for (const line of worstLines(report.worst,true)) console.log(line);
        console.log('同例 '+report.delta.sampleSize+' 组，'+(report.delta.gain?'可计提效':'不能认定提效')+'。'+report.delta.missing.join('、'));
      } else {
        const v=n=>n==null?'缺证':n;
        console.log(report.project+' '+report.tasks+' 笔 '+report.rounds+' 轮，首轮成功 '+report.first.n+'/'+report.first.d
          +'，最终成功 '+report.final+'，失败 '+report.failedRounds+' 轮共 '+report.failedStepMs+' ms');
        console.log('原单接续并核销 '+report.continuation.n+'/'+report.continuation.d+'，含宿主施工。机器派单施工至少 '
          +report.intervention.machineRequestedHost+' 次，主动代推 '+v(report.intervention.supervisorPush)
          +'，产品决策 '+v(report.intervention.productDecision));
        for (const q of report.items) console.log(q.taskId+' '+q.runId+' '+q.kind+' 全程 '+q.wallMs+' ms，轮间 '+q.rework.betweenMs+' ms');
        for (const line of worstLines(report.worst)) console.log(line);
      }
    } catch (e) {console.error('[效率与返工] '+e.message);process.exitCode=2;}
    return;
  }
  if (argv.includes('--history') || argVal(argv,'task') || argVal(argv,'run') || argVal(argv,'band')) {
    const readings=require('./lib/tenonrail-task-readings.cjs');
    try {
      const roots=[ROOT,...argv.filter(v=>v.startsWith('--task-root=')).map(v=>v.slice(12))];
      const board=readings.readBoard(roots,{project:argVal(argv,'project'),taskId:argVal(argv,'task'),runId:argVal(argv,'run')});
      readings.displayBoard(board,argVal(argv,'band')||'full',argv.includes('--json'));
      process.exitCode=board.current?0:1;
    } catch (e) {console.error('[任务历史] '+e.message);process.exitCode=2;}
    return;
  }
  const opts = { days: Number(argVal(argv, 'days')) || 7, pairs: Number(argVal(argv, 'pairs')) || 5 };
  const b = build(opts);
  if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(b, null, 2)); process.exit(0); }
  console.log('=== 影响记分板（实测口径，缺证不编）===');
  console.log('更快：');
  (Array.isArray(b.faster.taskElapsed) ? b.faster.taskElapsed : []).forEach(function (r) {
    console.log('  ' + r.kind + '  ' + r.tasks + ' 项  耗时中位数 ' + r.elapsedMedianMs + ' ms  缺证 ' + r.elapsedMissing);
    if(r.inputPairs) {
      const {coldMs,hotMs,latest}=r.inputPairs;
      console.log('    原件首读/复读 '+coldMs.observed+'/'+r.tasks+' 对'+(latest?
        '，中位数 '+coldMs.median.toFixed(3)+'/'+hotMs.median.toFixed(3)+' ms，最近 '+latest.at+' '+latest.runId:'，缺证'));
    }
  });
  console.log('  隔离候选对照：' + (b.faster.coldHot && b.faster.coldHot.coldMs ? ('冷 ' + b.faster.coldHot.coldMs + 'ms / 热 ' + b.faster.coldHot.hotMs + 'ms  重复 ' + b.faster.coldHot.replays + '  两树相同 ' + b.faster.coldHot.sameResult + '  '+b.faster.coldHot.at+' '+b.faster.coldHot.rel+' @ '+b.faster.coldHot.head) : b.faster.coldHot));
  console.log('省成本：');
  (Array.isArray(b.cheaper) ? b.cheaper : []).forEach(function (r) {
    const ru = r.reuse || {};
    console.log('  ' + r.kind + '  复用读数 observed=' + ru.observed + ' missing=' + ru.missing + ' 复用件数和=' + (ru.sumPieces??'缺证')
      + '  判据命中中位数 ' + (r.impactMedian??'缺证')
      +require('./lib/tenonrail-task-readings.cjs').requestText(r.requests));
  });
  console.log('最少代码：' + (typeof b.leastCode === 'string' ? b.leastCode
    : ('近 ' + b.leastCode.days + ' 天机器件提交 ' + b.leastCode.commits + ' 笔  增 ' + b.leastCode.add + ' / 删 ' + b.leastCode.del + '  每笔中位 ' + b.leastCode.medianLines + ' 行')));
}

module.exports = { build: build, taskSummary: taskSummary, coldHotPairs: coldHotPairs, diffStats: diffStats, selfCheck: selfCheck };
