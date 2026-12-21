#!/usr/bin/env node
'use strict';
/**
 * 机器走错路 → 喊进化机（2026-11-26 主人令补零件）
 *
 * 病灶：机器自己做错事（职责串乱、越能力边界、建错零件）时，没有任何账留给进化机——
 *       现有 `tenonrail-arch-stop-repair` 只在写稿/落刀失败尾（发版不适用：11-29 废止停修令，走收齐红→构建前统一修→从头再跑）印一句"已尝试 intake"，
 *       审查机/排障机/我建的机器走错都无通用上报口，进化机无从知道"机器该进化了"。
 *
 * 法：任何机器（或主会话直写者）发现自己走错，调 `report()` 写一条收工账信号：
 *       machine=<自己>, phase='wrong-path', kind 按性质分流——
 *         机器能力缺口(缺零件/判据形状错/命令面缺) → 'part-gap'（owner=draft-machine, gray）
 *         职责串乱/越界(产品根因进进化机/机器件塞写稿机) → 'gate-mismatch'（owner=edit-guard, gray）
 *       进化机 `--intake` 读收工账即看见，`--prescribe`/`--draft-plan` 能接。
 *
 * 边界：只上报"看到的事实＋证据"，不自己改判据、不涂绿、不落刀；autoApply 恒 false。
 *       产品件问题不进这条（那是排障机→写稿机直连链）。
 */
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/** 走错路的信号分类：机器自身问题才归这类；产品问题拒绝（应走排障→写稿）。 */
function classify(blob) {
  const s = String(blob || '');
  const product = /content\/|api\/|includes\/|mobile\/|vip|付费开关|封面|播放失败/.test(s);
  if (product && !/机器|零件|判据|职责|能力边界|脚本/.test(s)) {
    return { kind: 'product-behavior', zone: 'gray', why: '这是产品行为问题：走排障机→写稿机直连链，不进机器进化' };
  }
  if (/职责|串乱|越界|不该.*负责|中转产品|不该塞/.test(s)) {
    return { kind: 'gate-mismatch', zone: 'gray', why: '职责边界串乱：机器件，进化机诊断＋监督方技术自决，不涂绿' };
  }
  return { kind: 'part-gap', zone: 'gray', why: '机器能力缺口（缺零件/判据形状/命令面）：进化机六步起草补零件' };
}

/**
 * 纯函数：构造一条"机器走错路"的收工报告（不写盘）。
 * @param {{machine:string, what:string, evidence?:string, target?:string, next?:string, runId?:string}} input
 */
function build(input) {
  const o = input || {};
  const what = String(o.what || '').slice(0, 400);
  const cls = classify([what, o.evidence || ''].join(' '));
  return {
    machine: String(o.machine || 'agent'),
    phase: 'wrong-path',
    ok: false,
    head: '',
    runId: String(o.runId || ('wrong-path-' + Date.now())),
    signals: [{
      kind: cls.kind,
      severity: 'blocking',
      target: String(o.target || ''),
      text: '[机器走错路] ' + what + (o.evidence ? '；证据：' + String(o.evidence).slice(0, 200) : ''),
      how: o.next || 'node scripts/tenonrail-evolution-machine.cjs --intake --hours=1',
      patched: false,
    }],
    next: o.next || 'node scripts/tenonrail-evolution-machine.cjs --intake --hours=1',
    why: cls.why,
  };
}

/** 写盘上报（真收工账；夹具走 opts.file 不写真账）。 */
function report(input, opts) {
  const r = build(input);
  const wr = require('./tenonrail-work-report.cjs');
  const out = wr.end(r, opts || {});
  return { ok: out.ok === true, report: r, why: r.why, ledger: out };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const wrongDuty = build({ machine: 'audit', what: '把产品根因塞进进化机中转', evidence: '进化机职责串乱' });
  const gap = build({ machine: 'debug', what: '缺层剧本，层=unknown 无上报' });
  const prod = build({ machine: 'agent', what: '封面黑无法播放' });
  ck('职责串乱→gate-mismatch（机器件，进化机可诊断）',
    wrongDuty.signals[0].kind === 'gate-mismatch' && wrongDuty.phase === 'wrong-path'
    && wrongDuty.signals[0].how.indexOf('intake') >= 0);
  ck('能力缺口→part-gap', gap.signals[0].kind === 'part-gap' && gap.signals[0].patched === false);
  ck('产品问题被拒（不进机器进化链）', prod.signals[0].kind === 'product-behavior'
    && /排障机→写稿机/.test(prod.why));
  ck('上报带可抄 next、不自动修', !!wrongDuty.next && wrongDuty.signals[0].patched === false);
  /* 变异自证：同一句，带"职责串乱"→gate-mismatch，去掉→路由改变（证明分类不是恒绿） */
  const withDuty = classify('把产品根因塞进进化机中转，职责串乱');
  const withoutDuty = classify('把产品根因塞进进化机中转');
  ck('变异自证：职责词在/不在 分类可翻转',
    withDuty.kind === 'gate-mismatch' && withoutDuty.kind !== 'gate-mismatch');
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

module.exports = { ROOT: ROOT, classify: classify, build: build, report: report, selfCheck: selfCheck };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[走错路上报] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  console.log('用法：node scripts/lib/tenonrail-machine-wrong-path.cjs --self-check');
  console.log('库调用：require(...).report({machine, what, evidence, target})');
}
