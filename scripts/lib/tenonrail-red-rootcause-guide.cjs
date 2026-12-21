#!/usr/bin/env node
'use strict';
/**
 * 修红正路灌输（2026-12-03 主人令：修红灌输断点根治）
 * 唯一真相源——把 11-30 藏在 --ack 收单里的灌输抽出来，前移到"接到红那一刻"。
 * 三个入口都调：修红器一启动、批量 ack、改件口修红场景。
 * 不是闸、不检查答案，只保证"修红开工前必见"——让修复从产生端解决。
 */
const LINES = [
  '[修红正路] 接到红，先想清楚再动手：',
  '  ✓ 红的终点 = 产生条件消失（在触发点让不变式恒成立：单一真相源／幂等／产生端自收口）。',
  '  ✗ 不是把现象抹掉：补一个导出、改一个字符串、加一道闸——同类红还会犯。',
  '  → 自检两问：①这次改完，同类红还会不会犯？②不靠闸/判据，产生动作本身会不会对？',
  '  → 只有"下次没有产生条件"才算修完；一次性消现象不算，要落成机制（产生端或灌输）。',
  '  → 修完把"为什么不再犯"写进 --why／机器记忆——下次同类红先查这里。'
];

function lines() { return LINES.slice(); }
function emit(tag) {
  const prefix = tag ? '[' + tag + '] ' : '';
  LINES.forEach(function (l, i) {
    console.log(i === 0 ? prefix + l : l);
  });
  return LINES.join('\n');
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  const text = LINES.join('\n');
  ck('含产生条件消失（终点定义）', /产生条件消失/.test(text));
  ck('含"抹现象不算"反例', /抹掉|补一个导出|改一个字符串/.test(text));
  ck('含两问（会不会再犯／不靠闸对不对）', /还会不会犯/.test(text) && /不靠闸/.test(text));
  ck('含"落成机制"要求', /落成机制/.test(text));
  ck('含留痕（--why）', /--why/.test(text));
  return { ok: t.every(function (x) { return x[1]; }), checks: t };
}

function main() {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[修红灌输] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  emit();
}
module.exports = { lines: lines, emit: emit, LINES: LINES, selfCheck: selfCheck };
if (require.main === module) main();
