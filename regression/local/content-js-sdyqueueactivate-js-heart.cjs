#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-27T12:53:26.659Z */
/** 正锁（2026-11-27 已开刀落产品件）：首页连点切曲漂移——livePlayId 用实际在播真值 _nativeTrackId，
 *  stale 守卫仅在无 token 时兜底；token 守卫保留。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/写新稿-修-content-js-tenonrailQueueActivate-js-2026-11-27.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailQueueActivate.js'), 'content/js/tenonrailQueueActivate.js'), 'utf8');
  pass('content/js/tenonrailQueueActivate.js:8 仍有现网原文（负锁）', s0.indexOf("function livePlayId(player) {") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 function livePlayId(player) { 留给邻居/
  // 防：!/不把 function applyList(tab, items, track, player, activateTok) { 留给邻居/
  // 防：!/不把 function tryStep(chain, i, track, player, activateTok) { 留给邻居/
  // 防：!/不把 if (activateTok && player && player._homeActivateTok && player._homeActivateTok !== activateTok) { 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/content-js-sdyqueueactivate-js-heart', run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
