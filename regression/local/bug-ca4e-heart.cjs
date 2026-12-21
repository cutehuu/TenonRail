#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/快稿小改-给两处产品-bug-加诊断探针-只加探针-不改业务逻辑-展开动-20261127190508-15ca4e.md
// 2026-11-28 修正：原焊入的 SplashScreen/Theme 断言属「启动动画不是bug」历史拍板串域，与本稿探针无关，剔除；
// 换成探针本体的正/负锁（探针必须落进产品、业务 early-return 原样保留）。
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'utf8');
  pass('业务 early-return 原样保留（探针不改行为）', s0.indexOf("if (!shouldHero(ctx)) { lastHero = false; if (done) done(); return; }") >= 0, lines);
  n += 1;
  pass('探针已落：hero.expand.probe 上报点', s0.indexOf("hero.expand.probe") >= 0 && s0.indexOf('heroprobe') >= 0, lines);
  n += 1;
  pass('探针只观测：她的 ctx/panel 取值不写回业务', !/ctx\.miniExpandPending\s*=/.test(s0) && !/panel\.hidden\s*=/.test(s0), lines);
  n += 1;
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 2) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/bug-ca4e-heart', run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
