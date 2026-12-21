#!/usr/bin/env node
'use strict';
/**
 * 读集回填（2026-11-23，主人问「为什么不改成机器补」）
 *
 * 病：`regression/suite-labels.json` 里有 59 个套件**没有 reads**（读集为空）。
 * 差集判据对它们是「不可证 ⇒ 保守重跑」，于是每次 clean 都白跑这 59 把，
 * 而且这个数字**永远不会自己变小**——因为补读集的链路只在「日常 clean（主树）」里跑，
 * 而今天所有 clean 都是发版链（快照模式，显式不记 reads、不写回）。
 *
 * 为什么不能无脑补：
 *   - 快照里 `page-build` 会产出 `mobile/www/**`，套件读了它就被记进 reads；
 *     而主树不跟 `mobile/www` ⇒ 一旦把快照读数写回，日常账从此永远判「reads 变了」，增量判据全退化。
 *   - 所以补读集**必须在主树**跑，且**只在发版没跑的时候**跑（抢 CPU 会把发版拖慢/制造并发假红）。
 *
 * 本件就是把人手动那一步收成机器：
 *   `--list`  列出没 reads 的套件（默认）
 *   `--apply` 分批在主树跑它们 + `--record-reads`，**全绿才写回** `suite-labels`
 *   `--force` 忽略「发版在跑」的闸（仅调试用）
 *
 * 接线：`tenonrail-self-heal` 的动作表 `reads-backfill`；也可被人直接调。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LEDGER = path.join(ROOT, 'regression', 'suite-labels.json');
const STATE = path.join(ROOT, 'docs', 'plan-exec', '发布记录', '.deploy-state.json');
const EXIT = require('./lib/tenonrail-exit-codes.cjs');

function suitesWithNoReads() {
  let led = {};
  try { led = JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch (e) { return []; }
  const suites = led.suites || led;
  return Object.keys(suites).filter(function (n) {
    const e = suites[n] || {};
    const r = e.reads || e.read || [];
    return !(Array.isArray(r) ? r.length : 0);
  }).sort();
}

/** 这些套件不是"漏补"，是**按设计恒跑**：宽扫描（reads_broad 几百条）或明确 always。
    2026-11-23 夜实测：跑完 3 块全绿，ledger 仍 59 把不变 —— 因为 tenonrail-suite-reads 拒绝把
    "宽扫描"降级成窄 reads（降了就会假绿）。所以别再把"59 把"当缺陷去补，先看这个分类。 */
function classifyNoReads() {
  let led = {};
  try { led = JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch (e) { return { wide: [], always: [], domains: [], empty: [] }; }
  const suites = led.suites || led;
  const out = { wide: [], always: [], domains: [], empty: [] };
  suitesWithNoReads().forEach(function (n) {
    const e = suites[n] || {};
    if (e.wide || e.reads_broad) out.wide.push(n);
    else if (e.always === true) out.always.push(n);
    else if ((e.domains || []).length) out.domains.push(n);
    else out.empty.push(n);
  });
  return out;
}

function releaseRunning() {
  /* 标准化：走 tenonrail-deploy-state.readState()（单一状态 API） */
  const st = require('./lib/tenonrail-deploy-state.cjs').readState({ file: STATE });
  return !!(st && String(st.state || '') === 'running');
}

function argHas(argv, name) { return argv.indexOf('--' + name) >= 0; }

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.slice(('--' + name + '=').length).trim() : '';
}

function main() {
  const argv = process.argv.slice(2);
  const only = argVal(argv, 'only');
  let list = suitesWithNoReads();
  /* `--only=<套件>`：只补指定的那一把（`tenonrail-suite-count --add` 登记新套件时用，秒级） */
  if (only) {
    const one = String(only).replace(/\\/g, '/').replace(/\.cjs$/, '');
    list = list.filter(function (n) { return n === one || n === only || ('local/' + n) === one || n === ('local/' + one); });
    if (!list.length) { console.log('[reads-backfill] 指定套件已有 reads：' + one); return 0; }
  }
  if (!argHas(argv, 'apply')) {
    const cls = classifyNoReads();
    console.log('[reads-backfill] 没有 reads 的套件：' + list.length
      + '（宽扫描按设计恒跑 ' + cls.wide.length + ' · always ' + cls.always.length
      + ' · 只有域 ' + cls.domains.length + ' · 真空缺 ' + cls.empty.length + '）');
    list.slice(0, 40).forEach(function (n) { console.log('  ' + n); });
    if (list.length > 40) console.log('  …其余 ' + (list.length - 40) + ' 个');
    console.log('[reads-backfill] 回填：node scripts/tenonrail-reads-backfill.cjs --apply（主树跑，全绿才写回）');
    return 0;
  }
  if (!list.length) { console.log('[reads-backfill] 无需回填'); return 0; }
  if (releaseRunning() && !argHas(argv, 'force')) {
    console.error('[reads-backfill] 拒绝：发版在跑（抢 CPU 会把发版拖慢、还可能制造并发假红）');
    console.error('  正路：等发版结束再跑；调试可加 --force');
    return 7;
  }
  /* 分批跑：一次全塞进去容易撞 600s 超时，且红了难定位 */
  const CHUNK = 20;
  const dumpDir = path.join(ROOT, '.tmp-reads');
  fs.mkdirSync(dumpDir, { recursive: true });
  let okChunks = 0;
  const redChunks = [];
  for (let i = 0; i < list.length; i += CHUNK) {
    const batch = list.slice(i, i + CHUNK);
    const dump = path.join(dumpDir, 'backfill-' + require('node:crypto').randomUUID() + '.json');
    const r = cp.spawnSync(process.execPath, [
      path.join(ROOT, 'regression', 'run.cjs'), 'local',
      '--only=' + batch.join(','), '--timeout=600000', '--record-reads=' + dump,
    ], { cwd: ROOT, encoding: 'utf8', timeout: 900000, maxBuffer: 64 * 1024 * 1024 });
    const out = String(r.stdout || '') + String(r.stderr || '');
    const green = r.status === 0 && !/\[regression\] FAILED/.test(out);
    const m = out.match(/\[regression\] all passed.*?(\d+)/);
    console.log('[reads-backfill] chunk ' + (i / CHUNK + 1) + '：' + batch.length + ' 把 → ' + (green ? '绿' : '红'));
    if (!green) {
      redChunks.push({ batch: batch, tail: out.split(/\r?\n/).filter(function (l) { return /\[FAIL\]|FAILED|suite FAIL/.test(l); }).slice(0, 5) });
    } else {
      okChunks += 1;
      /* 全绿才写回：红的读集不写（免得把坏运行的读集当依赖基线） */
      let ap;
      try { ap = require('./tenonrail-suite-reads.cjs').dispatchReadDump(dump); }
      catch (error) { ap = {status:1, stderr:error.message}; }
      if (ap.status !== 0) {
        redChunks.push({batch,tail:['绿套件的读集未成功写回']});
        console.error('[reads-backfill] 写回失败：' + String(ap.stderr || ap.stdout || '').trim().slice(0, 160));
      }
    }
    fs.rmSync(dump,{force:true});
  }
  const left = suitesWithNoReads();
  console.log('[reads-backfill] 结果：绿块 ' + okChunks + '／红块 ' + redChunks.length + '；仍无 reads：' + left.length);
  redChunks.forEach(function (r) {
    console.log('  红块（' + r.batch.length + ' 把）：' + r.tail.join(' | ').slice(0, 200));
  });
  if (redChunks.length) {
    console.error('[reads-backfill] 有红块 ⇒ 那些套件先修红（红着补不了读集）；其余已回填');
    return 3;
  }
  return 0;
}

if (require.main === module) {
  const rc = main();
  if (rc === 0) process.exit(EXIT.emit(EXIT.CODES.OK));
  process.exit(EXIT.emit(rc === 7 ? EXIT.CODES.BLOCKED : (rc === 2 ? EXIT.CODES.USAGE : EXIT.CODES.RED_NEEDS_SESSION)));
}
module.exports = { suitesWithNoReads: suitesWithNoReads, releaseRunning: releaseRunning };
