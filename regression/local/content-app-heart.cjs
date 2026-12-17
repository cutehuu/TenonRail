#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/迷你条展开70淡入-2026-11-24.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function inspectOpening(css) {
  const outer=/\.panel-player\.is-expanded:not\(\.is-hero-opening\):not\(\.is-collapsing\):not\(\.tenonrail-native-sheet-host\) \.full-player\s*\{\s*animation: tenonrail-player-sheet-rise 300ms ease-in-out both;\s*\}/u;
  const sheet=/^\.full-player\s*\{[^{}]*height:\s*100%;/mu;
  const shell=/^\.full-player-shell\s*\{[^{}]*height:\s*100%;/mu;
  const rules=css.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}]+)\{([^{}]*)\}/g);
  for (const [,selector,body] of rules) {
    if (/\.panel-player[^{}]*\.full-player-shell\s*$/.test(selector) &&
        /(?:^|[;\s])(?:animation(?:-name)?|height|transform)\s*:/m.test(body) &&
        !/tenonrail-native/.test(selector.replace(/:not\([^)]*\)/g,''))) return false;
  }
  return outer.test(css) && sheet.test(css) && shell.test(css);
}
function run() {
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/css/content-app.css'), 'content/css/content-app.css'), 'utf8');
  results.length=0;
  // 旧版把延迟位移当成目标，恰好锁死了修复前的动作。校验起点、终点及整页统一进度。
  pass('content/css/content-app.css 迷你条展开由整页同一动画控制', inspectOpening(s0), lines);
  const rise = (s0.match(/@keyframes tenonrail-player-sheet-rise\s*\{[\s\S]*?\n\}/) || [''])[0];
  pass('从页面高度的七成开始显示，全透明到全不透明，只有两个端点',
    /^@keyframes tenonrail-player-sheet-rise\s*\{\s*from\s*\{\s*transform:\s*translate3d\(0, 30%, 0\);\s*opacity:\s*0;\s*\}\s*to\s*\{\s*transform:\s*translate3d\(0, 0, 0\);\s*opacity:\s*1;\s*\}\s*\}$/u.test(rise),lines);
  pass('减少动态效果保留短淡入，没有延时启动的整页位移',
    /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.panel-player\.is-expanded[^{}]*\.full-player\s*\{\s*animation-duration: 180ms;/u.test(s0)
    && !s0.includes('transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1) 60ms;'),lines);
  n += 1;
  // 网页枝 七个按钮

  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-app-heart", run: run, inspectOpening };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
