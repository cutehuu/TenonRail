'use strict';
var fs = require('fs');
var path = require('path');
function run() {
  var lines = [];
  var ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  var root = path.resolve(__dirname, '../..');
  var auditSrc = fs.readFileSync(path.join(root, 'scripts/tenonrail-workflow-audit.cjs'), 'utf8');
  var guardSrc = fs.readFileSync(path.join(root, 'scripts/tenonrail-managed-guard.cjs'), 'utf8');
  var clockSrc = fs.readFileSync(path.join(root, 'scripts/tenonrail-round-clock.cjs'), 'utf8');
  var runSrc = fs.readFileSync(path.join(root, 'regression/run.cjs'), 'utf8');
  var audit = require('../../scripts/tenonrail-workflow-audit.cjs');
  var guard = require('../../scripts/tenonrail-managed-guard.cjs');
  // 本刀零产品。不改 content/js/tenonrailNativeApp.js
  var now = Date.parse('2026-11-04T22:20:00+08:00');
  var open = now - 12 * 60000;
  var pair1 = audit.roundFillJudge('remaining=20min 起第1把 托管 146 轮', '', { dispatchable: 2 });
  var pair0 = audit.roundFillJudge('remaining=20min 起第0把 托管 146 轮', '', { dispatchable: 2 });
  var a12 = guard.roundIdleCollect({
    stopFile: false,
    lockText: '本轮开锁时间: 2026-11-04 22:08:00\n当前项: 待取件\n',
    openMs: open, nowMs: now, ids: ['REAL-ID'], pair: pair1,
    openText: '2026-11-04 22:08:00', cur: '待取件', status: 'blocked'
  }).map(function (f) { return '[BLOCK] ' + f; });
  pass('R1 待取件且锁龄 12 分必须 round-idle', a12.some(function (l) { return l.indexOf('[BLOCK] round-idle:') === 0 && l.indexOf('待取件') >= 0; }));
  var open20 = now - 20 * 60000;
  var b = guard.roundIdleCollect({
    stopFile: false,
    lockText: '本轮开锁时间: 2026-11-04 22:00:00\n当前项: REAL-ID\n',
    openMs: open20, nowMs: now, ids: ['REAL-ID'], pair: pair0,
    openText: '2026-11-04 22:00:00', cur: 'REAL-ID', status: 'cutting'
  }).map(function (f) { return '[BLOCK] ' + f; });
  var judged0 = audit.roundIdleJudge(pair0, 20, { openText: '2026-11-04 22:00:00', cur: 'REAL-ID', status: 'cutting' });
  pass('R2 合法 id、elapsed 20、把数 0 必须红，且与 A19 同一把数',
    pair0.knives === 0 && judged0.kind === 'red' && judged0.knives === pair0.knives
      && b.some(function (l) { return l.indexOf('零起刀') >= 0 && l.indexOf('elapsed=') >= 0; }));
  var c = guard.roundIdleCollect({
    stopFile: false,
    lockText: '本轮开锁时间: 2026-11-04 22:00:00\n当前项: REAL-ID\n',
    openMs: open20, nowMs: now, ids: ['REAL-ID'], pair: pair1,
    openText: '2026-11-04 22:00:00', cur: 'REAL-ID', status: 'cutting'
  });
  var judged1 = audit.roundIdleJudge(pair1, 20, { openText: '2026-11-04 22:00:00', cur: 'REAL-ID', status: 'cutting' });
  pass('R3 同一读数把数 1 则零起刀为绿，把数与 A19 那一对相同',
    c.length === 0 && judged1.kind === 'ok' && judged1.knives === pair1.knives && pair1.knives === 1);
  var d = guard.roundIdleCollect({
    stopFile: true,
    lockText: '本轮开锁时间: 2026-11-04 22:08:00\n当前项: 待取件\n',
    openMs: open, nowMs: now, ids: ['REAL-ID'], pair: pair0,
    openText: '2026-11-04 22:08:00', cur: '待取件', status: 'blocked'
  });
  pass('R4 停文件仍在，不被 round-idle 换掉', d[0] === 'stop-file: docs/wip/_托管停.txt 存在');
  pass('R5 既有松紧不动', auditSrc.indexOf('const FILL_REMAIN_MIN = 15;') >= 0
    && clockSrc.indexOf('const NEW_KNIFE_MIN = 150;') >= 0
    && guardSrc.indexOf('lock-held: _托管.lock ') >= 0
    && audit.IDLE_ELAPSED_MIN === 15 && audit.IDLE_BARE_MIN === 8);
  pass('L2 禁把 15 分钟写成 Infinity', !/IDLE_ELAPSED_MIN\s*=\s*Infinity/.test(auditSrc) && !/IDLE_BARE_MIN\s*=\s*Infinity/.test(guardSrc));
  pass('L2 禁把零起刀降成 NOTE', !/\[NOTE\] round-idle/.test(guardSrc) && !/\[NOTE\] round-idle/.test(auditSrc));
  pass('R6 调用排在 auditRoundFill 之后且 A19 函数还在',
    auditSrc.indexOf('auditRoundIdle();') > auditSrc.indexOf('auditRoundFill();')
    && auditSrc.indexOf('function auditRoundFill()') >= 0);
  pass('R7 run.cjs 显式注册本套件（--add 不代注册；块 3 那一行不在位就红）',
    runSrc.indexOf("require('./local/round-idle-pick.cjs')") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/round-idle-pick', run: run };
if (require.main === module) {
  var r = run();
  r.lines.forEach(function (x) { console.log(x); });
  process.exit(r.ok ? 0 : 1);
}
