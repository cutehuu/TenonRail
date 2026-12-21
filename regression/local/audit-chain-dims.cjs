const { baseFor } = require('../lib/product-root.cjs');
'use strict';
/**
 * 判据：审查机架构链三维中的"职责边界"+"过程留痕"两维的可执行探针（2026-11-26）
 *
 * 背景：`workflow` 维有 machine-interlock 判据、`--all` 真跑，断链能报（已变异自证）。
 * 但 `responsibility`（职责边界）与 `traceability`（过程留痕）此前只有维度描述文本，
 * 没有任何判据——等于纸面维度、恒绿，正是审查机制 §3.2 禁止的 L3 单打。本套件把它们变成断言：
 *   · 职责：产品根因直连写稿机不经进化机；机器件不塞写稿机；进化机无产品根因中转命令。
 *   · 留痕：排障机收工写 machine=debug 账；未建层 kind 在 SIGNAL_ROUTES 登记；进化机 intake 看得见。
 * 变异自证：伪造一个"进化机中转产品根因"的库断言，必须当场红。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const rd = function (p) { try { return fs.readFileSync(path.join(baseFor(ROOT, p), p), 'utf8'); } catch (e) { return ''; } };

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  /* ── 职责边界维 ── */
  const dh = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-debug-handoff.cjs'));
  const prod = dh.handoff({ target: 'content/js/a.js', symptom: 'x', rootCause: '没包住' });
  const mach = dh.handoff({ target: 'scripts/lib/x.cjs', text: '机器件' });
  pass('职责①：产品根因→写稿机正门，不经进化机',
    prod.ok === true && prod.route === 'draft' && /--ask=/.test(prod.cmd)
    && !/evolution-machine/.test(prod.cmd) && /不经进化机/.test(prod.why));
  pass('职责②：机器件拒交接（不塞写稿机）',
    mach.ok === false && mach.route === 'refuse' && /进化机/.test(mach.why) && !/--ask/.test(mach.cmd));
  /* 两条 ASCII 真禁形：进化机源码不许出现产品根因中转命令、排障直连库不许落刀 */
  const evo = rd('scripts/tenonrail-evolution-machine.cjs');
  const dhSrc = rd('scripts/lib/tenonrail-debug-handoff.cjs');
  pass('职责③：进化机无产品根因中转命令（真禁形）',
    !/--to-draft/.test(evo) && !/tenonrail-evolution-handoff\(/.test(evo));
  pass('职责④：排障直连库不落刀（真禁形）',
    !/kickoff-cut\(/.test(dhSrc) && !/writeFileSync\(/.test(dhSrc));

  /* ── 过程留痕维 ── */
  const wr = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-work-report.cjs'));
  const daily = rd('scripts/tenonrail-daily-debug.cjs');
  pass('留痕①：排障机收工写 machine=debug 账',
    /machine: 'debug'/.test(daily) && wr.KNOWN_KINDS.indexOf('debug-layer-gap') >= 0
    && wr.routeSignal({ kind: 'debug-layer-gap' }).owner === 'edit-guard');
  pass('留痕②：未建层 kind 可被进化机 intake 看见（非 ok 账进 pending）',
    wr.routeSignal({ kind: 'debug-layer-gap' }).zone === 'gray'
    && wr.routeSignal({ kind: 'debug-layer-gap' }).auto === false
    && typeof wr.resolvePending === 'function');
  pass('留痕③：既有机器件通道在册（进化机→写稿机 resume/takeover）',
    /resume --follow/.test(rd('scripts/lib/tenonrail-evolution-intake.cjs'))
    && /--takeover/.test(evo));

  /* 变异自证：同一检测式喂"真源码"(应过) 与"伪造的中转源码"(应红)，证明断言可证伪 */
  const forbidTransit = function (src) { return !/--to-draft/.test(src) && !/tenonrail-evolution-handoff\(/.test(src); };
  const fakeEvo = "node scripts/tenonrail-evolution-machine.cjs --to-draft --target=content/js/a.js";
  pass('变异自证：真源码过 / 伪造中转源码当场红',
    forbidTransit(evo) === true && forbidTransit(fakeEvo) === false);

  return { name: 'local/audit-chain-dims', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/audit-chain-dims', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[audit-chain-dims] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
