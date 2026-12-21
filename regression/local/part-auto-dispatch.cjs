'use strict';
/**
 * 判据：零件自动登记 + 登记即用事件调度（2026-11-26）
 * 守主人两问的落地："新零件都会自动登记""登记了就能用上"。
 *   · 自动登记闸在盘且挂进 pre-commit；
 *   · 调度处只调在册且订阅事件的零件，默认 dry --fire 才真跑，入口越界被拒；
 *   · plan-cut apply 后事件点真挂了调度处。
 * 变异自证：把零件 events 去掉 → 订阅数从 ≥1 变 0（非恒绿）。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const ar = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-auto-register.cjs'));
const dp = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-dispatch.cjs'));

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const sw = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-single-writer.cjs'), 'utf8');
  const pc = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-plan-cut.cjs'), 'utf8');
  pass('自动登记闸挂进 pre-commit（新零件提交即在册）',
    /tenonrail-part-auto-register/.test(sw) && /autoReg\.apply\(stagedParts/.test(sw));
  pass('落刀 apply 后真挂事件调度（登记即用）',
    /tenonrail-part-dispatch/.test(pc) && /plan-cut:after-apply/.test(pc) && /dp\.invoke/.test(pc));
  const pl = dp.plan('plan-cut:after-apply', {});
  pass('事件只调在册且订阅的零件（真样本 post-cut-islands）',
    pl.ok === true && pl.calls.some(function (c) { return c.id === 'post-cut-islands'; }),
    '订阅数=' + pl.calls.length);
  pass('默认 dry 不真跑（--fire 才跑）',
    dp.fire('plan-cut:after-apply', {}).dry === true);
  pass('入口越界被拒（安全闸）', dp.safeCmd('node ../../evil.cjs').ok === false);
  pass('自动登记不可被硬跳过（真禁形）',
    !/skipAutoRegister\(/.test(sw) && !/autoReg\.apply\(stagedParts\)\s*\/\//.test(sw));
  pass('调度不可无守卫直跑（真禁形）',
    !/spawnSync\(.*shell:\s*true/.test(fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-dispatch.cjs'), 'utf8'))
    && !/eval\(/.test(fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-dispatch.cjs'), 'utf8')));
  pass('自动登记自检 + 调度处自检真绿',
    ar.selfCheck().ok === true && dp.selfCheck().ok === true);
  /* 变异自证：去掉 events 则不再被事件点调起 */
  const parts = dp.loadParts().map(function (p) {
    return p.id === 'post-cut-islands' ? Object.assign({}, p, { events: [] }) : p;
  });
  pass('变异自证：去掉 events 则订阅数归零',
    dp.plan('plan-cut:after-apply', {}).calls.length >= 1
    && dp.plan('plan-cut:after-apply', { parts: parts }).calls.length === 0);
  return { name: 'local/part-auto-dispatch', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/part-auto-dispatch', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[part-auto-dispatch] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
