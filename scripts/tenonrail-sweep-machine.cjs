#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 清扫机 CLI（架构机第八册）
 *
 *   node scripts/tenonrail-sweep-machine.cjs
 *   node scripts/tenonrail-sweep-machine.cjs --self-check
 *   node scripts/tenonrail-sweep-machine.cjs --begin [--host=<名>]
 *   node scripts/tenonrail-sweep-machine.cjs --end
 *   node scripts/tenonrail-sweep-machine.cjs --status
 *   node scripts/tenonrail-sweep-machine.cjs --once
 *
 * 各宿主自己 attach，本机不由编排层 spawn。本 CLI 不挂自己（避免折照套折照）。
 */
const sweep = require('./lib/tenonrail-sweep.cjs');

const USAGE = [
  '清扫机 · 任务结束只清本任脏件，不碰活稿与产品树',
  '  node scripts/tenonrail-sweep-machine.cjs --self-check',
  '  node scripts/tenonrail-sweep-machine.cjs --begin [--host=<名>]   任务开始折照',
  '  node scripts/tenonrail-sweep-machine.cjs --end                   对照折照清本任脏件',
  '  node scripts/tenonrail-sweep-machine.cjs --status                现网脏件清单（只读）',
  '  node scripts/tenonrail-sweep-machine.cjs --once                  清 tmp／Cursor／WorkBuddy／Qoder／豆包／系统 TEMP 缓存（太多每次抽一点），不碰活稿、登录态、桌面回收站',
  '分册：docs/鲁班锁-清扫机技术手册-2026-11-20.md',
  '接入：20 个宿主 CLI require.main 自挂（派生表 regression/manifests/sweep-hosts.json，含 seal-machine／seal-commit）；编排层不 spawn'
];

function argVal(flag, argv) {
  const hit = argv.filter(function (a) { return a.indexOf(flag + '=') === 0; })[0];
  return hit ? hit.slice(flag.length + 1) : '';
}

/* 收工上报（2026-11-20b）：**只在异常时写**。正常收工没有事实要记，
   十二个宿主每个任务都写一条会把收工账淹掉（账本要能一眼扫出问题）。
   hadSnap=false ＝ 结束时找不到本任折照：要么 --begin 没跑，要么折照被别的东西清了，
   这是流程缺环，值得让进化机看见。 */
function reportEndIfOdd(r) {
  if (!r || r.hadSnap) return;
  try {
    require('./lib/tenonrail-work-report.cjs').end({
      machine: 'sweep', phase: 'end', ok: false,
      signals: [{
        kind: 'part-gap', severity: 'blocking', target: '',
        text: '清扫机结束时没有本任折照（--begin 没跑，或折照被清）：本任脏件无法按折照核销',
        patched: false,
      }],
      next: 'node scripts/tenonrail-sweep-machine.cjs --begin --host=<宿主名>',
    }, {});
  } catch (e) { /* 账写不下不影响清扫 */ }
}

function main(argv) {
  const args = argv || process.argv.slice(2);
  if (!args.length || args.indexOf('--help') >= 0 || args.indexOf('-h') >= 0) {
    USAGE.forEach(function (ln) { console.log(ln); });
    return 0;
  }
  if (args.indexOf('--self-check') >= 0) {
    const r = sweep.selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  if (args.indexOf('--begin') >= 0) {
    const snap = sweep.begin(sweep.ROOT, argVal('--host', args) || 'manual', process.pid);
    const uN = Array.isArray(snap.untracked) ? snap.untracked.length : 'skip';
    console.log('[清扫机] 已折照 host=' + snap.host + ' pid=' + snap.pid + ' eph=' + snap.eph.length + ' untracked=' + uN);
    return 0;
  }
  if (args.indexOf('--end') >= 0) {
    const r = sweep.end(sweep.ROOT, sweep.resolveEndPid(sweep.ROOT, process.pid));
    console.log('[清扫机] 本任清掉 ' + r.removed.length + ' 件 hadSnap=' + r.hadSnap
      + ' 侧车=' + ((r.sidecar && r.sidecar.removed) || 0)
      + ' 回收站=' + ((r.recycle && r.recycle.removed) || 0));
    r.removed.slice(0, 20).forEach(function (p) { console.log('  - ' + p); });
    reportEndIfOdd(r);
    return 0;
  }
  if (args.indexOf('--status') >= 0) {
    const s = sweep.status(sweep.ROOT);
    console.log('[清扫机] eph脏件=' + s.eph + ' 未跟踪=' + s.untracked + ' 可清=' + s.junk.length + ' 侧车=' + s.sidecar + ' other-project=' + s.other-project);
    s.junk.slice(0, 40).forEach(function (p) { console.log('  - ' + p); });
    /* 可疑新族（2026-11-20c）：像残渣但不在 RESIDUE 表里 —— 不清，只点名，
       让人先看是谁产的，再决定收进残渣表还是加进保护名单。 */
    if (s.suspects && s.suspects.length) {
      console.log('  [可疑新族] ' + s.suspects.length + ' 件：像残渣但不在名单（不清，先看谁产的）');
      s.suspects.slice(0, 10).forEach(function (p) { console.log('    ? ' + p); });
    }
    return 0;
  }
  if (args.indexOf('--once') >= 0) {
    const r = sweep.once(sweep.ROOT);
    console.log('[清扫机] --once 清掉 ' + r.removed.length + ' 件'
      + ' 侧车=' + ((r.sidecar && r.sidecar.removed) || 0)
      + ' 回收站=' + ((r.recycle && r.recycle.removed) || 0)
      + ((r.sidecar && r.sidecar.kicked) ? ' 后台抽干缓存=' + r.sidecar.kicked : '')
      + ((r.recycle && r.recycle.truncated) || (r.sidecar && r.sidecar.truncated) ? ' （额度内未抽干，下次继续）' : ''));
    r.removed.slice(0, 40).forEach(function (p) { console.log('  - ' + p); });
    return 0;
  }
  USAGE.forEach(function (ln) { console.log(ln); });
  return 2;
}

module.exports = { main: main, USAGE: USAGE };

if (require.main === module) {
  process.exit(main());
}
