'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=2 — 判据锻造机生成骨架，行为级填实参 */
/**
 * 展开动画面板真空期兜底看守：blank 判定成真（!overlayOn && panel.hidden && !isNativeSurfaceNow）时
 * 必须兜底 reveal 网页 panel，让 Hero 动画有面板可演；正常 native 交接不受影响。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }
  const src = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerOpenClose.js'), 'content/player-shell/tenonrailPlayerOpenClose.js'), 'utf8');

  /* ① 文本级：blank 分支内必须有兜底 reveal + blankRecovered 标记 */
  const blankSeg = /if \(pendingMini && !overlayOn && panel\.hidden && !isNativeSurfaceNow\(\)\) \{([\s\S]*?)\n\s*\}/.exec(src);
  pass('① blank 真空分支存在', !!blankSeg);
  if (blankSeg) {
    pass('② 分支内兜底 reveal 网页 panel',
      /SdyStateWrite\.reveal\(panel\)/.test(blankSeg[1]) && /blankRecovered\s*=\s*1/.test(blankSeg[1]));
  }
  /* ③ 根因守卫仍在：revealWebPanel 对 nativeTakeover 的守卫没被放宽（正常交接不误揭） */
  pass('③ revealWebPanel 的 nativeTakeover 守卫未被删',
    /nativeTakeover \|\| isNativeSurfaceNow\(\)\) return/.test(src));

  /* L2 真禁形（≥2 条 ASCII） */
  const self = fs.readFileSync(__filename, 'utf8');
  pass('L2 禁恒真 pass', !/pass\([^)]*,\s*true\s*\)\s*;/.test(self));
  pass('L2 禁无条件 reveal（必须限在 blank 分支）',
    !/global\.SdyStateWrite\.reveal\(panel\);\s*\n\s*pendingMini\.key/.test(src));

  return { name: 'local/expand-blank-heart', ok: ok, lines: lines };
}
module.exports = { name: 'local/expand-blank-heart', run: run };
if (require.main === module) { run().then(function (r) { r.lines.forEach(function (l) { console.log(l); }); process.exitCode = r.ok ? 0 : 1; }); }
