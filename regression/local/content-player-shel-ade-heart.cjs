#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/快稿小改-直接修改产品代码-只改-content-player-shel-20261201180740-295ade.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/playerCore.js'), 'content/player-shell/playerCore.js'), 'utf8');
  n += 1;
  let plan = null;
  const sourcePlan = "docs/wip/_drafts/快稿小改-直接修改产品代码-只改-content-player-shel-20261201180740-295ade.md";
  try { plan = fs.readFileSync(path.join(ROOT, sourcePlan), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const beforeCut = plan !== null && !require('../../scripts/lib/tenonrail-draft-check.cjs').headOpened(plan);
  const hasOriginal = s0.includes("var goLoad = function () { return selfPlay.load(selfPlay.queue[index], opts); };");
  pass("content/player-shell/playerCore.js:255 替换锚符合开刀相位（负锁/反向锁）", hasOriginal === beforeCut ||
    (beforeCut && !hasOriginal && require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, sourcePlan, plan)), lines);
  // 网页枝 七个按钮
  // 防：!/不把 var goLoad = function () { return selfPlay.load(selfPlay.queue[index], opts); }; 留给邻居/
  // 防：!/不把 PlayerCore.prototype.playAt = function (index, opts) { 留给邻居/
  // 防：!/不把 if (standbyP && typeof standbyP.then === 'function') return standbyP.then(goLoad, goLoad); 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-player-shel-ade-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
