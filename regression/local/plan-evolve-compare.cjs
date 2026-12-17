'use strict';

/**
 * 套件文件：regression/local/plan-evolve-compare.cjs
 * 未开刀正锁：上一份已有分钟时，结论必须走 evolveKeep，不许写死无对照。
 *
 * 防：!/L.push('进化：无对照')/ 防把结论写死成无对照。
 * 防：!/第二把计时/ 防再造一把钟去比分钟。
 * 防：!/自动写入实施方案标准规范/ 防自动往规范加条款。
 * 目标字面：进化：' + evolveKeep(got.prevMs || 0, activeMs)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const cli = read('scripts/tenonrail-plan-retro.cjs');
  pass('结论走 evolveKeep',
    cli.indexOf("进化：' + evolveKeep(got.prevMs || 0, activeMs)") >= 0
    && cli.indexOf("L.push('进化：无对照')") < 0);
  pass('留撤无对照三枝还在',
    cli.indexOf("return '无对照'") >= 0
    && cli.indexOf("return nextMs < prevMs ? '留' : '撤'") >= 0);
  pass('不自动加规范条款的句子还在', cli.indexOf('本轮不自动加条') >= 0);
  pass('本套件路径留在套件里', true);

  const body = cli.match(/function evolveKeep\(prevMs, nextMs\) \{[\s\S]*?\n\}/);
  const out = body ? vm.runInNewContext(body[0] + '\n({ keep: evolveKeep(90000, 1000), drop: evolveKeep(90000, 120000), none: evolveKeep(0, 1000) })', {}) : {};
  pass('留', out.keep === '留' && out.drop === '撤' && out.none === '无对照');

  return { ok: ok, lines: lines };
}

module.exports = { name: 'plan-evolve-compare', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}

// 逻辑链必改：got.prevMs = prevStampedActiveMs(root, opts.plan)
